import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { createAccountSkill, listAccountSkills } from '@/lib/ai/skills-store'
import type {
  AiSkillExample,
  SkillCategory,
  SkillIntentType,
} from '@/lib/ai/builtin-skills'

/**
 * GET /api/ai/skills
 * Returns all dynamic AI skills configured for the current account.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { skills, usingFallbackStorage } = await listAccountSkills(supabase, accountId)
    return NextResponse.json({ skills, usingFallbackStorage })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/ai/skills (admin+)
 * Create a new custom AI skill.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-skills:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const instructions = typeof body.instructions === 'string' ? body.instructions.trim() : ''
    if (!name || !instructions) {
      return NextResponse.json(
        { error: 'Skill name and instructions are required.' },
        { status: 400 },
      )
    }

    const examples: AiSkillExample[] = Array.isArray(body.examples)
      ? body.examples
          .filter((e: unknown): e is Record<string, unknown> => !!e && typeof e === 'object')
          .map((e: Record<string, unknown>) => ({
            customer: typeof e.customer === 'string' ? e.customer.trim() : '',
            assistant: typeof e.assistant === 'string' ? e.assistant.trim() : '',
            note: typeof e.note === 'string' ? e.note.trim() : undefined,
          }))
          .filter((e: AiSkillExample) => e.customer || e.assistant)
      : []

    const triggerIntents = Array.isArray(body.triggerIntents)
      ? (body.triggerIntents.filter((x: unknown) => typeof x === 'string') as SkillIntentType[])
      : (['all'] as SkillIntentType[])

    const triggerKeywords = Array.isArray(body.triggerKeywords)
      ? body.triggerKeywords
          .filter((x: unknown): x is string => typeof x === 'string')
          .map((s: string) => s.trim())
          .filter(Boolean)
      : []

    const skill = await createAccountSkill(supabase, accountId, userId, {
      slug: typeof body.slug === 'string' ? body.slug.trim() : undefined,
      name,
      description: typeof body.description === 'string' ? body.description.trim() : '',
      category: (typeof body.category === 'string' ? body.category : 'custom') as SkillCategory,
      instructions,
      examples,
      triggerIntents,
      triggerKeywords,
      isEnabled: body.isEnabled !== false,
      alwaysActive: Boolean(body.alwaysActive),
      priority: Number.isFinite(Number(body.priority)) ? Number(body.priority) : 50,
      executionOrder: Number.isFinite(Number(body.executionOrder))
        ? Number(body.executionOrder)
        : 50,
    })

    return NextResponse.json({ skill }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
