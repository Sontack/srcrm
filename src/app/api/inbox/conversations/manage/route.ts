import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import {
  hideConversations,
  unhideConversations,
  updateConversationStatuses,
  maybeRunAccountAutoHide,
} from '@/lib/inbox/conversation-management'
import { blockTarget, unblockTarget } from '@/lib/inbox/blocking'
import { expireHumanTakeoverIfTimedOut } from '@/lib/ai/human-takeover-timeout'
import type { ConversationStatus } from '@/types'

const VALID_ACTIONS = new Set([
  'hide',
  'unhide',
  'set_status',
  'block',
  'unblock',
])

const VALID_STATUSES = new Set<ConversationStatus>(['open', 'pending', 'closed'])

/**
 * GET /api/inbox/conversations/manage
 * Triggers a debounced 7-day inactivity auto-hide sweep in the background
 * for the caller's account and returns how many conversations were hidden.
 */
export async function GET() {
  try {
    const { accountId } = await requireRole('viewer')
    const admin = supabaseAdmin()
    const [sweep, takeoverSweep] = await Promise.all([
      maybeRunAccountAutoHide(admin, accountId),
      expireHumanTakeoverIfTimedOut(admin, { accountId }),
    ])
    return NextResponse.json({
      ok: true,
      swept: Boolean(sweep),
      hiddenCount: sweep?.hiddenCount ?? 0,
      hiddenConversationIds: sweep?.hiddenConversationIds ?? [],
      returnedToAiCount: takeoverSweep.expiredIds.length,
      returnedToAiConversationIds: takeoverSweep.expiredIds,
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/**
 * POST /api/inbox/conversations/manage
 * Single or bulk Smart Inbox actions: hide, unhide, set_status, block, unblock.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as {
      action?: string
      conversationIds?: unknown
      status?: string
      reason?: string
    }

    const action = typeof body.action === 'string' ? body.action : ''
    if (!VALID_ACTIONS.has(action)) {
      return NextResponse.json(
        { error: 'Invalid inbox management action' },
        { status: 400 },
      )
    }

    const conversationIds = Array.isArray(body.conversationIds)
      ? body.conversationIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []

    if (conversationIds.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one conversation' },
        { status: 400 },
      )
    }

    if (conversationIds.length > 200) {
      return NextResponse.json(
        { error: 'Maximum 200 conversations per bulk action' },
        { status: 400 },
      )
    }

    if (action === 'hide') {
      const result = await hideConversations(
        supabase,
        accountId,
        userId,
        conversationIds,
        typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'manual_hide',
      )
      return NextResponse.json({ success: true, action, ...result })
    }

    if (action === 'unhide') {
      const overrideStatus =
        body.status && VALID_STATUSES.has(body.status as ConversationStatus)
          ? (body.status as ConversationStatus)
          : undefined
      const result = await unhideConversations(
        supabase,
        accountId,
        userId,
        conversationIds,
        overrideStatus,
      )
      return NextResponse.json({ success: true, action, ...result })
    }

    if (action === 'set_status') {
      if (!body.status || !VALID_STATUSES.has(body.status as ConversationStatus)) {
        return NextResponse.json(
          { error: 'Valid status (open, pending, closed) is required' },
          { status: 400 },
        )
      }
      const result = await updateConversationStatuses(
        supabase,
        accountId,
        conversationIds,
        body.status as ConversationStatus,
      )
      return NextResponse.json({ success: true, action, status: body.status, ...result })
    }

    const admin = supabaseAdmin()
    if (action === 'block') {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : undefined
      const updatedIds: string[] = []
      const results = []
      for (const conversationId of conversationIds) {
        const res = await blockTarget(admin, accountId, userId, {
          conversationId,
          reason,
        })
        results.push(res)
        if (res.conversationId) updatedIds.push(res.conversationId)
      }
      return NextResponse.json({ success: true, action, updatedIds, results })
    }

    // unblock
    const updatedIds: string[] = []
    for (const conversationId of conversationIds) {
      const res = await unblockTarget(admin, accountId, userId, { conversationId })
      updatedIds.push(...res.conversationIds)
    }
    return NextResponse.json({
      success: true,
      action,
      updatedIds: Array.from(new Set(updatedIds)),
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}
