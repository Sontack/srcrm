import { timingSafeEqual } from 'node:crypto'
import { after, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import {
  DEFAULT_INACTIVE_HIDE_DAYS,
  runAutoHideInactiveSweep,
} from '@/lib/inbox/conversation-management'
import { expireHumanTakeoverIfTimedOut } from '@/lib/ai/human-takeover-timeout'
import {
  findAndPlanDueScheduledBroadcasts,
  runPlannedScheduledBroadcasts,
} from '@/lib/whatsapp/broadcast-management'
import { runPrintRetentionCleanup } from '@/lib/print-studio/storage-helper'

function secretsMatch(supplied: string, expected: string): boolean {
  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * GET /api/inbox/cron
 * Scheduled hourly backend job (Vercel Cron / external scheduler) that
 * automatically moves conversations with no incoming or outgoing message for
 * 7 consecutive days into the Hidden list without deleting any data.
 */
export async function GET(request: Request) {
  const automationSecret = process.env.AUTOMATION_CRON_SECRET
  const vercelCronSecret = process.env.CRON_SECRET

  if (!automationSecret && !vercelCronSecret) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }

  const headerSecret = request.headers.get('x-cron-secret') ?? ''
  const authHeader = request.headers.get('authorization') ?? ''
  const bearerSecret = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : ''

  const authorized =
    (automationSecret && headerSecret && secretsMatch(headerSecret, automationSecret)) ||
    (automationSecret && bearerSecret && secretsMatch(bearerSecret, automationSecret)) ||
    (vercelCronSecret && bearerSecret && secretsMatch(bearerSecret, vercelCronSecret)) ||
    (vercelCronSecret && headerSecret && secretsMatch(headerSecret, vercelCronSecret))

  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = supabaseAdmin()
  const [takeoverTimeoutResult, autoHideResult, scheduledResult, retentionResult] =
    await Promise.all([
      expireHumanTakeoverIfTimedOut(admin),
      runAutoHideInactiveSweep(
        admin,
        null,
        DEFAULT_INACTIVE_HIDE_DAYS,
      ),
      findAndPlanDueScheduledBroadcasts(admin),
      runPrintRetentionCleanup(admin, null).catch(() => ({ deletedFiles: 0, purgedJobs: 0 })),
    ])

  if (scheduledResult.claimedPlans.length > 0) {
    after(() =>
      runPlannedScheduledBroadcasts(admin, scheduledResult.claimedPlans),
    )
  }

  return NextResponse.json({
    ok: true,
    inactiveDays: DEFAULT_INACTIVE_HIDE_DAYS,
    returnedToAiCount: takeoverTimeoutResult.expiredIds.length,
    returnedToAiConversationIds: takeoverTimeoutResult.expiredIds,
    scheduledBroadcastsStarted: scheduledResult.claimedPlans.map(
      (p) => p.broadcastId,
    ),
    scheduledBroadcastErrors: scheduledResult.skippedErrors,
    printStudioRetentionCleaned: retentionResult,
    ...autoHideResult,
  })
}
