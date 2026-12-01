import { describe, expect, it, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  requireRole: vi.fn(),
  engineSendText: vi.fn(),
  state: {
    conv: {
      id: 'conv-1',
      contact_id: 'contact-1',
      ai_autoreply_disabled: false,
      handling_mode: 'ai',
      assigned_agent_id: null as string | null,
      ai_handoff_summary: null as string | null,
    },
    businessPrompt:
      'তুমি প্রিয়া, "সন্ধ্যা এন্টারপ্রাইজ" (Sandhya Enterprise)-এর AI Assistant।',
    eventsInserted: [] as Record<string, unknown>[],
    messagesInserted: [] as Record<string, unknown>[],
    updateCount: 0,
    atomicUpdateMatches: true,
  },
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: h.requireRole,
  toErrorResponse: (err: unknown) => {
    throw err
  },
}))

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  rateLimitResponse: () => new Response('Rate limited', { status: 429 }),
  RATE_LIMITS: { send: { limit: 100, windowMs: 60_000 } },
}))

vi.mock('@/lib/flows/meta-send', () => ({
  engineSendText: h.engineSendText,
}))

function makeSupabaseMock() {
  return {
    from: (table: string) => {
      if (table === 'conversations') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({ data: { ...h.state.conv }, error: null }),
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: () => ({
              eq: () => {
                const apply = () => {
                  if (!h.state.atomicUpdateMatches) {
                    return Promise.resolve({ data: [], error: null })
                  }
                  h.state.updateCount += 1
                  h.state.conv = {
                    ...h.state.conv,
                    ...payload,
                  } as typeof h.state.conv
                  return Promise.resolve({ data: [{ id: 'conv-1' }], error: null })
                }
                return {
                  or: () => ({
                    select: apply,
                  }),
                  then: (resolve: (v: { error: null }) => void) => {
                    h.state.conv = { ...h.state.conv, ...payload } as typeof h.state.conv
                    resolve({ error: null })
                  },
                }
              },
            }),
          }),
        }
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: { full_name: 'Suman' }, error: null }),
            }),
          }),
        }
      }
      if (table === 'ai_configs') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: { system_prompt: h.state.businessPrompt },
                  error: null,
                }),
            }),
          }),
        }
      }
      if (table === 'accounts') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: { name: 'Sandhya Enterprise' }, error: null }),
            }),
          }),
        }
      }
      if (table === 'whatsapp_config') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: { user_id: 'owner-1' }, error: null }),
            }),
          }),
        }
      }
      if (table === 'conversation_events') {
        return {
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              maybeSingle: () => {
                const stored = {
                  id: `ev-${h.state.eventsInserted.length + 1}`,
                  ...row,
                  created_at: new Date().toISOString(),
                }
                h.state.eventsInserted.push(stored)
                return Promise.resolve({ data: stored, error: null })
              },
            }),
          }),
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () =>
                    Promise.resolve({ data: h.state.eventsInserted, error: null }),
                }),
              }),
            }),
          }),
        }
      }
      if (table === 'messages') {
        return {
          insert: (row: Record<string, unknown>) => {
            h.state.messagesInserted.push(row)
            return Promise.resolve({ error: null })
          },
        }
      }
      return {}
    },
  }
}

vi.mock('@/lib/ai/admin-client', () => ({
  supabaseAdmin: () => makeSupabaseMock(),
}))

import { GET, POST } from './route'

beforeEach(() => {
  const sb = makeSupabaseMock()
  h.requireRole.mockResolvedValue({
    supabase: sb,
    accountId: 'acct-1',
    userId: 'agent-1',
  })
  h.engineSendText.mockReset()
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'wamid-takeover-1' })
  h.state.conv = {
    id: 'conv-1',
    contact_id: 'contact-1',
    ai_autoreply_disabled: false,
    handling_mode: 'ai',
    assigned_agent_id: null,
    ai_handoff_summary: null,
  }
  h.state.eventsInserted = []
  h.state.messagesInserted = []
  h.state.updateCount = 0
  h.state.atomicUpdateMatches = true
})

describe('POST /api/ai/autoreply/[conversationId] — Takeover & Return to AI Notifications', () => {
  it('Take Over sends EXACTLY ONE WhatsApp notification to customer and logs internal CRM event only', async () => {
    const req = new Request('http://localhost/api/ai/autoreply/conv-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paused: true,
        assign_to_me: true,
        idempotency_key: 'click-takeover-1',
      }),
    })

    const res = await POST(req, { params: Promise.resolve({ conversationId: 'conv-1' }) })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.paused).toBe(true)
    expect(json.customerNotified).toBe(true)

    // Exactly ONE WhatsApp customer notification sent
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conv-1',
        contactId: 'contact-1',
        aiGenerated: false,
        text: 'A support agent from Sandhya Enterprise is now available to assist you. Please continue your conversation.',
      }),
    )

    // Internal CRM event stored in conversation_events — NEVER in customer-facing messages
    expect(h.state.messagesInserted).toHaveLength(0)
    expect(h.state.eventsInserted).toHaveLength(1)
    expect(h.state.eventsInserted[0].event_type).toBe('human_takeover_activated')
    expect(h.state.eventsInserted[0].summary).toContain('Takeover activated by Suman')
  })

  it('prevents duplicate Take Over WhatsApp notifications when already Human Active or retried', async () => {
    // First click activates takeover
    const req1 = new Request('http://localhost/api/ai/autoreply/conv-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paused: true,
        assign_to_me: true,
        idempotency_key: 'click-1',
      }),
    })
    await POST(req1, { params: Promise.resolve({ conversationId: 'conv-1' }) })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)

    // Retry with same idempotency_key -> duplicate ignored
    const reqDup = new Request('http://localhost/api/ai/autoreply/conv-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paused: true,
        assign_to_me: true,
        idempotency_key: 'click-1',
      }),
    })
    const resDup = await POST(reqDup, { params: Promise.resolve({ conversationId: 'conv-1' }) })
    const jsonDup = await resDup.json()
    expect(jsonDup.duplicate).toBe(true)
    expect(jsonDup.customerNotified).toBe(false)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)

    // Second click from another tab while already Human Active -> no second notification
    const reqSecondClick = new Request('http://localhost/api/ai/autoreply/conv-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paused: true,
        assign_to_me: true,
        idempotency_key: 'click-2',
      }),
    })
    const resSecond = await POST(reqSecondClick, {
      params: Promise.resolve({ conversationId: 'conv-1' }),
    })
    const jsonSecond = await resSecond.json()
    expect(jsonSecond.alreadyPaused).toBe(true)
    expect(jsonSecond.customerNotified).toBe(false)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('Return to AI sends ZERO customer WhatsApp notifications and logs internal CRM event only', async () => {
    h.state.conv = {
      id: 'conv-1',
      contact_id: 'contact-1',
      ai_autoreply_disabled: true,
      handling_mode: 'human',
      assigned_agent_id: 'agent-1',
      ai_handoff_summary: null,
    }

    const req = new Request('http://localhost/api/ai/autoreply/conv-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paused: false,
        idempotency_key: 'return-to-ai-1',
      }),
    })

    const res = await POST(req, { params: Promise.resolve({ conversationId: 'conv-1' }) })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.paused).toBe(false)
    expect(json.customerNotified).toBe(false)

    // Conversation returned internally to AI mode
    expect(h.state.conv.ai_autoreply_disabled).toBe(false)
    expect(h.state.conv.handling_mode).toBe('ai')
    expect(h.state.conv.assigned_agent_id).toBeNull()

    // ZERO WhatsApp notifications & ZERO customer-facing messages inserted
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.state.messagesInserted).toHaveLength(0)

    // Internal CRM system event logged cleanly
    expect(h.state.eventsInserted).toHaveLength(1)
    expect(h.state.eventsInserted[0].event_type).toBe('returned_to_ai')
    expect(h.state.eventsInserted[0].summary).toContain(
      'Conversation returned to AI Assistant by Suman. AI auto-reply is now active.',
    )
    expect(h.state.eventsInserted[0].customer_notified).toBe(false)
  })

  it('GET /api/ai/autoreply/[conversationId] lists internal CRM events cleanly', async () => {
    const reqPost = new Request('http://localhost/api/ai/autoreply/conv-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: true, idempotency_key: 'ev-fetch-1' }),
    })
    await POST(reqPost, { params: Promise.resolve({ conversationId: 'conv-1' }) })

    const resGet = await GET(new Request('http://localhost/api/ai/autoreply/conv-1'), {
      params: Promise.resolve({ conversationId: 'conv-1' }),
    })
    const jsonGet = await resGet.json()
    expect(resGet.status).toBe(200)
    expect(jsonGet.events).toHaveLength(1)
    expect(jsonGet.events[0].eventType).toBe('human_takeover_activated')
  })
})
