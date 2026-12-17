import type { SupabaseClient } from '@supabase/supabase-js'
import { engineSendText } from '@/lib/flows/meta-send'

export type ConversationEventType =
  | 'human_takeover_activated'
  | 'returned_to_ai'
  | 'human_inactivity_returned_to_ai'
  | 'takeover_request_dismissed'
  | 'customer_requested_takeover'

export interface InternalConversationEvent {
  id: string
  accountId: string
  conversationId: string
  actorUserId: string | null
  actorName: string | null
  eventType: ConversationEventType
  idempotencyKey: string | null
  summary: string
  customerNotified: boolean
  metadata: Record<string, unknown>
  createdAt: string
}

interface DbEventRow {
  id: string
  account_id: string
  conversation_id: string
  actor_user_id: string | null
  actor_name: string | null
  event_type: ConversationEventType
  idempotency_key: string | null
  summary: string
  customer_notified: boolean
  metadata: Record<string, unknown> | null
  created_at: string
}

const FALLBACK_EVENTS_CATEGORY = '_ai_conv_events'
const FALLBACK_TITLE_PREFIX = '__conv_events__'

function isMissingRelationError(err: unknown): boolean {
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

function rowToEvent(row: DbEventRow): InternalConversationEvent {
  return {
    id: row.id,
    accountId: row.account_id,
    conversationId: row.conversation_id,
    actorUserId: row.actor_user_id,
    actorName: row.actor_name,
    eventType: row.event_type,
    idempotencyKey: row.idempotency_key,
    summary: row.summary,
    customerNotified: Boolean(row.customer_notified),
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  }
}

/**
 * Extracts a clean customer-facing business display name from the account's
 * AI system prompt or workspace account record, defaulting safely.
 */
export async function resolveBusinessDisplayName(
  db: SupabaseClient,
  accountId: string,
): Promise<string> {
  try {
    const [{ data: aiCfg }, { data: account }] = await Promise.all([
      db
        .from('ai_configs')
        .select('system_prompt')
        .eq('account_id', accountId)
        .maybeSingle(),
      db.from('accounts').select('name').eq('id', accountId).maybeSingle(),
    ])

    const prompt = (aiCfg as { system_prompt?: string | null } | null)?.system_prompt ?? ''
    // Prefer explicit parenthetical English/branded business name e.g. `"সন্ধ্যা এন্টারপ্রাইজ" (Sandhya Enterprise)`
    const parenMatch = prompt.match(/["“][^"”]+["”]\s*\(([A-Za-z0-9 &._'-]{3,60})\)/)
    if (parenMatch?.[1]) return parenMatch[1].trim()

    // Check quoted brand name in prompt
    const forMatch = prompt.match(/Official AI[^"]*for\s+["“]([^"”]+)["”]/i)
    if (forMatch?.[1]) return forMatch[1].trim()

    const acctName = (account as { name?: string | null } | null)?.name?.trim()
    if (acctName) return acctName
  } catch {
    // non-fatal
  }

  return 'Our Support Team'
}

export function buildCustomerTakeoverMessage(businessName: string): string {
  const clean = businessName.trim()
  if (!clean || clean.toLowerCase() === 'our support team') {
    return 'A support agent is now available to assist you. Please continue your conversation.'
  }
  return `A support agent from ${clean} is now available to assist you. Please continue your conversation.`
}

/**
 * Records an INTERNAL CRM system event only.
 * Guaranteed NEVER to touch the WhatsApp API or create customer-facing messages.
 * Deduplicates automatically when `idempotencyKey` is supplied.
 */
export async function recordInternalConversationEvent(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    actorUserId?: string | null
    actorName?: string | null
    eventType: ConversationEventType
    idempotencyKey?: string | null
    summary: string
    customerNotified?: boolean
    metadata?: Record<string, unknown>
  },
): Promise<{ recorded: boolean; duplicate: boolean; event: InternalConversationEvent | null }> {
  const {
    accountId,
    conversationId,
    actorUserId = null,
    actorName = null,
    eventType,
    idempotencyKey = null,
    summary,
    customerNotified = false,
    metadata = {},
  } = args

  try {
    const tbl = db.from('conversation_events')
    if (typeof (tbl as { insert?: unknown }).insert === 'function') {
      const { data, error } = await tbl
        .insert({
          account_id: accountId,
          conversation_id: conversationId,
          actor_user_id: actorUserId,
          actor_name: actorName,
          event_type: eventType,
          idempotency_key: idempotencyKey || null,
          summary,
          customer_notified: customerNotified,
          metadata,
        })
        .select('*')
        .maybeSingle()

      if (!error && data) {
        return { recorded: true, duplicate: false, event: rowToEvent(data as DbEventRow) }
      }

      // Unique constraint violation on (conversation_id, idempotency_key) -> deduplicate
      if (error && (error as { code?: string }).code === '23505') {
        return { recorded: false, duplicate: true, event: null }
      }

      if (error && !isMissingRelationError(error)) {
        console.warn('[conversation_events] insert error:', error)
        return { recorded: false, duplicate: false, event: null }
      }
    }
  } catch (err) {
    if (!isMissingRelationError(err)) {
      return { recorded: false, duplicate: false, event: null }
    }
  }

  // Fallback internal storage when migration 065 isn't applied yet (non-chunked, zero messages table impact)
  try {
    const docTitle = `${FALLBACK_TITLE_PREFIX}${conversationId}`
    const { data: existingDoc } = await db
      .from('ai_knowledge_documents')
      .select('id, content')
      .eq('account_id', accountId)
      .eq('category', FALLBACK_EVENTS_CATEGORY)
      .eq('title', docTitle)
      .maybeSingle()

    let list: InternalConversationEvent[] = []
    if (existingDoc) {
      try {
        const parsed = JSON.parse((existingDoc as { content: string }).content)
        if (Array.isArray(parsed)) list = parsed as InternalConversationEvent[]
      } catch {
        list = []
      }
    }

    if (idempotencyKey && list.some((e) => e.idempotencyKey === idempotencyKey)) {
      return { recorded: false, duplicate: true, event: null }
    }

    const newEvent: InternalConversationEvent = {
      id: crypto.randomUUID(),
      accountId,
      conversationId,
      actorUserId,
      actorName,
      eventType,
      idempotencyKey,
      summary,
      customerNotified,
      metadata,
      createdAt: new Date().toISOString(),
    }

    const nextList = [...list, newEvent].slice(-100)
    if (existingDoc) {
      await db
        .from('ai_knowledge_documents')
        .update({ content: JSON.stringify(nextList), updated_at: new Date().toISOString() })
        .eq('id', (existingDoc as { id: string }).id)
    } else {
      await db.from('ai_knowledge_documents').insert({
        account_id: accountId,
        title: docTitle,
        category: FALLBACK_EVENTS_CATEGORY,
        content: JSON.stringify(nextList),
        metadata: { internal: true },
      })
    }
    return { recorded: true, duplicate: false, event: newEvent }
  } catch {
    return { recorded: false, duplicate: false, event: null }
  }
}

export async function listInternalConversationEvents(
  db: SupabaseClient,
  accountId: string,
  conversationId: string,
): Promise<InternalConversationEvent[]> {
  try {
    const { data, error } = await db
      .from('conversation_events')
      .select('*')
      .eq('account_id', accountId)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(100)

    if (!error && Array.isArray(data)) {
      return (data as DbEventRow[]).map(rowToEvent)
    }
    if (error && !isMissingRelationError(error)) {
      throw error
    }
  } catch (err) {
    if (!isMissingRelationError(err)) {
      console.warn('[conversation_events] list error:', err)
      return []
    }
  }

  // Fallback read
  try {
    const { data: existingDoc } = await db
      .from('ai_knowledge_documents')
      .select('content')
      .eq('account_id', accountId)
      .eq('category', FALLBACK_EVENTS_CATEGORY)
      .eq('title', `${FALLBACK_TITLE_PREFIX}${conversationId}`)
      .maybeSingle()

    if (!existingDoc) return []
    const parsed = JSON.parse((existingDoc as { content: string }).content)
    return Array.isArray(parsed) ? (parsed as InternalConversationEvent[]) : []
  } catch {
    return []
  }
}

/**
 * Sends the single customer-facing WhatsApp notification when an agent
 * manually takes over a conversation.
 */
export async function sendTakeoverCustomerNotification(args: {
  accountId: string
  configOwnerUserId: string
  conversationId: string
  contactId: string
  businessName: string
}): Promise<{ sent: boolean; whatsappMessageId?: string; error?: string }> {
  const { accountId, configOwnerUserId, conversationId, contactId, businessName } = args
  const text = buildCustomerTakeoverMessage(businessName)

  try {
    const res = await engineSendText({
      accountId,
      userId: configOwnerUserId,
      conversationId,
      contactId,
      text,
      aiGenerated: false,
    })
    return { sent: true, whatsappMessageId: res.whatsapp_message_id }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn('[takeover] Failed to send WhatsApp customer notification:', msg)
    return { sent: false, error: msg }
  }
}
