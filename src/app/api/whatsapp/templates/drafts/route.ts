import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  TEMPLATE_LIMITS,
  validateTemplateName,
  validateButtons,
} from '@/lib/whatsapp/template-validators';
import { buildMetaTemplatePayload } from '@/lib/whatsapp/template-components';
import {
  recordTemplateVersion,
  recordTemplateSubmission,
} from '@/lib/whatsapp/template-history';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import type {
  MessageTemplate,
  TemplateButton,
  TemplateHeaderLocation,
  TemplateSampleValues,
  TemplateVariableMeta,
} from '@/types';

const VALID_CATEGORIES = new Set(['Marketing', 'Utility', 'Authentication']);
const VALID_HEADER_TYPES = new Set([
  'text',
  'image',
  'video',
  'document',
  'location',
]);

function normalizeDraftInput(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const rawCategory = typeof body.category === 'string' ? body.category : 'Utility';
  const category = (
    VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'Utility'
  ) as MessageTemplate['category'];
  const language =
    typeof body.language === 'string' && body.language.trim()
      ? body.language.trim()
      : 'en_US';
  const rawHeaderType =
    typeof body.header_type === 'string' && VALID_HEADER_TYPES.has(body.header_type)
      ? (body.header_type as MessageTemplate['header_type'])
      : undefined;

  const buttons = Array.isArray(body.buttons)
    ? (body.buttons as TemplateButton[])
    : [];
  if (buttons.length > 0) {
    // Enforce button count/ordering limits early when non-empty
    if (buttons.length > TEMPLATE_LIMITS.maxButtonsTotal) {
      throw new Error(
        `Maximum ${TEMPLATE_LIMITS.maxButtonsTotal} buttons allowed per template.`,
      );
    }
    const allNamed = buttons.every((b) => typeof b?.text === 'string' && b.text.trim());
    if (allNamed) validateButtons(buttons);
  }

  const sampleValues =
    body.sample_values && typeof body.sample_values === 'object'
      ? (body.sample_values as TemplateSampleValues)
      : {};
  const headerLocation =
    rawHeaderType === 'location' &&
    body.header_location &&
    typeof body.header_location === 'object'
      ? (body.header_location as TemplateHeaderLocation)
      : null;

  const variablesMeta = Array.isArray(body.variables_meta)
    ? (body.variables_meta as TemplateVariableMeta[])
    : [];

  const templateKind =
    typeof body.template_kind === 'string' && body.template_kind.trim()
      ? body.template_kind.trim()
      : 'standard';

  const bodyText = typeof body.body_text === 'string' ? body.body_text : '';

  return {
    name,
    category,
    language,
    header_type: rawHeaderType ?? null,
    header_content:
      rawHeaderType === 'text' && typeof body.header_content === 'string'
        ? body.header_content
        : null,
    header_media_url:
      rawHeaderType &&
      rawHeaderType !== 'text' &&
      rawHeaderType !== 'location' &&
      typeof body.header_media_url === 'string' &&
      body.header_media_url.trim()
        ? body.header_media_url.trim()
        : null,
    header_location: headerLocation,
    body_text: bodyText,
    footer_text:
      typeof body.footer_text === 'string' && body.footer_text.trim()
        ? body.footer_text.trim()
        : null,
    buttons: buttons.length > 0 ? buttons : null,
    sample_values: sampleValues,
    template_kind: templateKind,
    library_category:
      typeof body.library_category === 'string' && body.library_category.trim()
        ? body.library_category.trim()
        : null,
    description:
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim()
        : null,
    variables_meta: variablesMeta,
    change_note:
      typeof body.change_note === 'string' && body.change_note.trim()
        ? body.change_note.trim()
        : null,
    id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null,
  };
}

/**
 * Create or update a local WhatsApp template DRAFT with version snapshot
 * and audit log. Never hits Meta and never marks a template as APPROVED.
 */
export async function POST(request: Request) {
  try {
    const { supabase, userId, accountId } = await requireRole('admin');

    const limit = checkRateLimit(
      `whatsapp-admin:${userId}`,
      RATE_LIMITS.whatsappAdmin,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const raw = (await request.json()) as Record<string, unknown>;
    let parsed: ReturnType<typeof normalizeDraftInput>;
    try {
      parsed = normalizeDraftInput(raw);
      validateTemplateName(parsed.name);
      if (!parsed.body_text.trim()) {
        throw new Error('Body text is required to save a template draft.');
      }
      if (parsed.body_text.length > TEMPLATE_LIMITS.bodyMaxLength) {
        throw new Error(
          `Body text cannot exceed ${TEMPLATE_LIMITS.bodyMaxLength} characters.`,
        );
      }
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Invalid draft payload' },
        { status: 400 },
      );
    }

    let componentsJson: unknown = null;
    try {
      componentsJson = buildMetaTemplatePayload({
        name: parsed.name,
        category: parsed.category,
        language: parsed.language,
        header_type: parsed.header_type ?? undefined,
        header_content: parsed.header_content ?? undefined,
        header_media_url: parsed.header_media_url ?? undefined,
        header_location: parsed.header_location,
        body_text: parsed.body_text,
        footer_text: parsed.footer_text ?? undefined,
        buttons: parsed.buttons ?? undefined,
        sample_values: parsed.sample_values,
      }).components;
    } catch {
      componentsJson = null;
    }

    // Look up existing template by explicit id or unique (account_id, name, language)
    let existing: MessageTemplate | null = null;
    if (parsed.id) {
      const { data } = await supabase
        .from('message_templates')
        .select('*')
        .eq('id', parsed.id)
        .eq('account_id', accountId)
        .maybeSingle();
      existing = (data as MessageTemplate | null) ?? null;
    } else {
      const { data } = await supabase
        .from('message_templates')
        .select('*')
        .eq('account_id', accountId)
        .eq('name', parsed.name)
        .eq('language', parsed.language)
        .maybeSingle();
      existing = (data as MessageTemplate | null) ?? null;
    }

    if (existing) {
      // Do not overwrite an active Meta template in place as a DRAFT; require draft-only or rejected unsubmitted state
      if (existing.meta_template_id && existing.status !== 'DRAFT') {
        return NextResponse.json(
          {
            error:
              'A template with this name and language is already linked to Meta. Duplicate it or use Edit/Resubmit instead.',
          },
          { status: 409 },
        );
      }

      const nextVersion =
        typeof existing.version === 'number' && existing.version >= 1
          ? existing.version + 1
          : 2;

      const { data: updated, error: updErr } = await supabase
        .from('message_templates')
        .update({
          name: parsed.name,
          category: parsed.category,
          language: parsed.language,
          header_type: parsed.header_type,
          header_content: parsed.header_content,
          header_media_url: parsed.header_media_url,
          header_location: parsed.header_location,
          body_text: parsed.body_text,
          footer_text: parsed.footer_text,
          buttons: parsed.buttons,
          sample_values: parsed.sample_values,
          template_kind: parsed.template_kind,
          library_category:
            parsed.library_category !== null
              ? parsed.library_category
              : existing.library_category ?? null,
          description:
            parsed.description !== null
              ? parsed.description
              : existing.description ?? null,
          variables_meta: parsed.variables_meta,
          components_json: componentsJson,
          status: 'DRAFT',
          is_archived: false,
          archived_at: null,
          submission_error: null,
          version: nextVersion,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .eq('account_id', accountId)
        .select('*')
        .single();

      if (updErr || !updated) {
        return NextResponse.json(
          { error: updErr?.message || 'Failed to update draft' },
          { status: 500 },
        );
      }

      await recordTemplateVersion(supabase, {
        template: updated as MessageTemplate,
        accountId,
        userId,
        versionNumber: nextVersion,
        changeNote: parsed.change_note ?? 'Updated draft',
      });
      await recordTemplateSubmission(supabase, {
        templateId: updated.id,
        accountId,
        userId,
        versionNumber: nextVersion,
        action: 'save_draft',
        status: 'DRAFT',
      });

      return NextResponse.json({ template: updated });
    }

    const { data: created, error: insErr } = await supabase
      .from('message_templates')
      .insert({
        user_id: userId,
        account_id: accountId,
        name: parsed.name,
        category: parsed.category,
        language: parsed.language,
        header_type: parsed.header_type,
        header_content: parsed.header_content,
        header_media_url: parsed.header_media_url,
        header_location: parsed.header_location,
        body_text: parsed.body_text,
        footer_text: parsed.footer_text,
        buttons: parsed.buttons,
        sample_values: parsed.sample_values,
        template_kind: parsed.template_kind,
        library_category: parsed.library_category,
        description: parsed.description,
        variables_meta: parsed.variables_meta,
        components_json: componentsJson,
        status: 'DRAFT',
        source: 'custom',
        is_archived: false,
        version: 1,
      })
      .select('*')
      .single();

    if (insErr || !created) {
      return NextResponse.json(
        { error: insErr?.message || 'Failed to save draft' },
        { status: 500 },
      );
    }

    await recordTemplateVersion(supabase, {
      template: created as MessageTemplate,
      accountId,
      userId,
      versionNumber: 1,
      changeNote: parsed.change_note ?? 'Created initial draft',
    });
    await recordTemplateSubmission(supabase, {
      templateId: created.id,
      accountId,
      userId,
      versionNumber: 1,
      action: 'save_draft',
      status: 'DRAFT',
    });

    return NextResponse.json({ template: created }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
