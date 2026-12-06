import type { SupabaseClient } from '@supabase/supabase-js';
import type { MessageTemplate } from '@/types';
import { buildTemplateSnapshot } from './template-presets';
import {
  templateStatusFromWebhookEvent,
  clearsRejectionReason,
} from './template-status-normalize';

export type TemplateAuditAction =
  | 'save_draft'
  | 'submit'
  | 'resubmit'
  | 'webhook_update'
  | 'sync'
  | 'archive'
  | 'unarchive'
  | 'duplicate'
  | 'restore_version';

export async function recordTemplateVersion(
  supabase: SupabaseClient,
  params: {
    template: Partial<MessageTemplate> & { id: string };
    accountId: string;
    userId?: string | null;
    versionNumber: number;
    changeNote?: string | null;
  },
): Promise<void> {
  try {
    await supabase.from('whatsapp_template_versions').insert({
      template_id: params.template.id,
      account_id: params.accountId,
      user_id: params.userId ?? null,
      version_number: params.versionNumber,
      status: params.template.status ?? 'DRAFT',
      meta_template_id: params.template.meta_template_id ?? null,
      snapshot: buildTemplateSnapshot(params.template),
      change_note: params.changeNote ?? null,
    });
  } catch (err) {
    console.warn(
      '[template-history] version insert failed:',
      err instanceof Error ? err.message : err,
    );
  }
}

export async function recordTemplateSubmission(
  supabase: SupabaseClient,
  params: {
    templateId: string;
    accountId: string;
    userId?: string | null;
    versionNumber?: number;
    action: TemplateAuditAction;
    metaTemplateId?: string | null;
    status: string;
    rejectionReason?: string | null;
    errorMessage?: string | null;
    requestPayload?: unknown;
    responsePayload?: unknown;
  },
): Promise<void> {
  try {
    await supabase.from('whatsapp_template_submissions').insert({
      template_id: params.templateId,
      account_id: params.accountId,
      user_id: params.userId ?? null,
      version_number: params.versionNumber ?? 1,
      action: params.action,
      meta_template_id: params.metaTemplateId ?? null,
      status: params.status,
      rejection_reason: params.rejectionReason ?? null,
      error_message: params.errorMessage ?? null,
      request_payload: params.requestPayload ?? null,
      response_payload: params.responsePayload ?? null,
    });
  } catch (err) {
    console.warn(
      '[template-history] submission insert failed:',
      err instanceof Error ? err.message : err,
    );
  }
}

/**
 * Append a webhook lifecycle event row to `whatsapp_template_submissions`
 * without altering `handleTemplateWebhookChange`'s exact database contract.
 */
export async function recordTemplateWebhookEvent(
  change: { field: string; value: unknown },
  supabase: SupabaseClient,
): Promise<void> {
  try {
    if (change.field !== 'message_template_status_update') return;
    const val = change.value as {
      event?: string;
      message_template_id?: string | number;
      reason?: string;
    } | null;
    if (!val?.event || val.message_template_id === undefined) return;

    const status = templateStatusFromWebhookEvent(val.event);
    if (!status) return;

    const metaTemplateId = String(val.message_template_id);
    const { data: rows } = await supabase
      .from('message_templates')
      .select('id, account_id, version')
      .eq('meta_template_id', metaTemplateId);

    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row?.id || !row?.account_id) return;

    await recordTemplateSubmission(supabase, {
      templateId: row.id,
      accountId: row.account_id,
      versionNumber: typeof row.version === 'number' ? row.version : 1,
      action: 'webhook_update',
      metaTemplateId,
      status,
      rejectionReason:
        status === 'REJECTED'
          ? val.reason ?? 'Rejected by Meta'
          : clearsRejectionReason(status)
            ? null
            : undefined,
      responsePayload: val,
    });
  } catch {
    // Non-fatal: webhook status sync already updated message_templates.
  }
}
