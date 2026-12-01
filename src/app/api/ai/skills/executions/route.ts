import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { listSkillExecutions } from '@/lib/ai/skills-store'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { searchParams } = new URL(request.url)
    const rawLimit = Number(searchParams.get('limit'))
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 60

    const executions = await listSkillExecutions(supabase, accountId, limit)

    const total = executions.length
    const errors = executions.filter((e) => e.outcome === 'error').length
    const suppressedClosing = executions.filter((e) => e.outcome === 'suppressed_closing').length
    const suppressedDuplicate = executions.filter(
      (e) => e.outcome === 'suppressed_duplicate' || e.outcome === 'suppressed_unsupported',
    ).length
    const handoffs = executions.filter((e) => e.outcome === 'handoff_requested').length
    const avgLatencyMs =
      total > 0
        ? Math.round(executions.reduce((acc, e) => acc + (e.latencyMs || 0), 0) / total)
        : 0

    return NextResponse.json({
      executions,
      summary: {
        total,
        errors,
        suppressedClosing,
        suppressedDuplicate,
        handoffs,
        avgLatencyMs,
        successRate: total > 0 ? Math.round(((total - errors) / total) * 100) : 100,
      },
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
