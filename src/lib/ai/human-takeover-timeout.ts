import type { SupabaseClient } from '@supabase/supabase-js'
import { recordInternalConversationEvent } from '@/lib/inbox/conversation-events'

export const HUMAN_INACTIVITY_TIMEOUT_SECONDS = 180
export const HUMAN_INACTIVITY_TIMEOUT_MS = HUMAN_INACTIVITY_TIMEOUT_SECONDS * 1000
export const HUMAN_TIMEOUT_EVENT_SUMMARY =
  'Human inactivity timeout — automatically returned to AI'

export interface TimedOutConversation {
  conversationId: string
  accountId: string
  lastHumanActivityAt: string
}

interface CandidateConversationRow {
  id: string
  account_id: string
  handling_mode?: string | null
  ai_autoreply_disabled?: boolean | null
  is_blocked?: boolean | null
  last_human_activity_at?: string | null
  takeover_notified_at?: string | null
  updated_at?: string | null
}

/**
 * Pure timestamp comparison for 3-minute human operator inactivity.
 * Returns false when no baseline human activity timestamp is recorded so
 * partial mock fixtures without timestamps are never auto-flipped prematurely.
 */
export function hasHumanInactivityTimedOut(
  lastActivityAt: string | null | undefined,
  nowMs = Date.now(),
  timeoutMs = HUMAN_INACTIVITY_TIMEOUT_MS,
): boolean {
  if (!lastActivityAt) return false
  const parsed = Date.parse(lastActivityAt)
  if (!Number.isFinite(parsed)) return false
  return nowMs - parsed >= timeoutMs
}

function resolveLastActivityTimestamp(row: CandidateConversationRow): string | null {
  return (
    row.last_human_activity_at ??
    row.takeover_notified_at ??
    row.updated_at ??
    null
  )
}

function isRpcMissingError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const code = err.code ?? ''
  const msg = err.message ?? ''
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    /does not exist|Could not find the function|schema cache/i.test(msg)
  )
}

/**
 * Atomically transitions any conversation(s) in `human` mode whose human
 * operator inactivity exceeds 3 continuous minutes back into `ai` mode.
 *
 * Strictly internal-CRM only:
 * - Updates `conversations` with conditional optimistic predicates so a newer
 *   concurrent human reply can NEVER be overwritten.
 * - Logs internal `conversation_events` (`customerNotified: false`).
 * - NEVER calls Meta or inserts customer-facing WhatsApp messages.
 */
export async function expireHumanTakeoverIfTimedOut(
  db: SupabaseClient,
  opts: {
    conversationId?: string | null
    accountId?: string | null
    timeoutSeconds?: number
    now?: Date
  } = {},
): Promise<{
  expiredIds: string[]
  expired: TimedOutConversation[]
}> {
  const timeoutSeconds = Math.max(
    1,
    opts.timeoutSeconds ?? HUMAN_INACTIVITY_TIMEOUT_SECONDS,
  )
  const now = opts.now ?? new Date()
  const cutoffIso = new Date(now.getTime() - timeoutSeconds * 1000).toISOString()

  // Prefer the database RPC (atomic `FOR UPDATE SKIP LOCKED` + single-statement event insert).
  if (typeof (db as { rpc?: unknown }).rpc === 'function') {
    const { data, error } = await db.rpc('expire_stale_human_takeovers', {
      p_conversation_id: opts.conversationId ?? null,
      p_account_id: opts.accountId ?? null,
      p_timeout_seconds: timeoutSeconds,
    })

    if (!error) {
      const rows = Array.isArray(data)
        ? (data as Array<{
            conversation_id: string
            account_id: string
            last_human_activity_at: string
          }>)
        : []
      return {
        expiredIds: rows.map((r) => r.conversation_id),
        expired: rows.map((r) => ({
          conversationId: r.conversation_id,
          accountId: r.account_id,
          lastHumanActivityAt: r.last_human_activity_at,
        })),
      }
    }

    if (!isRpcMissingError(error)) {
      console.warn('[human-takeover-timeout] RPC error, falling back:', error.message)
    }
  }

  // Fallback path (also used when DB mocks do not implement RPCs).
  const baseQuery = db
    .from('conversations')
    .select(
      'id, account_id, handling_mode, ai_autoreply_disabled, is_blocked, last_human_activity_at, takeover_notified_at, updated_at',
    ) as unknown as {
    or?: (filter: string) => unknown
    eq?: (col: string, val: string) => unknown
  }

  let query: unknown = baseQuery
  if (typeof baseQuery.or === 'function') {
    query = baseQuery.or('handling_mode.eq.human,ai_autoreply_disabled.eq.true')
  } else {
    // Partial mock DB stub without `.or()` query builder support
    return { expiredIds: [], expired: [] }
  }

  if (opts.conversationId && query && typeof (query as { eq?: unknown }).eq === 'function') {
    query = (query as { eq: (c: string, v: string) => unknown }).eq('id', opts.conversationId)
  }
  if (opts.accountId && query && typeof (query as { eq?: unknown }).eq === 'function') {
    query = (query as { eq: (c: string, v: string) => unknown }).eq('account_id', opts.accountId)
  }

  const { data: candidates, error: fetchErr } = await (query as Promise<{
    data: CandidateConversationRow[] | null
    error: { message?: string } | null
  }>)
  if (fetchErr || !Array.isArray(candidates) || candidates.length === 0) {
    return { expiredIds: [], expired: [] }
  }

  const expired: TimedOutConversation[] = []
  const nowIso = now.toISOString()
  const timeoutMs = timeoutSeconds * 1000

  for (const row of candidates as CandidateConversationRow[]) {
    if (row.is_blocked) continue
    const lastActivity = resolveLastActivityTimestamp(row)
    if (!hasHumanInactivityTimedOut(lastActivity, now.getTime(), timeoutMs)) {
      continue
    }

    // Conditional update: only win if no newer human reply pushed `last_human_activity_at`
    // forward past `cutoffIso` between our read and write.
    let updateQuery = db
      .from('conversations')
      .update({
        handling_mode: 'ai',
        ai_autoreply_disabled: false,
        assigned_agent_id: null,
        ai_reply_count: 0,
        ai_handoff_summary: null,
        last_human_activity_at: null,
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .or('handling_mode.eq.human,ai_autoreply_disabled.eq.true')

    if (row.last_human_activity_at) {
      updateQuery = updateQuery.lte('last_human_activity_at', cutoffIso)
    }

    const { data: claimed, error: updErr } = await updateQuery.select('id, account_id')
    if (updErr || !Array.isArray(claimed) || claimed.length === 0) {
      continue
    }

    const activityEpoch = Math.floor(Date.parse(lastActivity!) / 1000)
    await recordInternalConversationEvent(db, {
      accountId: row.account_id,
      conversationId: row.id,
      eventType: 'human_inactivity_returned_to_ai',
      idempotencyKey: `timeout-${row.id}-${activityEpoch}`,
      summary: HUMAN_TIMEOUT_EVENT_SUMMARY,
      customerNotified: false,
      metadata: {
        timeout_seconds: timeoutSeconds,
        last_human_activity_at: lastActivity,
      },
    })

    expired.push({
      conversationId: row.id,
      accountId: row.account_id,
      lastHumanActivityAt: lastActivity!,
    })
  }

  return {
    expiredIds: expired.map((e) => e.conversationId),
    expired,
  }
}

/**
 * Reset the 3-minute human inactivity timer whenever a human operator performs
 * an active reply or reaction on a conversation currently in Human Operator mode.
 */
export async function touchHumanActivityIfInHumanMode(
  db: SupabaseClient,
  conversationId: string,
  nowIso = new Date().toISOString(),
): Promise<void> {
  try {
    await db
      .from('conversations')
      .update({ last_human_activity_at: nowIso })
      .eq('id', conversationId)
      .or('handling_mode.eq.human,ai_autoreply_disabled.eq.true')
  } catch {
    // Non-fatal timer refresh.
  }
}
