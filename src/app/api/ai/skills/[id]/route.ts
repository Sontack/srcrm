import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import {
  deleteAccountSkill,
  getAccountSkill,
  updateAccountSkill,
} from '@/lib/ai/skills-store'
import type {
  AiSkillExample,
  SkillCategory,
  SkillIntentType,
  UpdateAiSkillInput,
} from '@/lib/ai/builtin-skills'

type Params = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { id } = await params
    const skill = await getAccountSkill(supabase, accountId, id)
    if (!skill) {
      return NextResponse.json({ error: 'Skill not found' }, { status: 404 })
    }
    return NextResponse.json({ skill })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-skills:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const { id } = await params
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const patch: UpdateAiSkillInput = {}
    if (typeof body.name === 'string') {
      if (!body.name.trim()) {
        return NextResponse.json({ error: 'Skill name cannot be empty' }, { status: 400 })
      }
      patch.name = body.name.trim()
    }
    if (typeof body.description === 'string') patch.description = body.description.trim()
    if (typeof body.category === 'string') patch.category = body.category as SkillCategory
    if (typeof body.instructions === 'string') {
      if (!body.instructions.trim()) {
        return NextResponse.json({ error: 'Instructions cannot be empty' }, { status: 400 })
      }
      patch.instructions = body.instructions.trim()
    }
    if (Array.isArray(body.examples)) {
      patch.examples = body.examples
        .filter((e: unknown): e is Record<string, unknown> => !!e && typeof e === 'object')
        .map((e: Record<string, unknown>) => ({
          customer: typeof e.customer === 'string' ? e.customer.trim() : '',
          assistant: typeof e.assistant === 'string' ? e.assistant.trim() : '',
          note: typeof e.note === 'string' ? e.note.trim() : undefined,
        }))
        .filter((e: AiSkillExample) => e.customer || e.assistant)
    }
    if (Array.isArray(body.triggerIntents)) {
      patch.triggerIntents = body.triggerIntents.filter(
        (x: unknown) => typeof x === 'string',
      ) as SkillIntentType[]
    }
    if (Array.isArray(body.triggerKeywords)) {
      patch.triggerKeywords = body.triggerKeywords
        .filter((x: unknown): x is string => typeof x === 'string')
        .map((s: string) => s.trim())
        .filter(Boolean)
    }
    if (typeof body.isEnabled === 'boolean') patch.isEnabled = body.isEnabled
    if (typeof body.alwaysActive === 'boolean') patch.alwaysActive = body.alwaysActive
    if (body.priority !== undefined && Number.isFinite(Number(body.priority))) {
      patch.priority = Math.max(1, Math.min(999, Math.floor(Number(body.priority))))
    }
    if (body.executionOrder !== undefined && Number.isFinite(Number(body.executionOrder))) {
      patch.executionOrder = Math.max(1, Math.min(999, Math.floor(Number(body.executionOrder))))
    }

    const updated = await updateAccountSkill(supabase, accountId, id, patch)
    if (!updated) {
      return NextResponse.json({ error: 'Skill not found' }, { status: 404 })
    }
    return NextResponse.json({ skill: updated })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-skills:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const { id } = await params
    const deleted = await deleteAccountSkill(supabase, accountId, id)
    if (!deleted) {
      return NextResponse.json({ error: 'Skill not found' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
