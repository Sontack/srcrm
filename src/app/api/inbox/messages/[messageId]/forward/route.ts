import { NextRequest, NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { isRecipientBlocked } from '@/lib/inbox/blocking'
import { sendMessageToConversation, SendMessageError } from '@/lib/whatsapp/send-message'
import { findOrCreateContact } from '@/lib/api/v1/contacts'
import { normalizePhone, parseInternationalPhone } from '@/lib/whatsapp/phone-utils'

type RouteParams = { params: Promise<{ messageId: string }> }

const WINDOW_MS = 24 * 60 * 60 * 1000

function isSessionWindowOpen(lastInboundAt?: string | null): boolean {
  if (!lastInboundAt) return false
  const ts = new Date(lastInboundAt).getTime()
  return Number.isFinite(ts) && Date.now() - ts < WINDOW_MS
}

async function findOrCreateConversationForContact(
  accountId: string,
  userId: string,
  contactId: string,
) {
  const admin = supabaseAdmin()
  const { data: existing } = await admin
    .from('conversations')
    .select('id, status, is_blocked, is_hidden, last_inbound_at')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existing) return existing

  const { data: created, error } = await admin
    .from('conversations')
    .insert({
      account_id: accountId,
      user_id: userId,
      contact_id: contactId,
      status: 'open',
      last_activity_at: new Date().toISOString(),
    })
    .select('id, status, is_blocked, is_hidden, last_inbound_at')
    .single()

  if (error || !created) {
    throw new Error(error?.message || 'Failed creating target conversation')
  }
  return created
}

/**
 * GET /api/inbox/messages/[messageId]/forward
 * Returns forwarding history for a source message and optionally inspects a
 * target contact/phone for block state and 24-hour WhatsApp session status.
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { messageId } = await params
    const { supabase, accountId } = await requireRole('viewer')

    const { data: msg } = await supabase
      .from('messages')
      .select('id, conversation_id')
      .eq('id', messageId)
      .maybeSingle()

    if (!msg) {
      return NextResponse.json({ error: 'Message not found' }, { status: 404 })
    }

    const { data: msgConv } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', msg.conversation_id)
      .eq('account_id', accountId)
      .maybeSingle()

    if (!msgConv) {
      return NextResponse.json({ error: 'Message not found' }, { status: 404 })
    }

    const { data: forwards } = await supabase
      .from('message_forwards')
      .select('*')
      .eq('source_message_id', messageId)
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(20)

    const targetContactId = request.nextUrl.searchParams.get('targetContactId')
    const targetPhone = request.nextUrl.searchParams.get('targetPhone')

    let targetStatus: {
      blocked: boolean
      windowOpen: boolean
      contactId?: string | null
      conversationId?: string | null
    } | null = null

    if (targetContactId || targetPhone) {
      const admin = supabaseAdmin()
      const blocked = await isRecipientBlocked(admin, accountId, {
        contactId: targetContactId,
        phone: targetPhone,
      })

      let resolvedContactId = targetContactId
      if (!resolvedContactId && targetPhone) {
        const norm = normalizePhone(targetPhone)
        if (norm) {
          const { data: c } = await admin
            .from('contacts')
            .select('id')
            .eq('account_id', accountId)
            .eq('phone_normalized', norm)
            .maybeSingle()
          resolvedContactId = c?.id ?? null
        }
      }

      let convRow: { id: string; last_inbound_at: string | null } | null = null
      if (resolvedContactId) {
        const { data: conv } = await admin
          .from('conversations')
          .select('id, last_inbound_at')
          .eq('account_id', accountId)
          .eq('contact_id', resolvedContactId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        convRow = conv ?? null
      }

      targetStatus = {
        blocked,
        windowOpen: isSessionWindowOpen(convRow?.last_inbound_at),
        contactId: resolvedContactId,
        conversationId: convRow?.id ?? null,
      }
    }

    return NextResponse.json({
      forwards: forwards ?? [],
      targetStatus,
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/**
 * POST /api/inbox/messages/[messageId]/forward
 * Forwards an existing message (text, image, document, audio, video, location)
 * to a target CRM contact, conversation, or manual phone number while
 * enforcing block checks, 24h session window rules, and saving audit metadata.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { messageId } = await params
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as {
      targetConversationId?: string
      targetContactId?: string
      targetPhone?: string
      templateName?: string
      templateLanguage?: string
      templateParams?: string[]
      note?: string
    }

    const admin = supabaseAdmin()

    // 1. Load source message + verify source conversation belongs to account
    const { data: sourceMsg, error: srcErr } = await admin
      .from('messages')
      .select(
        'id, conversation_id, sender_type, content_type, content_text, media_url, media_type, template_name, interactive_payload',
      )
      .eq('id', messageId)
      .maybeSingle()

    if (srcErr || !sourceMsg) {
      return NextResponse.json({ error: 'Source message not found' }, { status: 404 })
    }

    const { data: sourceConv } = await admin
      .from('conversations')
      .select('id, account_id, contact:contacts(id, name, phone)')
      .eq('id', sourceMsg.conversation_id)
      .eq('account_id', accountId)
      .maybeSingle()

    if (!sourceConv) {
      return NextResponse.json({ error: 'Source message not found' }, { status: 404 })
    }

    const srcContactRel = sourceConv.contact
    const srcContact = Array.isArray(srcContactRel) ? srcContactRel[0] : srcContactRel

    const originalSenderLabel =
      sourceMsg.sender_type === 'customer'
        ? srcContact?.name || srcContact?.phone || 'Customer'
        : sourceMsg.sender_type === 'bot'
          ? 'AI Assistant'
          : 'Team Agent'

    // 2. Resolve target contact & conversation
    let targetConversation: {
      id: string
      status?: string
      is_blocked?: boolean | null
      is_hidden?: boolean | null
      last_inbound_at?: string | null
    } | null = null
    let targetContactId: string | null = null
    let targetPhone = ''

    if (body.targetConversationId) {
      const { data: conv } = await admin
        .from('conversations')
        .select('id, contact_id, status, is_blocked, is_hidden, last_inbound_at, contact:contacts(id, phone, phone_normalized, wa_user_id)')
        .eq('id', body.targetConversationId)
        .eq('account_id', accountId)
        .maybeSingle()

      if (!conv) {
        return NextResponse.json({ error: 'Target conversation not found' }, { status: 404 })
      }
      targetConversation = conv
      targetContactId = conv.contact_id
      const targetContactRel = Array.isArray(conv.contact) ? conv.contact[0] : conv.contact
      targetPhone = targetContactRel?.phone || targetContactRel?.phone_normalized || ''
    } else if (body.targetContactId) {
      const { data: contact } = await admin
        .from('contacts')
        .select('id, phone, phone_normalized, is_blocked')
        .eq('id', body.targetContactId)
        .eq('account_id', accountId)
        .maybeSingle()

      if (!contact) {
        return NextResponse.json({ error: 'Target contact not found' }, { status: 404 })
      }
      targetContactId = contact.id
      targetPhone = contact.phone || contact.phone_normalized || ''
      targetConversation = await findOrCreateConversationForContact(
        accountId,
        userId,
        contact.id,
      )
    } else if (body.targetPhone?.trim()) {
      const parsed = parseInternationalPhone(body.targetPhone.trim())
      if (!parsed) {
        return NextResponse.json(
          {
            error:
              'Enter a valid international phone number including country code (e.g. +14155550123)',
          },
          { status: 400 },
        )
      }

      // Check block list BEFORE auto-creating contact so blocked manual numbers never create noise
      if (await isRecipientBlocked(admin, accountId, { phone: parsed })) {
        return NextResponse.json(
          { error: 'Cannot forward messages to a blocked phone number' },
          { status: 403 },
        )
      }

      const resolved = await findOrCreateContact(admin, accountId, userId, {
        phone: `+${parsed}`,
      })
      targetContactId = resolved.id
      targetPhone = `+${parsed}`
      targetConversation = await findOrCreateConversationForContact(
        accountId,
        userId,
        resolved.id,
      )
    } else {
      return NextResponse.json(
        { error: 'Select a target contact or enter a phone number' },
        { status: 400 },
      )
    }

    // 3. Enforce block check on resolved target
    const targetBlocked =
      Boolean(targetConversation.is_blocked) ||
      (await isRecipientBlocked(admin, accountId, {
        conversationId: targetConversation.id,
        contactId: targetContactId,
        phone: targetPhone,
      }))

    if (targetBlocked) {
      return NextResponse.json(
        { error: 'Cannot forward messages to a blocked contact or phone number' },
        { status: 403 },
      )
    }

    // 4. Determine message payload & enforce 24-hour Meta session window rule
    const windowOpen = isSessionWindowOpen(targetConversation.last_inbound_at)
    const useTemplate = Boolean(body.templateName?.trim())

    if (!windowOpen && !useTemplate) {
      return NextResponse.json(
        {
          code: 'session_window_expired',
          error:
            'This recipient is outside the 24-hour WhatsApp session window. Select an approved template to forward this message.',
        },
        { status: 409 },
      )
    }

    let messageType = sourceMsg.content_type
    let contentText = sourceMsg.content_text ?? null
    let mediaUrl = sourceMsg.media_url ?? null

    if (mediaUrl && mediaUrl.startsWith('/')) {
      mediaUrl = `${request.nextUrl.origin}${mediaUrl}`
    }

    const notePrefix = body.note?.trim() ? `${body.note.trim()}\n\n` : ''

    if (useTemplate) {
      messageType = 'template'
    } else if (messageType === 'template' || messageType === 'interactive' || messageType === 'location') {
      messageType = 'text'
      mediaUrl = null
      const fallbackText =
        contentText ||
        (sourceMsg.interactive_payload &&
        typeof (sourceMsg.interactive_payload as { body?: string }).body === 'string'
          ? (sourceMsg.interactive_payload as { body: string }).body
          : `[Forwarded ${sourceMsg.content_type}]`)
      contentText = `${notePrefix}${fallbackText}`
    } else if (messageType === 'text') {
      contentText = `${notePrefix}${contentText || ''}`.trim()
      if (!contentText) {
        return NextResponse.json(
          { error: 'Cannot forward an empty message' },
          { status: 400 },
        )
      }
    } else {
      // image, document, audio, video
      if (!mediaUrl) {
        if (contentText) {
          messageType = 'text'
          contentText = `${notePrefix}${contentText}`
        } else {
          return NextResponse.json(
            { error: 'Original attachment URL is unavailable to forward' },
            { status: 400 },
          )
        }
      } else if (notePrefix) {
        contentText = `${notePrefix}${contentText || ''}`.trim()
      }
    }

    // 5. Send via shared Meta send core (persists `messages` row with `is_forwarded = true`)
    const sendResult = await sendMessageToConversation(supabase, accountId, {
      conversationId: targetConversation.id,
      messageType,
      contentText,
      mediaUrl,
      templateName: body.templateName?.trim() || null,
      templateLanguage: body.templateLanguage?.trim() || 'en',
      templateParams: Array.isArray(body.templateParams) ? body.templateParams : undefined,
      senderId: userId,
      isForwarded: true,
      forwardedFromMessageId: sourceMsg.id,
      forwardedFromConversationId: sourceMsg.conversation_id,
      forwardedFromSender: originalSenderLabel,
    })

    // 6. Store forwarding audit trail
    const preview = (contentText || `[${messageType}]`).slice(0, 240)
    await admin
      .from('message_forwards')
      .insert({
        account_id: accountId,
        source_message_id: sourceMsg.id,
        source_conversation_id: sourceMsg.conversation_id,
        target_conversation_id: targetConversation.id,
        target_message_id: sendResult.messageId,
        target_contact_id: targetContactId,
        target_phone: targetPhone || 'unknown',
        forwarded_by: userId,
        content_type: messageType,
        content_preview: preview,
        media_url: mediaUrl,
      })
      .then(() => undefined, () => undefined)

    return NextResponse.json({
      success: true,
      messageId: sendResult.messageId,
      whatsappMessageId: sendResult.whatsappMessageId,
      targetConversationId: targetConversation.id,
      targetContactId,
      targetPhone,
    })
  } catch (error) {
    if (error instanceof SendMessageError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      )
    }
    return toErrorResponse(error)
  }
}
