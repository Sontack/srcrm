import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AiKnowledgeAuditRecord,
  AiReplyFormattingConfig,
  AiReplyTemplateRecord,
  AiServiceRecord,
  ServiceDocumentItem,
} from '@/types';
import {
  buildMergedSeedServices,
  DEFAULT_DOCUMENT_FORMATTING,
  DEFAULT_WHATSAPP_REPLY_TEMPLATES,
  slugifyServiceName,
} from './service-documents-defaults';

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  const msg = String((err as { message?: string }).message ?? '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  );
}

export function normalizeDocArray(
  items: Array<Partial<ServiceDocumentItem>>,
): ServiceDocumentItem[] {
  return items
    .filter((d) => (d.name_bn && d.name_bn.trim()) || (d.name_en && d.name_en.trim()))
    .map((d, idx) => ({
      id:
        typeof d.id === 'string' && d.id.trim()
          ? d.id.trim()
          : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `doc-${Date.now()}-${idx}`,
      name_bn: (d.name_bn ?? d.name_en ?? '').trim(),
      name_en: (d.name_en ?? d.name_bn ?? '').trim(),
      note: (d.note ?? '').trim(),
      needs_review: Boolean(d.needs_review),
      sort_order: idx,
    }));
}

export async function recordKnowledgeAudit(
  db: SupabaseClient,
  args: {
    accountId: string;
    entityType: 'service_document' | 'reply_template' | 'knowledge_doc';
    entityId: string;
    entityName: string;
    changedField: string;
    previousValue: unknown;
    newValue: unknown;
    previousSnapshot?: Record<string, unknown> | null;
    newSnapshot?: Record<string, unknown> | null;
    changeSource: 'manual_edit' | 'ai_teaching' | 'rollback' | 'seed';
    approvalStatus?: 'pending' | 'approved' | 'rejected' | 'rolled_back';
    teachingInstruction?: string | null;
    adminUserId?: string | null;
    adminName?: string | null;
  },
): Promise<void> {
  try {
    await db.from('ai_knowledge_audit_history').insert({
      account_id: args.accountId,
      entity_type: args.entityType,
      entity_id: args.entityId,
      entity_name: args.entityName,
      changed_field: args.changedField,
      previous_value: args.previousValue ?? null,
      new_value: args.newValue ?? null,
      previous_snapshot: args.previousSnapshot ?? null,
      new_snapshot: args.newSnapshot ?? null,
      change_source: args.changeSource,
      approval_status: args.approvalStatus ?? 'approved',
      teaching_instruction: args.teachingInstruction ?? null,
      admin_user_id: args.adminUserId ?? null,
      admin_name: args.adminName ?? null,
    });
  } catch (err) {
    console.warn('[kb-audit-history] failed to record audit entry:', err);
  }
}

export async function listAccountServices(
  db: SupabaseClient,
  accountId: string,
): Promise<{ services: AiServiceRecord[]; tableAvailable: boolean }> {
  const { data, error } = await db
    .from('ai_service_catalog')
    .select('*')
    .eq('account_id', accountId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingRelationError(error)) {
      return { services: [], tableAvailable: false };
    }
    throw error;
  }

  if (data && data.length > 0) {
    return { services: data as AiServiceRecord[], tableAvailable: true };
  }

  // First load for this account: dynamically seed from existing COMPLETE SERVICE LIST + verified baselines
  const { data: listDocs } = await db
    .from('ai_knowledge_documents')
    .select('title, content, category')
    .eq('account_id', accountId)
    .eq('category', 'service')
    .order('updated_at', { ascending: false })
    .limit(3);

  const completeListDoc = (listDocs ?? []).find((d) =>
    /service\s*list|পরিষেবা\s*তালিকা/i.test(`${d.title} ${d.content}`),
  );

  const seeds = buildMergedSeedServices(completeListDoc?.content ?? null);
  const nowIso = new Date().toISOString();

  const rows = seeds.map((s, idx) => ({
    account_id: accountId,
    service_number: s.service_number,
    name_bn: s.name_bn,
    name_en: s.name_en,
    slug: s.slug,
    category: s.category,
    short_description: s.short_description,
    mandatory_documents: normalizeDocArray(s.mandatory_documents),
    additional_documents: normalizeDocArray(s.additional_documents),
    special_instructions: s.special_instructions,
    eligibility: s.eligibility ?? '',
    application_process: s.application_process ?? '',
    official_url: s.official_url ?? '',
    estimated_time: s.estimated_time ?? '',
    service_price: s.service_price ?? '',
    info_source: s.info_source ?? '',
    last_verified_at: s.needs_review ? null : nowIso,
    needs_review: Boolean(s.needs_review),
    is_enabled: true,
    is_archived: false,
    sort_order: s.service_number ?? idx + 1,
    version: 1,
  }));

  const { data: inserted, error: insertErr } = await db
    .from('ai_service_catalog')
    .upsert(rows, { onConflict: 'account_id,slug', ignoreDuplicates: true })
    .select('*')
    .order('sort_order', { ascending: true });

  if (insertErr) {
    console.error('[service-documents] initial seed error:', insertErr);
    return { services: [], tableAvailable: true };
  }

  return { services: (inserted ?? []) as AiServiceRecord[], tableAvailable: true };
}

export async function listAccountReplyTemplates(
  db: SupabaseClient,
  accountId: string,
): Promise<{ templates: AiReplyTemplateRecord[]; tableAvailable: boolean }> {
  const { data, error } = await db
    .from('ai_reply_templates')
    .select('*')
    .eq('account_id', accountId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingRelationError(error)) {
      return { templates: [], tableAvailable: false };
    }
    throw error;
  }

  if (data && data.length > 0) {
    return { templates: data as AiReplyTemplateRecord[], tableAvailable: true };
  }

  const rows = DEFAULT_WHATSAPP_REPLY_TEMPLATES.map((tpl) => ({
    account_id: accountId,
    template_key: tpl.template_key,
    name: tpl.name,
    description: tpl.description,
    category: tpl.category,
    language: tpl.language,
    body_bn: tpl.body_bn,
    body_en: tpl.body_en,
    formatting_config: tpl.formatting_config,
    is_enabled: true,
    is_default: tpl.is_default,
    sort_order: tpl.sort_order,
    version: 1,
  }));

  const { data: inserted, error: insertErr } = await db
    .from('ai_reply_templates')
    .upsert(rows, { onConflict: 'account_id,template_key', ignoreDuplicates: true })
    .select('*')
    .order('sort_order', { ascending: true });

  if (insertErr) {
    console.error('[reply-templates] initial seed error:', insertErr);
    return { templates: [], tableAvailable: true };
  }

  return { templates: (inserted ?? []) as AiReplyTemplateRecord[], tableAvailable: true };
}

/**
 * Generates compact, authoritative Knowledge Base excerpts directly from
 * `ai_service_catalog` & `ai_reply_templates` so the AI Assistant, Playground,
 * Draft Generator, and Live WhatsApp Bot always read the single source of truth.
 */
export async function buildLiveServiceCatalogExcerpts(
  db: SupabaseClient,
  accountId: string,
  queryText: string,
  activeServiceHint?: string | null,
): Promise<{ excerpts: string[]; documentTitles: string[] }> {
  try {
    const [{ services, tableAvailable }, { templates }] = await Promise.all([
      listAccountServices(db, accountId),
      listAccountReplyTemplates(db, accountId),
    ]);

    if (!tableAvailable || services.length === 0) {
      return { excerpts: [], documentTitles: [] };
    }

    const activeServices = services.filter((s) => s.is_enabled && !s.is_archived);
    if (activeServices.length === 0) return { excerpts: [], documentTitles: [] };

    const excerpts: string[] = [];
    const titles: string[] = [];

    // 1. Authoritative consistent numbered Service Menu
    const menuLines = activeServices.map((s) => {
      const numStr = s.service_number
        ? String(s.service_number).padStart(2, '0')
        : '•';
      const label =
        s.name_bn && s.name_en && s.name_bn !== s.name_en
          ? `${s.name_bn} (${s.name_en})`
          : s.name_bn || s.name_en;
      return `${numStr}. ${label}`;
    });
    excerpts.push(
      `[AUTHORITATIVE SERVICE LIST — ALWAYS KEEP NUMBERING IDENTICAL]\n${menuLines.join('\n')}`,
    );
    titles.push('Live Service Catalog Menu');

    // 2. Match relevant services by query keywords, number, or active conversation topic
    const needle = `${queryText} ${activeServiceHint ?? ''}`.toLowerCase();
    const numMatch = queryText.match(/\b0?(\d{1,2})\b/);
    const askedNum = numMatch ? Number(numMatch[1]) : null;

    const scored = activeServices.map((s) => {
      let score = 0;
      if (askedNum !== null && s.service_number === askedNum) score += 100;
      const tokens = `${s.name_bn} ${s.name_en} ${s.slug.replace(/-/g, ' ')} ${s.short_description}`
        .toLowerCase()
        .split(/[\s,/()-]+/)
        .filter((t) => t.length >= 3);
      for (const tok of tokens) {
        if (needle.includes(tok)) score += 10;
      }
      if (needle.includes(s.name_bn.toLowerCase())) score += 50;
      if (needle.includes(s.name_en.toLowerCase())) score += 50;
      return { service: s, score };
    });

    const matched = scored
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.service);

    const targetServices = matched.length > 0 ? matched : activeServices.slice(0, 25);

    const docFormattingTpl = templates.find(
      (t) => t.template_key === 'service_selection' && t.is_enabled,
    );
    const fmt: AiReplyFormattingConfig = {
      ...DEFAULT_DOCUMENT_FORMATTING,
      ...(docFormattingTpl?.formatting_config ?? {}),
    };

    const serviceBlocks = targetServices.map((s) => {
      const mDocs = (s.mandatory_documents ?? []).map(
        (d) =>
          `${fmt.mandatorySymbol || '✅'} ${d.name_bn} (${d.name_en})${d.note ? ` — ${d.note}` : ''}`,
      );
      const aDocs = (s.additional_documents ?? []).map(
        (d) =>
          `- ${d.name_bn} (${d.name_en})${d.note ? ` — ${d.note}` : ''}`,
      );
      const lines = [
        `SERVICE #${s.service_number ?? '-'}: ${s.name_bn} / ${s.name_en} [${s.category}]`,
        s.short_description ? `Description: ${s.short_description}` : '',
        `${fmt.headingEmoji || '📌'} Mandatory Documents (COMPULSORY):`,
        ...(mDocs.length > 0 ? mDocs : ['(Not yet configured — advise contacting shop)']),
        `${fmt.additionalHeadingBn || '📄 Additional Documents (OPTIONAL / CONDITIONAL — NEVER present as mandatory)'}:`,
        ...(aDocs.length > 0 ? aDocs : ['(None listed)']),
        s.special_instructions ? `Special Instructions: ${s.special_instructions}` : '',
        s.eligibility ? `Eligibility: ${s.eligibility}` : '',
        s.application_process ? `Process: ${s.application_process}` : '',
        s.official_url ? `Official URL: ${s.official_url}` : '',
        s.service_price
          ? `Verified Service Price: ${s.service_price}`
          : 'Service Price: NOT CONFIGURED (Do NOT invent a price; direct customer to shop for exact fee)',
        s.estimated_time ? `Estimated Processing Time: ${s.estimated_time}` : '',
        s.needs_review
          ? 'Note: Some additional documents may vary by portal/application — mention conditional nature clearly.'
          : '',
      ].filter(Boolean);
      return lines.join('\n');
    });

    excerpts.push(
      `[VERIFIED SERVICE DOCUMENTS & REQUIREMENTS — STRICT SOURCE OF TRUTH]\n${serviceBlocks.join('\n\n---\n\n')}`,
    );
    titles.push('Service Documents Manager');

    // 3. Formatting & Message Design Instructions from editable WhatsApp Reply Templates
    const enabledTemplates = templates.filter((t) => t.is_enabled);
    if (enabledTemplates.length > 0) {
      const styleDirectives = [
        `Document Heading: ${fmt.headingEmoji || '📌'} ${fmt.headingTextBn || 'জরুরি ডকুমেন্ট'} (use "${fmt.mandatorySymbol || '✅'}" for Mandatory documents only)`,
        `Additional Docs Heading: ${fmt.additionalHeadingBn || '📄 অতিরিক্ত ডকুমেন্ট (প্রয়োজন হলে)'} (use "-" for optional/conditional docs)`,
        `Footer Sign-off: 📍 ${fmt.footerShopName || 'সন্ধ্যা এন্টারপ্রাইজ'} / 📞 ${fmt.footerPhone || '8145586606'}`,
      ];
      const welcomeTpl = enabledTemplates.find((t) => t.template_key === 'welcome');
      const closingTpl = enabledTemplates.find((t) => t.template_key === 'closing_thank_you');
      const statusTpl = enabledTemplates.find((t) => t.template_key === 'status_check_menu');

      if (welcomeTpl) styleDirectives.push(`Welcome Template Reference (BN): ${welcomeTpl.body_bn}`);
      if (closingTpl) styleDirectives.push(`Closing Template Reference (BN): ${closingTpl.body_bn}`);
      if (statusTpl) styleDirectives.push(`Status Check Menu Reference (BN): ${statusTpl.body_bn}`);

      excerpts.push(`[WHATSAPP REPLY DESIGN TEMPLATES]\n${styleDirectives.join('\n')}`);
      titles.push('WhatsApp Reply Templates');
    }

    return { excerpts, documentTitles: titles };
  } catch (err) {
    console.warn('[service-documents] failed to build live KB excerpts:', err);
    return { excerpts: [], documentTitles: [] };
  }
}

export interface TeachingProposal {
  action: 'add_doc' | 'update_doc' | 'move_doc' | 'remove_doc' | 'update_service_field';
  targetServiceId: string | null;
  targetServiceName: string | null;
  docCategory: 'mandatory' | 'additional' | null;
  documentNameBn: string;
  documentNameEn: string;
  documentNote: string;
  fieldKey?: string | null;
  fieldValue?: string | null;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  conflicts: string[];
  summary: string;
  confidence: number;
}

const SERVICE_SYNONYMS: Array<{ patterns: RegExp[]; keywords: string[] }> = [
  { patterns: [/নতুন\s*ভোটার|new\s*voter/i], keywords: ['new-voter-card', 'নতুন ভোটার'] },
  { patterns: [/ভোটার.*(?:সংশোধন|আপডেট)|voter.*correction/i], keywords: ['voter-card-correction'] },
  { patterns: [/নতুন\s*প্যান|new\s*pan/i], keywords: ['new-pan-card'] },
  { patterns: [/প্যান.*(?:সংশোধন|আপডেট)|pan.*correction/i], keywords: ['pan-card-correction'] },
  { patterns: [/আধার.*লিঙ্ক|pan[-\s]?aadhaar/i], keywords: ['pan-aadhaar-linking'] },
  { patterns: [/নতুন\s*আধার|new\s*aadhaar/i], keywords: ['new-aadhaar-card'] },
  { patterns: [/আধার|aadhaar|adhar/i], keywords: ['aadhaar-update'] },
  { patterns: [/রেশন|ration/i], keywords: ['new-ration-card', 'ration-card-correction'] },
  { patterns: [/জন্ম|birth/i], keywords: ['birth-certificate'] },
  { patterns: [/কাস্ট|caste|sc|st|obc/i], keywords: ['caste-certificate'] },
  { patterns: [/ইনকাম|income/i], keywords: ['income-certificate'] },
  { patterns: [/রেসিডেন্সিয়াল|ডোমিসাইল|residential|domicile/i], keywords: ['residential-certificate'] },
  { patterns: [/শ্রম|e[-\s]?shram/i], keywords: ['e-shram-card'] },
  { patterns: [/আয়ুষ্মান|ayushman|pm[-\s]?jay/i], keywords: ['ayushman-bharat-card'] },
  { patterns: [/লক্ষ্মীর|lakshmir|lokkhir/i], keywords: ['lakshmir-bhandar'] },
  { patterns: [/যুব|yuva/i], keywords: ['yuva-sathi-application'] },
  { patterns: [/pm[-\s]?kisan|পিএম[-\s]?কিষাণ/i], keywords: ['pm-kisan-application'] },
  { patterns: [/কৃষক\s*বন্ধু|krishak/i], keywords: ['krishak-bandhu'] },
  { patterns: [/farmer\s*id|ফার্মার/i], keywords: ['farmer-id'] },
  { patterns: [/স্কলারশিপ|scholarship|কন্যাশ্রী|বিবেকানন্দ/i], keywords: ['scholarship-applications'] },
  { patterns: [/বিদ্যুৎ|ইলেকট্রিসিটি|electricity/i], keywords: ['electricity-bill-payment'] },
  { patterns: [/রিচার্জ|recharge/i], keywords: ['mobile-recharge'] },
  { patterns: [/ফর্ম\s*ফিলাপ|form\s*fill/i], keywords: ['online-form-fill-up'] },
];

const KNOWN_DOC_TRANSLATIONS: Array<{ pattern: RegExp; bn: string; en: string }> = [
  {
    pattern: /শিক্ষাগত\s*যোগ্যতার\s*প্রমাণপত্র|শিক্ষাগত\s*যোগ্যতা|educational\s*qualification/i,
    bn: 'শিক্ষাগত যোগ্যতার প্রমাণপত্র',
    en: 'Educational Qualification Proof',
  },
  { pattern: /জন্ম\s*সার্টিফিকেট|birth\s*certificate/i, bn: 'জন্ম সার্টিফিকেট', en: 'Birth Certificate' },
  { pattern: /আধার\s*কার্ড|aadhaar/i, bn: 'আধার কার্ড', en: 'Aadhaar Card' },
  { pattern: /ভোটার\s*কার্ড|voter\s*card/i, bn: 'ভোটার কার্ড', en: 'Voter Card' },
  { pattern: /রেশন\s*কার্ড|ration\s*card/i, bn: 'রেশন কার্ড', en: 'Ration Card' },
  { pattern: /প্যান\s*কার্ড|pan\s*card/i, bn: 'প্যান কার্ড', en: 'PAN Card' },
  { pattern: /ব্যাংক\s*পাসবই|ব্যাংক\s*পাসবুক|bank\s*passbook/i, bn: 'ব্যাংক পাসবই', en: 'Bank Passbook' },
  { pattern: /পাসপোর্ট\s*সাইজ\s*ছবি|passport\s*size\s*photo/i, bn: 'পাসপোর্ট সাইজ ছবি', en: 'Passport Size Photo' },
  { pattern: /ইনকাম\s*সার্টিফিকেট|income\s*certificate/i, bn: 'ইনকাম সার্টিফিকেট', en: 'Income Certificate' },
  { pattern: /কাস্ট\s*সার্টিফিকেট|caste\s*certificate/i, bn: 'কাস্ট সার্টিফিকেট', en: 'Caste Certificate' },
  { pattern: /রেসিডেন্সিয়াল\s*সার্টিফিকেট|ঠিকানার\s*প্রমাণপত্র|address\s*proof/i, bn: 'ঠিকানার প্রমাণপত্র', en: 'Address Proof' },
  { pattern: /জমির\s*পর্চা|খতিয়ান|land\s*record|parcha/i, bn: 'জমির পর্চা / খতিয়ান', en: 'Land Record / Parcha' },
];

export function matchServiceForTeaching(
  instruction: string,
  services: AiServiceRecord[],
  selectedServiceId?: string | null,
): AiServiceRecord | null {
  const lower = instruction.toLowerCase();

  // Direct Bengali/English name match
  const direct = services.find(
    (s) =>
      lower.includes(s.name_en.toLowerCase()) ||
      lower.includes(s.name_bn.toLowerCase()) ||
      lower.includes(s.slug.replace(/-/g, ' ')),
  );
  if (direct) return direct;

  // Synonym match
  for (const group of SERVICE_SYNONYMS) {
    if (group.patterns.some((p) => p.test(instruction))) {
      for (const kw of group.keywords) {
        const hit = services.find(
          (s) =>
            s.slug === kw ||
            s.name_bn.toLowerCase().includes(kw) ||
            s.name_en.toLowerCase().includes(kw),
        );
        if (hit) return hit;
      }
    }
  }

  if (selectedServiceId) {
    return services.find((s) => s.id === selectedServiceId) ?? null;
  }

  return null;
}

/**
 * Deterministic natural-language parser for Bengali, English & mixed Admin Teaching
 * instructions — works even when offline or in unit tests, and can be enriched by AI.
 */
export function parseTeachingInstructionDeterministic(
  instruction: string,
  services: AiServiceRecord[],
  selectedServiceId?: string | null,
): TeachingProposal {
  const trimmed = instruction.trim();
  const matchedService = matchServiceForTeaching(trimmed, services, selectedServiceId);

  const isRemove = /মুছে|বাদ\s*দাও|হটাও|delete|remove/i.test(trimmed);
  const isMove = /সরিয়ে|সরিয়ে|move|shift|transfer/i.test(trimmed);

  const mentionsMandatory =
    /অবশ্যই|জরুরি|বাধ্যতামূলক|mandatory|compulsory|required\s*document/i.test(trimmed);
  const mentionsAdditional =
    /অতিরিক্ত|বিকল্প|ঐচ্ছিক|প্রয়োজন\s*হলে|প্রয়োজন\s*হলে|additional|optional|conditional/i.test(
      trimmed,
    );

  let docCategory: 'mandatory' | 'additional' | null = null;
  if (mentionsMandatory && !mentionsAdditional) docCategory = 'mandatory';
  else if (mentionsAdditional && !mentionsMandatory) docCategory = 'additional';
  else if (mentionsMandatory && mentionsAdditional) {
    // e.g. "নতুন ডকুমেন্ট হিসেবে অতিরিক্ত ডকুমেন্ট থেকে জরুরি..." check target
    docCategory = /জরুরি.*(?:করো|রাখো)|অবশ্যই\s*লাগবে|under\s*mandatory/i.test(trimmed)
      ? 'mandatory'
      : 'additional';
  }

  let docSearchText = trimmed;
  if (matchedService) {
    for (const alias of [matchedService.name_bn, matchedService.name_en]) {
      const cleanAlias = alias.trim();
      if (cleanAlias) {
        docSearchText = docSearchText.replace(
          new RegExp(cleanAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
          ' ',
        );
      }
    }
  }
  docSearchText = docSearchText
    .replace(/(?:নতুন\s*)?(?:ভোটার|প্যান|আধার|রেশন|কাস্ট|ইনকাম|জন্ম|মৃত্যু)\s*(?:কার্ড|সার্টিফিকেট)\s*(?:করার\s*জন্য|আবেদনের\s*জন্য|সংশোধনের\s*জন্য|আপডেটের\s*জন্য|এর\s*জন্য)/gi, ' ')
    .trim();

  let docBn = '';
  let docEn = '';
  for (const known of KNOWN_DOC_TRANSLATIONS) {
    if (known.pattern.test(docSearchText)) {
      docBn = known.bn;
      docEn = known.en;
      break;
    }
  }

  if (!docBn) {
    // Quoted document phrase or cleaned extraction
    const quoted = trimmed.match(/["“'`](.+?)["”'`]/);
    if (quoted?.[1]) {
      docBn = quoted[1].trim();
      docEn = quoted[1].trim();
    } else {
      const stripPhrase = trimmed
        .replace(/^(নতুন\s*)?(ভোটার|প্যান|আধার|রেশন|কাস্ট|ইনকাম)[^ ]*\s*(কার্ড|সার্টিফিকেট)?\s*(করার\s*জন্য|আবেদনের\s*জন্য)?/i, '')
        .replace(/তুমি\s*service\s*documents[-–]?এ\s*(এটি\s*)?(যোগ\s*করে\s*নাও|অ্যাড\s*করো|রাখো)/gi, '')
        .replace(/(অতিরিক্ত|জরুরি|অবশ্যই|বাধ্যতামূলক|mandatory|additional)\s*(ডকুমেন্ট(স)?|documents?)?\s*(হিসেবে|হিসাবে|বলে|এ|তে)?/gi, '')
        .replace(/(এবার\s*থেকে|এখন\s*থেকে|যোগ\s*হয়েছে|যোগ\s*করো|অ্যাড\s*করো|add|please|[।,.])/gi, '')
        .trim();
      docBn = stripPhrase || 'নতুন ডকুমেন্ট';
      docEn = stripPhrase || 'New Document';
    }
  }

  const action: TeachingProposal['action'] = isRemove
    ? 'remove_doc'
    : isMove
      ? 'move_doc'
      : 'add_doc';

  const conflicts: string[] = [];
  if (matchedService && docBn) {
    const inMandatory = (matchedService.mandatory_documents ?? []).some(
      (d) =>
        d.name_bn.toLowerCase() === docBn.toLowerCase() ||
        d.name_en.toLowerCase() === docEn.toLowerCase(),
    );
    const inAdditional = (matchedService.additional_documents ?? []).some(
      (d) =>
        d.name_bn.toLowerCase() === docBn.toLowerCase() ||
        d.name_en.toLowerCase() === docEn.toLowerCase(),
    );

    if (action === 'add_doc') {
      if (docCategory === 'mandatory' && inMandatory) {
        conflicts.push(
          `"${docBn}" ইতিমধ্যেই ${matchedService.name_bn}-এর Mandatory Documents-এ রয়েছে।`,
        );
      } else if (docCategory === 'additional' && inAdditional) {
        conflicts.push(
          `"${docBn}" ইতিমধ্যেই ${matchedService.name_bn}-এর Additional Documents-এ রয়েছে।`,
        );
      } else if (docCategory === 'mandatory' && inAdditional) {
        conflicts.push(
          `"${docBn}" বর্তমানে Additional Documents-এ রয়েছে — অনুমোদন করলে এটি Mandatory Documents-এ স্থানান্তরিত হবে।`,
        );
      } else if (docCategory === 'additional' && inMandatory) {
        conflicts.push(
          `"${docBn}" বর্তমানে Mandatory Documents-এ রয়েছে — অনুমোদন করলে এটি Additional Documents-এ স্থানান্তরিত হবে।`,
        );
      }
    }
  }

  const needsClarification = !matchedService || (!docCategory && action !== 'remove_doc');
  let clarificationQuestion: string | null = null;
  if (!matchedService) {
    clarificationQuestion =
      'কোন পরিষেবার জন্য এই ডকুমেন্টটি আপডেট করতে চান? অনুগ্রহ করে সার্ভিসটির নাম উল্লেখ করুন (যেমন: New Voter Card, PAN Card ইত্যাদি)।';
  } else if (!docCategory && action !== 'remove_doc') {
    clarificationQuestion = `"${docBn}" ডকুমেন্টটি কি ${matchedService.name_bn}-এর Mandatory (অবশ্যই প্রয়োজনীয়) নাকি Additional (অতিরিক্ত/প্রয়োজন অনুযায়ী) তালিকায় যোগ হবে?`;
  }

  return {
    action,
    targetServiceId: matchedService?.id ?? null,
    targetServiceName: matchedService
      ? `${matchedService.name_bn} (${matchedService.name_en})`
      : null,
    docCategory,
    documentNameBn: docBn,
    documentNameEn: docEn,
    documentNote: '',
    needsClarification,
    clarificationQuestion,
    conflicts,
    summary: matchedService
      ? `${matchedService.name_bn}: ${
          action === 'remove_doc'
            ? `Remove "${docBn}"`
            : `${docCategory === 'mandatory' ? 'Mandatory (✅)' : 'Additional (-)'} হিসেবে "${docBn} (${docEn})" যোগ/আপডেট`
        }`
      : `Service clarification needed for "${docBn}"`,
    confidence: needsClarification ? 0.6 : 0.94,
  };
}

export async function applyApprovedTeachingProposal(
  db: SupabaseClient,
  args: {
    accountId: string;
    adminUserId: string;
    adminName: string;
    instruction: string;
    proposal: TeachingProposal;
  },
): Promise<{ service: AiServiceRecord; auditRecorded: boolean }> {
  const { accountId, adminUserId, adminName, instruction, proposal } = args;
  if (!proposal.targetServiceId) {
    throw new Error('Target service ID is required to save update.');
  }

  const { data: existingRow, error: loadErr } = await db
    .from('ai_service_catalog')
    .select('*')
    .eq('id', proposal.targetServiceId)
    .eq('account_id', accountId)
    .single();

  if (loadErr || !existingRow) {
    throw new Error('Target service record not found.');
  }

  const service = existingRow as AiServiceRecord;
  let nextMandatory = [...(service.mandatory_documents ?? [])];
  let nextAdditional = [...(service.additional_documents ?? [])];

  const docMatches = (d: ServiceDocumentItem) =>
    d.name_bn.trim().toLowerCase() === proposal.documentNameBn.trim().toLowerCase() ||
    d.name_en.trim().toLowerCase() === proposal.documentNameEn.trim().toLowerCase();

  if (proposal.action === 'remove_doc') {
    nextMandatory = nextMandatory.filter((d) => !docMatches(d));
    nextAdditional = nextAdditional.filter((d) => !docMatches(d));
  } else {
    // Prevent duplicate entries across both categories when adding/moving
    nextMandatory = nextMandatory.filter((d) => !docMatches(d));
    nextAdditional = nextAdditional.filter((d) => !docMatches(d));

    const newItem: ServiceDocumentItem = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `doc-${Date.now()}`,
      name_bn: proposal.documentNameBn.trim(),
      name_en: (proposal.documentNameEn || proposal.documentNameBn).trim(),
      note: (proposal.documentNote ?? '').trim(),
      needs_review: false,
      sort_order:
        proposal.docCategory === 'mandatory'
          ? nextMandatory.length
          : nextAdditional.length,
    };

    if (proposal.docCategory === 'mandatory') {
      nextMandatory.push(newItem);
    } else {
      nextAdditional.push(newItem);
    }
  }

  const nextVersion = (service.version ?? 1) + 1;
  const nowIso = new Date().toISOString();

  const { data: updated, error: updateErr } = await db
    .from('ai_service_catalog')
    .update({
      mandatory_documents: normalizeDocArray(nextMandatory),
      additional_documents: normalizeDocArray(nextAdditional),
      last_verified_at: nowIso,
      needs_review: false,
      version: nextVersion,
      updated_by: adminUserId,
      updated_at: nowIso,
    })
    .eq('id', service.id)
    .eq('account_id', accountId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    throw new Error(updateErr?.message ?? 'Failed to save teaching update.');
  }

  await recordKnowledgeAudit(db, {
    accountId,
    entityType: 'service_document',
    entityId: service.id,
    entityName: `${service.name_bn} (${service.name_en})`,
    changedField:
      proposal.docCategory === 'mandatory'
        ? 'mandatory_documents'
        : 'additional_documents',
    previousValue: {
      mandatory_documents: service.mandatory_documents,
      additional_documents: service.additional_documents,
    },
    newValue: {
      mandatory_documents: (updated as AiServiceRecord).mandatory_documents,
      additional_documents: (updated as AiServiceRecord).additional_documents,
    },
    previousSnapshot: service as unknown as Record<string, unknown>,
    newSnapshot: updated as unknown as Record<string, unknown>,
    changeSource: 'ai_teaching',
    approvalStatus: 'approved',
    teachingInstruction: instruction,
    adminUserId,
    adminName,
  });

  return { service: updated as AiServiceRecord, auditRecorded: true };
}

export async function listKnowledgeAuditHistory(
  db: SupabaseClient,
  accountId: string,
  limit = 60,
): Promise<AiKnowledgeAuditRecord[]> {
  const { data, error } = await db
    .from('ai_knowledge_audit_history')
    .select('*')
    .eq('account_id', accountId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    if (isMissingRelationError(error)) return [];
    throw error;
  }
  return (data ?? []) as AiKnowledgeAuditRecord[];
}

export function buildUniqueServiceSlug(
  baseName: string,
  existingSlugs: Iterable<string>,
  serviceNumber?: number | null,
): string {
  const set = new Set(existingSlugs);
  const base = slugifyServiceName(baseName, serviceNumber);
  if (!set.has(base)) return base;
  let i = 2;
  while (set.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

export async function resolveAdminName(
  db: SupabaseClient,
  userId: string,
): Promise<string> {
  try {
    const { data } = await db
      .from('profiles')
      .select('full_name, email')
      .eq('user_id', userId)
      .maybeSingle();
    const row = data as { full_name?: string | null; email?: string | null } | null;
    if (row?.full_name?.trim()) return row.full_name.trim();
    if (row?.email?.trim()) return row.email.trim();
  } catch {
    // Non-blocking fallback
  }
  return 'Admin';
}
