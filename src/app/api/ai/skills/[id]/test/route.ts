import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { getAccountSkill } from '@/lib/ai/skills-store'
import { executeAiSkillPipeline } from '@/lib/ai/skill-engine'
import { AiError, type ChatMessage } from '@/lib/ai/types'
import type { AiSkill } from '@/lib/ai/builtin-skills'

type Params = { params: Promise<{ id: string }> }

/**
 * POST /api/ai/skills/[id]/test  (agent+)
 * Tests an individual skill in isolation (even before activating it!)
 * using the real Knowledge Base, Business Rules, and configured LLM provider.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const limit = checkRateLimit(`ai-skill-test:${userId}`, RATE_LIMITS.aiDraft)
    if (!limit.success) return rateLimitResponse(limit)

    const { id } = await params
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const baseSkill =
      id === 'draft'
        ? null
        : await getAccountSkill(supabase, accountId, id)

    if (id !== 'draft' && !baseSkill) {
      return NextResponse.json({ error: 'Skill not found' }, { status: 404 })
    }

    // Allow testing unsaved edits from the Skill Editor modal
    const override =
      body.skillOverride && typeof body.skillOverride === 'object'
        ? (body.skillOverride as Partial<AiSkill>)
        : null

    const forcedSkill: AiSkill = {
      id: baseSkill?.id ?? 'draft-skill',
      accountId,
      slug: baseSkill?.slug ?? 'draft_skill',
      name: typeof override?.name === 'string' && override.name.trim()
        ? override.name.trim()
        : baseSkill?.name ?? 'Draft Skill',
      description:
        typeof override?.description === 'string'
          ? override.description
          : baseSkill?.description ?? '',
      category: override?.category ?? baseSkill?.category ?? 'custom',
      instructions:
        typeof override?.instructions === 'string' && override.instructions.trim()
          ? override.instructions.trim()
          : baseSkill?.instructions ?? '',
      examples: Array.isArray(override?.examples)
        ? override.examples
        : baseSkill?.examples ?? [],
      triggerIntents: Array.isArray(override?.triggerIntents)
        ? override.triggerIntents
        : baseSkill?.triggerIntents ?? ['all'],
      triggerKeywords: Array.isArray(override?.triggerKeywords)
        ? override.triggerKeywords
        : baseSkill?.triggerKeywords ?? [],
      isEnabled: true,
      isBuiltin: baseSkill?.isBuiltin ?? false,
      alwaysActive: override?.alwaysActive ?? baseSkill?.alwaysActive ?? false,
      priority: override?.priority ?? baseSkill?.priority ?? 50,
      executionOrder: override?.executionOrder ?? baseSkill?.executionOrder ?? 50,
      version: baseSkill?.version ?? 1,
      createdAt: baseSkill?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    if (!forcedSkill.instructions.trim()) {
      return NextResponse.json(
        { error: 'Skill instructions are required to run a test.' },
        { status: 400 },
      )
    }

    const rawMessages = Array.isArray(body.messages) ? body.messages : null
    const singleMsg = typeof body.message === 'string' ? body.message.trim() : ''
    const messages: ChatMessage[] = rawMessages
      ? rawMessages
          .filter(
            (m: unknown): m is ChatMessage =>
              !!m &&
              typeof m === 'object' &&
              ((m as ChatMessage).role === 'user' ||
                (m as ChatMessage).role === 'assistant') &&
              typeof (m as ChatMessage).content === 'string' &&
              (m as ChatMessage).content.trim().length > 0,
          )
          .slice(-15)
      : singleMsg
        ? [{ role: 'user', content: singleMsg }]
        : []

    if (messages.length === 0) {
      return NextResponse.json(
        { error: 'Enter a customer test message.' },
        { status: 400 },
      )
    }

    const config = await loadAiConfig(supabase, accountId, { requireActive: false })
    if (!config) {
      return NextResponse.json(
        { error: 'No AI provider configured yet. Set up an API key first.', code: 'ai_not_configured' },
        { status: 400 },
      )
    }

    const pipeline = await executeAiSkillPipeline({
      db: supabase,
      accountId,
      config,
      messages,
      mode: 'auto_reply',
      source: 'skill_test',
      forcedSkill,
    })

    if (pipeline.error) {
      throw pipeline.error
    }

    return NextResponse.json({
      reply: pipeline.replyText,
      handoff: pipeline.handoff,
      trace: pipeline.trace,
    })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
