import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  HUMAN_INACTIVITY_TIMEOUT_SECONDS,
  HUMAN_TIMEOUT_EVENT_SUMMARY,
  expireHumanTakeoverIfTimedOut,
  hasHumanInactivityTimedOut,
} from './human-takeover-timeout'
import { MessageActions } from '@/components/inbox/message-actions'
import { MessageBubble } from '@/components/inbox/message-bubble'
import type { Message } from '@/types'

vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return {
    ...actual,
    useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
  }
})

describe('3-minute human operator inactivity handover', () => {
  it('treats timestamps strictly >= 180s ago as timed out and < 180s as still active', () => {
    const nowMs = Date.parse('2026-12-17T12:05:00.000Z')
    expect(hasHumanInactivityTimedOut('2026-12-17T12:02:01.000Z', nowMs)).toBe(false)
    expect(hasHumanInactivityTimedOut('2026-12-17T12:02:00.000Z', nowMs)).toBe(true)
    expect(hasHumanInactivityTimedOut(null, nowMs)).toBe(false)
    expect(HUMAN_INACTIVITY_TIMEOUT_SECONDS).toBe(180)
  })

  it('expires only conversations inactive >= 3m, keeps isolated timers per thread, and sends zero WhatsApp messages', async () => {
    const now = new Date('2026-12-17T12:05:00.000Z')
    const rows = [
      {
        id: 'conv-stale',
        account_id: 'acct-1',
        handling_mode: 'human',
        ai_autoreply_disabled: true,
        is_blocked: false,
        assigned_agent_id: 'agent-1',
        last_human_activity_at: '2026-12-17T12:01:30.000Z',
        updated_at: '2026-12-17T12:01:30.000Z',
      },
      {
        id: 'conv-active',
        account_id: 'acct-1',
        handling_mode: 'human',
        ai_autoreply_disabled: true,
        is_blocked: false,
        assigned_agent_id: 'agent-2',
        last_human_activity_at: '2026-12-17T12:03:45.000Z',
        updated_at: '2026-12-17T12:03:45.000Z',
      },
    ]

    const eventsInserted: Record<string, unknown>[] = []
    const messagesInserted: Record<string, unknown>[] = []

    const dbStub = {
      from: (table: string) => {
        if (table === 'conversations') {
          let targetId: string | null = null
          let lteCutoff: string | null = null
          let updatePatch: Record<string, unknown> | null = null

          const chain: Record<string, unknown> = {
            select: () => {
              if (updatePatch) {
                const target = rows.find((r) => r.id === targetId)
                if (
                  !target ||
                  (lteCutoff &&
                    target.last_human_activity_at &&
                    target.last_human_activity_at > lteCutoff)
                ) {
                  return Promise.resolve({ data: [], error: null })
                }
                Object.assign(target, updatePatch)
                return Promise.resolve({
                  data: [{ id: target.id, account_id: target.account_id }],
                  error: null,
                })
              }
              return chain
            },
            or: () => chain,
            eq: (col: string, val: string) => {
              if (col === 'id') targetId = val
              return chain
            },
            lte: (_col: string, val: string) => {
              lteCutoff = val
              return chain
            },
            update: (patch: Record<string, unknown>) => {
              updatePatch = patch
              return chain
            },
            then: (resolve: (v: unknown) => void) =>
              resolve({ data: rows.map((r) => ({ ...r })), error: null }),
          }
          return chain
        }

        if (table === 'conversation_events') {
          return {
            insert: (row: Record<string, unknown>) => {
              eventsInserted.push(row)
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: `ev-${eventsInserted.length}`,
                      ...row,
                      created_at: now.toISOString(),
                    },
                    error: null,
                  }),
                }),
              }
            },
          }
        }

        if (table === 'messages') {
          return {
            insert: async (row: Record<string, unknown>) => {
              messagesInserted.push(row)
              return { error: null }
            },
          }
        }

        return {}
      },
    } as unknown as SupabaseClient

    const result = await expireHumanTakeoverIfTimedOut(dbStub, { now })

    expect(result.expiredIds).toEqual(['conv-stale'])
    expect(rows[0].handling_mode).toBe('ai')
    expect(rows[0].ai_autoreply_disabled).toBe(false)
    expect(rows[0].assigned_agent_id).toBeNull()
    expect(rows[0].last_human_activity_at).toBeNull()

    // Independent conversation with recent human reply must stay in human mode
    expect(rows[1].handling_mode).toBe('human')
    expect(rows[1].ai_autoreply_disabled).toBe(true)

    // Internal CRM event logged, ZERO WhatsApp customer messages created
    expect(eventsInserted).toHaveLength(1)
    expect(eventsInserted[0].event_type).toBe('human_inactivity_returned_to_ai')
    expect(eventsInserted[0].summary).toBe(HUMAN_TIMEOUT_EVENT_SUMMARY)
    expect(eventsInserted[0].customer_notified).toBe(false)
    expect(messagesInserted).toHaveLength(0)
  })

  it('prevents stale timeout sweep from overriding a concurrent newer human reply', async () => {
    const now = new Date('2026-12-17T12:05:00.000Z')
    const staleRow = {
      id: 'conv-race',
      account_id: 'acct-1',
      handling_mode: 'human',
      ai_autoreply_disabled: true,
      is_blocked: false,
      last_human_activity_at: '2026-12-17T12:01:00.000Z',
    }
    let readOnce = false

    const dbStub = {
      from: (table: string) => {
        if (table !== 'conversations') return { insert: async () => ({ error: null }) }
        let lteVal: string | null = null
        let updatePatch: Record<string, unknown> | null = null
        const chain: Record<string, unknown> = {
          select: () => {
            if (updatePatch) {
              // Conditional predicate fails because newer activity > cutoff
              const ok = lteVal ? staleRow.last_human_activity_at <= lteVal : true
              return Promise.resolve({ data: ok ? [staleRow] : [], error: null })
            }
            return chain
          },
          or: () => chain,
          eq: () => chain,
          lte: (_c: string, v: string) => {
            lteVal = v
            return chain
          },
          update: (p: Record<string, unknown>) => {
            updatePatch = p
            return chain
          },
          then: (resolve: (v: unknown) => void) => {
            const snapshot = [{ ...staleRow }]
            if (!readOnce) {
              readOnce = true
              // Simulate a concurrent human reply updating timestamp before the conditional UPDATE locks the row!
              staleRow.last_human_activity_at = '2026-12-17T12:04:59.000Z'
            }
            resolve({ data: snapshot, error: null })
          },
        }
        return chain
      },
    } as unknown as SupabaseClient

    const result = await expireHumanTakeoverIfTimedOut(dbStub, { now })
    expect(result.expiredIds).toEqual([])
    expect(staleRow.handling_mode).toBe('human')
  })
})

describe('WhatsApp-style message bubble & right-aligned action toolbar', () => {
  it('places customer messages on the left and keeps action toolbar aligned to the right side of each message', () => {
    const incoming: Message = {
      id: 'm-in',
      conversation_id: 'c-1',
      sender_type: 'customer',
      content_type: 'text',
      content_text: 'আমার নাম সুমন মণ্ডল, ঠিকানা সত্যনারায়ণপুর বাজার।',
      status: 'delivered',
      created_at: '2026-12-17T10:15:00Z',
    }
    const outgoing: Message = {
      id: 'm-out',
      conversation_id: 'c-1',
      sender_type: 'agent',
      content_type: 'text',
      content_text: 'ধন্যবাদ সুমন, আপনার তথ্য আপডেট করা হয়েছে।',
      status: 'read',
      ai_generated: true,
      created_at: '2026-12-17T10:16:00Z',
    }

    const MessageActionsCompat = MessageActions as unknown as React.FC<
      Record<string, unknown>
    >
    const incomingHtml = renderToStaticMarkup(
      React.createElement(
        MessageActionsCompat,
        {
          message: incoming,
          onReply: () => {},
          onForward: () => {},
          onReact: () => {},
        },
        React.createElement(MessageBubble, { message: incoming }),
      ),
    )

    const outgoingHtml = renderToStaticMarkup(
      React.createElement(
        MessageActionsCompat,
        {
          message: outgoing,
          onReply: () => {},
          onForward: () => {},
          onReact: () => {},
        },
        React.createElement(MessageBubble, { message: outgoing }),
      ),
    )

    expect(incomingHtml).toContain('justify-start')
    expect(incomingHtml).toContain('sm:flex-row')
    expect(incomingHtml).not.toContain('left-3')

    expect(outgoingHtml).toContain('justify-end')
    expect(outgoingHtml).toContain('right-0')
    expect(outgoingHtml).toContain('aiBadge')
  })
})
