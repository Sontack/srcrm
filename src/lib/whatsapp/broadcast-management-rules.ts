import type { Broadcast } from '@/types';

export interface BroadcastEditCapabilities {
  canEditCampaignContent: boolean;
  canEditSchedule: boolean;
  canEditName: boolean;
  canSaveModifiedCopy: boolean;
  canSendNow: boolean;
  canDelete: boolean;
  canArchive: boolean;
  isPartiallyProcessed: boolean;
  lockReason: string | null;
}

/**
 * Status-based edit/delete/launch guardrails shared between API routes and UI.
 * Pure & browser-safe (no Node built-ins or DB clients).
 */
export function getBroadcastEditCapabilities(
  broadcast: Pick<
    Broadcast,
    'status' | 'sent_count' | 'failed_count' | 'total_recipients' | 'is_archived'
  >,
): BroadcastEditCapabilities {
  const status = broadcast.status;
  const processedCount = (broadcast.sent_count ?? 0) + (broadcast.failed_count ?? 0);
  const isPartiallyProcessed =
    status === 'sending' ||
    (processedCount > 0 && processedCount < (broadcast.total_recipients ?? 0));

  if (status === 'draft' || status === 'scheduled') {
    return {
      canEditCampaignContent: true,
      canEditSchedule: true,
      canEditName: true,
      canSaveModifiedCopy: true,
      canSendNow: true,
      canDelete: true,
      canArchive: true,
      isPartiallyProcessed: false,
      lockReason: null,
    };
  }

  if (status === 'sending') {
    return {
      canEditCampaignContent: false,
      canEditSchedule: false,
      canEditName: true,
      canSaveModifiedCopy: true,
      canSendNow: false,
      canDelete: false,
      canArchive: false,
      isPartiallyProcessed: true,
      lockReason:
        'This broadcast is currently processing. Already queued recipients cannot be safely modified or deleted until delivery finishes.',
    };
  }

  return {
    canEditCampaignContent: false,
    canEditSchedule: false,
    canEditName: true,
    canSaveModifiedCopy: true,
    canSendNow: false,
    canDelete: true,
    canArchive: true,
    isPartiallyProcessed: status === 'sent' && (broadcast.failed_count ?? 0) > 0,
    lockReason:
      'Original WhatsApp messages have already been dispatched and cannot be recalled or rewritten. You can rename this campaign record or save your changes as a Modified Draft Copy.',
  };
}

export function validateScheduleTimestamp(
  input: string | null | undefined,
  now: Date = new Date(),
): { valid: true; iso: string | null } | { valid: false; error: string } {
  if (input === null || input === undefined || input.trim() === '') {
    return { valid: true, iso: null };
  }
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, error: 'Invalid schedule date and time.' };
  }
  if (parsed.getTime() < now.getTime() - 30_000) {
    return {
      valid: false,
      error: 'Scheduled send time must be in the future.',
    };
  }
  return { valid: true, iso: parsed.toISOString() };
}

export function buildDuplicateBroadcastName(originalName: string): string {
  const trimmed = (originalName || 'Untitled Broadcast').trim();
  if (/\(Copy(?:\s+\d+)?\)$/i.test(trimmed)) {
    const match = trimmed.match(/^(.*)\(Copy(?:\s+(\d+))?\)$/i);
    if (match) {
      const base = match[1].trimEnd();
      const nextNum = match[2] ? Number(match[2]) + 1 : 2;
      return `${base} (Copy ${nextNum})`;
    }
  }
  return `${trimmed} (Copy)`;
}

export function buildDuplicatedBroadcastPayload(
  source: Broadcast,
  actorUserId: string,
  accountId: string,
  overrides?: {
    name?: string;
    template_name?: string;
    template_language?: string;
    template_variables?: Record<string, unknown>;
    audience_filter?: Record<string, unknown>;
    header_media_url?: string | null;
  },
) {
  const audience =
    overrides?.audience_filter ?? source.audience_filter ?? { type: 'all' };
  const variables =
    overrides?.template_variables ?? source.template_variables ?? {};
  const headerMedia =
    overrides?.header_media_url !== undefined
      ? overrides.header_media_url
      : source.header_media_url ?? null;

  return {
    user_id: actorUserId,
    account_id: accountId,
    name: overrides?.name?.trim() || buildDuplicateBroadcastName(source.name),
    template_name: overrides?.template_name ?? source.template_name,
    template_language:
      overrides?.template_language ?? source.template_language ?? 'en_US',
    template_variables: variables,
    audience_filter: audience,
    header_media_url: headerMedia,
    status: 'draft' as const,
    scheduled_at: null,
    sent_at: null,
    is_archived: false,
    archived_at: null,
    total_recipients: 0,
    sent_count: 0,
    delivered_count: 0,
    read_count: 0,
    replied_count: 0,
    failed_count: 0,
  };
}
