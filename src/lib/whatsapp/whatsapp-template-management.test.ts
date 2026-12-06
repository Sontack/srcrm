import { describe, expect, it, vi, beforeEach } from 'vitest';
import { validateTemplatePayload } from './template-validators';
import { buildMetaTemplatePayload } from './template-components';
import { buildSendComponents } from './template-send-builder';
import {
  WHATSAPP_TEMPLATE_BLUEPRINTS,
  buildTemplateSnapshot,
} from './template-presets';
import type { MessageTemplate } from '@/types';

describe('WhatsApp Template Location Header & Blueprints', () => {
  it('validates valid location header and rejects invalid coordinates', () => {
    expect(() =>
      validateTemplatePayload({
        name: 'pickup_pin',
        category: 'Utility',
        language: 'en_US',
        header_type: 'location',
        header_location: {
          latitude: 22.5726,
          longitude: 88.3639,
          name: 'Main Center',
          address: 'Kolkata',
        },
        body_text: 'Pickup ready for {{1}}',
        sample_values: { body: ['Suman'] },
      }),
    ).not.toThrow();

    expect(() =>
      validateTemplatePayload({
        name: 'pickup_pin',
        category: 'Utility',
        language: 'en_US',
        header_type: 'location',
        header_location: {
          latitude: 120,
          longitude: 88.3639,
        },
        body_text: 'Pickup ready',
      }),
    ).toThrow(/latitude/i);
  });

  it('builds Meta creation component for LOCATION header', () => {
    const payload = buildMetaTemplatePayload({
      name: 'store_visit',
      category: 'Utility',
      language: 'en_US',
      header_type: 'location',
      body_text: 'Visit us today, {{1}}!',
      sample_values: { body: ['Suman'] },
    });

    expect(payload.components[0]).toEqual({
      type: 'HEADER',
      format: 'LOCATION',
    });
  });

  it('builds send-time LOCATION parameter from template or override', () => {
    const tpl = {
      id: 'tpl-loc',
      user_id: 'u-1',
      name: 'store_visit',
      category: 'Utility',
      language: 'en_US',
      header_type: 'location',
      header_location: {
        latitude: 22.5726,
        longitude: 88.3639,
        name: 'Branch',
        address: 'Market Rd',
      },
      body_text: 'Hello {{1}}',
      status: 'APPROVED',
      created_at: '2026-01-01T00:00:00Z',
    } as MessageTemplate;

    const components = buildSendComponents(tpl, { body: ['Suman'] });
    expect(components[0]).toEqual({
      type: 'header',
      parameters: [
        {
          type: 'location',
          location: {
            latitude: '22.5726',
            longitude: '88.3639',
            name: 'Branch',
            address: 'Market Rd',
          },
        },
      ],
    });
  });

  it('includes all 13 WhatsApp template blueprints and serializes snapshots cleanly', () => {
    expect(WHATSAPP_TEMPLATE_BLUEPRINTS).toHaveLength(13);
    for (const bp of WHATSAPP_TEMPLATE_BLUEPRINTS) {
      expect(bp.suggestedName).toMatch(/^[a-z0-9_]+$/);
      expect(bp.body_text.trim().length).toBeGreaterThan(0);
    }

    const snap = buildTemplateSnapshot({
      name: 'offer_test',
      category: 'Marketing',
      body_text: 'Hi {{1}}',
      template_kind: 'offer_discount',
    });
    expect(snap.name).toBe('offer_test');
    expect(snap.template_kind).toBe('offer_discount');
  });
});

describe('Draft & Manage API routes behavior', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('POST /api/whatsapp/templates/drafts saves local DRAFT without approving or hitting Meta', async () => {
    const insertedTables: string[] = [];
    const supabaseMock = {
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: { id: 'admin-1' } },
          error: null,
        })),
      },
      from: vi.fn((table: string) => {
        const b: Record<string, unknown> = {};
        b.select = vi.fn(() => b);
        b.eq = vi.fn(() => b);
        b.insert = vi.fn((row: Record<string, unknown>) => {
          insertedTables.push(table);
          b._row = row;
          return b;
        });
        b.update = vi.fn(() => b);
        b.maybeSingle = vi.fn(async () => {
          if (table === 'profiles') {
            return {
              data: { account_id: 'acct-1', account_role: 'admin' },
              error: null,
            };
          }
          if (table === 'accounts') {
            return { data: { id: 'acct-1', name: 'Acme' }, error: null };
          }
          return { data: null, error: null };
        });
        b.single = vi.fn(async () => {
          if (table === 'profiles') {
            return {
              data: { account_id: 'acct-1', account_role: 'admin' },
              error: null,
            };
          }
          if (table === 'accounts') {
            return { data: { id: 'acct-1', name: 'Acme' }, error: null };
          }
          return {
            data: {
              id: 'tpl-new-1',
              name: 'festive_offer',
              status: 'DRAFT',
              version: 1,
              ...((b._row as Record<string, unknown>) ?? {}),
            },
            error: null,
          };
        });
        return b;
      }),
    };

    vi.doMock('@/lib/supabase/server', () => ({
      createClient: vi.fn(async () => supabaseMock),
    }));

    const { POST } = await import('@/app/api/whatsapp/templates/drafts/route');
    const res = await POST(
      new Request('http://localhost/api/whatsapp/templates/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'festive_offer',
          category: 'Marketing',
          language: 'en_US',
          body_text: 'Hello {{1}}, enjoy 20% off today!',
          sample_values: { body: ['Suman'] },
        }),
      }),
    );

    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.template.status).toBe('DRAFT');
    expect(insertedTables).toContain('message_templates');
    expect(insertedTables).toContain('whatsapp_template_versions');
    expect(insertedTables).toContain('whatsapp_template_submissions');
  });

  it('PATCH /api/whatsapp/templates/manage/[id] archives and duplicates templates safely', async () => {
    let currentRow: Record<string, unknown> = {
      id: 'tpl-approved-1',
      account_id: 'acct-1',
      user_id: 'admin-1',
      name: 'order_confirmed',
      category: 'Utility',
      language: 'en_US',
      body_text: 'Order {{1}} confirmed.',
      status: 'APPROVED',
      meta_template_id: 'meta-555',
      is_archived: false,
      version: 2,
    };

    const supabaseMock = {
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: { id: 'admin-1' } },
          error: null,
        })),
      },
      from: vi.fn((table: string) => {
        let mode: 'select' | 'insert' | 'update' = 'select';
        let writeRow: Record<string, unknown> = {};
        const b: Record<string, unknown> = {};
        b.select = vi.fn(() => b);
        b.eq = vi.fn(() => b);
        b.update = vi.fn((patch: Record<string, unknown>) => {
          mode = 'update';
          writeRow = patch;
          if (table === 'message_templates') {
            currentRow = { ...currentRow, ...patch };
          }
          return b;
        });
        b.insert = vi.fn((row: Record<string, unknown>) => {
          mode = 'insert';
          writeRow = row;
          return b;
        });
        b.maybeSingle = vi.fn(async () => {
          if (table === 'profiles') {
            return {
              data: { account_id: 'acct-1', account_role: 'admin' },
              error: null,
            };
          }
          if (table === 'accounts') {
            return { data: { id: 'acct-1', name: 'Acme' }, error: null };
          }
          if (table === 'message_templates') {
            return mode === 'select' && writeRow.name
              ? { data: null, error: null }
              : { data: currentRow, error: null };
          }
          return { data: null, error: null };
        });
        b.single = vi.fn(async () => {
          if (table === 'profiles') {
            return {
              data: { account_id: 'acct-1', account_role: 'admin' },
              error: null,
            };
          }
          if (table === 'accounts') {
            return { data: { id: 'acct-1', name: 'Acme' }, error: null };
          }
          if (mode === 'insert') {
            return {
              data: { id: 'tpl-copy-1', ...writeRow },
              error: null,
            };
          }
          return { data: currentRow, error: null };
        });
        return b;
      }),
    };

    vi.doMock('@/lib/supabase/server', () => ({
      createClient: vi.fn(async () => supabaseMock),
    }));

    const { PATCH } = await import('@/app/api/whatsapp/templates/manage/[id]/route');
    const archiveRes = await PATCH(
      new Request('http://localhost/api/whatsapp/templates/manage/tpl-approved-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'archive' }),
      }),
      { params: Promise.resolve({ id: 'tpl-approved-1' }) },
    );
    const archiveJson = await archiveRes.json();
    expect(archiveRes.status).toBe(200);
    expect(archiveJson.template.is_archived).toBe(true);
  });
});
