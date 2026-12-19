import { describe, expect, it } from 'vitest';
import {
  extractAiContextText,
  parseIncomingWhatsAppMessage,
  type IncomingWhatsAppMessage,
  type ResolveMediaFn,
} from '@/lib/whatsapp/inbound-message-parser';
import {
  applyVerifiedMessageDelete,
  applyVerifiedMessageEdit,
} from '@/lib/whatsapp/message-events';
import type { SupabaseClient } from '@supabase/supabase-js';

const readyMedia: ResolveMediaFn = async ({ mediaId, fileName, declaredMimeType }) => ({
  url: `https://storage.example.com/chat-media/${mediaId}/${fileName ?? 'file'}`,
  mimeType: declaredMimeType ?? 'application/octet-stream',
  fileSize: 20480,
  status: 'ready',
  error: null,
});

const failedMedia: ResolveMediaFn = async ({ declaredMimeType }) => ({
  url: null,
  mimeType: declaredMimeType ?? null,
  fileSize: null,
  status: 'failed',
  error: 'Meta media expired',
});

function msg(
  overrides: Partial<IncomingWhatsAppMessage> & { type: string },
): IncomingWhatsAppMessage {
  return {
    id: 'wamid.test-1',
    from: '919876543210',
    timestamp: '1766000000',
    ...overrides,
  };
}

describe('parseIncomingWhatsAppMessage', () => {
  it('parses Bengali plain text and referral metadata cleanly', async () => {
    const parsed = await parseIncomingWhatsAppMessage(
      msg({
        type: 'text',
        text: { body: 'আমার নাম সুমন মণ্ডল, ঠিকানা সত্যনারায়ণপুর বাজার।' },
        referral: { headline: 'Ad Offer', source_type: 'ad' },
      }),
      readyMedia,
    );
    expect(parsed.contentType).toBe('text');
    expect(parsed.contentText).toBe('আমার নাম সুমন মণ্ডল, ঠিকানা সত্যনারায়ণপুর বাজার।');
    expect(parsed.metadata.referral?.headline).toBe('Ad Offer');
    expect(parsed.aiEligible).toBe(true);
  });

  it('parses image with and without caption cleanly', async () => {
    const withCap = await parseIncomingWhatsAppMessage(
      msg({
        type: 'image',
        image: { id: 'img-1', mime_type: 'image/jpeg', caption: 'My PAN Card' },
      }),
      readyMedia,
    );
    expect(withCap.contentType).toBe('image');
    expect(withCap.contentText).toBe('My PAN Card');
    expect(withCap.mediaUrl).toContain('img-1');
    expect(withCap.metadata.fileSize).toBe(20480);
    expect(withCap.aiEligible).toBe(true);

    const noCap = await parseIncomingWhatsAppMessage(
      msg({ type: 'image', image: { id: 'img-2', mime_type: 'image/png' } }),
      readyMedia,
    );
    expect(noCap.contentType).toBe('image');
    expect(noCap.contentText).toBeNull();
    expect(noCap.conversationPreview).toBe('📷 Photo');
    expect(noCap.aiEligible).toBe(false);
  });

  it('distinguishes voice notes from general audio and preserves PDF metadata', async () => {
    const voice = await parseIncomingWhatsAppMessage(
      msg({
        type: 'audio',
        audio: { id: 'aud-1', mime_type: 'audio/ogg; codecs=opus', voice: true },
      }),
      readyMedia,
    );
    expect(voice.contentType).toBe('voice');
    expect(voice.metadata.voice).toBe(true);
    expect(voice.conversationPreview).toBe('🎤 Voice message');

    const audio = await parseIncomingWhatsAppMessage(
      msg({
        type: 'audio',
        audio: { id: 'aud-2', mime_type: 'audio/mpeg', voice: false },
      }),
      readyMedia,
    );
    expect(audio.contentType).toBe('audio');
    expect(audio.metadata.voice).toBe(false);

    const doc = await parseIncomingWhatsAppMessage(
      msg({
        type: 'document',
        document: {
          id: 'doc-1',
          mime_type: 'application/pdf',
          filename: 'aadhaar-receipt.pdf',
          caption: 'Please check this PDF',
        },
      }),
      readyMedia,
    );
    expect(doc.contentType).toBe('document');
    expect(doc.contentText).toBe('Please check this PDF');
    expect(doc.metadata.fileName).toBe('aadhaar-receipt.pdf');
    expect(doc.metadata.fileSize).toBe(20480);
    expect(doc.mediaType).toBe('application/pdf');
    expect(doc.aiEligible).toBe(true);
  });

  it('handles sticker, location, contacts, order, interactive, button, and system messages', async () => {
    const sticker = await parseIncomingWhatsAppMessage(
      msg({
        type: 'sticker',
        sticker: { id: 'stk-1', mime_type: 'image/webp', animated: true },
      }),
      readyMedia,
    );
    expect(sticker.contentType).toBe('sticker');
    expect(sticker.metadata.animated).toBe(true);

    const location = await parseIncomingWhatsAppMessage(
      msg({
        type: 'location',
        location: {
          latitude: 22.5726,
          longitude: 88.3639,
          name: 'Kolkata',
          address: 'West Bengal',
        },
      }),
      readyMedia,
    );
    expect(location.contentType).toBe('location');
    expect(location.metadata.location?.url).toContain('22.5726');
    expect(location.aiEligible).toBe(true);

    const contacts = await parseIncomingWhatsAppMessage(
      msg({
        type: 'contacts',
        contacts: [
          {
            name: { formatted_name: 'Suman Mandal' },
            phones: [{ phone: '+91 98765 43210', type: 'CELL' }],
          },
        ],
      }),
      readyMedia,
    );
    expect(contacts.contentType).toBe('contacts');
    expect(contacts.contentText).toContain('Suman Mandal');
    expect(contacts.metadata.contacts).toHaveLength(1);
    expect(contacts.aiEligible).toBe(true);

    const order = await parseIncomingWhatsAppMessage(
      msg({
        type: 'order',
        order: {
          catalog_id: 'cat-1',
          text: 'Deliver tomorrow',
          product_items: [
            { product_retailer_id: 'PAN-NEW', quantity: 2, item_price: 200, currency: 'INR' },
          ],
        },
      }),
      readyMedia,
    );
    expect(order.contentType).toBe('order');
    expect(order.contentText).toContain('2x PAN-NEW');
    expect(order.aiEligible).toBe(true);

    const buttonReply = await parseIncomingWhatsAppMessage(
      msg({
        type: 'interactive',
        interactive: {
          type: 'button_reply',
          button_reply: { id: 'btn_yes', title: 'Yes, Confirm' },
        },
      }),
      readyMedia,
    );
    expect(buttonReply.contentType).toBe('interactive');
    expect(buttonReply.interactiveReplyId).toBe('btn_yes');

    const templateBtn = await parseIncomingWhatsAppMessage(
      msg({
        type: 'button',
        button: { payload: 'STOP_PROMO', text: 'Stop Promotions' },
      }),
      readyMedia,
    );
    expect(templateBtn.contentType).toBe('interactive');
    expect(templateBtn.interactiveReplyId).toBe('STOP_PROMO');

    const sys = await parseIncomingWhatsAppMessage(
      msg({
        type: 'system',
        system: { type: 'user_changed_number', body: 'Customer changed their phone number' },
      }),
      readyMedia,
    );
    expect(sys.contentType).toBe('system');
    expect(sys.aiEligible).toBe(false);
  });

  it('handles Meta 131051 unsupported messages cleanly without fabricating or triggering AI', async () => {
    const parsedEditUnsupported = await parseIncomingWhatsAppMessage(
      msg({
        type: 'unsupported',
        errors: [
          {
            code: 131051,
            title: 'Message type unknown',
            error_data: { details: 'Message type is currently not supported.' },
          },
        ],
        unsupported: { type: 'edit' },
      }),
      readyMedia,
    );
    expect(parsedEditUnsupported.contentType).toBe('unsupported');
    expect(parsedEditUnsupported.contentText).not.toContain('[Unsupported message type:');
    expect(parsedEditUnsupported.metadata.unsupportedType).toBe('edit');
    expect(parsedEditUnsupported.metadata.providerErrorCode).toBe(131051);
    expect(parsedEditUnsupported.aiEligible).toBe(false);
    expect(parsedEditUnsupported.mediaOutcome).toBeUndefined();
  });

  it('records failed media downloads safely without dropping the message', async () => {
    const parsed = await parseIncomingWhatsAppMessage(
      msg({
        type: 'video',
        video: { id: 'vid-expired', mime_type: 'video/mp4', caption: 'Video caption' },
      }),
      failedMedia,
    );
    expect(parsed.contentType).toBe('video');
    expect(parsed.mediaUrl).toBeNull();
    expect(parsed.metadata.mediaStatus).toBe('failed');
    expect(parsed.metadata.mediaError).toBe('Meta media expired');
    expect(parsed.mediaOutcome).toEqual({
      mediaId: 'vid-expired',
      status: 'failed',
      error: 'Meta media expired',
    });
  });
});

describe('extractAiContextText', () => {
  it('excludes deleted, system, and unsupported messages while keeping captions & locations', () => {
    expect(
      extractAiContextText({
        content_type: 'text',
        content_text: 'Original text',
        is_deleted: true,
      }),
    ).toBeNull();
    expect(
      extractAiContextText({
        content_type: 'unsupported',
        content_text: 'WhatsApp poll',
        is_deleted: false,
      }),
    ).toBeNull();
    expect(
      extractAiContextText({
        content_type: 'image',
        content_text: 'আমার ঠিকানা বারুইপুর',
        is_deleted: false,
      }),
    ).toBe('[Image caption]: আমার ঠিকানা বারুইপুর');
  });
});

describe('applyVerifiedMessageEdit & applyVerifiedMessageDelete', () => {
  function makeMockDb(existingRow: Record<string, unknown> | null) {
    const insertedEvents: Record<string, unknown>[] = [];
    const updatedMessages: Record<string, unknown>[] = [];
    const updatedConversations: Record<string, unknown>[] = [];

    const db = {
      from(table: string) {
        if (table === 'messages') {
          return {
            select() {
              const filters: Record<string, unknown> = {};
              const q = {
                eq(col: string, val: unknown) {
                  filters[col] = val;
                  return q;
                },
                order() {
                  return q;
                },
                limit() {
                  return q;
                },
                async maybeSingle() {
                  if (filters.message_id && existingRow) {
                    return { data: existingRow, error: null };
                  }
                  if (!filters.message_id && existingRow) {
                    return { data: { id: existingRow.id }, error: null };
                  }
                  return { data: null, error: null };
                },
              };
              return q;
            },
            update(patch: Record<string, unknown>) {
              updatedMessages.push(patch);
              return {
                async eq() {
                  return { error: null };
                },
              };
            },
          };
        }
        if (table === 'conversations') {
          return {
            update(patch: Record<string, unknown>) {
              updatedConversations.push(patch);
              return {
                async eq() {
                  return { error: null };
                },
              };
            },
          };
        }
        if (table === 'message_events') {
          return {
            async insert(row: Record<string, unknown>) {
              insertedEvents.push(row);
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    } as unknown as SupabaseClient;

    return { db, insertedEvents, updatedMessages, updatedConversations };
  }

  it('snapshots previous text, updates content, marks edited, and logs activity', async () => {
    const mock = makeMockDb({
      id: 'msg-uuid-1',
      content_text: 'আমি আধার আপডেট করব।',
      edit_history: [],
      is_deleted: false,
    });

    const res = await applyVerifiedMessageEdit(mock.db, {
      accountId: 'acct-1',
      conversationId: 'conv-1',
      originalProviderMessageId: 'wamid.orig-1',
      eventProviderMessageId: 'wamid.edit-1',
      newText: 'আমি আধার ঠিকানা আপডেট করব।',
      occurredAt: '2026-12-19T05:00:00.000Z',
    });

    expect(res).toEqual({ matched: true, messageId: 'msg-uuid-1' });
    expect(mock.updatedMessages[0]).toMatchObject({
      content_text: 'আমি আধার ঠিকানা আপডেট করব।',
      is_edited: true,
      edited_at: '2026-12-19T05:00:00.000Z',
      edit_history: [
        {
          text: 'আমি আধার আপডেট করব।',
          edited_at: '2026-12-19T05:00:00.000Z',
          wamid: 'wamid.edit-1',
        },
      ],
    });
    expect(mock.insertedEvents[0]).toMatchObject({
      event_type: 'message_edited',
      previous_content: 'আমি আধার আপডেট করব।',
      current_content: 'আমি আধার ঠিকানা আপডেট করব।',
    });
  });

  it('marks revoked message as deleted by customer and logs deletion event', async () => {
    const mock = makeMockDb({
      id: 'msg-uuid-2',
      content_text: 'আমাকে এই ডকুমেন্টের তথ্য দিন।',
      is_deleted: false,
    });

    const res = await applyVerifiedMessageDelete(mock.db, {
      accountId: 'acct-1',
      conversationId: 'conv-1',
      originalProviderMessageId: 'wamid.orig-2',
      eventProviderMessageId: 'wamid.del-1',
      deletedBy: 'customer',
      occurredAt: '2026-12-19T05:05:00.000Z',
    });

    expect(res).toEqual({ matched: true, messageId: 'msg-uuid-2' });
    expect(mock.updatedMessages[0]).toMatchObject({
      is_deleted: true,
      deleted_by: 'customer',
      deleted_at: '2026-12-19T05:05:00.000Z',
    });
    expect(mock.updatedConversations[0]).toMatchObject({
      last_message_text: '🚫 This message was deleted by the customer.',
    });
    expect(mock.insertedEvents[0]).toMatchObject({
      event_type: 'message_deleted',
      actor_type: 'customer',
      previous_content: 'আমাকে এই ডকুমেন্টের তথ্য দিন।',
      current_content: null,
    });
  });
});
