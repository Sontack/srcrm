import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  submitMessageTemplate,
  editMessageTemplate,
} from '@/lib/whatsapp/meta-api';
import { decrypt } from '@/lib/whatsapp/encryption';
import { validateTemplatePayload } from '@/lib/whatsapp/template-validators';
import { buildMetaTemplatePayload } from '@/lib/whatsapp/template-components';
import { ensureMediaHeaderHandle } from '@/lib/whatsapp/template-header-handle';
import {
  normalizeStatus,
  clearsRejectionReason,
} from '@/lib/whatsapp/template-status-normalize';
import {
  recordTemplateVersion,
  recordTemplateSubmission,
} from '@/lib/whatsapp/template-history';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import type { MessageTemplate } from '@/types';

const META_API_VERSION = 'v21.0';
const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`;
const EDITABLE_META_STATUSES = new Set(['APPROVED', 'REJECTED', 'PAUSED']);

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Load a single template together with its immutable version history
 * and Meta submission/webhook log.
 */
export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const { supabase, accountId } = await requireRole('viewer');

    const { data: template, error } = await supabase
      .from('message_templates')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (error || !template) {
      return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    }

    const [versionsRes, submissionsRes] = await Promise.all([
      supabase
        .from('whatsapp_template_versions')
        .select('*')
        .eq('template_id', id)
        .eq('account_id', accountId)
        .order('version_number', { ascending: false })
        .limit(50),
      supabase
        .from('whatsapp_template_submissions')
        .select('*')
        .eq('template_id', id)
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    return NextResponse.json({
      template,
      versions: versionsRes.data ?? [],
      submissions: submissionsRes.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

async function generateUniqueCopyName(
  supabase: Awaited<ReturnType<typeof requireRole>>['supabase'],
  accountId: string,
  baseName: string,
  language: string,
  requestedName?: string,
): Promise<string> {
  if (requestedName && /^[a-z0-9_]{1,512}$/.test(requestedName)) {
    const { data } = await supabase
      .from('message_templates')
      .select('id')
      .eq('account_id', accountId)
      .eq('name', requestedName)
      .eq('language', language)
      .maybeSingle();
    if (!data) return requestedName;
  }

  const sanitizedBase = baseName
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, 480);

  for (let i = 2; i <= 50; i++) {
    const candidate = `${sanitizedBase}_v${i}`;
    const { data } = await supabase
      .from('message_templates')
      .select('id')
      .eq('account_id', accountId)
      .eq('name', candidate)
      .eq('language', language)
      .maybeSingle();
    if (!data) return candidate;
  }

  return `${sanitizedBase}_${Date.now()}`;
}

/**
 * Manage lifecycle actions for an individual WhatsApp template:
 * - archive / unarchive
 * - duplicate (creates editable DRAFT version retaining parent link)
 * - restore_version (restores snapshot safely without losing history)
 * - submit / resubmit (validates & sends to official Meta API)
 * - refresh_status (queries Meta directly for single-template live status)
 */
export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const { supabase, userId, accountId } = await requireRole('admin');

    const limit = checkRateLimit(
      `whatsapp-admin:${userId}`,
      RATE_LIMITS.whatsappAdmin,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';

    const { data: rowData, error: fetchErr } = await supabase
      .from('message_templates')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (fetchErr || !rowData) {
      return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    }
    const template = rowData as MessageTemplate;

    if (action === 'archive' || action === 'unarchive') {
      const archiving = action === 'archive';
      const { data: updated, error: updErr } = await supabase
        .from('message_templates')
        .update({
          is_archived: archiving,
          archived_at: archiving ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('account_id', accountId)
        .select('*')
        .single();

      if (updErr || !updated) {
        return NextResponse.json(
          { error: updErr?.message || 'Failed to update archive state' },
          { status: 500 },
        );
      }

      await recordTemplateSubmission(supabase, {
        templateId: id,
        accountId,
        userId,
        versionNumber: template.version ?? 1,
        action: archiving ? 'archive' : 'unarchive',
        metaTemplateId: template.meta_template_id ?? null,
        status: template.status ?? 'DRAFT',
      });

      return NextResponse.json({ template: updated });
    }

    if (action === 'duplicate') {
      const requestedName =
        typeof body.name === 'string' ? body.name.trim() : undefined;
      const language = template.language || 'en_US';
      const nextName = await generateUniqueCopyName(
        supabase,
        accountId,
        template.name,
        language,
        requestedName,
      );

      const { data: duplicated, error: dupErr } = await supabase
        .from('message_templates')
        .insert({
          user_id: userId,
          account_id: accountId,
          name: nextName,
          category: template.category,
          language,
          header_type: template.header_type ?? null,
          header_content: template.header_content ?? null,
          header_media_url: template.header_media_url ?? null,
          header_location: template.header_location ?? null,
          body_text: template.body_text,
          footer_text: template.footer_text ?? null,
          buttons: template.buttons ?? null,
          sample_values: template.sample_values ?? {},
          template_kind: template.template_kind ?? 'standard',
          library_category: template.library_category ?? null,
          description: template.description ?? null,
          variables_meta: template.variables_meta ?? [],
          components_json: template.components_json ?? null,
          status: 'DRAFT',
          source: 'custom',
          is_archived: false,
          parent_template_id: template.id,
          version: 1,
        })
        .select('*')
        .single();

      if (dupErr || !duplicated) {
        return NextResponse.json(
          { error: dupErr?.message || 'Failed to duplicate template' },
          { status: 500 },
        );
      }

      await recordTemplateVersion(supabase, {
        template: duplicated as MessageTemplate,
        accountId,
        userId,
        versionNumber: 1,
        changeNote: `Duplicated from ${template.name}`,
      });
      await recordTemplateSubmission(supabase, {
        templateId: duplicated.id,
        accountId,
        userId,
        versionNumber: 1,
        action: 'duplicate',
        status: 'DRAFT',
      });

      return NextResponse.json({ template: duplicated }, { status: 201 });
    }

    if (action === 'restore_version') {
      const versionNumber = Number(body.version_number);
      if (!Number.isFinite(versionNumber)) {
        return NextResponse.json(
          { error: 'version_number is required' },
          { status: 400 },
        );
      }

      const { data: verRow, error: verErr } = await supabase
        .from('whatsapp_template_versions')
        .select('*')
        .eq('template_id', id)
        .eq('account_id', accountId)
        .eq('version_number', versionNumber)
        .maybeSingle();

      if (verErr || !verRow) {
        return NextResponse.json(
          { error: 'Requested template version not found' },
          { status: 404 },
        );
      }

      const snap = (verRow.snapshot ?? {}) as Record<string, unknown>;

      // If already submitted to Meta, clone as a fresh local DRAFT instead of
      // mutating the Meta-linked record without approval.
      if (template.meta_template_id) {
        const language = template.language || 'en_US';
        const copyName = await generateUniqueCopyName(
          supabase,
          accountId,
          `${template.name}_v${versionNumber}`,
          language,
        );
        const { data: restoredDraft, error: insErr } = await supabase
          .from('message_templates')
          .insert({
            user_id: userId,
            account_id: accountId,
            name: copyName,
            category:
              (snap.category as MessageTemplate['category']) ?? template.category,
            language,
            header_type:
              (snap.header_type as MessageTemplate['header_type'] | null) ?? null,
            header_content: (snap.header_content as string | null) ?? null,
            header_media_url: (snap.header_media_url as string | null) ?? null,
            header_location: snap.header_location ?? null,
            body_text: (snap.body_text as string) ?? template.body_text,
            footer_text: (snap.footer_text as string | null) ?? null,
            buttons: snap.buttons ?? null,
            sample_values: snap.sample_values ?? {},
            template_kind:
              (snap.template_kind as string) ?? template.template_kind ?? 'standard',
            variables_meta: snap.variables_meta ?? [],
            components_json: snap.components_json ?? null,
            status: 'DRAFT',
            source: 'custom',
            is_archived: false,
            parent_template_id: template.id,
            version: 1,
          })
          .select('*')
          .single();

        if (insErr || !restoredDraft) {
          return NextResponse.json(
            { error: insErr?.message || 'Failed to create restored draft' },
            { status: 500 },
          );
        }

        await recordTemplateVersion(supabase, {
          template: restoredDraft as MessageTemplate,
          accountId,
          userId,
          versionNumber: 1,
          changeNote: `Restored v${versionNumber} of ${template.name}`,
        });
        await recordTemplateSubmission(supabase, {
          templateId: restoredDraft.id,
          accountId,
          userId,
          versionNumber: 1,
          action: 'restore_version',
          status: 'DRAFT',
        });

        return NextResponse.json({
          template: restoredDraft,
          clonedAsDraft: true,
        });
      }

      const nextVersion = (template.version ?? 1) + 1;
      const { data: updatedDraft, error: updErr } = await supabase
        .from('message_templates')
        .update({
          header_type: snap.header_type ?? null,
          header_content: snap.header_content ?? null,
          header_media_url: snap.header_media_url ?? null,
          header_location: snap.header_location ?? null,
          body_text: (snap.body_text as string) ?? template.body_text,
          footer_text: snap.footer_text ?? null,
          buttons: snap.buttons ?? null,
          sample_values: snap.sample_values ?? {},
          template_kind:
            (snap.template_kind as string) ?? template.template_kind ?? 'standard',
          variables_meta: snap.variables_meta ?? [],
          components_json: snap.components_json ?? null,
          status: 'DRAFT',
          version: nextVersion,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('account_id', accountId)
        .select('*')
        .single();

      if (updErr || !updatedDraft) {
        return NextResponse.json(
          { error: updErr?.message || 'Failed to restore version' },
          { status: 500 },
        );
      }

      await recordTemplateVersion(supabase, {
        template: updatedDraft as MessageTemplate,
        accountId,
        userId,
        versionNumber: nextVersion,
        changeNote: `Restored from v${versionNumber}`,
      });
      await recordTemplateSubmission(supabase, {
        templateId: id,
        accountId,
        userId,
        versionNumber: nextVersion,
        action: 'restore_version',
        status: 'DRAFT',
      });

      return NextResponse.json({
        template: updatedDraft,
        clonedAsDraft: false,
      });
    }

    if (action === 'refresh_status') {
      const { data: config, error: cfgErr } = await supabase
        .from('whatsapp_config')
        .select('waba_id, access_token')
        .eq('account_id', accountId)
        .single();

      if (cfgErr || !config || !config.waba_id) {
        return NextResponse.json(
          {
            error:
              'WhatsApp Business Account (WABA ID & access token) is not configured yet. Connect Meta in Settings -> WhatsApp first.',
          },
          { status: 400 },
        );
      }

      const accessToken = decrypt(config.access_token);
      let metaTemplate: {
        id?: string;
        status?: string;
        quality_score?: { score?: string } | string;
        rejected_reason?: string;
      } | null = null;

      if (template.meta_template_id) {
        const res = await fetch(
          `${META_API_BASE}/${template.meta_template_id}?fields=id,name,language,status,category,quality_score,rejected_reason`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          return NextResponse.json(
            {
              error:
                errJson?.error?.message ||
                `Meta status check failed (HTTP ${res.status})`,
            },
            { status: 502 },
          );
        }
        metaTemplate = await res.json();
      } else {
        const searchParams = new URLSearchParams({
          name: template.name,
          fields:
            'id,name,language,status,category,quality_score,rejected_reason',
          limit: '25',
        });
        const res = await fetch(
          `${META_API_BASE}/${config.waba_id}/message_templates?${searchParams.toString()}`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          return NextResponse.json(
            {
              error:
                errJson?.error?.message ||
                `Meta status lookup failed (HTTP ${res.status})`,
            },
            { status: 502 },
          );
        }
        const list = (await res.json()) as {
          data?: Array<{
            id?: string;
            name?: string;
            language?: string;
            status?: string;
            quality_score?: { score?: string } | string;
            rejected_reason?: string;
          }>;
        };
        const lang = (template.language || 'en_US').toLowerCase();
        metaTemplate =
          (list.data ?? []).find(
            (item) =>
              item.name === template.name &&
              (item.language ?? '').toLowerCase() === lang,
          ) ??
          (list.data ?? []).find((item) => item.name === template.name) ??
          null;
      }

      if (!metaTemplate || !metaTemplate.status) {
        return NextResponse.json(
          {
            error:
              'This template does not exist on Meta yet. Submit it for approval first.',
          },
          { status: 404 },
        );
      }

      const syncedStatus = normalizeStatus(metaTemplate.status);
      const rawScore =
        typeof metaTemplate.quality_score === 'string'
          ? metaTemplate.quality_score
          : metaTemplate.quality_score?.score;
      const qualityScore =
        rawScore === 'GREEN' || rawScore === 'YELLOW' || rawScore === 'RED'
          ? rawScore
          : null;

      const patch: Record<string, unknown> = {
        status: syncedStatus,
        meta_template_id: metaTemplate.id ?? template.meta_template_id ?? null,
        quality_score: qualityScore,
        updated_at: new Date().toISOString(),
      };
      if (syncedStatus === 'REJECTED') {
        patch.rejection_reason =
          metaTemplate.rejected_reason || 'Rejected by Meta';
        patch.submission_error = null;
      } else if (clearsRejectionReason(syncedStatus)) {
        patch.rejection_reason = null;
        patch.submission_error = null;
      }

      const { data: updated, error: updErr } = await supabase
        .from('message_templates')
        .update(patch)
        .eq('id', id)
        .eq('account_id', accountId)
        .select('*')
        .single();

      if (updErr || !updated) {
        return NextResponse.json(
          { error: updErr?.message || 'Failed to persist synced status' },
          { status: 500 },
        );
      }

      await recordTemplateSubmission(supabase, {
        templateId: id,
        accountId,
        userId,
        versionNumber: template.version ?? 1,
        action: 'sync',
        metaTemplateId:
          (updated as MessageTemplate).meta_template_id ?? null,
        status: syncedStatus,
        rejectionReason:
          (updated as MessageTemplate).rejection_reason ?? null,
        responsePayload: metaTemplate,
      });

      return NextResponse.json({ template: updated });
    }

    if (action === 'submit' || action === 'resubmit') {
      const mergedPayload = {
        name:
          typeof body.name === 'string' && !template.meta_template_id
            ? body.name.trim()
            : template.name,
        category:
          ((typeof body.category === 'string'
            ? body.category
            : template.category) as MessageTemplate['category']),
        language: template.language || 'en_US',
        header_type:
          body.header_type !== undefined
            ? (body.header_type as MessageTemplate['header_type'])
            : template.header_type,
        header_content:
          body.header_content !== undefined
            ? (body.header_content as string | undefined)
            : template.header_content,
        header_media_url:
          body.header_media_url !== undefined
            ? (body.header_media_url as string | undefined)
            : template.header_media_url,
        header_handle: template.header_handle,
        header_location:
          body.header_location !== undefined
            ? (body.header_location as MessageTemplate['header_location'])
            : template.header_location,
        body_text:
          typeof body.body_text === 'string'
            ? body.body_text
            : template.body_text,
        footer_text:
          body.footer_text !== undefined
            ? (body.footer_text as string | undefined)
            : template.footer_text,
        buttons:
          body.buttons !== undefined
            ? (body.buttons as MessageTemplate['buttons'])
            : template.buttons,
        sample_values:
          body.sample_values !== undefined
            ? (body.sample_values as MessageTemplate['sample_values'])
            : template.sample_values,
      };

      if (mergedPayload.category === 'Authentication') {
        return NextResponse.json(
          {
            error:
              'Authentication OTP templates require Meta Business Manager creation and cannot be submitted via the standard builder.',
          },
          { status: 400 },
        );
      }

      try {
        validateTemplatePayload(mergedPayload);
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : 'Validation failed' },
          { status: 400 },
        );
      }

      const dryRun = process.env.WHATSAPP_TEMPLATES_DRY_RUN === '1';
      let metaId = template.meta_template_id ?? null;
      let nextStatus = 'PENDING';
      let metaResponse: unknown = null;
      const metaSubmitPayload = buildMetaTemplatePayload(mergedPayload);

      if (!dryRun) {
        const { data: config, error: cfgErr } = await supabase
          .from('whatsapp_config')
          .select('waba_id, access_token')
          .eq('account_id', accountId)
          .single();

        if (cfgErr || !config || !config.waba_id) {
          return NextResponse.json(
            {
              error:
                'WhatsApp Business Account is not connected. Configure WABA ID & Access Token in Settings -> WhatsApp first.',
            },
            { status: 400 },
          );
        }

        const accessToken = decrypt(config.access_token);

        try {
          await ensureMediaHeaderHandle(mergedPayload, accessToken);
        } catch (err) {
          return NextResponse.json(
            {
              error:
                err instanceof Error
                  ? err.message
                  : 'Media header preparation failed',
            },
            { status: 400 },
          );
        }

        const refreshedMetaPayload = buildMetaTemplatePayload(mergedPayload);

        if (metaId) {
          const currentStatus = template.status ?? 'DRAFT';
          if (!EDITABLE_META_STATUSES.has(currentStatus)) {
            return NextResponse.json(
              {
                error: `Templates with status ${currentStatus} cannot be edited on Meta directly. Wait for review or duplicate into a new template.`,
              },
              { status: 400 },
            );
          }

          try {
            const editResult = await editMessageTemplate({
              metaTemplateId: metaId,
              accessToken,
              components: refreshedMetaPayload.components,
              category:
                currentStatus !== 'APPROVED'
                  ? refreshedMetaPayload.category
                  : undefined,
            });
            metaResponse = editResult;
            nextStatus = 'PENDING';
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Meta edit failed';
            await supabase
              .from('message_templates')
              .update({
                submission_error: msg,
                last_submitted_at: new Date().toISOString(),
              })
              .eq('id', id)
              .eq('account_id', accountId);
            await recordTemplateSubmission(supabase, {
              templateId: id,
              accountId,
              userId,
              versionNumber: template.version ?? 1,
              action: 'resubmit',
              metaTemplateId: metaId,
              status: template.status ?? 'DRAFT',
              errorMessage: msg,
              requestPayload: refreshedMetaPayload,
            });
            return NextResponse.json({ error: msg }, { status: 502 });
          }
        } else {
          try {
            const submitResult = await submitMessageTemplate({
              wabaId: config.waba_id,
              accessToken,
              payload: refreshedMetaPayload,
            });
            metaId = submitResult.id;
            nextStatus = normalizeStatus(submitResult.status || 'PENDING');
            metaResponse = submitResult;
          } catch (err) {
            const msg =
              err instanceof Error ? err.message : 'Meta submission failed';
            await supabase
              .from('message_templates')
              .update({
                submission_error: msg,
                last_submitted_at: new Date().toISOString(),
              })
              .eq('id', id)
              .eq('account_id', accountId);
            await recordTemplateSubmission(supabase, {
              templateId: id,
              accountId,
              userId,
              versionNumber: template.version ?? 1,
              action: 'submit',
              status: template.status ?? 'DRAFT',
              errorMessage: msg,
              requestPayload: refreshedMetaPayload,
            });
            return NextResponse.json({ error: msg }, { status: 502 });
          }
        }
      }

      const nextVersion = (template.version ?? 1) + 1;
      const { data: updated, error: updErr } = await supabase
        .from('message_templates')
        .update({
          name: mergedPayload.name,
          category: mergedPayload.category,
          language: mergedPayload.language,
          header_type: mergedPayload.header_type ?? null,
          header_content: mergedPayload.header_content ?? null,
          header_media_url: mergedPayload.header_media_url ?? null,
          header_handle: mergedPayload.header_handle ?? null,
          header_location: mergedPayload.header_location ?? null,
          body_text: mergedPayload.body_text,
          footer_text: mergedPayload.footer_text ?? null,
          buttons: mergedPayload.buttons ?? null,
          sample_values: mergedPayload.sample_values ?? {},
          template_kind:
            typeof body.template_kind === 'string'
              ? body.template_kind
              : template.template_kind ?? 'standard',
          library_category:
            typeof body.library_category === 'string'
              ? body.library_category
              : template.library_category ?? null,
          description:
            typeof body.description === 'string'
              ? body.description
              : template.description ?? null,
          variables_meta: Array.isArray(body.variables_meta)
            ? body.variables_meta
            : template.variables_meta ?? [],
          components_json: metaSubmitPayload.components,
          status: nextStatus,
          meta_template_id: metaId,
          rejection_reason: null,
          submission_error: null,
          is_archived: false,
          archived_at: null,
          version: nextVersion,
          last_submitted_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('account_id', accountId)
        .select('*')
        .single();

      if (updErr || !updated) {
        return NextResponse.json(
          { error: updErr?.message || 'Failed to save submitted template' },
          { status: 500 },
        );
      }

      await recordTemplateVersion(supabase, {
        template: updated as MessageTemplate,
        accountId,
        userId,
        versionNumber: nextVersion,
        changeNote: action === 'resubmit' ? 'Resubmitted to Meta' : 'Submitted to Meta',
      });
      await recordTemplateSubmission(supabase, {
        templateId: id,
        accountId,
        userId,
        versionNumber: nextVersion,
        action: action === 'resubmit' ? 'resubmit' : 'submit',
        metaTemplateId: metaId,
        status: nextStatus,
        requestPayload: metaSubmitPayload,
        responsePayload: metaResponse,
      });

      return NextResponse.json({
        template: updated,
        dryRun,
      });
    }

    return NextResponse.json(
      { error: `Unsupported action "${action}"` },
      { status: 400 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
