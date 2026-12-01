import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { restoreMissingBuiltinSkills } from '@/lib/ai/skills-store'

export async function POST() {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-skills:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const result = await restoreMissingBuiltinSkills(supabase, accountId, userId)
    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
