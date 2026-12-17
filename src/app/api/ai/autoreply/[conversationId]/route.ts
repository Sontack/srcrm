import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { getT } from '@/lib/i18n/translate'
import {
  listInternalConversationEvents,
  recordInternalConversationEvent,
  resolveBusinessDisplayName,
  sendTakeoverCustomerNotification,
} from '@/lib/inbox/conversation-events'
import { expireHumanTakeoverIfTimedOut } from '@/lib/ai/human-takeover-timeout'

const t = getT('Api')

type Params = { params: Promise<{ conversationId: string }> }

// Per-conversation in-flight mutex & short-TTL idempotency cache to guarantee
// rapid clicks, page refreshes, or retries can never emit duplicate actions.
const inFlightTransitions = new Set<string>()
const recentIdempotencyKeys = new Map<string, number>()
const IDEMPOTENCY_TTL_MS = 60_000

function hasRecentKey(convId: string, key: string): boolean {
  const now = Date.now()
  for (const [k, exp] of recentIdempotencyKeys.entries()) {
    if (exp <= now) recentIdempotencyKeys.delete(k)
  }
  const cacheKey = `${convId}:${key}`
  if (recentIdempotencyKeys.has(cacheKey)) return true
  recentIdempotencyKeys.set(cacheKey, now + IDEMPOTENCY_TTL_MS)
  return false
}

/**
 * GET /api/ai/autoreply/[conversationId]  (agent+)
 *
 * Returns internal CRM takeover / return-to-AI system events for the thread.
 * Separated cleanly from customer-facing WhatsApp messages.
 */
export async function GET(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { conversationId } = await params

    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (convErr) {
      return NextResponse.json(
        { error: t('common.failedToLoadConversation') },
        { status: 500 },
      )
    }
    if (!conv) {
      return NextResponse.json({ error: t('common.conversationNotFound') }, { status: 404 })
    }

    const admin = supabaseAdmin()
    const sweep = await expireHumanTakeoverIfTimedOut(admin, {
      conversationId,
      accountId,
    })
    const events = await listInternalConversationEvents(admin, accountId, conversationId)
    return NextResponse.json({
      events,
      expiredConversationIds: sweep.expiredIds,
      returnedToAi: sweep.expiredIds.includes(conversationId),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/ai/autoreply/[conversationId]  (agent+)
 *
 * Manual Human Takeover / Return to AI transition with strict idempotency
 * and strict separation between WhatsApp customer notifications and internal CRM events:
 *   - Manual Take Over (`paused: true`):
 *     1. Atomically transitions conversation to Human Active (`handling_mode: 'human'`, `ai_autoreply_disabled: true`).
 *     2. Sends EXACTLY ONE WhatsApp message to the customer announcing agent availability.
 *     3. Records an internal CRM event (`human_takeover_activated`) — NOT sent via WhatsApp.
 *   - Return to AI (`paused: false`):
 *     1. Atomically transitions conversation to AI Active (`handling_mode: 'ai'`, `ai_autoreply_disabled: false`, clears assignee & reply cap).
 *     2. Sends ZERO WhatsApp messages to the customer.
 *     3. Records an internal CRM event (`returned_to_ai`) — NOT sent via WhatsApp.
 */
export async function POST(request: Request, { params }: Params) {
  let acquiredLockKey: string | null = null
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`ai-takeover:${userId}`, RATE_LIMITS.send)
    if (!limit.success) return rateLimitResponse(limit)

    const { conversationId } = await params
    const body = await request.json().catch(() => null)
    if (!body || (typeof body.paused !== 'boolean' && body.dismiss_request !== true)) {
      return NextResponse.json(
        { error: t('ai.pausedRequired') },
        { status: 400 },
      )
    }

    const idempotencyKey =
      typeof body.idempotency_key === 'string' && body.idempotency_key.trim()
        ? body.idempotency_key.trim().slice(0, 128)
        : null

    if (idempotencyKey && hasRecentKey(conversationId, idempotencyKey)) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        customerNotified: false,
      })
    }

    if (inFlightTransitions.has(conversationId)) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        customerNotified: false,
      })
    }
    inFlightTransitions.add(conversationId)
    acquiredLockKey = conversationId

    // Confirm the conversation is in the caller's account and read current handling state
    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .select('id, contact_id, ai_autoreply_disabled, handling_mode, assigned_agent_id, ai_handoff_summary, is_blocked')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (convErr) {
      console.error('[ai/autoreply] conversation lookup error:', convErr)
      return NextResponse.json(
        { error: t('common.failedToLoadConversation') },
        { status: 500 },
      )
    }
    if (!conv) {
      return NextResponse.json({ error: t('common.conversationNotFound') }, { status: 404 })
    }

    const { data: operatorProfile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('user_id', userId)
      .maybeSingle()
    const operatorName = operatorProfile?.full_name || 'Operator'
    const admin = supabaseAdmin()

    // Dismiss a pending human takeover request without changing AI mode or notifying WhatsApp
    if (body.dismiss_request === true) {
      const { error: upErr } = await supabase
        .from('conversations')
        .update({ ai_handoff_summary: null })
        .eq('id', conversationId)
        .eq('account_id', accountId)

      if (upErr) {
        return NextResponse.json({ error: t('ai.updateConversationFailed') }, { status: 500 })
      }

      const evRes = await recordInternalConversationEvent(admin, {
        accountId,
        conversationId,
        actorUserId: userId,
        actorName: operatorName,
        eventType: 'takeover_request_dismissed',
        idempotencyKey,
        summary: `Takeover status changed — Human takeover request dismissed by ${operatorName}. AI Assistant remains active.`,
        customerNotified: false,
      })

      return NextResponse.json({
        success: true,
        dismissed: true,
        customerNotified: false,
        event: evRes.event,
      })
    }

    const paused = body.paused as boolean
    const assignToMe = body.assign_to_me === true

    if (paused) {
      // Idempotency guard: already in Human Active mode
      if (conv.ai_autoreply_disabled && conv.handling_mode === 'human') {
        if (assignToMe && !conv.assigned_agent_id) {
          await supabase
            .from('conversations')
            .update({ assigned_agent_id: userId })
            .eq('id', conversationId)
            .eq('account_id', accountId)
        }
        return NextResponse.json({
          success: true,
          paused: true,
          alreadyPaused: true,
          customerNotified: false,
        })
      }

      // Atomic conditional transition: only the single caller changing from AI -> Human wins
      const updatePayload: Record<string, unknown> = {
        ai_autoreply_disabled: true,
        handling_mode: 'human',
        ai_handoff_summary: null,
        last_human_activity_at: new Date().toISOString(),
      }
      if (assignToMe) {
        updatePayload.assigned_agent_id = userId
      }

      const { data: claimedRows, error: upErr } = await supabase
        .from('conversations')
        .update(updatePayload)
        .eq('id', conversationId)
        .eq('account_id', accountId)
        .or('ai_autoreply_disabled.eq.false,handling_mode.neq.human')
        .select('id')

      if (upErr) {
        console.error('[ai/autoreply] takeover update error:', upErr)
        return NextResponse.json(
          { error: t('ai.updateConversationFailed') },
          { status: 500 },
        )
      }

      if (!claimedRows || claimedRows.length === 0) {
        return NextResponse.json({
          success: true,
          paused: true,
          alreadyPaused: true,
          customerNotified: false,
        })
      }

      // Transitioned AI -> Human: send EXACTLY ONE customer notification via WhatsApp
      const businessName = await resolveBusinessDisplayName(admin, accountId)
      const { data: waCfg } = await admin
        .from('whatsapp_config')
        .select('user_id')
        .eq('account_id', accountId)
        .maybeSingle()

      const notifyResult = await sendTakeoverCustomerNotification({
        accountId,
        configOwnerUserId: (waCfg as { user_id?: string } | null)?.user_id || userId,
        conversationId,
        contactId: conv.contact_id,
        businessName,
      })

      // Record internal CRM system event ONLY (not sent to WhatsApp)
      const evRes = await recordInternalConversationEvent(admin, {
        accountId,
        conversationId,
        actorUserId: userId,
        actorName: operatorName,
        eventType: 'human_takeover_activated',
        idempotencyKey,
        summary: `Human Operator Active — Takeover activated by ${operatorName}. AI auto-reply is paused.`,
        customerNotified: notifyResult.sent,
        metadata: {
          businessName,
          whatsappMessageId: notifyResult.whatsappMessageId ?? null,
          notifyError: notifyResult.error ?? null,
        },
      })

      return NextResponse.json({
        success: true,
        paused: true,
        customerNotified: notifyResult.sent,
        notifyError: notifyResult.error ?? null,
        event: evRes.event,
      })
    }

    // Return to AI (`paused: false`)
    if ((conv as { is_blocked?: boolean | null }).is_blocked) {
      return NextResponse.json(
        { error: 'Cannot reactivate AI auto-reply for a blocked conversation' },
        { status: 403 },
      )
    }
    // Already in AI Active mode with no assigned human agent -> idempotent no-op
    if (!conv.ai_autoreply_disabled && conv.handling_mode === 'ai' && !conv.assigned_agent_id) {
      return NextResponse.json({
        success: true,
        paused: false,
        alreadyActive: true,
        customerNotified: false,
      })
    }

    const { data: returnedRows, error: returnErr } = await supabase
      .from('conversations')
      .update({
        ai_autoreply_disabled: false,
        handling_mode: 'ai',
        assigned_agent_id: null,
        ai_reply_count: 0,
        ai_handoff_summary: null,
        last_human_activity_at: null,
      })
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .or('ai_autoreply_disabled.eq.true,handling_mode.eq.human,assigned_agent_id.not.is.null')
      .select('id')

    if (returnErr) {
      console.error('[ai/autoreply] return-to-ai update error:', returnErr)
      return NextResponse.json(
        { error: t('ai.updateConversationFailed') },
        { status: 500 },
      )
    }

    if (!returnedRows || returnedRows.length === 0) {
      return NextResponse.json({
        success: true,
        paused: false,
        alreadyActive: true,
        customerNotified: false,
      })
    }

    // STRICT RULE: Return to AI sends ABSOLUTELY NO customer-facing WhatsApp notification.
    // Record ONLY internal CRM system event for agent audit visibility.
    const evRes = await recordInternalConversationEvent(admin, {
      accountId,
      conversationId,
      actorUserId: userId,
      actorName: operatorName,
      eventType: 'returned_to_ai',
      idempotencyKey,
      summary: `Conversation returned to AI Assistant by ${operatorName}. AI auto-reply is now active.`,
      customerNotified: false,
    })

    return NextResponse.json({
      success: true,
      paused: false,
      customerNotified: false,
      event: evRes.event,
    })
  } catch (err) {
    return toErrorResponse(err)
  } finally {
    if (acquiredLockKey) {
      inFlightTransitions.delete(acquiredLockKey)
    }
  }
}
