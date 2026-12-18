import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { countAudience, type AudienceConfig } from '@/lib/broadcast-audience';
import { BroadcastError } from '@/lib/whatsapp/broadcast-core';
import {
  hasActiveDeliveryLock,
  isBroadcastDeliveryInFlight,
} from '@/lib/whatsapp/broadcast-delivery-lease';
import {
  buildDuplicatedBroadcastPayload,
  getBroadcastEditCapabilities,
  validateScheduleTimestamp,
} from '@/lib/whatsapp/broadcast-management';
import type { Broadcast } from '@/types';

async function verifyApprovedTemplate(
  supabase: Awaited<ReturnType<typeof requireRole>>['supabase'],
  accountId: string,
  templateName: string,
  templateLanguage?: string | null,
) {
  let query = supabase
    .from('message_templates')
    .select('id, name, language, status, is_archived')
    .eq('account_id', accountId)
    .eq('name', templateName);

  if (templateLanguage) {
    query = query.eq('language', templateLanguage);
  }

  const { data: rows, error } = await query.limit(5);
  if (error || !rows || rows.length === 0) {
    throw new BroadcastError(
      'template_not_found',
      `Template "${templateName}" was not found for this account.`,
      400,
    );
  }

  const match =
    rows.find((r) => r.language === templateLanguage) ?? rows[0];

  if (match.is_archived) {
    throw new BroadcastError(
      'template_archived',
      `Template "${templateName}" is archived. Restore it or select an active approved template.`,
      400,
    );
  }

  if (match.status !== 'APPROVED') {
    throw new BroadcastError(
      'template_not_approved',
      `Template "${templateName}" has status "${match.status}". Only APPROVED templates can be used in broadcasts.`,
      400,
    );
  }

  return match;
}

/**
 * GET /api/whatsapp/broadcast/[id]
 * Returns a single broadcast with its status-derived edit capabilities.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('viewer');
    const { id } = await params;

    const { data, error } = await supabase
      .from('broadcasts')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    const broadcast = data as Broadcast;
    return NextResponse.json({
      broadcast,
      capabilities: getBroadcastEditCapabilities(broadcast),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

/**
 * PATCH /api/whatsapp/broadcast/[id]
 * Status-aware broadcast update:
 * - Draft / Scheduled: editable name, template, variables, media, audience, schedule.
 * - Sending: only name updates; archive/content blocked while in-flight.
 * - Sent / Failed: allows renaming OR cloning modified config into a Draft copy (`save_as_copy: true`).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const { id } = await params;

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Invalid JSON request body' },
        { status: 400 },
      );
    }

    const { data: existingRow, error: loadError } = await supabase
      .from('broadcasts')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (loadError || !existingRow) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    const existing = existingRow as Broadcast;
    const capabilities = getBroadcastEditCapabilities(existing);

    // "Save as Modified Draft Copy" explicitly allowed for sent/failed/sending campaigns.
    if (body.save_as_copy === true) {
      const nextTemplateName =
        typeof body.template_name === 'string' && body.template_name.trim()
          ? body.template_name.trim()
          : existing.template_name;
      const nextTemplateLang =
        typeof body.template_language === 'string' && body.template_language.trim()
          ? body.template_language.trim()
          : existing.template_language;

      const template = await verifyApprovedTemplate(
        supabase,
        accountId,
        nextTemplateName,
        nextTemplateLang,
      );

      const copyPayload = buildDuplicatedBroadcastPayload(
        existing,
        userId,
        accountId,
        {
          name:
            typeof body.name === 'string' && body.name.trim()
              ? body.name.trim()
              : undefined,
          template_name: template.name,
          template_language: template.language,
          template_variables:
            body.template_variables &&
            typeof body.template_variables === 'object'
              ? (body.template_variables as Record<string, unknown>)
              : existing.template_variables,
          audience_filter:
            body.audience_filter && typeof body.audience_filter === 'object'
              ? (body.audience_filter as Record<string, unknown>)
              : existing.audience_filter,
          header_media_url:
            body.header_media_url === null
              ? null
              : typeof body.header_media_url === 'string'
                ? body.header_media_url.trim() || null
                : existing.header_media_url ?? null,
        },
      );

      const { data: created, error: createError } = await supabase
        .from('broadcasts')
        .insert(copyPayload)
        .select('*')
        .single();

      if (createError || !created) {
        return NextResponse.json(
          { error: createError?.message ?? 'Failed to create modified copy' },
          { status: 500 },
        );
      }

      return NextResponse.json(
        {
          broadcast: created,
          capabilities: getBroadcastEditCapabilities(created as Broadcast),
          copiedFromId: id,
        },
        { status: 201 },
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body.name === 'string') {
      const trimmed = body.name.trim();
      if (!trimmed) {
        return NextResponse.json(
          { error: 'Broadcast name cannot be empty.' },
          { status: 400 },
        );
      }
      updates.name = trimmed;
    }

    if (typeof body.is_archived === 'boolean') {
      const inFlight =
        hasActiveDeliveryLock(existing) ||
        (await isBroadcastDeliveryInFlight(supabase, existing.id));
      if (!capabilities.canArchive || inFlight) {
        return NextResponse.json(
          {
            error:
              'Cannot archive or restore a broadcast while it is actively sending.',
          },
          { status: 409 },
        );
      }
      updates.is_archived = body.is_archived;
      updates.archived_at = body.is_archived ? new Date().toISOString() : null;
    }

    const touchesCampaignContent =
      body.template_name !== undefined ||
      body.template_language !== undefined ||
      body.template_variables !== undefined ||
      body.audience_filter !== undefined ||
      body.header_media_url !== undefined ||
      body.scheduled_at !== undefined ||
      body.status !== undefined;

    if (touchesCampaignContent) {
      if (!capabilities.canEditCampaignContent) {
        return NextResponse.json(
          {
            error:
              capabilities.lockReason ??
              'Campaign content cannot be edited in its current state.',
          },
          { status: 409 },
        );
      }

      if (
        body.template_name !== undefined ||
        body.template_language !== undefined
      ) {
        const nextName =
          typeof body.template_name === 'string' && body.template_name.trim()
            ? body.template_name.trim()
            : existing.template_name;
        const nextLang =
          typeof body.template_language === 'string' &&
          body.template_language.trim()
            ? body.template_language.trim()
            : existing.template_language;
        const template = await verifyApprovedTemplate(
          supabase,
          accountId,
          nextName,
          nextLang,
        );
        updates.template_name = template.name;
        updates.template_language = template.language;
      }

      if (body.template_variables !== undefined) {
        if (
          !body.template_variables ||
          typeof body.template_variables !== 'object'
        ) {
          return NextResponse.json(
            { error: 'template_variables must be an object.' },
            { status: 400 },
          );
        }
        updates.template_variables = body.template_variables;
      }

      if (body.header_media_url !== undefined) {
        updates.header_media_url =
          typeof body.header_media_url === 'string'
            ? body.header_media_url.trim() || null
            : null;
      }

      if (body.audience_filter !== undefined) {
        if (!body.audience_filter || typeof body.audience_filter !== 'object') {
          return NextResponse.json(
            { error: 'audience_filter must be an object.' },
            { status: 400 },
          );
        }
        updates.audience_filter = body.audience_filter;
        const estimated = await countAudience(
          supabase,
          body.audience_filter as AudienceConfig,
        ).catch(() => null);
        if (typeof estimated === 'number') {
          updates.total_recipients = estimated;
        }
      }

      // Target status ('draft' or 'scheduled') and scheduled_at validation
      const targetStatus =
        typeof body.status === 'string' ? body.status : existing.status;

      if (targetStatus !== 'draft' && targetStatus !== 'scheduled') {
        return NextResponse.json(
          {
            error:
              'Edited broadcasts can only be saved as "draft" or "scheduled". Use /send to launch.',
          },
          { status: 400 },
        );
      }

      if (targetStatus === 'scheduled') {
        const rawSchedule =
          body.scheduled_at !== undefined
            ? (body.scheduled_at as string | null)
            : existing.scheduled_at;
        const scheduleCheck = validateScheduleTimestamp(rawSchedule);
        if (!scheduleCheck.valid || !scheduleCheck.iso) {
          return NextResponse.json(
            {
              error: scheduleCheck.valid
                ? 'A future schedule date and time is required for scheduled broadcasts.'
                : scheduleCheck.error,
            },
            { status: 400 },
          );
        }
        updates.status = 'scheduled';
        updates.scheduled_at = scheduleCheck.iso;
      } else {
        updates.status = 'draft';
        updates.scheduled_at = null;
      }
    }

    const { data: updated, error: updateError } = await supabase
      .from('broadcasts')
      .update(updates)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: updateError?.message ?? 'Failed to update broadcast' },
        { status: 500 },
      );
    }

    return NextResponse.json({
      broadcast: updated,
      capabilities: getBroadcastEditCapabilities(updated as Broadcast),
    });
  } catch (error) {
    if (error instanceof BroadcastError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    return toErrorResponse(error);
  }
}

/**
 * DELETE /api/whatsapp/broadcast/[id]
 * Safely deletes (or archives when `?mode=archive`) a broadcast without
 * deleting customer contacts or chat messages. Blocks deleting active sends.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent');
    const { id } = await params;

    const url = new URL(request.url);
    const mode = url.searchParams.get('mode') ?? 'delete';

    const { data: existingRow, error: loadError } = await supabase
      .from('broadcasts')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (loadError || !existingRow) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    const existing = existingRow as Broadcast;
    const inFlight =
      hasActiveDeliveryLock(existing) ||
      (await isBroadcastDeliveryInFlight(supabase, existing.id));
    if (existing.status === 'sending' || inFlight) {
      return NextResponse.json(
        {
          error:
            'This broadcast is currently sending. Wait for processing to finish or let stalled deliveries settle before deleting or archiving.',
        },
        { status: 409 },
      );
    }

    if (mode === 'archive') {
      const { data: archived, error: archiveError } = await supabase
        .from('broadcasts')
        .update({
          is_archived: true,
          archived_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('account_id', accountId)
        .select('*')
        .single();

      if (archiveError) {
        return NextResponse.json(
          { error: archiveError.message },
          { status: 500 },
        );
      }

      return NextResponse.json({
        success: true,
        mode: 'archive',
        broadcast: archived,
      });
    }

    const { error: deleteError } = await supabase
      .from('broadcasts')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId);

    if (deleteError) {
      return NextResponse.json(
        { error: deleteError.message },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      mode: 'delete',
      id,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
