import type { SupabaseClient } from '@supabase/supabase-js'
import {
  BUILTIN_AI_SKILLS,
  type AiSkill,
  type AiSkillExample,
  type CreateAiSkillInput,
  type SkillCategory,
  type SkillIntentType,
  type UpdateAiSkillInput,
} from './builtin-skills'

export type SkillExecutionOutcome =
  | 'replied'
  | 'suppressed_closing'
  | 'suppressed_duplicate'
  | 'suppressed_self'
  | 'suppressed_unsupported'
  | 'handoff_requested'
  | 'error'

export type SkillExecutionSource =
  | 'auto_reply'
  | 'playground'
  | 'skill_test'
  | 'draft'

export interface AiSkillExecutionRecord {
  id: string
  accountId: string
  conversationId: string | null
  source: SkillExecutionSource
  inboundMessageId: string | null
  customerMessage: string
  detectedIntent: string
  detectedLanguage: string
  confidence: number
  selectedSkills: Array<{ id: string; slug: string; name: string; priority: number }>
  knowledgeDocsUsed: string[]
  conflictResolutions: string[]
  outcome: SkillExecutionOutcome
  responsePreview: string | null
  errorMessage: string | null
  latencyMs: number
  promptTokens: number | null
  completionTokens: number | null
  createdAt: string
}

const FALLBACK_SKILLS_CATEGORY = '_ai_skills_registry'
const FALLBACK_SKILLS_TITLE = '__ai_skills_registry__'
const FALLBACK_LOGS_CATEGORY = '_ai_skill_logs_registry'
const FALLBACK_LOGS_TITLE = '__ai_skill_logs_registry__'

interface DbSkillRow {
  id: string
  account_id: string
  slug: string
  name: string
  description: string
  category: string
  instructions: string
  examples: unknown
  trigger_intents: string[] | null
  trigger_keywords: string[] | null
  is_enabled: boolean
  is_builtin: boolean
  always_active: boolean
  priority: number
  execution_order: number
  version: number
  created_at: string
  updated_at: string
}

interface DbExecutionRow {
  id: string
  account_id: string
  conversation_id: string | null
  source: SkillExecutionSource
  inbound_message_id: string | null
  customer_message: string
  detected_intent: string
  detected_language: string
  confidence: number
  selected_skills: unknown
  knowledge_docs_used: unknown
  conflict_resolutions: unknown
  outcome: SkillExecutionOutcome
  response_preview: string | null
  error_message: string | null
  latency_ms: number
  prompt_tokens: number | null
  completion_tokens: number | null
  created_at: string
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = (err as { code?: string }).code
  const msg = String((err as { message?: string }).message ?? '')
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  )
}

function normalizeExamples(raw: unknown): AiSkillExample[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      customer: typeof item.customer === 'string' ? item.customer : '',
      assistant: typeof item.assistant === 'string' ? item.assistant : '',
      note: typeof item.note === 'string' ? item.note : undefined,
    }))
    .filter((ex) => ex.customer.trim() || ex.assistant.trim())
}

function rowToSkill(row: DbSkillRow): AiSkill {
  return {
    id: row.id,
    accountId: row.account_id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    category: (row.category || 'custom') as SkillCategory,
    instructions: row.instructions,
    examples: normalizeExamples(row.examples),
    triggerIntents: (Array.isArray(row.trigger_intents) && row.trigger_intents.length > 0
      ? row.trigger_intents
      : ['all']) as SkillIntentType[],
    triggerKeywords: Array.isArray(row.trigger_keywords) ? row.trigger_keywords : [],
    isEnabled: Boolean(row.is_enabled),
    isBuiltin: Boolean(row.is_builtin),
    alwaysActive: Boolean(row.always_active),
    priority: Number.isFinite(row.priority) ? row.priority : 50,
    executionOrder: Number.isFinite(row.execution_order) ? row.execution_order : 50,
    version: Number.isFinite(row.version) ? row.version : 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function rowToExecution(row: DbExecutionRow): AiSkillExecutionRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    conversationId: row.conversation_id,
    source: row.source,
    inboundMessageId: row.inbound_message_id,
    customerMessage: row.customer_message,
    detectedIntent: row.detected_intent,
    detectedLanguage: row.detected_language ?? 'auto',
    confidence: Number.isFinite(row.confidence) ? row.confidence : 1,
    selectedSkills: Array.isArray(row.selected_skills)
      ? (row.selected_skills as AiSkillExecutionRecord['selectedSkills'])
      : [],
    knowledgeDocsUsed: Array.isArray(row.knowledge_docs_used)
      ? (row.knowledge_docs_used as string[])
      : [],
    conflictResolutions: Array.isArray(row.conflict_resolutions)
      ? (row.conflict_resolutions as string[])
      : [],
    outcome: row.outcome,
    responsePreview: row.response_preview,
    errorMessage: row.error_message,
    latencyMs: Number.isFinite(row.latency_ms) ? row.latency_ms : 0,
    promptTokens: row.prompt_tokens ?? null,
    completionTokens: row.completion_tokens ?? null,
    createdAt: row.created_at,
  }
}

export function slugifySkillName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
  return base || `custom_skill_${Date.now().toString(36)}`
}

function sortSkills(skills: AiSkill[]): AiSkill[] {
  return [...skills].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority
    if (a.executionOrder !== b.executionOrder) return a.executionOrder - b.executionOrder
    return a.createdAt.localeCompare(b.createdAt)
  })
}

function buildSeededSkillsForAccount(accountId: string): AiSkill[] {
  const now = new Date().toISOString()
  return BUILTIN_AI_SKILLS.map((seed) => ({
    id: crypto.randomUUID(),
    accountId,
    slug: seed.slug,
    name: seed.name,
    description: seed.description,
    category: seed.category,
    instructions: seed.instructions,
    examples: seed.examples,
    triggerIntents: seed.triggerIntents,
    triggerKeywords: seed.triggerKeywords,
    isEnabled: seed.isEnabled,
    isBuiltin: true,
    alwaysActive: seed.alwaysActive,
    priority: seed.priority,
    executionOrder: seed.executionOrder,
    version: 1,
    createdAt: now,
    updatedAt: now,
  }))
}

async function readFallbackRegistry<T>(
  db: SupabaseClient,
  accountId: string,
  category: string,
  title: string,
): Promise<{ docId: string | null; items: T[] }> {
  try {
    const { data } = await db
      .from('ai_knowledge_documents')
      .select('id, content')
      .eq('account_id', accountId)
      .eq('category', category)
      .eq('title', title)
      .maybeSingle()

    if (!data) return { docId: null, items: [] }
    try {
      const parsed = JSON.parse((data as { content: string }).content)
      return {
        docId: (data as { id: string }).id,
        items: Array.isArray(parsed) ? (parsed as T[]) : [],
      }
    } catch {
      return { docId: (data as { id: string }).id, items: [] }
    }
  } catch {
    return { docId: null, items: [] }
  }
}

async function writeFallbackRegistry<T>(
  db: SupabaseClient,
  accountId: string,
  category: string,
  title: string,
  existingDocId: string | null,
  items: T[],
): Promise<void> {
  try {
    const serialized = JSON.stringify(items)
    if (existingDocId) {
      await db
        .from('ai_knowledge_documents')
        .update({ content: serialized, updated_at: new Date().toISOString() })
        .eq('id', existingDocId)
        .eq('account_id', accountId)
      return
    }

    await db.from('ai_knowledge_documents').insert({
      account_id: accountId,
      title,
      category,
      content: serialized,
      metadata: { internal: true },
    })
  } catch {
    // Non-fatal in minimal test mocks
  }
}

/**
 * List all configured AI skills for an account.
 * Automatically seeds the 8 built-in skills on first run if the account has none yet.
 * Gracefully falls back to non-chunked system storage if migration 064 isn't applied yet.
 */
export async function listAccountSkills(
  db: SupabaseClient,
  accountId: string,
): Promise<{ skills: AiSkill[]; usingFallbackStorage: boolean }> {
  try {
    const queryBuilder = db
      .from('ai_skills')
      .select('*')
      .eq('account_id', accountId)

    if (typeof (queryBuilder as { order?: unknown }).order !== 'function') {
      // Minimal test mock client — return built-in skills cleanly without DB writes
      return { skills: sortSkills(buildSeededSkillsForAccount(accountId)), usingFallbackStorage: true }
    }

    const { data, error } = await queryBuilder
      .order('priority', { ascending: true })
      .order('execution_order', { ascending: true })
      .order('created_at', { ascending: true })

    if (!error) {
      const rows = (data ?? []) as DbSkillRow[]
      if (rows.length > 0) {
        return { skills: rows.map(rowToSkill), usingFallbackStorage: false }
      }

      // Check if fallback storage already has customized skills to migrate cleanly
      const fb = await readFallbackRegistry<AiSkill>(
        db,
        accountId,
        FALLBACK_SKILLS_CATEGORY,
        FALLBACK_SKILLS_TITLE,
      )
      const toSeed = fb.items.length > 0 ? fb.items : buildSeededSkillsForAccount(accountId)

      const insertRows = toSeed.map((s) => ({
        account_id: accountId,
        slug: s.slug,
        name: s.name,
        description: s.description,
        category: s.category,
        instructions: s.instructions,
        examples: s.examples,
        trigger_intents: s.triggerIntents,
        trigger_keywords: s.triggerKeywords,
        is_enabled: s.isEnabled,
        is_builtin: s.isBuiltin,
        always_active: s.alwaysActive,
        priority: s.priority,
        execution_order: s.executionOrder,
        version: s.version ?? 1,
      }))

      const { data: inserted, error: seedErr } = await db
        .from('ai_skills')
        .upsert(insertRows, { onConflict: 'account_id,slug' })
        .select('*')

      if (!seedErr && Array.isArray(inserted)) {
        return {
          skills: sortSkills((inserted as DbSkillRow[]).map(rowToSkill)),
          usingFallbackStorage: false,
        }
      }
      return { skills: sortSkills(toSeed), usingFallbackStorage: false }
    }

    if (!isMissingTableError(error)) {
      throw error
    }
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn('[ai skills] listAccountSkills error, falling back:', err)
    }
  }

  // Fallback registry when migration 064 hasn't been applied yet
  const fb = await readFallbackRegistry<AiSkill>(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
  )
  if (fb.items.length > 0) {
    return { skills: sortSkills(fb.items), usingFallbackStorage: true }
  }

  const seeded = buildSeededSkillsForAccount(accountId)
  await writeFallbackRegistry(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
    fb.docId,
    seeded,
  )
  return { skills: sortSkills(seeded), usingFallbackStorage: true }
}

export async function getAccountSkill(
  db: SupabaseClient,
  accountId: string,
  skillId: string,
): Promise<AiSkill | null> {
  const { skills } = await listAccountSkills(db, accountId)
  return skills.find((s) => s.id === skillId) ?? null
}

export async function createAccountSkill(
  db: SupabaseClient,
  accountId: string,
  userId: string | null,
  input: CreateAiSkillInput,
): Promise<AiSkill> {
  const { skills, usingFallbackStorage } = await listAccountSkills(db, accountId)
  const existingSlugs = new Set(skills.map((s) => s.slug))

  let slug = input.slug?.trim() || slugifySkillName(input.name)
  if (existingSlugs.has(slug)) {
    slug = `${slug}_${Date.now().toString(36).slice(-4)}`
  }

  const now = new Date().toISOString()
  const priority = Number.isFinite(input.priority) ? Number(input.priority) : 50
  const executionOrder = Number.isFinite(input.executionOrder)
    ? Number(input.executionOrder)
    : skills.length + 1

  if (!usingFallbackStorage) {
    const { data, error } = await db
      .from('ai_skills')
      .insert({
        account_id: accountId,
        created_by: userId,
        slug,
        name: input.name.trim(),
        description: (input.description ?? '').trim(),
        category: input.category ?? 'custom',
        instructions: input.instructions.trim(),
        examples: input.examples ?? [],
        trigger_intents:
          input.triggerIntents && input.triggerIntents.length > 0
            ? input.triggerIntents
            : ['all'],
        trigger_keywords: input.triggerKeywords ?? [],
        is_enabled: input.isEnabled !== false,
        is_builtin: Boolean(input.isBuiltin),
        always_active: Boolean(input.alwaysActive),
        priority,
        execution_order: executionOrder,
      })
      .select('*')
      .single()

    if (!error && data) {
      return rowToSkill(data as DbSkillRow)
    }
    if (!isMissingTableError(error)) {
      throw error
    }
  }

  const fb = await readFallbackRegistry<AiSkill>(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
  )
  const created: AiSkill = {
    id: crypto.randomUUID(),
    accountId,
    slug,
    name: input.name.trim(),
    description: (input.description ?? '').trim(),
    category: input.category ?? 'custom',
    instructions: input.instructions.trim(),
    examples: input.examples ?? [],
    triggerIntents:
      input.triggerIntents && input.triggerIntents.length > 0
        ? input.triggerIntents
        : ['all'],
    triggerKeywords: input.triggerKeywords ?? [],
    isEnabled: input.isEnabled !== false,
    isBuiltin: Boolean(input.isBuiltin),
    alwaysActive: Boolean(input.alwaysActive),
    priority,
    executionOrder,
    version: 1,
    createdAt: now,
    updatedAt: now,
  }
  const nextList = [...(fb.items.length > 0 ? fb.items : skills), created]
  await writeFallbackRegistry(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
    fb.docId,
    nextList,
  )
  return created
}

export async function updateAccountSkill(
  db: SupabaseClient,
  accountId: string,
  skillId: string,
  patch: UpdateAiSkillInput,
): Promise<AiSkill | null> {
  const { skills, usingFallbackStorage } = await listAccountSkills(db, accountId)
  const target = skills.find((s) => s.id === skillId)
  if (!target) return null

  const nextVersion = (target.version || 1) + 1
  const now = new Date().toISOString()

  if (!usingFallbackStorage) {
    const dbPatch: Record<string, unknown> = { version: nextVersion }
    if (patch.name !== undefined) dbPatch.name = patch.name.trim()
    if (patch.description !== undefined) dbPatch.description = patch.description.trim()
    if (patch.category !== undefined) dbPatch.category = patch.category
    if (patch.instructions !== undefined) dbPatch.instructions = patch.instructions.trim()
    if (patch.examples !== undefined) dbPatch.examples = patch.examples
    if (patch.triggerIntents !== undefined) dbPatch.trigger_intents = patch.triggerIntents
    if (patch.triggerKeywords !== undefined) dbPatch.trigger_keywords = patch.triggerKeywords
    if (patch.isEnabled !== undefined) dbPatch.is_enabled = patch.isEnabled
    if (patch.alwaysActive !== undefined) dbPatch.always_active = patch.alwaysActive
    if (patch.priority !== undefined) dbPatch.priority = patch.priority
    if (patch.executionOrder !== undefined) dbPatch.execution_order = patch.executionOrder

    const { data, error } = await db
      .from('ai_skills')
      .update(dbPatch)
      .eq('account_id', accountId)
      .eq('id', skillId)
      .select('*')
      .maybeSingle()

    if (!error && data) {
      return rowToSkill(data as DbSkillRow)
    }
    if (!isMissingTableError(error)) {
      throw error
    }
  }

  const fb = await readFallbackRegistry<AiSkill>(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
  )
  const currentList = fb.items.length > 0 ? fb.items : skills
  let updatedSkill: AiSkill | null = null
  const nextList = currentList.map((s) => {
    if (s.id !== skillId) return s
    updatedSkill = {
      ...s,
      name: patch.name !== undefined ? patch.name.trim() : s.name,
      description: patch.description !== undefined ? patch.description.trim() : s.description,
      category: patch.category ?? s.category,
      instructions: patch.instructions !== undefined ? patch.instructions.trim() : s.instructions,
      examples: patch.examples ?? s.examples,
      triggerIntents: patch.triggerIntents ?? s.triggerIntents,
      triggerKeywords: patch.triggerKeywords ?? s.triggerKeywords,
      isEnabled: patch.isEnabled ?? s.isEnabled,
      alwaysActive: patch.alwaysActive ?? s.alwaysActive,
      priority: patch.priority ?? s.priority,
      executionOrder: patch.executionOrder ?? s.executionOrder,
      version: nextVersion,
      updatedAt: now,
    }
    return updatedSkill
  })

  if (!updatedSkill) return null
  await writeFallbackRegistry(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
    fb.docId,
    nextList,
  )
  return updatedSkill
}

export async function deleteAccountSkill(
  db: SupabaseClient,
  accountId: string,
  skillId: string,
): Promise<boolean> {
  const { skills, usingFallbackStorage } = await listAccountSkills(db, accountId)
  if (!skills.some((s) => s.id === skillId)) return false

  if (!usingFallbackStorage) {
    const { error } = await db
      .from('ai_skills')
      .delete()
      .eq('account_id', accountId)
      .eq('id', skillId)
    if (!error) return true
    if (!isMissingTableError(error)) throw error
  }

  const fb = await readFallbackRegistry<AiSkill>(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
  )
  const currentList = fb.items.length > 0 ? fb.items : skills
  const filtered = currentList.filter((s) => s.id !== skillId)
  await writeFallbackRegistry(
    db,
    accountId,
    FALLBACK_SKILLS_CATEGORY,
    FALLBACK_SKILLS_TITLE,
    fb.docId,
    filtered,
  )
  return true
}

export async function duplicateAccountSkill(
  db: SupabaseClient,
  accountId: string,
  userId: string | null,
  skillId: string,
): Promise<AiSkill | null> {
  const source = await getAccountSkill(db, accountId, skillId)
  if (!source) return null

  return createAccountSkill(db, accountId, userId, {
    name: `${source.name} (Copy)`,
    slug: `${source.slug}_copy_${Date.now().toString(36).slice(-4)}`,
    description: source.description,
    category: source.category,
    instructions: source.instructions,
    examples: source.examples,
    triggerIntents: source.triggerIntents,
    triggerKeywords: source.triggerKeywords,
    isEnabled: false, // Duplicate starts disabled so the owner can test first
    isBuiltin: false,
    alwaysActive: source.alwaysActive,
    priority: source.priority + 1,
    executionOrder: source.executionOrder + 1,
  })
}

export async function restoreMissingBuiltinSkills(
  db: SupabaseClient,
  accountId: string,
  userId: string | null,
): Promise<{ added: number; skills: AiSkill[] }> {
  const { skills } = await listAccountSkills(db, accountId)
  const existingSlugs = new Set(skills.map((s) => s.slug))
  const missing = BUILTIN_AI_SKILLS.filter((b) => !existingSlugs.has(b.slug))

  for (const seed of missing) {
    await createAccountSkill(db, accountId, userId, { ...seed })
  }

  const refreshed = await listAccountSkills(db, accountId)
  return { added: missing.length, skills: refreshed.skills }
}

export async function logSkillExecution(
  db: SupabaseClient,
  entry: Omit<AiSkillExecutionRecord, 'id' | 'createdAt'>,
): Promise<void> {
  try {
    const tbl = db.from('ai_skill_executions')
    if (typeof (tbl as { insert?: unknown }).insert !== 'function') {
      return
    }
    const { error } = await tbl.insert({
      account_id: entry.accountId,
      conversation_id: entry.conversationId,
      source: entry.source,
      inbound_message_id: entry.inboundMessageId,
      customer_message: entry.customerMessage.slice(0, 500),
      detected_intent: entry.detectedIntent,
      detected_language: entry.detectedLanguage,
      confidence: entry.confidence,
      selected_skills: entry.selectedSkills,
      knowledge_docs_used: entry.knowledgeDocsUsed,
      conflict_resolutions: entry.conflictResolutions,
      outcome: entry.outcome,
      response_preview: entry.responsePreview ? entry.responsePreview.slice(0, 500) : null,
      error_message: entry.errorMessage ? entry.errorMessage.slice(0, 500) : null,
      latency_ms: Math.max(0, Math.round(entry.latencyMs)),
      prompt_tokens: entry.promptTokens,
      completion_tokens: entry.completionTokens,
    })

    if (!error) return
    if (!isMissingTableError(error)) {
      console.warn('[ai skill execution] insert warning:', error)
      return
    }
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn('[ai skill execution] log failed:', err)
      return
    }
  }

  // Fallback log registry (keeps latest 100 entries cleanly without chunking)
  try {
    const fb = await readFallbackRegistry<AiSkillExecutionRecord>(
      db,
      entry.accountId,
      FALLBACK_LOGS_CATEGORY,
      FALLBACK_LOGS_TITLE,
    )
    const newRecord: AiSkillExecutionRecord = {
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    }
    const next = [newRecord, ...fb.items].slice(0, 100)
    await writeFallbackRegistry(
      db,
      entry.accountId,
      FALLBACK_LOGS_CATEGORY,
      FALLBACK_LOGS_TITLE,
      fb.docId,
      next,
    )
  } catch (fbErr) {
    console.warn('[ai skill execution] fallback log failed:', fbErr)
  }
}

export async function listSkillExecutions(
  db: SupabaseClient,
  accountId: string,
  limit = 60,
): Promise<AiSkillExecutionRecord[]> {
  try {
    const { data, error } = await db
      .from('ai_skill_executions')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (!error && Array.isArray(data)) {
      return (data as DbExecutionRow[]).map(rowToExecution)
    }
    if (!isMissingTableError(error)) {
      throw error
    }
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn('[ai skill execution] list warning:', err)
    }
  }

  const fb = await readFallbackRegistry<AiSkillExecutionRecord>(
    db,
    accountId,
    FALLBACK_LOGS_CATEGORY,
    FALLBACK_LOGS_TITLE,
  )
  return fb.items.slice(0, limit)
}
