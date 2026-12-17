import { NextRequest, NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { isRecipientBlocked } from '@/lib/inbox/blocking'
import { findOrCreateContact } from '@/lib/api/v1/contacts'
import { parseInternationalPhone, normalizePhone } from '@/lib/whatsapp/phone-utils'
import { sendMessageToConversation, SendMessageError } from '@/lib/whatsapp/send-message'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

const WINDOW_MS = 24 * 60 * 60 * 1000

function isWindowOpen(lastInboundAt?: string | null): boolean {
  if (!lastInboundAt) return false
  const ms = new Date(lastInboundAt).getTime()
  return Number.isFinite(ms) && Date.now() - ms < WINDOW_MS
}

async function resolveOrOpenConversation(
  accountId: string,
  userId: string,
  contactId: string,
) {
  const admin = supabaseAdmin()
  const nowIso = new Date().toISOString()

  const { data: existing } = await admin
    .from('conversations')
    .select('id, status, is_blocked, is_hidden, last_inbound_at')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existing) {
    // Ensure conversation is visible in Open Inbox when sending manually
    if (existing.is_hidden || existing.status !== 'open') {
      await admin
        .from('conversations')
        .update({
          status: 'open',
          is_hidden: false,
          hidden_type: null,
          hidden_at: null,
          hidden_reason: null,
          pre_hide_status: null,
          closed_at: null,
          last_activity_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', existing.id)
        .eq('is_blocked', false)
    }
    return existing
  }

  const { data: created, error } = await admin
    .from('conversations')
    .insert({
      account_id: accountId,
      user_id: userId,
      contact_id: contactId,
      status: 'open',
      last_activity_at: nowIso,
    })
    .select('id, status, is_blocked, is_hidden, last_inbound_at')
    .single()

  if (error || !created) {
    throw new Error(error?.message || 'Failed to create conversation')
  }
  return created
}

/**
 * GET /api/inbox/start-chat
 * Validates a manual phone number or existing contact, inspects block status,
 * checks 24h WhatsApp customer service window, and confirms WhatsApp setup.
 */
export async function GET(request: NextRequest) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const admin = supabaseAdmin()

    const rawPhone = request.nextUrl.searchParams.get('phone')?.trim() || ''
    const contactIdParam = request.nextUrl.searchParams.get('contactId')?.trim() || ''

    const { data: waConfig } = await supabase
      .from('whatsapp_config')
      .select('id, status')
      .eq('account_id', accountId)
      .maybeSingle()

    const whatsappConnected = Boolean(waConfig)

    if (contactIdParam) {
      const { data: contact } = await supabase
        .from('contacts')
        .select('id, name, phone, phone_normalized, is_blocked')
        .eq('id', contactIdParam)
        .eq('account_id', accountId)
        .maybeSingle()

      if (!contact) {
        return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
      }

      const blocked =
        Boolean(contact.is_blocked) ||
        (await isRecipientBlocked(admin, accountId, {
          contactId: contact.id,
          phone: contact.phone,
        }))

      const { data: conv } = await admin
        .from('conversations')
        .select('id, status, last_inbound_at, is_blocked')
        .eq('account_id', accountId)
        .eq('contact_id', contact.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      return NextResponse.json({
        validPhone: true,
        normalizedPhone: contact.phone_normalized || normalizePhone(contact.phone),
        blocked: blocked || Boolean(conv?.is_blocked),
        contact,
        conversationId: conv?.id ?? null,
        windowOpen: isWindowOpen(conv?.last_inbound_at),
        whatsappConnected,
      })
    }

    if (!rawPhone) {
      return NextResponse.json({
        validPhone: false,
        normalizedPhone: '',
        blocked: false,
        contact: null,
        conversationId: null,
        windowOpen: false,
        whatsappConnected,
      })
    }

    const normalized = parseInternationalPhone(rawPhone)
    if (!normalized) {
      return NextResponse.json({
        validPhone: false,
        normalizedPhone: '',
        blocked: false,
        contact: null,
        conversationId: null,
        windowOpen: false,
        whatsappConnected,
      })
    }

    const blocked = await isRecipientBlocked(admin, accountId, { phone: normalized })

    const { data: existingContact } = await admin
      .from('contacts')
      .select('id, name, phone, phone_normalized, is_blocked')
      .eq('account_id', accountId)
      .eq('phone_normalized', normalized)
      .maybeSingle()

    let convRow: { id: string; last_inbound_at: string | null; is_blocked?: boolean } | null = null
    if (existingContact?.id) {
      const { data: conv } = await admin
        .from('conversations')
        .select('id, last_inbound_at, is_blocked')
        .eq('account_id', accountId)
        .eq('contact_id', existingContact.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      convRow = conv ?? null
    }

    return NextResponse.json({
      validPhone: true,
      normalizedPhone: normalized,
      blocked: blocked || Boolean(existingContact?.is_blocked) || Boolean(convRow?.is_blocked),
      contact: existingContact ?? null,
      conversationId: convRow?.id ?? null,
      windowOpen: isWindowOpen(convRow?.last_inbound_at),
      whatsappConnected,
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/**
 * POST /api/inbox/start-chat
 * Starts a conversation with a new phone number or existing contact from
 * Contacts or Inbox, enforces block & 24h template rules, sends via the
 * real WhatsApp Cloud API, saves contact + conversation, and returns
 * the Open Inbox conversation id.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`send:${userId}`, RATE_LIMITS.send)
    if (!limit.success) {
      return rateLimitResponse(limit)
    }

    const body = (await request.json().catch(() => ({}))) as {
      phone?: string
      name?: string
      contactId?: string
      messageType?: string
      contentText?: string | null
      mediaUrl?: string | null
      filename?: string | null
      templateName?: string | null
      templateLanguage?: string | null
      templateParams?: string[]
      templateMessageParams?: unknown
    }

    const admin = supabaseAdmin()
    const trimmedName = body.name?.trim() || undefined
    let targetContactId = body.contactId?.trim() || ''
    let targetPhone = ''

    if (targetContactId) {
      const { data: contact } = await admin
        .from('contacts')
        .select('id, phone, phone_normalized, name, is_blocked')
        .eq('id', targetContactId)
        .eq('account_id', accountId)
        .maybeSingle()

      if (!contact) {
        return NextResponse.json({ error: 'Selected contact not found' }, { status: 404 })
      }
      targetPhone = contact.phone || contact.phone_normalized || ''
      if (trimmedName && !contact.name) {
        await admin
          .from('contacts')
          .update({ name: trimmedName, updated_at: new Date().toISOString() })
          .eq('id', contact.id)
      }
    } else {
      const rawPhone = body.phone?.trim() || ''
      const parsed = parseInternationalPhone(rawPhone)
      if (!parsed) {
        return NextResponse.json(
          {
            error:
              'Please enter a valid international phone number including country code (e.g. +919876543210 or +14155550123)',
          },
          { status: 400 },
        )
      }
      targetPhone = `+${parsed}`
    }

    // Check blocked BEFORE creating any new contact row
    if (
      await isRecipientBlocked(admin, accountId, {
        contactId: targetContactId || null,
        phone: targetPhone,
      })
    ) {
      return NextResponse.json(
        { error: 'Cannot message a blocked contact or phone number' },
        { status: 403 },
      )
    }

    // Ensure WhatsApp provider is configured before mutating contact state
    const { data: waConfig } = await supabase
      .from('whatsapp_config')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!waConfig) {
      return NextResponse.json(
        { error: 'WhatsApp is not connected. Configure your WhatsApp account in Settings first.' },
        { status: 400 },
      )
    }

    // Check 24-hour customer service window BEFORE creating a brand new contact if possible
    const messageType = body.messageType?.trim() || (body.templateName ? 'template' : 'text')

    let existingConvLastInbound: string | null = null
    if (targetContactId) {
      const { data: existingConv } = await admin
        .from('conversations')
        .select('last_inbound_at')
        .eq('account_id', accountId)
        .eq('contact_id', targetContactId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      existingConvLastInbound = existingConv?.last_inbound_at ?? null
    } else {
      const normalized = normalizePhone(targetPhone)
      const { data: matchedContact } = await admin
        .from('contacts')
        .select('id')
        .eq('account_id', accountId)
        .eq('phone_normalized', normalized)
        .maybeSingle()

      if (matchedContact?.id) {
        targetContactId = matchedContact.id
        const { data: existingConv } = await admin
          .from('conversations')
          .select('last_inbound_at')
          .eq('account_id', accountId)
          .eq('contact_id', matchedContact.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        existingConvLastInbound = existingConv?.last_inbound_at ?? null
      }
    }

    if (messageType !== 'template' && !isWindowOpen(existingConvLastInbound)) {
      return NextResponse.json(
        {
          code: 'session_window_expired',
          error:
            'WhatsApp requires an approved message template when starting a conversation with a new number or outside the 24-hour customer service window.',
        },
        { status: 409 },
      )
    }

    // Resolve or create contact
    let createdNewContact = false
    if (!targetContactId) {
      const resolved = await findOrCreateContact(admin, accountId, userId, {
        phone: targetPhone,
        name: trimmedName,
      })
      targetContactId = resolved.id
      createdNewContact = Boolean(resolved.created)
    }

    // Resolve or open conversation
    const conversation = await resolveOrOpenConversation(accountId, userId, targetContactId)

    // Send real WhatsApp message via shared core (rejects honestly if Meta fails)
    try {
      const sendResult = await sendMessageToConversation(supabase, accountId, {
        conversationId: conversation.id,
        messageType,
        contentText: body.contentText ?? null,
        mediaUrl: body.mediaUrl ?? null,
        filename: body.filename ?? null,
        templateName: body.templateName ?? null,
        templateLanguage: body.templateLanguage ?? 'en',
        templateParams: Array.isArray(body.templateParams) ? body.templateParams : undefined,
        templateMessageParams: body.templateMessageParams,
        senderId: userId,
      })

      // Ensure human operator mode is set cleanly on newly initiated outbound chat
      await admin
        .from('conversations')
        .update({
          status: 'open',
          is_hidden: false,
          ai_autoreply_disabled: true,
          handling_mode: 'human',
          last_human_activity_at: new Date().toISOString(),
        })
        .eq('id', conversation.id)

      return NextResponse.json({
        success: true,
        contactId: targetContactId,
        createdNewContact,
        conversationId: conversation.id,
        messageId: sendResult.messageId,
        whatsappMessageId: sendResult.whatsappMessageId,
      })
    } catch (sendErr) {
      // Do NOT leave a brand-new contact/empty conversation orphaned if we just created it and Meta rejected immediately
      if (createdNewContact) {
        await admin
          .from('conversations')
          .delete()
          .eq('id', conversation.id)
          .eq('account_id', accountId)
          .then(() => undefined, () => undefined)
        await admin
          .from('contacts')
          .delete()
          .eq('id', targetContactId)
          .eq('account_id', accountId)
          .then(() => undefined, () => undefined)
      }
      throw sendErr
    }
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
