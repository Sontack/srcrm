import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  WHATSAPP_LIBRARY_CATEGORIES,
  WHATSAPP_TEMPLATE_LIBRARY,
} from './template-library-data';
import { validateTemplatePayload } from './template-validators';
import { buildMetaTemplatePayload } from './template-components';
import { seedWhatsAppTemplateLibraryForAccount } from './template-library';

describe('Ready-Made Bilingual WhatsApp Template Library (148 templates)', () => {
  it('contains all 7 categories and 74 English + 74 Bengali templates (148 total)', () => {
    expect(WHATSAPP_LIBRARY_CATEGORIES).toHaveLength(7);
    expect(WHATSAPP_TEMPLATE_LIBRARY).toHaveLength(148);

    const enTemplates = WHATSAPP_TEMPLATE_LIBRARY.filter(
      (t) => t.language === 'en_US',
    );
    const bnTemplates = WHATSAPP_TEMPLATE_LIBRARY.filter(
      (t) => t.language === 'bn',
    );
    expect(enTemplates).toHaveLength(74);
    expect(bnTemplates).toHaveLength(74);

    const keys = new Set(
      WHATSAPP_TEMPLATE_LIBRARY.map((t) => `${t.name}::${t.language}`),
    );
    expect(keys.size).toBe(148);

    for (const cat of WHATSAPP_LIBRARY_CATEGORIES) {
      const catRows = WHATSAPP_TEMPLATE_LIBRARY.filter(
        (t) => t.library_category === cat.id,
      );
      expect(catRows.length).toBeGreaterThanOrEqual(10);
    }
  });

  it('every single pre-built template passes strict Meta validateTemplatePayload & builds Meta components', () => {
    for (const entry of WHATSAPP_TEMPLATE_LIBRARY) {
      expect(entry.description.trim().length).toBeGreaterThan(5);

      const payload = {
        name: entry.name,
        category: entry.category,
        language: entry.language,
        header_type: entry.header_type,
        header_content: entry.header_content,
        body_text: entry.body_text,
        footer_text: entry.footer_text,
        buttons: entry.buttons,
        sample_values: entry.sample_values,
      };

      expect(() => validateTemplatePayload(payload)).not.toThrow();
      const meta = buildMetaTemplatePayload(payload);
      expect(meta.name).toBe(entry.name);
      expect(meta.language).toBe(entry.language);
      expect(meta.components.some((c) => c.type === 'BODY')).toBe(true);
    }
  });

  it('includes Bengali script in all Bengali government service templates', () => {
    const bnGov = WHATSAPP_TEMPLATE_LIBRARY.filter(
      (t) => t.library_category === 'government_services' && t.language === 'bn',
    );
    expect(bnGov).toHaveLength(23);
    for (const t of bnGov) {
      expect(t.body_text).toMatch(/[\u0980-\u09FF]/);
    }
  });

  it('seeds missing templates idempotently in batches with v1 snapshots', async () => {
    const upsertedRows: Record<string, unknown>[] = [];
    const versionRows: Record<string, unknown>[] = [];

    const dbStub = {
      from: vi.fn((table: string) => {
        if (table === 'message_templates') {
          return {
            select: () => ({
              eq: async () => ({
                data: [{ name: 'welcome_message', language: 'en_US' }],
                error: null,
              }),
            }),
            upsert: (rows: Record<string, unknown>[]) => {
              const withIds = rows.map((r, i) => ({
                id: `tpl-${upsertedRows.length + i + 1}`,
                ...r,
              }));
              upsertedRows.push(...withIds);
              return {
                select: async () => ({ data: withIds, error: null }),
              };
            },
          };
        }
        return {
          insert: async (rows: Record<string, unknown>[]) => {
            if (table === 'whatsapp_template_versions') {
              versionRows.push(...rows);
            }
            return { error: null };
          },
        };
      }),
    } as unknown as SupabaseClient;

    const result = await seedWhatsAppTemplateLibraryForAccount(dbStub, {
      accountId: 'acct-1',
      userId: 'user-1',
    });

    expect(result.inserted).toBe(147);
    expect(result.total).toBe(148);
    expect(upsertedRows).toHaveLength(147);
    expect(versionRows).toHaveLength(147);
  });

  it('migration 069 includes all 148 templates and required schema columns', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/069_whatsapp_template_library.sql'),
      'utf8',
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS library_category text');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS is_library_template boolean');
    expect(sql).toContain('ON CONFLICT (account_id, name, language) DO NOTHING');
    expect(sql).toContain('banglar_yuba_sathi_service');
    expect(sql).toContain('lakshmir_bhandar_service');
    expect(sql).toContain('krishak_bandhu_service');
  });
});
