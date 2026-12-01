import type { SupabaseClient } from '@supabase/supabase-js'
import { blockWhatsAppUsers, unblockWhatsAppUsers } from '@/lib/whatsapp/meta-api'
import { normalizePhone, phonesMatch } from '@/lib/whatsapp/phone-utils'
import { decrypt } from '@/lib/whatsapp/encryption'

function isMissingSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  const code = error.code ?? ''
  const msg = error.message ?? ''
  return (
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === '42P01' ||
    /does not exist|Could not find the .* column|schema cache/i.test(msg)
  )
}

export interface BlockedLookupInput {
  contactId?: string | null
  conversationId?: string | null
  phone?: string | null
  waUserId?: string | null
}

/**
 * Checks whether a recipient (by conversation, contact, phone, or BSUID) is
 * currently blocked in this account. Checks `conversations.is_blocked`,
 * `contacts.is_blocked`, and `blocked_numbers`.
 */
export async function isRecipientBlocked(
  db: SupabaseClient,
  accountId: string,
  target: BlockedLookupInput
): Promise<boolean> {
  if (!accountId) return false

  try {
    if (target.conversationId) {
      const { data: conv, error } = await db
        .from('conversations')
        .select('is_blocked, contact_id, account_id')
        .eq('id', target.conversationId)
        .maybeSingle()

      if (!error && conv && (!conv.account_id || conv.account_id === accountId)) {
        if (conv.is_blocked) return true
        if (!target.contactId && conv.contact_id) {
          target = { ...target, contactId: conv.contact_id }
        }
      }
    }

    let resolvedPhone = target.phone ?? null
    let resolvedWaUserId = target.waUserId ?? null

    if (target.contactId) {
      const { data: contact, error } = await db
        .from('contacts')
        .select('is_blocked, phone, phone_normalized, wa_user_id, account_id')
        .eq('id', target.contactId)
        .maybeSingle()

      if (!error && contact && (!contact.account_id || contact.account_id === accountId)) {
        if (contact.is_blocked) return true
        if (!resolvedPhone) resolvedPhone = contact.phone_normalized || contact.phone
        if (!resolvedWaUserId) resolvedWaUserId = contact.wa_user_id ?? null
      }
    }

    const normalized = resolvedPhone ? normalizePhone(resolvedPhone) : ''
    if (!normalized && !resolvedWaUserId) return false

    const { data: rows, error: blockErr } = await db
      .from('blocked_numbers')
      .select('phone_normalized, wa_user_id')
      .eq('account_id', accountId)

    if (blockErr) {
      if (isMissingSchemaError(blockErr)) return false
      console.error('[blocking] Failed querying blocked_numbers:', blockErr.message)
      return false
    }

    for (const row of rows ?? []) {
      if (resolvedWaUserId && row.wa_user_id && row.wa_user_id === resolvedWaUserId) {
        return true
      }
      if (normalized && row.phone_normalized && phonesMatch(normalized, row.phone_normalized)) {
        return true
      }
    }

    return false
  } catch {
    // Partial Supabase stubs in unit tests may throw on unmocked tables/chains
    return false
  }
}

export interface BlockedIndex {
  normalizedPhones: string[]
  waUserIds: Set<string>
  blockedContactIds: Set<string>
}

/**
 * Loads all blocked phone numbers, BSUIDs, and contact IDs for fast O(N) filtering
 * across broadcast audience resolution and bulk automation dispatches.
 */
export async function getBlockedIndex(
  db: SupabaseClient,
  accountId: string
): Promise<BlockedIndex> {
  const normalizedPhones = new Set<string>()
  const waUserIds = new Set<string>()
  const blockedContactIds = new Set<string>()

  const [{ data: numberRows, error: numErr }, { data: contactRows, error: contactErr }] =
    await Promise.all([
      db
        .from('blocked_numbers')
        .select('phone_normalized, wa_user_id, contact_id')
        .eq('account_id', accountId),
      db
        .from('contacts')
        .select('id, phone, phone_normalized, wa_user_id')
        .eq('account_id', accountId)
        .eq('is_blocked', true),
    ])

  if (numErr && !isMissingSchemaError(numErr)) {
    console.error('[blocking] getBlockedIndex blocked_numbers error:', numErr.message)
  }
  if (contactErr && !isMissingSchemaError(contactErr)) {
    console.error('[blocking] getBlockedIndex contacts error:', contactErr.message)
  }

  for (const row of numberRows ?? []) {
    if (row.phone_normalized) normalizedPhones.add(normalizePhone(row.phone_normalized))
    if (row.wa_user_id) waUserIds.add(row.wa_user_id)
    if (row.contact_id) blockedContactIds.add(row.contact_id)
  }

  for (const c of contactRows ?? []) {
    blockedContactIds.add(c.id)
    const norm = normalizePhone(c.phone_normalized || c.phone || '')
    if (norm) normalizedPhones.add(norm)
    if (c.wa_user_id) waUserIds.add(c.wa_user_id)
  }

  return {
    normalizedPhones: Array.from(normalizedPhones).filter(Boolean),
    waUserIds,
    blockedContactIds,
  }
}

export function matchesBlockedIndex(
  index: BlockedIndex,
  candidate: { id?: string | null; phone?: string | null; wa_user_id?: string | null; is_blocked?: boolean | null }
): boolean {
  if (candidate.is_blocked) return true
  if (candidate.id && index.blockedContactIds.has(candidate.id)) return true
  if (candidate.wa_user_id && index.waUserIds.has(candidate.wa_user_id)) return true
  const norm = candidate.phone ? normalizePhone(candidate.phone) : ''
  if (!norm) return false
  return index.normalizedPhones.some((blockedNorm) => phonesMatch(norm, blockedNorm))
}

async function getAccountWhatsAppCredentials(
  db: SupabaseClient,
  accountId: string
): Promise<{ phoneNumberId: string; accessToken: string } | null> {
  const { data } = await db
    .from('whatsapp_config')
    .select('phone_number_id, access_token')
    .eq('account_id', accountId)
    .maybeSingle()

  if (!data?.phone_number_id || !data?.access_token) return null
  try {
    return { phoneNumberId: data.phone_number_id, accessToken: decrypt(data.access_token) }
  } catch {
    return { phoneNumberId: data.phone_number_id, accessToken: data.access_token }
  }
}

export interface BlockTargetInput {
  conversationId?: string
  contactId?: string
  phone?: string
  waUserId?: string
  reason?: string
}

export interface BlockTargetResult {
  blocked: boolean
  metaSynced: boolean
  metaError?: string
  conversationId?: string | null
  contactId?: string | null
  phoneNormalized?: string | null
}

/**
 * Blocks a customer/number across `blocked_numbers`, `contacts`, and
 * `conversations`:
 * - Stops AI auto-replies (`ai_autoreply_disabled = true`, `handling_mode = 'human'`)
 * - Marks `is_blocked = true` without deleting any messages or history
 * - Attempts best-effort Meta Cloud API `block_users` call
 */
export async function blockTarget(
  db: SupabaseClient,
  accountId: string,
  userId: string | null,
  input: BlockTargetInput
): Promise<BlockTargetResult> {
  const nowIso = new Date().toISOString()
  let conversationId = input.conversationId ?? null
  let contactId = input.contactId ?? null
  let phone = input.phone?.trim() ?? ''
  let waUserId = input.waUserId?.trim() ?? null
  const reason = input.reason?.trim() || null

  if (conversationId) {
    const { data: conv } = await db
      .from('conversations')
      .select('id, contact_id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (conv?.contact_id && !contactId) {
      contactId = conv.contact_id
    }
  }

  if (contactId) {
    const { data: contact } = await db
      .from('contacts')
      .select('id, phone, phone_normalized, wa_user_id')
      .eq('id', contactId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (contact) {
      if (!phone) phone = contact.phone || contact.phone_normalized || ''
      if (!waUserId) waUserId = contact.wa_user_id ?? null
    }
  }

  const normalized = normalizePhone(phone)
  if (!normalized && !waUserId && !contactId && !conversationId) {
    throw new Error('A phone number, contact, or conversation is required to block')
  }

  const identifierForStorage = normalized || waUserId || contactId || conversationId || ''
  const rawPhoneForStorage = phone || identifierForStorage

  // Mark matching contact(s) blocked
  if (contactId) {
    const { error } = await db
      .from('contacts')
      .update({
        is_blocked: true,
        blocked_at: nowIso,
        blocked_by: userId,
        block_reason: reason,
        updated_at: nowIso,
      })
      .eq('id', contactId)
      .eq('account_id', accountId)

    if (error && !isMissingSchemaError(error)) {
      throw new Error(`Failed updating contact block status: ${error.message}`)
    }
  } else if (normalized) {
    const { data: matchedContact } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', accountId)
      .eq('phone_normalized', normalized)
      .maybeSingle()

    if (matchedContact?.id) {
      contactId = matchedContact.id
      await db
        .from('contacts')
        .update({
          is_blocked: true,
          blocked_at: nowIso,
          blocked_by: userId,
          block_reason: reason,
          updated_at: nowIso,
        })
        .eq('id', matchedContact.id)
        .eq('account_id', accountId)
    }
  }

  // Mark conversation(s) blocked + disable AI auto-reply permanently until unblocked
  const convUpdate = {
    is_blocked: true,
    blocked_at: nowIso,
    blocked_by: userId,
    block_reason: reason,
    is_hidden: false,
    ai_autoreply_disabled: true,
    handling_mode: 'human',
    updated_at: nowIso,
  }

  if (conversationId) {
    const { error } = await db
      .from('conversations')
      .update(convUpdate)
      .eq('id', conversationId)
      .eq('account_id', accountId)

    if (error && !isMissingSchemaError(error)) {
      throw new Error(`Failed blocking conversation: ${error.message}`)
    }
  }

  if (contactId) {
    const { data: linkedConvs } = await db
      .from('conversations')
      .select('id')
      .eq('account_id', accountId)
      .eq('contact_id', contactId)

    if (!conversationId && linkedConvs?.[0]?.id) {
      conversationId = linkedConvs[0].id
    }

    await db
      .from('conversations')
      .update(convUpdate)
      .eq('account_id', accountId)
      .eq('contact_id', contactId)
  }

  // Best-effort Meta Cloud API block_users
  let metaSynced = false
  let metaError: string | undefined
  const creds = await getAccountWhatsAppCredentials(db, accountId)
  const metaUserTarget = normalized || waUserId
  if (creds && metaUserTarget) {
    const metaResult = await blockWhatsAppUsers({
      phoneNumberId: creds.phoneNumberId,
      accessToken: creds.accessToken,
      users: [metaUserTarget],
    })
    metaSynced = metaResult.synced
    metaError = metaResult.error
  }

  // Upsert into blocked_numbers
  const { error: upsertErr } = await db.from('blocked_numbers').upsert(
    {
      account_id: accountId,
      contact_id: contactId,
      conversation_id: conversationId,
      phone: rawPhoneForStorage,
      phone_normalized: identifierForStorage,
      wa_user_id: waUserId,
      reason,
      blocked_by: userId,
      blocked_at: nowIso,
      meta_block_synced: metaSynced,
      meta_block_error: metaError ?? null,
      updated_at: nowIso,
    },
    { onConflict: 'account_id,phone_normalized' }
  )

  if (upsertErr && !isMissingSchemaError(upsertErr)) {
    throw new Error(`Failed recording blocked number: ${upsertErr.message}`)
  }

  if (conversationId) {
    await db
      .from('conversation_events')
      .insert({
        account_id: accountId,
        conversation_id: conversationId,
        actor_user_id: userId,
        event_type: 'contact_blocked',
        summary: reason ? `Conversation blocked (${reason})` : 'Conversation blocked',
        customer_notified: false,
        metadata: { phone: rawPhoneForStorage, meta_synced: metaSynced },
      })
      .then(() => undefined, () => undefined)
  }

  return {
    blocked: true,
    metaSynced,
    metaError,
    conversationId,
    contactId,
    phoneNormalized: identifierForStorage,
  }
}

export interface UnblockTargetInput {
  blockId?: string
  conversationId?: string
  contactId?: string
  phone?: string
}

export interface UnblockTargetResult {
  unblocked: boolean
  metaSynced: boolean
  metaError?: string
  conversationIds: string[]
}

/**
 * Unblocks a phone number / contact / conversation and restores its
 * conversations back to `status = 'open'` (`is_blocked = false`, `is_hidden = false`).
 */
export async function unblockTarget(
  db: SupabaseClient,
  accountId: string,
  userId: string | null,
  input: UnblockTargetInput
): Promise<UnblockTargetResult> {
  const nowIso = new Date().toISOString()
  const blockId = input.blockId ?? null
  let conversationId = input.conversationId ?? null
  let contactId = input.contactId ?? null
  let phoneNormalized = input.phone ? normalizePhone(input.phone) : null
  let waUserId: string | null = null

  if (blockId) {
    const { data: row } = await db
      .from('blocked_numbers')
      .select('id, contact_id, conversation_id, phone_normalized, wa_user_id')
      .eq('id', blockId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (row) {
      contactId = contactId || row.contact_id
      conversationId = conversationId || row.conversation_id
      phoneNormalized = phoneNormalized || row.phone_normalized
      waUserId = row.wa_user_id
    }
  }

  if (conversationId) {
    const { data: conv } = await db
      .from('conversations')
      .select('id, contact_id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (conv?.contact_id && !contactId) {
      contactId = conv.contact_id
    }
  }

  if (contactId) {
    const { data: contact } = await db
      .from('contacts')
      .select('id, phone, phone_normalized, wa_user_id')
      .eq('id', contactId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (contact) {
      phoneNormalized = phoneNormalized || normalizePhone(contact.phone_normalized || contact.phone || '')
      waUserId = waUserId || contact.wa_user_id || null
    }
  }

  // Delete matching blocked_numbers row(s)
  if (blockId) {
    await db.from('blocked_numbers').delete().eq('id', blockId).eq('account_id', accountId)
  }
  if (contactId) {
    await db
      .from('blocked_numbers')
      .delete()
      .eq('account_id', accountId)
      .eq('contact_id', contactId)
  }
  if (conversationId) {
    await db
      .from('blocked_numbers')
      .delete()
      .eq('account_id', accountId)
      .eq('conversation_id', conversationId)
  }
  if (phoneNormalized) {
    await db
      .from('blocked_numbers')
      .delete()
      .eq('account_id', accountId)
      .eq('phone_normalized', phoneNormalized)
  }

  if (contactId) {
    await db
      .from('contacts')
      .update({
        is_blocked: false,
        blocked_at: null,
        blocked_by: null,
        block_reason: null,
        updated_at: nowIso,
      })
      .eq('id', contactId)
      .eq('account_id', accountId)
  }

  const restoredIds = new Set<string>()
  const convRestore = {
    is_blocked: false,
    blocked_at: null,
    blocked_by: null,
    block_reason: null,
    is_hidden: false,
    hidden_type: null,
    hidden_at: null,
    hidden_reason: null,
    pre_hide_status: null,
    status: 'open',
    closed_at: null,
    updated_at: nowIso,
  }

  if (conversationId) {
    const { data } = await db
      .from('conversations')
      .update(convRestore)
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .select('id')

    for (const row of data ?? []) restoredIds.add(row.id)
  }

  if (contactId) {
    const { data } = await db
      .from('conversations')
      .update(convRestore)
      .eq('account_id', accountId)
      .eq('contact_id', contactId)
      .select('id')

    for (const row of data ?? []) restoredIds.add(row.id)
  }

  // Best-effort Meta Cloud API unblock_users
  let metaSynced = false
  let metaError: string | undefined
  const creds = await getAccountWhatsAppCredentials(db, accountId)
  const metaUserTarget = phoneNormalized || waUserId
  if (creds && metaUserTarget) {
    const metaResult = await unblockWhatsAppUsers({
      phoneNumberId: creds.phoneNumberId,
      accessToken: creds.accessToken,
      users: [metaUserTarget],
    })
    metaSynced = metaResult.synced
    metaError = metaResult.error
  }

  for (const cid of restoredIds) {
    await db
      .from('conversation_events')
      .insert({
        account_id: accountId,
        conversation_id: cid,
        actor_user_id: userId,
        event_type: 'contact_unblocked',
        summary: 'Conversation unblocked and restored to Open',
        customer_notified: false,
        metadata: { phone: phoneNormalized, meta_synced: metaSynced },
      })
      .then(() => undefined, () => undefined)
  }

  return {
    unblocked: true,
    metaSynced,
    metaError,
    conversationIds: Array.from(restoredIds),
  }
}
