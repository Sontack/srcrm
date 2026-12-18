import { describe, expect, it } from 'vitest';
import {
  buildDuplicateBroadcastName,
  buildDuplicatedBroadcastPayload,
  getBroadcastEditCapabilities,
  validateScheduleTimestamp,
} from '@/lib/whatsapp/broadcast-management-rules';
import { resolveVariables } from '@/lib/whatsapp/broadcast-variables';
import type { Broadcast, Contact } from '@/types';

function makeBroadcast(overrides: Partial<Broadcast> = {}): Broadcast {
  return {
    id: 'bc-1',
    user_id: 'user-1',
    account_id: 'acct-1',
    name: 'Festival Offer',
    template_name: 'festival_offer_bn',
    template_language: 'bn',
    template_variables: { '1': { type: 'field', value: 'name' } },
    audience_filter: { type: 'tags', tagIds: ['tag-1'] },
    header_media_url: 'https://cdn.example.com/banner.jpg',
    status: 'draft',
    total_recipients: 10,
    sent_count: 0,
    delivered_count: 0,
    read_count: 0,
    replied_count: 0,
    failed_count: 0,
    is_archived: false,
    created_at: '2026-01-01T10:00:00.000Z',
    updated_at: '2026-01-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('getBroadcastEditCapabilities', () => {
  it('allows full editing, launching, archiving, and deletion for drafts and scheduled campaigns', () => {
    for (const status of ['draft', 'scheduled'] as const) {
      const caps = getBroadcastEditCapabilities(makeBroadcast({ status }));
      expect(caps.canEditCampaignContent).toBe(true);
      expect(caps.canEditSchedule).toBe(true);
      expect(caps.canEditName).toBe(true);
      expect(caps.canSaveModifiedCopy).toBe(true);
      expect(caps.canSendNow).toBe(true);
      expect(caps.canDelete).toBe(true);
      expect(caps.canArchive).toBe(true);
      expect(caps.lockReason).toBeNull();
    }
  });

  it('prevents editing sent messages while allowing rename and modified draft copy', () => {
    const caps = getBroadcastEditCapabilities(
      makeBroadcast({
        status: 'sent',
        total_recipients: 10,
        sent_count: 8,
        failed_count: 2,
      }),
    );
    expect(caps.canEditCampaignContent).toBe(false);
    expect(caps.canEditSchedule).toBe(false);
    expect(caps.canEditName).toBe(true);
    expect(caps.canSaveModifiedCopy).toBe(true);
    expect(caps.canSendNow).toBe(false);
    expect(caps.canDelete).toBe(true);
    expect(caps.isPartiallyProcessed).toBe(true);
    expect(caps.lockReason).toBeTruthy();
  });

  it('blocks unsafe delete, archive, and content mutation while actively sending', () => {
    const caps = getBroadcastEditCapabilities(
      makeBroadcast({ status: 'sending', sent_count: 3, total_recipients: 10 }),
    );
    expect(caps.canEditCampaignContent).toBe(false);
    expect(caps.canDelete).toBe(false);
    expect(caps.canArchive).toBe(false);
    expect(caps.canSaveModifiedCopy).toBe(true);
    expect(caps.isPartiallyProcessed).toBe(true);
  });
});

describe('validateScheduleTimestamp', () => {
  const fixedNow = new Date('2026-12-18T10:00:00.000Z');

  it('accepts empty values as unscheduled', () => {
    expect(validateScheduleTimestamp(null, fixedNow)).toEqual({
      valid: true,
      iso: null,
    });
    expect(validateScheduleTimestamp('  ', fixedNow)).toEqual({
      valid: true,
      iso: null,
    });
  });

  it('rejects invalid and past dates', () => {
    expect(validateScheduleTimestamp('not-a-date', fixedNow).valid).toBe(false);
    expect(
      validateScheduleTimestamp('2026-12-18T09:55:00.000Z', fixedNow).valid,
    ).toBe(false);
  });

  it('accepts future timestamps and normalizes them to ISO UTC', () => {
    const res = validateScheduleTimestamp('2026-12-18T10:30:00.000Z', fixedNow);
    expect(res).toEqual({
      valid: true,
      iso: '2026-12-18T10:30:00.000Z',
    });
  });
});

describe('duplicate broadcast helpers', () => {
  it('generates clean Copy suffixes without stacking duplicates awkwardly', () => {
    expect(buildDuplicateBroadcastName('Promo Blast')).toBe(
      'Promo Blast (Copy)',
    );
    expect(buildDuplicateBroadcastName('Promo Blast (Copy)')).toBe(
      'Promo Blast (Copy 2)',
    );
    expect(buildDuplicateBroadcastName('Promo Blast (Copy 2)')).toBe(
      'Promo Blast (Copy 3)',
    );
  });

  it('resets status to draft, zeroes delivery counters, and preserves template/audience config', () => {
    const source = makeBroadcast({
      status: 'sent',
      sent_at: '2026-12-01T10:00:00.000Z',
      scheduled_at: '2026-12-01T09:00:00.000Z',
      is_archived: true,
      total_recipients: 250,
      sent_count: 245,
      delivered_count: 240,
      read_count: 200,
      replied_count: 25,
      failed_count: 5,
    });

    const copy = buildDuplicatedBroadcastPayload(source, 'user-2', 'acct-1');
    expect(copy.status).toBe('draft');
    expect(copy.name).toBe('Festival Offer (Copy)');
    expect(copy.scheduled_at).toBeNull();
    expect(copy.sent_at).toBeNull();
    expect(copy.is_archived).toBe(false);
    expect(copy.total_recipients).toBe(0);
    expect(copy.sent_count).toBe(0);
    expect(copy.delivered_count).toBe(0);
    expect(copy.read_count).toBe(0);
    expect(copy.failed_count).toBe(0);
    expect(copy.template_name).toBe(source.template_name);
    expect(copy.template_language).toBe(source.template_language);
    expect(copy.template_variables).toEqual(source.template_variables);
    expect(copy.audience_filter).toEqual(source.audience_filter);
    expect(copy.header_media_url).toBe(source.header_media_url);
  });
});

describe('resolveVariables', () => {
  it('resolves static, built-in address/name fields, and custom fields in numeric order', () => {
    const contact: Contact = {
      id: 'c-1',
      user_id: 'u-1',
      account_id: 'acct-1',
      phone: '+919876543210',
      name: 'সুমন মণ্ডল',
      address: 'সত্যনারায়ণপুর বাজার',
      created_at: '',
      updated_at: '',
    };
    const customMap = new Map([['cf-village', 'Dakshin Para']]);

    const params = resolveVariables(
      {
        '10': { type: 'static', value: 'Thank you' },
        '1': { type: 'field', value: 'name' },
        '2': { type: 'field', value: 'address' },
        '3': { type: 'custom_field', value: 'cf-village' },
      },
      contact,
      customMap,
    );

    expect(params).toEqual([
      'সুমন মণ্ডল',
      'সত্যনারায়ণপুর বাজার',
      'Dakshin Para',
      'Thank you',
    ]);
  });
});
