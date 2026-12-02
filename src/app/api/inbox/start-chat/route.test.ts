import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  isRecipientBlocked: vi.fn(),
  findOrCreateContact: vi.fn(),
  sendMessageToConversation: vi.fn(),
  adminFrom: vi.fn(),
  userFrom: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (err: unknown) => {
    const e = err as { status?: number; message?: string }
    return new Response(JSON.stringify({ error: e?.message || 'Error' }), {
      status: e?.status || 500,
    })
  },
}))

vi.mock('@/lib/inbox/blocking', () => ({
  isRecipientBlocked: mocks.isRecipientBlocked,
}))

vi.mock('@/lib/api/v1/contacts', () => ({
  findOrCreateContact: mocks.findOrCreateContact,
}))

vi.mock('@/lib/whatsapp/send-message', () => ({
  sendMessageToConversation: mocks.sendMessageToConversation,
  SendMessageError: class SendMessageError extends Error {
    code: string
    status: number
    constructor(code: string, message: string, status: number) {
      super(message)
      this.code = code
      this.status = status
    }
  },
}))

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({ from: mocks.adminFrom }),
}))

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  rateLimitResponse: () => new Response('rate limit', { status: 429 }),
  RATE_LIMITS: { send: {} },
}))

import { GET, POST } from './route'

function chainReturning(result: unknown) {
  const chain: Record<string, unknown> = {
    select: () => chain,
    insert: () => chain,
    update: () => chain,
    delete: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
  }
  return chain
}

describe('/api/inbox/start-chat', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireRole.mockResolvedValue({
      supabase: { from: mocks.userFrom },
      accountId: 'acc-1',
      userId: 'user-1',
    })
    mocks.isRecipientBlocked.mockResolvedValue(false)
  })

  it('validates international phone format on GET', async () => {
    mocks.userFrom.mockImplementation(() =>
      chainReturning({ data: { id: 'wa-1', status: 'connected' }, error: null }),
    )
    const req = new NextRequest('http://localhost/api/inbox/start-chat?phone=123')
    const res = await GET(req)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.validPhone).toBe(false)
    expect(body.whatsappConnected).toBe(true)
  })

  it('blocks messaging to blocked phone numbers with 403', async () => {
    mocks.isRecipientBlocked.mockResolvedValue(true)
    const req = new Request('http://localhost/api/inbox/start-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '+14155550123',
        messageType: 'template',
        templateName: 'welcome',
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(403)
    expect(mocks.sendMessageToConversation).not.toHaveBeenCalled()
  })

  it('requires an approved template outside the 24h customer window (409)', async () => {
    mocks.userFrom.mockImplementation(() =>
      chainReturning({ data: { id: 'wa-1' }, error: null }),
    )
    mocks.adminFrom.mockImplementation(() =>
      chainReturning({ data: null, error: null }),
    )
    const req = new Request('http://localhost/api/inbox/start-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '+14155550123',
        messageType: 'text',
        contentText: 'Hello!',
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.code).toBe('session_window_expired')
  })

  it('creates new contact + open conversation and sends via WhatsApp provider on valid template', async () => {
    mocks.userFrom.mockImplementation(() =>
      chainReturning({ data: { id: 'wa-1' }, error: null }),
    )
    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'contacts') return chainReturning({ data: null, error: null })
      if (table === 'conversations') {
        return chainReturning({ data: { id: 'conv-new', status: 'open' }, error: null })
      }
      return chainReturning({ data: null, error: null })
    })
    mocks.findOrCreateContact.mockResolvedValue({ id: 'contact-new', created: true })
    mocks.sendMessageToConversation.mockResolvedValue({
      messageId: 'msg-1',
      whatsappMessageId: 'wamid.123',
    })

    const req = new Request('http://localhost/api/inbox/start-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '+14155550123',
        name: 'New Prospect',
        messageType: 'template',
        templateName: 'welcome_template',
        templateLanguage: 'en',
        templateParams: ['New Prospect'],
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({
      success: true,
      contactId: 'contact-new',
      conversationId: 'conv-new',
      whatsappMessageId: 'wamid.123',
    })
    expect(mocks.sendMessageToConversation).toHaveBeenCalledTimes(1)
  })
})
