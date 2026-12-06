import type { SupabaseClient } from '@supabase/supabase-js';
import { WHATSAPP_TEMPLATE_LIBRARY } from './template-library-data';
import { buildMetaTemplatePayload } from './template-components';
import { buildTemplateSnapshot } from './template-presets';

const BATCH_SIZE = 50;

export async function seedWhatsAppTemplateLibraryForAccount(
  supabase: SupabaseClient,
  params: { accountId: string; userId: string },
): Promise<{ inserted: number; skipped: number; total: number }> {
  const { accountId, userId } = params;

  const { data: existingRows, error: fetchErr } = await supabase
    .from('message_templates')
    .select('name, language')
    .eq('account_id', accountId);

  if (fetchErr) {
    throw new Error(`Failed to inspect existing templates: ${fetchErr.message}`);
  }

  const existingKeys = new Set(
    (existingRows ?? []).map(
      (r: { name: string; language?: string | null }) =>
        `${r.name}::${r.language ?? 'en_US'}`,
    ),
  );

  const missing = WHATSAPP_TEMPLATE_LIBRARY.filter(
    (entry) => !existingKeys.has(`${entry.name}::${entry.language}`),
  );

  if (missing.length === 0) {
    return {
      inserted: 0,
      skipped: WHATSAPP_TEMPLATE_LIBRARY.length,
      total: WHATSAPP_TEMPLATE_LIBRARY.length,
    };
  }

  let insertedCount = 0;

  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const chunk = missing.slice(i, i + BATCH_SIZE);
    const rows = chunk.map((entry) => {
      let componentsJson: unknown = null;
      try {
        componentsJson = buildMetaTemplatePayload({
          name: entry.name,
          category: entry.category,
          language: entry.language,
          header_type: entry.header_type,
          header_content: entry.header_content,
          body_text: entry.body_text,
          footer_text: entry.footer_text,
          buttons: entry.buttons,
          sample_values: entry.sample_values,
        }).components;
      } catch {
        componentsJson = null;
      }

      return {
        user_id: userId,
        account_id: accountId,
        name: entry.name,
        category: entry.category,
        language: entry.language,
        header_type: entry.header_type ?? null,
        header_content: entry.header_content ?? null,
        body_text: entry.body_text,
        footer_text: entry.footer_text ?? null,
        buttons: entry.buttons.length > 0 ? entry.buttons : null,
        sample_values: entry.sample_values,
        template_kind: entry.template_kind,
        library_category: entry.library_category,
        description: entry.description,
        is_library_template: true,
        components_json: componentsJson,
        status: 'DRAFT',
        source: 'custom',
        is_archived: false,
        version: 1,
      };
    });

    const { data: insertedRows, error: insertErr } = await supabase
      .from('message_templates')
      .upsert(rows, {
        onConflict: 'account_id,name,language',
        ignoreDuplicates: true,
      })
      .select('*');

    if (insertErr) {
      throw new Error(`Failed to seed template library: ${insertErr.message}`);
    }

    const created = (insertedRows ?? []) as Array<Record<string, unknown> & { id: string }>;
    insertedCount += created.length;

    if (created.length > 0) {
      await supabase.from('whatsapp_template_versions').insert(
        created.map((tpl) => ({
          template_id: tpl.id,
          account_id: accountId,
          user_id: userId,
          version_number: 1,
          status: 'DRAFT',
          snapshot: buildTemplateSnapshot(tpl),
          change_note: 'Pre-built WhatsApp Template Library',
        })),
      );
    }
  }

  return {
    inserted: insertedCount,
    skipped: WHATSAPP_TEMPLATE_LIBRARY.length - insertedCount,
    total: WHATSAPP_TEMPLATE_LIBRARY.length,
  };
}
