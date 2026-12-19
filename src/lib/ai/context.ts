import type { SupabaseClient } from '@supabase/supabase-js'
import type { ChatMessage } from './types'
import { aiContextMessageLimit } from './defaults'
import { isInternalCrmSystemMessage } from './intent-analyzer'
import { extractAiContextText } from '@/lib/whatsapp/inbound-message-parser'
import type { Message } from '@/types'

type DbMessage = Pick<
  Message,
  'sender_type' | 'content_type' | 'content_text' | 'is_deleted' | 'message_metadata'
>

/**
 * Fetch the last N messages of a conversation and map them to the
 * provider-neutral chat shape. Includes text, media captions, locations,
 * shared contacts, and catalog orders while excluding deleted, system,
 * internal CRM, and unsupported placeholder rows.
 */
export async function buildConversationContext(
  db: SupabaseClient,
  conversationId: string,
  limit: number = aiContextMessageLimit(),
): Promise<ChatMessage[]> {
  const { data, error } = await db
    .from('messages')
    .select('sender_type, content_type, content_text, is_deleted, message_metadata')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) throw error

  const rows = ((data ?? []) as DbMessage[]).reverse()
  const out: ChatMessage[] = []
  for (const m of rows) {
    if (m.content_text && isInternalCrmSystemMessage(m.content_text)) continue
    const text = extractAiContextText(m)
    if (!text) continue
    out.push({
      role: m.sender_type === 'customer' ? 'user' : 'assistant',
      content: text,
    })
  }
  return out
}
