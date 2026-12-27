import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiSkill } from './builtin-skills'
import {
  analyzeConversationTurn,
  isDuplicateBotReply,
  type ConversationAnalysis,
} from './intent-analyzer'
import { retrieveKnowledgeWithDetails } from './knowledge-enhanced'
import { buildSystemPrompt, MAX_OUTPUT_TOKENS } from './defaults'
import { pruneConversationContext } from './token-optimizer'
import { executeWithFailover } from './key-manager'
import { generateReply } from './generate'
import {
  listAccountSkills,
  logSkillExecution,
  type SkillExecutionOutcome,
  type SkillExecutionSource,
} from './skills-store'
import type { AiConfig, AiUsage, ChatMessage, GenerateResult } from './types'

export interface SkillExecutionTrace {
  intent: string
  language: string
  confidence: number
  activeServiceContext: string | null
  selectedSkills: Array<{ id: string; slug: string; name: string; priority: number }>
  knowledgeDocsUsed: string[]
  conflictResolutions: string[]
  contextHints: string[]
  outcome: SkillExecutionOutcome
  suppressedReason?: string
  latencyMs: number
  usage: AiUsage | null
}

export interface SkillPipelineResult {
  shouldReply: boolean
  replyText: string
  handoff: boolean
  trace: SkillExecutionTrace
  error?: unknown
}

export function selectRelevantSkills(
  skills: AiSkill[],
  analysis: ConversationAnalysis,
  forcedSkill?: AiSkill | null,
): AiSkill[] {
  const ordered = [...skills].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority
    return a.executionOrder - b.executionOrder
  })

  if (forcedSkill) {
    return [forcedSkill]
  }

  const lowerMsg = analysis.customerMessage.toLowerCase()

  const selected = ordered.filter((skill) => {
    if (!skill.isEnabled) return false
    if (skill.alwaysActive) return true
    if (skill.triggerIntents.includes('all')) return true
    if (skill.triggerIntents.includes(analysis.intent)) return true
    if (analysis.isDocumentQuestion && skill.triggerIntents.includes('document_inquiry')) {
      return true
    }
    if (analysis.isGreeting && skill.triggerIntents.includes('greeting')) {
      return true
    }
    if (analysis.isClosing && skill.triggerIntents.includes('closing')) {
      return true
    }
    if (
      (analysis.isHandoffRequest || analysis.isHandoffConfirmation) &&
      skill.triggerIntents.includes('handoff_request')
    ) {
      return true
    }
    if (
      skill.triggerKeywords.some(
        (kw) => kw.trim().length > 0 && lowerMsg.includes(kw.toLowerCase().trim()),
      )
    ) {
      return true
    }
    return false
  })

  return selected
}

export function resolveInstructionConflicts(
  config: Pick<AiConfig, 'systemPrompt'>,
  analysis: ConversationAnalysis,
  kbExcerpts: string[],
  selectedSkills: AiSkill[],
): string[] {
  const resolutions: string[] = []
  const combinedKb = kbExcerpts.join('\n')
  const selectedSlugs = new Set(selectedSkills.map((s) => s.slug))

  // 1. Language conflict in older KB rules vs Customer Language Matching
  if (
    /কখনো ইংরেজিতে উত্তর দেবে না|ইংরেজিতে লিখলেও কখনো ইংরেজিতে/i.test(combinedKb) &&
    (selectedSlugs.has('human_language_understanding') ||
      /ইংরেজিতে লিখলে ইংরেজিতে/.test(config.systemPrompt ?? ''))
  ) {
    resolutions.push(
      'Reply in the exact language of the customer (English when they write in English, Bengali in Bengali). This overrides any older rule saying never to reply in English.',
    )
  }

  // 2. Unconditional welcome + full menu loop in older KB rules vs Smart Greeting
  if (/যাই এসএমএস করুক না কেন.*প্রথমেই.*ওয়েলকাম মেসেজ/i.test(combinedKb.replace(/\s+/g, ' '))) {
    if (analysis.hasWelcomedAlready) {
      resolutions.push(
        'Do NOT resend the welcome greeting or full 59-service list because the customer was already welcomed in this conversation.',
      )
    } else if (!analysis.isGreeting) {
      resolutions.push(
        'Do NOT prepend a full welcome + 59-service menu to non-greeting messages, contextual answers, or closings; answer the customer’s actual message directly.',
      )
    }
  }

  // 3. Blanket single-number = service number rule vs contextual details (class/roll)
  if (
    analysis.contextualEntity &&
    /বাকি সব ক্ষেত্রে যেকোনো একক সংখ্যা মানেই সার্ভিস লিস্টের নম্বর/i.test(combinedKb)
  ) {
    resolutions.push(
      `Treat "${analysis.customerMessage}" as contextual ${analysis.contextualEntity.type.replace('_', ' ')} rather than a Service Menu selection or unknown service name.`,
    )
  }

  // 4. Authoritative Service Catalog & Strict Mandatory/Additional Document Separation
  if (combinedKb.includes('[VERIFIED SERVICE DOCUMENTS & REQUIREMENTS')) {
    resolutions.push(
      'Always use [VERIFIED SERVICE DOCUMENTS & REQUIREMENTS] and [AUTHORITATIVE SERVICE LIST] as single source of truth: preserve identical numbering, separate ✅ Mandatory Documents from - Additional Documents, and NEVER invent unconfigured prices or documents.',
    )
  }

  return resolutions
}

export function formatSkillsPromptSection(selectedSkills: AiSkill[]): string {
  if (selectedSkills.length === 0) return ''

  const blocks = selectedSkills.map((skill, idx) => {
    const lines = [
      `### Skill ${idx + 1}: ${skill.name} (Priority ${skill.priority})`,
      skill.instructions.trim(),
    ]
    if (skill.examples.length > 0) {
      lines.push('Examples:')
      for (const ex of skill.examples.slice(0, 3)) {
        lines.push(`- Customer: "${ex.customer}" -> Ideal Reply: "${ex.assistant}"`)
      }
    }
    return lines.join('\n')
  })

  return (
    'ACTIVE AI SKILLS (Execute according to priority; lower priority number wins):\n\n' +
    blocks.join('\n\n')
  )
}

export async function executeAiSkillPipeline(args: {
  db: SupabaseClient
  accountId: string
  config: AiConfig
  messages: ChatMessage[]
  mode?: 'auto_reply' | 'draft'
  source: SkillExecutionSource
  conversationId?: string | null
  inboundMessageId?: string | null
  /** Optional override to test a specific skill (even if disabled) in Skill Playground. */
  forcedSkill?: AiSkill | null
  /** Whether to record this run into ai_skill_executions (default: true). */
  recordExecution?: boolean
  /** Extra context hints (e.g. extracted customer name/address state). */
  extraContextHints?: string[]
}): Promise<SkillPipelineResult> {
  const {
    db,
    accountId,
    config,
    messages,
    mode = 'auto_reply',
    source,
    conversationId = null,
    inboundMessageId = null,
    forcedSkill = null,
    recordExecution = true,
    extraContextHints = [],
  } = args

  const startedAt = Date.now()
  const analysis = analyzeConversationTurn(messages)

  const recordOutcome = async (trace: SkillExecutionTrace, replyText: string, errMsg: string | null) => {
    if (!recordExecution) return
    await logSkillExecution(db, {
      accountId,
      conversationId,
      source,
      inboundMessageId,
      customerMessage: analysis.customerMessage,
      detectedIntent: trace.intent,
      detectedLanguage: trace.language,
      confidence: trace.confidence,
      selectedSkills: trace.selectedSkills,
      knowledgeDocsUsed: trace.knowledgeDocsUsed,
      conflictResolutions: trace.conflictResolutions,
      outcome: trace.outcome,
      responsePreview: replyText || null,
      errorMessage: errMsg,
      latencyMs: trace.latencyMs,
      promptTokens: trace.usage?.promptTokens ?? null,
      completionTokens: trace.usage?.completionTokens ?? null,
    })
  }

  // Step 4: Load & select enabled relevant skills
  const { skills } = await listAccountSkills(db, accountId)
  const selectedSkills = selectRelevantSkills(skills, analysis, forcedSkill)
  const selectedSummaries = selectedSkills.map((s) => ({
    id: s.id,
    slug: s.slug,
    name: s.name,
    priority: s.priority,
  }))

  // Step 3/8 Guard A: Unsupported Meta placeholder events (e.g. "[Unsupported message type: unsupported]")
  if (mode === 'auto_reply' && analysis.isUnsupportedEvent && !forcedSkill) {
    const trace: SkillExecutionTrace = {
      intent: analysis.intent,
      language: analysis.language,
      confidence: analysis.confidence,
      activeServiceContext: analysis.activeServiceContext,
      selectedSkills: selectedSummaries,
      knowledgeDocsUsed: [],
      conflictResolutions: [],
      contextHints: analysis.contextHints,
      outcome: 'suppressed_unsupported',
      suppressedReason: 'Skipped unsupported Meta non-text event placeholder.',
      latencyMs: Date.now() - startedAt,
      usage: null,
    }
    await recordOutcome(trace, '', null)
    return { shouldReply: false, replyText: '', handoff: false, trace }
  }

  // Step 3/8 Guard B: Conversation already closed (repeated "ধন্যবাদ" / "Thanks" / "ok")
  // Only suppress when Smart Thank You & Conversation Ending or Smart Response Control is active.
  const closingSkillEnabled =
    forcedSkill?.slug === 'smart_thank_you_and_closing' ||
    selectedSkills.some(
      (s) =>
        s.slug === 'smart_thank_you_and_closing' || s.slug === 'smart_response_and_control',
    )

  if (mode === 'auto_reply' && analysis.isRepeatedClosing && closingSkillEnabled && !forcedSkill) {
    const trace: SkillExecutionTrace = {
      intent: analysis.intent,
      language: analysis.language,
      confidence: analysis.confidence,
      activeServiceContext: analysis.activeServiceContext,
      selectedSkills: selectedSummaries,
      knowledgeDocsUsed: [],
      conflictResolutions: ['Suppressed repeated closing acknowledgement to stop loop.'],
      contextHints: analysis.contextHints,
      outcome: 'suppressed_closing',
      suppressedReason:
        'Conversation already received a closing reply; staying silent until a new question arrives.',
      latencyMs: Date.now() - startedAt,
      usage: null,
    }
    await recordOutcome(trace, '', null)
    return { shouldReply: false, replyText: '', handoff: false, trace }
  }

  // Step 5: Retrieve matching Knowledge Base information (respecting active service context)
  const skipHeavyKbForPureClosing =
    analysis.isClosing && !analysis.activeServiceContext && !forcedSkill

  const kbResult = skipHeavyKbForPureClosing
    ? { excerpts: [], documentTitles: [] }
    : await retrieveKnowledgeWithDetails(
        db,
        accountId,
        config,
        analysis.expandedKnowledgeQuery || analysis.customerMessage,
        { k: 24, activeServiceHint: analysis.activeServiceContext },
      )

  // Step 6: Resolve conflicting instructions using skill priority & business rules
  const conflictResolutions = resolveInstructionConflicts(
    config,
    analysis,
    kbResult.excerpts,
    selectedSkills,
  )

  const skillsPromptSection = formatSkillsPromptSection(selectedSkills)

  const combinedContextHints = [
    ...analysis.contextHints,
    ...extraContextHints,
  ]

  const systemPrompt = buildSystemPrompt({
    userPrompt: config.systemPrompt,
    mode,
    knowledge: kbResult.excerpts,
    skillsPromptSection,
    contextHints: combinedContextHints,
    conflictResolutions,
  })

  const prunedMessages = pruneConversationContext(messages, {
    maxTurns: 12,
    maxTotalChars: 4500,
  })

  // Step 7: Generate response with multi-key automatic failover
  let generation: GenerateResult
  try {
    generation = await executeWithFailover(
      db,
      accountId,
      async (activeKey) => {
        const activeConfig: AiConfig = {
          ...config,
          provider: activeKey.provider,
          model: activeKey.model,
          baseUrl: activeKey.baseUrl,
          apiKey: activeKey.apiKey,
        }
        return await generateReply({
          config: activeConfig,
          systemPrompt,
          messages: prunedMessages,
          maxTokens: MAX_OUTPUT_TOKENS,
          temperature: 0.25,
        })
      },
      config,
    )
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err)
    const trace: SkillExecutionTrace = {
      intent: analysis.intent,
      language: analysis.language,
      confidence: analysis.confidence,
      activeServiceContext: analysis.activeServiceContext,
      selectedSkills: selectedSummaries,
      knowledgeDocsUsed: kbResult.documentTitles,
      conflictResolutions,
      contextHints: analysis.contextHints,
      outcome: 'error',
      latencyMs: Date.now() - startedAt,
      usage: null,
    }
    await recordOutcome(trace, '', errMsg)
    return {
      shouldReply: false,
      replyText: '',
      handoff: false,
      trace,
      error: err,
    }
  }

  const { text, handoff, usage } = generation

  // Handoff requested
  if (handoff) {
    const trace: SkillExecutionTrace = {
      intent: analysis.intent,
      language: analysis.language,
      confidence: analysis.confidence,
      activeServiceContext: analysis.activeServiceContext,
      selectedSkills: selectedSummaries,
      knowledgeDocsUsed: kbResult.documentTitles,
      conflictResolutions,
      contextHints: analysis.contextHints,
      outcome: 'handoff_requested',
      latencyMs: Date.now() - startedAt,
      usage,
    }
    await recordOutcome(trace, text, null)
    return {
      shouldReply: true,
      replyText: text,
      handoff: true,
      trace,
    }
  }

  // Step 8: Duplicate message & loop check before sending
  const duplicateControlEnabled =
    !forcedSkill &&
    selectedSkills.some((s) => s.slug === 'smart_response_and_control')

  if (
    mode === 'auto_reply' &&
    duplicateControlEnabled &&
    text &&
    isDuplicateBotReply(text, analysis.recentAssistantMessages)
  ) {
    const trace: SkillExecutionTrace = {
      intent: analysis.intent,
      language: analysis.language,
      confidence: analysis.confidence,
      activeServiceContext: analysis.activeServiceContext,
      selectedSkills: selectedSummaries,
      knowledgeDocsUsed: kbResult.documentTitles,
      conflictResolutions,
      contextHints: analysis.contextHints,
      outcome: 'suppressed_duplicate',
      suppressedReason:
        'Prevented sending a duplicate or repetitive reply identical to a recent bot response.',
      latencyMs: Date.now() - startedAt,
      usage,
    }
    await recordOutcome(trace, text, null)
    return {
      shouldReply: false,
      replyText: '',
      handoff: false,
      trace,
    }
  }

  const trace: SkillExecutionTrace = {
    intent: analysis.intent,
    language: analysis.language,
    confidence: analysis.confidence,
    activeServiceContext: analysis.activeServiceContext,
    selectedSkills: selectedSummaries,
    knowledgeDocsUsed: kbResult.documentTitles,
    conflictResolutions,
    contextHints: analysis.contextHints,
    outcome: 'replied',
    latencyMs: Date.now() - startedAt,
    usage,
  }
  await recordOutcome(trace, text, null)

  return {
    shouldReply: Boolean(text.trim()),
    replyText: text,
    handoff: false,
    trace,
  }
}
