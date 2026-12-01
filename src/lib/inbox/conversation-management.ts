import type { SupabaseClient } from '@supabase/supabase-js'
import type { ConversationStatus } from '@/types'

export const DEFAULT_INACTIVE_HIDE_DAYS = 7
const AUTO_HIDE_DEBOUNCE_MS = 10 * 60 * 1000 // 10 minutes
const lastAccountSweepAt = new Map<string, number>()

function isMissingSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  const code = error.code ?? ''
  const msg = error.message ?? ''
  return (
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42703' ||
    code === '42P01' ||
    code === '42883' ||
    /does not exist|Could not find|schema cache/i.test(msg)
  )
}

/**
 * Manually hide one or more conversations while preserving each conversation's
 * current `status` in `pre_hide_status` so unhiding restores the exact state.
 * Never deletes messages, contacts, or attachments.
 */
export async function hideConversations(
  db: SupabaseClient,
  accountId: string,
  userId: string | null,
  conversationIds: string[],
  reason = 'manual_hide'
): Promise<{ updatedIds: string[] }> {
  const uniqueIds = Array.from(new Set(conversationIds.filter(Boolean)))
  if (uniqueIds.length === 0) return { updatedIds: [] }

  const { data: rows, error: fetchErr } = await db
    .from('conversations')
    .select('id, status, pre_hide_status, is_blocked')
    .eq('account_id', accountId)
    .in('id', uniqueIds)

  if (fetchErr) {
    throw new Error(`Failed loading conversations to hide: ${fetchErr.message}`)
  }

  const nowIso = new Date().toISOString()
  const updatedIds: string[] = []

  for (const row of rows ?? []) {
    if (row.is_blocked) continue
    const preHideStatus: ConversationStatus =
      row.pre_hide_status === 'open' || row.pre_hide_status === 'pending' || row.pre_hide_status === 'closed'
        ? row.pre_hide_status
        : row.status === 'open' || row.status === 'pending' || row.status === 'closed'
          ? row.status
          : 'open'

    const { error: updErr } = await db
      .from('conversations')
      .update({
        is_hidden: true,
        hidden_type: 'manual',
        hidden_at: nowIso,
        hidden_reason: reason,
        pre_hide_status: preHideStatus,
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .eq('account_id', accountId)

    if (updErr) {
      throw new Error(`Failed hiding conversation ${row.id}: ${updErr.message}`)
    }

    updatedIds.push(row.id)
    await db
      .from('conversation_events')
      .insert({
        account_id: accountId,
        conversation_id: row.id,
        actor_user_id: userId,
        event_type: 'conversation_hidden',
        summary: 'Conversation manually hidden',
        customer_notified: false,
        metadata: { hidden_type: 'manual', pre_hide_status: preHideStatus },
      })
      .then(() => undefined, () => undefined)
  }

  return { updatedIds }
}

/**
 * Restore hidden conversations back to their pre-hide status (`open`,
 * `pending`, or `closed`, defaulting to `open`). Blocked conversations remain
 * blocked unless explicitly unblocked.
 */
export async function unhideConversations(
  db: SupabaseClient,
  accountId: string,
  userId: string | null,
  conversationIds: string[],
  overrideStatus?: ConversationStatus
): Promise<{ updatedIds: string[] }> {
  const uniqueIds = Array.from(new Set(conversationIds.filter(Boolean)))
  if (uniqueIds.length === 0) return { updatedIds: [] }

  const { data: rows, error: fetchErr } = await db
    .from('conversations')
    .select('id, status, pre_hide_status, is_blocked')
    .eq('account_id', accountId)
    .in('id', uniqueIds)

  if (fetchErr) {
    throw new Error(`Failed loading conversations to unhide: ${fetchErr.message}`)
  }

  const nowIso = new Date().toISOString()
  const updatedIds: string[] = []

  for (const row of rows ?? []) {
    if (row.is_blocked) continue
    const restoredStatus: ConversationStatus =
      overrideStatus ??
      (row.pre_hide_status === 'open' || row.pre_hide_status === 'pending' || row.pre_hide_status === 'closed'
        ? row.pre_hide_status
        : row.status === 'open' || row.status === 'pending' || row.status === 'closed'
          ? row.status
          : 'open')

    const { error: updErr } = await db
      .from('conversations')
      .update({
        is_hidden: false,
        hidden_type: null,
        hidden_at: null,
        hidden_reason: null,
        pre_hide_status: null,
        status: restoredStatus,
        closed_at: restoredStatus === 'closed' ? nowIso : null,
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .eq('account_id', accountId)

    if (updErr) {
      throw new Error(`Failed unhiding conversation ${row.id}: ${updErr.message}`)
    }

    updatedIds.push(row.id)
    await db
      .from('conversation_events')
      .insert({
        account_id: accountId,
        conversation_id: row.id,
        actor_user_id: userId,
        event_type: 'conversation_unhidden',
        summary: `Conversation unhidden and restored to ${restoredStatus}`,
        customer_notified: false,
        metadata: { restored_status: restoredStatus },
      })
      .then(() => undefined, () => undefined)
  }

  return { updatedIds }
}

/**
 * Bulk/single status transition between `open`, `pending`, and `closed`.
 * Excludes blocked conversations from reverting to open/pending unless unblocked.
 */
export async function updateConversationStatuses(
  db: SupabaseClient,
  accountId: string,
  conversationIds: string[],
  status: ConversationStatus
): Promise<{ updatedIds: string[] }> {
  const uniqueIds = Array.from(new Set(conversationIds.filter(Boolean)))
  if (uniqueIds.length === 0) return { updatedIds: [] }

  const nowIso = new Date().toISOString()
  const { data, error } = await db
    .from('conversations')
    .update({
      status,
      is_hidden: false,
      hidden_type: null,
      hidden_at: null,
      hidden_reason: null,
      pre_hide_status: null,
      closed_at: status === 'closed' ? nowIso : null,
      updated_at: nowIso,
    })
    .eq('account_id', accountId)
    .eq('is_blocked', false)
    .in('id', uniqueIds)
    .select('id')

  if (error) {
    throw new Error(`Failed updating conversation status: ${error.message}`)
  }

  return { updatedIds: (data ?? []).map((r) => r.id as string) }
}

export interface AutoHideSweepResult {
  hiddenCount: number
  hiddenConversationIds: string[]
  usedFallback: boolean
}

/**
 * Backend 7-day inactivity Auto-Hide sweep.
 * Prefers the atomic Postgres RPC `auto_hide_inactive_conversations`, falling
 * back cleanly to an application-level batch update if the RPC is unavailable.
 * Never deletes any conversation, message, contact, or attachment.
 */
export async function runAutoHideInactiveSweep(
  db: SupabaseClient,
  accountId?: string | null,
  inactiveDays = DEFAULT_INACTIVE_HIDE_DAYS,
  nowMs = Date.now()
): Promise<AutoHideSweepResult> {
  const days = Math.max(1, Math.floor(inactiveDays))

  if (nowMs === undefined || Math.abs(nowMs - Date.now()) < 5_000) {
    const { data, error } = await db.rpc('auto_hide_inactive_conversations', {
      p_account_id: accountId ?? null,
      p_inactive_days: days,
    })

    if (!error) {
      const rows = (data ?? []) as Array<{ conversation_id: string }>
      return {
        hiddenCount: rows.length,
        hiddenConversationIds: rows.map((r) => r.conversation_id),
        usedFallback: false,
      }
    }

    if (!isMissingSchemaError(error)) {
      console.error('[auto-hide] RPC failed, using query fallback:', error.message)
    }
  }

  // Fallback / deterministic clock sweep (also supports unit tests with mocked nowMs)
  const cutoffIso = new Date(nowMs - days * 24 * 60 * 60 * 1000).toISOString()
  let query = db
    .from('conversations')
    .select('id, account_id, status, pre_hide_status, last_message_at, last_activity_at, created_at')
    .eq('is_hidden', false)
    .eq('is_blocked', false)

  if (accountId) {
    query = query.eq('account_id', accountId)
  }

  const { data: candidates, error: queryErr } = await query
  if (queryErr) {
    if (isMissingSchemaError(queryErr)) {
      return { hiddenCount: 0, hiddenConversationIds: [], usedFallback: true }
    }
    throw new Error(`Auto-hide sweep query failed: ${queryErr.message}`)
  }

  const stale = (candidates ?? []).filter((c) => {
    const ts = c.last_message_at || c.last_activity_at || c.created_at
    return Boolean(ts && ts < cutoffIso)
  })

  if (stale.length === 0) {
    return { hiddenCount: 0, hiddenConversationIds: [], usedFallback: true }
  }

  const nowIso = new Date(nowMs).toISOString()
  const hiddenIds: string[] = []

  for (const row of stale) {
    const preHideStatus: ConversationStatus =
      row.pre_hide_status === 'open' || row.pre_hide_status === 'pending' || row.pre_hide_status === 'closed'
        ? row.pre_hide_status
        : row.status === 'open' || row.status === 'pending' || row.status === 'closed'
          ? row.status
          : 'open'

    const { error: updErr } = await db
      .from('conversations')
      .update({
        is_hidden: true,
        hidden_type: 'auto',
        hidden_at: nowIso,
        hidden_reason: `inactive_${days}_days`,
        pre_hide_status: preHideStatus,
        updated_at: nowIso,
      })
      .eq('id', row.id)

    if (!updErr) {
      hiddenIds.push(row.id)
    }
  }

  return {
    hiddenCount: hiddenIds.length,
    hiddenConversationIds: hiddenIds,
    usedFallback: true,
  }
}

/**
 * Debounced background sweep triggered on webhook events or inbox fetches so
 * auto-hide progresses reliably even in self-hosted environments without external
 * cron triggers configured.
 */
export async function maybeRunAccountAutoHide(
  db: SupabaseClient,
  accountId: string,
  nowMs = Date.now()
): Promise<AutoHideSweepResult | null> {
  if (!accountId) return null
  const last = lastAccountSweepAt.get(accountId) ?? 0
  if (nowMs - last < AUTO_HIDE_DEBOUNCE_MS) {
    return null
  }
  lastAccountSweepAt.set(accountId, nowMs)
  try {
    return await runAutoHideInactiveSweep(db, accountId, DEFAULT_INACTIVE_HIDE_DAYS, nowMs)
  } catch (err) {
    console.error('[auto-hide] Background sweep error:', err)
    return null
  }
}

/** Clear per-process debounce cache (used in tests). */
export function _resetAutoHideSweepCacheForTests(): void {
  lastAccountSweepAt.clear()
}
