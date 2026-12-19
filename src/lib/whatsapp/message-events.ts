import type { SupabaseClient } from '@supabase/supabase-js';
import type { MessageEditVersion, MessageEventType } from '@/types';

export interface RecordMessageEventArgs {
  accountId: string;
  conversationId: string;
  messageId?: string | null;
  providerMessageId?: string | null;
  eventType: MessageEventType;
  actorType?: 'customer' | 'business' | 'ai' | 'system' | null;
  previousContent?: string | null;
  currentContent?: string | null;
  processingStatus?: 'completed' | 'failed' | 'partial' | 'unsupported';
  metadata?: Record<string, unknown>;
  occurredAt?: string | null;
}

/**
 * Best-effort persistence of a WhatsApp message lifecycle event into
 * `public.message_events`. Never throws — activity logging must never abort
 * webhook ingestion or message sends.
 */
export async function recordMessageEvent(
  db: SupabaseClient,
  args: RecordMessageEventArgs,
): Promise<void> {
  try {
    const { error } = await db.from('message_events').insert({
      account_id: args.accountId,
      conversation_id: args.conversationId,
      message_id: args.messageId ?? null,
      provider_message_id: args.providerMessageId ?? null,
      event_type: args.eventType,
      actor_type: args.actorType ?? null,
      previous_content: args.previousContent ?? null,
      current_content: args.currentContent ?? null,
      processing_status: args.processingStatus ?? 'completed',
      metadata: args.metadata ?? {},
      occurred_at: args.occurredAt || new Date().toISOString(),
    });
    if (error) {
      console.error('[message-events] insert failed:', error.message);
    }
  } catch (err) {
    console.error(
      '[message-events] unexpected failure:',
      err instanceof Error ? err.message : err,
    );
  }
}

export interface VerifiedEditArgs {
  accountId: string;
  conversationId: string;
  originalProviderMessageId: string;
  eventProviderMessageId?: string | null;
  newText: string;
  actorType?: 'customer' | 'business';
  occurredAt: string;
}

export async function applyVerifiedMessageEdit(
  db: SupabaseClient,
  args: VerifiedEditArgs,
): Promise<{ matched: boolean; messageId: string | null }> {
  const { data: existing, error: lookupErr } = await db
    .from('messages')
    .select('id, content_text, edit_history, is_deleted')
    .eq('conversation_id', args.conversationId)
    .eq('message_id', args.originalProviderMessageId)
    .maybeSingle();

  if (lookupErr) {
    console.error('[message-events] edit lookup failed:', lookupErr.message);
    return { matched: false, messageId: null };
  }

  if (!existing) {
    await recordMessageEvent(db, {
      accountId: args.accountId,
      conversationId: args.conversationId,
      messageId: null,
      providerMessageId: args.originalProviderMessageId,
      eventType: 'message_edited',
      actorType: args.actorType ?? 'customer',
      previousContent: null,
      currentContent: args.newText,
      processingStatus: 'partial',
      metadata: {
        reason: 'Original message row was not found in conversation history.',
        eventWamid: args.eventProviderMessageId ?? null,
      },
      occurredAt: args.occurredAt,
    });
    return { matched: false, messageId: null };
  }

  const prevHistory = Array.isArray(existing.edit_history)
    ? (existing.edit_history as MessageEditVersion[])
    : [];

  // Idempotent replay check: if we already recorded this edit event or the text matches cleanly
  const alreadyApplied =
    args.eventProviderMessageId &&
    prevHistory.some((h) => h.wamid === args.eventProviderMessageId);
  if (alreadyApplied) {
    return { matched: true, messageId: existing.id };
  }

  const nextHistory: MessageEditVersion[] = [
    ...prevHistory,
    {
      text: existing.content_text ?? '',
      edited_at: args.occurredAt,
      wamid: args.eventProviderMessageId ?? null,
    },
  ];

  const { error: updateErr } = await db
    .from('messages')
    .update({
      content_text: args.newText,
      is_edited: true,
      edited_at: args.occurredAt,
      edit_history: nextHistory,
    })
    .eq('id', existing.id);

  if (updateErr) {
    console.error('[message-events] edit update failed:', updateErr.message);
    return { matched: true, messageId: existing.id };
  }

  // Update conversation preview if this edited message is the latest message in the thread
  const { data: latestRow } = await db
    .from('messages')
    .select('id')
    .eq('conversation_id', args.conversationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestRow?.id === existing.id) {
    await db
      .from('conversations')
      .update({
        last_message_text: args.newText,
        updated_at: new Date().toISOString(),
      })
      .eq('id', args.conversationId);
  }

  await recordMessageEvent(db, {
    accountId: args.accountId,
    conversationId: args.conversationId,
    messageId: existing.id,
    providerMessageId: args.originalProviderMessageId,
    eventType: 'message_edited',
    actorType: args.actorType ?? 'customer',
    previousContent: existing.content_text ?? null,
    currentContent: args.newText,
    processingStatus: 'completed',
    metadata: {
      eventWamid: args.eventProviderMessageId ?? null,
    },
    occurredAt: args.occurredAt,
  });

  return { matched: true, messageId: existing.id };
}

export interface VerifiedDeleteArgs {
  accountId: string;
  conversationId: string;
  originalProviderMessageId: string;
  eventProviderMessageId?: string | null;
  deletedBy?: 'customer' | 'business' | 'system';
  occurredAt: string;
}

export async function applyVerifiedMessageDelete(
  db: SupabaseClient,
  args: VerifiedDeleteArgs,
): Promise<{ matched: boolean; messageId: string | null }> {
  const actor = args.deletedBy ?? 'customer';
  const { data: existing, error: lookupErr } = await db
    .from('messages')
    .select('id, content_text, is_deleted')
    .eq('conversation_id', args.conversationId)
    .eq('message_id', args.originalProviderMessageId)
    .maybeSingle();

  if (lookupErr) {
    console.error('[message-events] delete lookup failed:', lookupErr.message);
    return { matched: false, messageId: null };
  }

  if (!existing) {
    await recordMessageEvent(db, {
      accountId: args.accountId,
      conversationId: args.conversationId,
      messageId: null,
      providerMessageId: args.originalProviderMessageId,
      eventType: 'message_deleted',
      actorType: actor,
      previousContent: null,
      currentContent: null,
      processingStatus: 'partial',
      metadata: {
        reason: 'Deleted message predated CRM history or target row was not stored.',
        eventWamid: args.eventProviderMessageId ?? null,
      },
      occurredAt: args.occurredAt,
    });
    return { matched: false, messageId: null };
  }

  if (existing.is_deleted) {
    return { matched: true, messageId: existing.id };
  }

  const { error: updateErr } = await db
    .from('messages')
    .update({
      is_deleted: true,
      deleted_at: args.occurredAt,
      deleted_by: actor,
    })
    .eq('id', existing.id);

  if (updateErr) {
    console.error('[message-events] delete update failed:', updateErr.message);
    return { matched: true, messageId: existing.id };
  }

  const deletedLabel =
    actor === 'customer'
      ? '🚫 This message was deleted by the customer.'
      : '🚫 This message was deleted.';

  const { data: latestRow } = await db
    .from('messages')
    .select('id')
    .eq('conversation_id', args.conversationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestRow?.id === existing.id) {
    await db
      .from('conversations')
      .update({
        last_message_text: deletedLabel,
        updated_at: new Date().toISOString(),
      })
      .eq('id', args.conversationId);
  }

  await recordMessageEvent(db, {
    accountId: args.accountId,
    conversationId: args.conversationId,
    messageId: existing.id,
    providerMessageId: args.originalProviderMessageId,
    eventType: 'message_deleted',
    actorType: actor,
    previousContent: existing.content_text ?? null,
    currentContent: null,
    processingStatus: 'completed',
    metadata: {
      eventWamid: args.eventProviderMessageId ?? null,
    },
    occurredAt: args.occurredAt,
  });

  return { matched: true, messageId: existing.id };
}
