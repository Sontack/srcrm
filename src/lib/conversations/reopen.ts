import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Re-open a closed conversation because the customer wrote again
 * (issue #409).
 *
 * Inbound processing bumps `unread_count` but used to leave `status`
 * alone, so a thread an agent closed — or that a `close_conversation`
 * automation step closed — stayed `closed` while accumulating unread
 * customer messages. It read as resolved, and it dropped out of the
 * inbox's Open filter, so an agent working that filter never saw the
 * reply. (Automation dispatch is unaffected either way: it keys on
 * account + trigger + contact, never conversation status.)
 *
 * Lives here rather than inline in the webhook so it can be tested
 * without standing up the whole route, and so any future inbound path
 * gets the same behaviour for free.
 */
export async function reopenClosedConversation(
  db: SupabaseClient,
  conversation: { id: string; status?: string | null },
): Promise<boolean> {
  // Nothing to do for open/pending threads, which is the common case —
  // skipping the round trip keeps inbound processing as cheap as it was.
  if (conversation.status !== 'closed') return false

  const { error } = await db
    .from('conversations')
    .update({
      status: 'open',
      handling_mode: 'ai',
      ai_autoreply_disabled: false,
      assigned_agent_id: null,
      ai_reply_count: 0,
      ai_handoff_summary: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversation.id)
    .eq('status', 'closed')

  if (error) {
    // Best-effort, same as the conversation update this follows: a failed
    // re-open must not abort inbound processing (and make Meta redeliver).
    console.error('Error re-opening conversation:', error)
    return false
  }

  return true
}

/**
 * Restore a conversation when a customer sends a new inbound message:
 * - Blocked conversations are NEVER restored or allowed to re-activate AI.
 * - Manually hidden or auto-hidden conversations are unhidden and moved to `open`
 *   while preserving their existing AI/human handling settings (if closed, reopens
 *   with AI defaults via `reopenClosedConversation`).
 * - `pending` conversations move back to `open` when the customer replies.
 */
export async function restoreConversationOnInbound(
  db: SupabaseClient,
  conversation: {
    id: string
    status?: string | null
    is_hidden?: boolean | null
    is_blocked?: boolean | null
  },
): Promise<{ restored: boolean; reason?: 'blocked' | 'reopened_closed' | 'restored_hidden' | 'reopened_pending' }> {
  if (conversation.is_blocked) {
    return { restored: false, reason: 'blocked' }
  }

  const nowIso = new Date().toISOString()

  if (conversation.status === 'closed') {
    const ok = await reopenClosedConversation(db, conversation)
    if (conversation.is_hidden) {
      await db
        .from('conversations')
        .update({
          is_hidden: false,
          hidden_type: null,
          hidden_at: null,
          hidden_reason: null,
          pre_hide_status: null,
          last_activity_at: nowIso,
        })
        .eq('id', conversation.id)
        .eq('is_blocked', false)
    }
    return { restored: ok, reason: 'reopened_closed' }
  }

  if (conversation.is_hidden || conversation.status === 'pending') {
    const { error } = await db
      .from('conversations')
      .update({
        status: 'open',
        is_hidden: false,
        hidden_type: null,
        hidden_at: null,
        hidden_reason: null,
        pre_hide_status: null,
        closed_at: null,
        last_activity_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', conversation.id)
      .eq('is_blocked', false)

    if (error) {
      console.error('Error restoring inbound conversation:', error)
      return { restored: false }
    }

    return {
      restored: true,
      reason: conversation.is_hidden ? 'restored_hidden' : 'reopened_pending',
    }
  }

  return { restored: false }
}
