import type { SupabaseClient } from '@supabase/supabase-js';

import {
  resolveAudienceContacts,
  type AudienceConfig,
  type CsvAudienceRow,
} from '@/lib/broadcast-audience';
import { normalizeKey } from '@/lib/contacts/dedupe';
import { chunk, fetchAllInChunks } from '@/lib/supabase/paged-query';
import {
  BroadcastError,
  deliverBroadcast,
  finalizeBroadcastStatus,
  type BroadcastPlan,
} from '@/lib/whatsapp/broadcast-core';
import {
  claimBroadcastDelivery,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume';
import {
  resolveVariables,
  type VariableMapping,
} from '@/lib/whatsapp/broadcast-variables';
import {
  buildDuplicateBroadcastName,
  buildDuplicatedBroadcastPayload,
  getBroadcastEditCapabilities,
  validateScheduleTimestamp,
  type BroadcastEditCapabilities,
} from '@/lib/whatsapp/broadcast-management-rules';
import { decrypt } from '@/lib/whatsapp/encryption';
import { isValidE164, sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils';
import { resolveTemplateRow } from '@/lib/whatsapp/template-body';
import type { Broadcast, Contact } from '@/types';

export {
  buildDuplicateBroadcastName,
  buildDuplicatedBroadcastPayload,
  getBroadcastEditCapabilities,
  validateScheduleTimestamp,
  type BroadcastEditCapabilities,
};

async function upsertAudiencePhoneRows(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  rows: CsvAudienceRow[],
): Promise<Contact[]> {
  if (rows.length === 0) return [];

  const uniqueByKey = new Map<string, CsvAudienceRow>();
  for (const row of rows) {
    const key = normalizeKey(row.phone);
    if (key && !uniqueByKey.has(key)) {
      uniqueByKey.set(key, row);
    }
  }
  const keys = [...uniqueByKey.keys()];
  if (keys.length === 0) return [];

  const existing = await fetchAllInChunks<Contact, string>(keys, (slice, from, to) =>
    db
      .from('contacts')
      .select('*')
      .eq('account_id', accountId)
      .in('phone_normalized', slice)
      .order('id')
      .range(from, to),
  );

  const byKey = new Map<string, Contact>();
  for (const c of existing) {
    const key = normalizeKey(c.phone ?? '');
    if (key) byKey.set(key, c);
  }

  const missing = keys
    .filter((k) => !byKey.has(k))
    .map((k) => uniqueByKey.get(k)!)
    .map((row) => ({
      user_id: userId,
      account_id: accountId,
      phone: row.phone,
      name: row.name ?? null,
    }));

  for (const batch of chunk(missing, 200)) {
    const { data: inserted, error: insertErr } = await db
      .from('contacts')
      .insert(batch)
      .select();
    if (insertErr) {
      throw new BroadcastError(
        'contact_upsert_failed',
        `Failed to create recipient contacts: ${insertErr.message}`,
        500,
      );
    }
    for (const c of (inserted ?? []) as Contact[]) {
      const key = normalizeKey(c.phone ?? '');
      if (key) byKey.set(key, c);
    }
  }

  return keys.map((k) => byKey.get(k)).filter((c): c is Contact => Boolean(c));
}

async function fetchCustomValuesMap(
  db: SupabaseClient,
  contactIds: string[],
): Promise<Map<string, Map<string, string>>> {
  const index = new Map<string, Map<string, string>>();
  if (contactIds.length === 0) return index;

  const rows = await fetchAllInChunks<
    { contact_id: string; custom_field_id: string; value: string | null },
    string
  >(contactIds, (slice, from, to) =>
    db
      .from('contact_custom_values')
      .select('contact_id, custom_field_id, value')
      .in('contact_id', slice)
      .order('id')
      .range(from, to),
  );

  for (const row of rows) {
    const bucket = index.get(row.contact_id) ?? new Map<string, string>();
    bucket.set(row.custom_field_id, row.value ?? '');
    index.set(row.contact_id, bucket);
  }
  return index;
}

export interface LaunchExistingBroadcastResult {
  plan: BroadcastPlan;
  totalRecipients: number;
  skippedInvalidPhones: number;
}

/**
 * Prepare recipient rows and return a {@link BroadcastPlan} for an existing
 * `draft` or `scheduled` broadcast.
 *
 * Caller MUST hold the delivery lock (`claimBroadcastDelivery`) before invoking
 * this helper, and run `deliverBroadcast` + `releaseBroadcastDelivery` in
 * `after()`.
 */
export async function prepareExistingBroadcastLaunch(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  broadcastId: string,
): Promise<LaunchExistingBroadcastResult> {
  const { data: broadcastRow, error: bcError } = await db
    .from('broadcasts')
    .select('*')
    .eq('id', broadcastId)
    .eq('account_id', accountId)
    .maybeSingle();

  if (bcError || !broadcastRow) {
    throw new BroadcastError('not_found', 'Broadcast not found', 404);
  }

  const broadcast = broadcastRow as Broadcast;
  if (broadcast.status !== 'draft' && broadcast.status !== 'scheduled') {
    throw new BroadcastError(
      'invalid_status',
      `Only draft or scheduled broadcasts can be launched (current status: ${broadcast.status}).`,
      409,
    );
  }

  if (broadcast.is_archived) {
    throw new BroadcastError(
      'archived',
      'Archived broadcasts must be restored before sending.',
      409,
    );
  }

  const { data: config, error: configError } = await db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .single();
  if (configError || !config) {
    throw new BroadcastError(
      'whatsapp_not_configured',
      'WhatsApp not configured. Please connect your WhatsApp Business API first.',
      400,
    );
  }

  const resolvedTemplate = await resolveTemplateRow(
    db,
    accountId,
    broadcast.template_name,
    broadcast.template_language ?? 'en_US',
  );
  if (resolvedTemplate.malformed) {
    throw new BroadcastError(
      'template_malformed',
      'Template row is malformed locally — sync templates from Meta before sending.',
      500,
    );
  }
  if (resolvedTemplate.row && resolvedTemplate.row.status !== 'APPROVED') {
    throw new BroadcastError(
      'template_not_approved',
      `Template "${broadcast.template_name}" is ${resolvedTemplate.row.status} and cannot be sent until Meta approves it.`,
      400,
    );
  }

  const audienceConfig = ((broadcast.audience_filter as unknown) ?? {
    type: 'all',
  }) as AudienceConfig;

  const contacts = await resolveAudienceContacts(
    db,
    audienceConfig,
    (rows) => upsertAudiencePhoneRows(db, accountId, userId, rows),
    (rows) => upsertAudiencePhoneRows(db, accountId, userId, rows),
  );

  // Dedupe by normalized phone / contact id and filter out invalid phones.
  const seenContactIds = new Set<string>();
  const seenPhones = new Set<string>();
  const sendableContacts: { contact: Contact; phone: string }[] = [];
  let skippedInvalidPhones = 0;

  for (const contact of contacts) {
    if (seenContactIds.has(contact.id)) continue;
    seenContactIds.add(contact.id);

    const sanitized = sanitizePhoneForMeta(contact.phone ?? '');
    if (!isValidE164(sanitized)) {
      skippedInvalidPhones++;
      continue;
    }
    if (seenPhones.has(sanitized)) continue;
    seenPhones.add(sanitized);
    sendableContacts.push({ contact, phone: sanitized });
  }

  if (sendableContacts.length === 0) {
    throw new BroadcastError(
      'no_recipients',
      'No eligible contacts with valid phone numbers matched the selected audience.',
      400,
    );
  }

  const variables = (broadcast.template_variables ?? {}) as Record<
    string,
    VariableMapping
  >;
  const customValueIndex = await fetchCustomValuesMap(
    db,
    sendableContacts.map((s) => s.contact.id),
  );

  // Clear any stale draft-era recipient rows before seeding fresh ones.
  await db.from('broadcast_recipients').delete().eq('broadcast_id', broadcastId);

  const nowIso = new Date().toISOString();
  const recipientInsertRows = sendableContacts.map(({ contact }) => ({
    broadcast_id: broadcastId,
    contact_id: contact.id,
    status: 'pending' as const,
    template_params: resolveVariables(
      variables,
      contact,
      customValueIndex.get(contact.id),
    ),
  }));

  const insertedRecipients: {
    id: string;
    contact_id: string;
    template_params: unknown;
  }[] = [];

  for (const batch of chunk(recipientInsertRows, 200)) {
    const { data: rows, error: recError } = await db
      .from('broadcast_recipients')
      .insert(batch)
      .select('id, contact_id, template_params');
    if (recError || !rows) {
      throw new BroadcastError(
        'recipient_insert_failed',
        recError?.message ?? 'Failed to queue broadcast recipients',
        500,
      );
    }
    insertedRecipients.push(...rows);
  }

  const phoneByContactId = new Map(
    sendableContacts.map(({ contact, phone }) => [contact.id, phone]),
  );

  const { error: updateErr } = await db
    .from('broadcasts')
    .update({
      status: 'sending',
      sent_at: nowIso,
      total_recipients: insertedRecipients.length,
      updated_at: nowIso,
    })
    .eq('id', broadcastId)
    .eq('account_id', accountId);

  if (updateErr) {
    throw new BroadcastError('update_failed', updateErr.message, 500);
  }

  const headerMedia = broadcast.header_media_url?.trim() || undefined;
  const plan: BroadcastPlan = {
    broadcastId,
    templateName: broadcast.template_name,
    templateLanguage: resolvedTemplate.language,
    phoneNumberId: config.phone_number_id,
    accessToken: decrypt(config.access_token),
    templateRow: resolvedTemplate.row,
    headerMediaUrl: headerMedia,
    planned: insertedRecipients.map((r) => ({
      recipientRowId: r.id,
      phone: phoneByContactId.get(r.contact_id) ?? '',
      params: Array.isArray(r.template_params)
        ? r.template_params.filter((p): p is string => typeof p === 'string')
        : [],
    })),
    rejected: skippedInvalidPhones,
  };

  return {
    plan,
    totalRecipients: insertedRecipients.length,
    skippedInvalidPhones,
  };
}

export async function findAndPlanDueScheduledBroadcasts(
  adminDb: SupabaseClient,
  now: Date = new Date(),
  limit: number = 5,
): Promise<{
  claimedPlans: BroadcastPlan[];
  skippedErrors: { broadcastId: string; error: string }[];
}> {
  const { data: dueRows, error } = await adminDb
    .from('broadcasts')
    .select('id, account_id, user_id')
    .eq('status', 'scheduled')
    .eq('is_archived', false)
    .lte('scheduled_at', now.toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(limit);

  if (error || !dueRows || dueRows.length === 0) {
    return { claimedPlans: [], skippedErrors: [] };
  }

  const claimedPlans: BroadcastPlan[] = [];
  const skippedErrors: { broadcastId: string; error: string }[] = [];

  for (const row of dueRows as {
    id: string;
    account_id: string | null;
    user_id: string;
  }[]) {
    if (!row.account_id) continue;
    const claimed = await claimBroadcastDelivery(
      adminDb,
      row.account_id,
      row.id,
      now,
    );
    if (!claimed) continue;

    try {
      const prepared = await prepareExistingBroadcastLaunch(
        adminDb,
        row.account_id,
        row.user_id,
        row.id,
      );
      claimedPlans.push(prepared.plan);
    } catch (err) {
      await releaseBroadcastDelivery(adminDb, row.id).catch(() => {});
      skippedErrors.push({
        broadcastId: row.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { claimedPlans, skippedErrors };
}

export async function runPlannedScheduledBroadcasts(
  adminDb: SupabaseClient,
  plans: BroadcastPlan[],
): Promise<void> {
  for (const plan of plans) {
    try {
      await deliverBroadcast(adminDb, plan);
    } catch (err) {
      console.error(
        `[scheduled-broadcast] ${plan.broadcastId} failed:`,
        err instanceof Error ? err.message : err,
      );
      await finalizeBroadcastStatus(adminDb, plan.broadcastId).catch(() => {});
    } finally {
      await releaseBroadcastDelivery(adminDb, plan.broadcastId).catch(
        () => {},
      );
    }
  }
}
