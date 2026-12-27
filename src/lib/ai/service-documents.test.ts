import { describe, it, expect } from 'vitest';
import {
  buildMergedSeedServices,
  DEFAULT_DOCUMENT_FORMATTING,
  DEFAULT_SERVICE_DOCUMENTS,
  DEFAULT_WHATSAPP_REPLY_TEMPLATES,
  renderServiceDocumentChecklist,
} from './service-documents-defaults';
import { parseTeachingInstructionDeterministic } from './service-documents-store';
import { analyzeConversationTurn } from './intent-analyzer';
import type { AiServiceRecord } from '@/types';

function makeMockService(
  overrides: Partial<AiServiceRecord> & Pick<AiServiceRecord, 'id' | 'slug' | 'name_bn' | 'name_en'>,
): AiServiceRecord {
  return {
    account_id: 'acc-1',
    service_number: 1,
    category: 'Identity & Government Docs',
    short_description: '',
    mandatory_documents: [],
    additional_documents: [],
    special_instructions: '',
    eligibility: '',
    application_process: '',
    official_url: '',
    estimated_time: '',
    service_price: '',
    info_source: 'Test',
    last_verified_at: null,
    needs_review: false,
    is_enabled: true,
    is_archived: false,
    sort_order: 10,
    version: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('Service Documents Manager & Templates', () => {
  it('merges DEFAULT_SERVICE_DOCUMENTS with COMPLETE SERVICE LIST without duplicate service numbers', () => {
    const sampleKbList = `
A. পরিচয়পত্র ও সরকারি নথি
01. নতুন ভোটার কার্ড
02. ভোটার কার্ড সংশোধন
57. ট্রেড লাইসেন্স
58. নতুন পাসপোর্ট আবেদন
`;
    const merged = buildMergedSeedServices(sampleKbList);
    expect(merged.length).toBeGreaterThanOrEqual(DEFAULT_SERVICE_DOCUMENTS.length + 2);

    const nums = merged.map((s) => s.service_number).filter((n) => n !== null);
    expect(new Set(nums).size).toBe(nums.length);

    const item58 = merged.find((s) => s.service_number === 58);
    expect(item58?.name_bn).toBe('নতুন পাসপোর্ট আবেদন');
    expect(item58?.needs_review).toBe(true);
  });

  it('strictly separates Mandatory (✅) and Additional (-) documents in generated WhatsApp checklists', () => {
    const voter = DEFAULT_SERVICE_DOCUMENTS.find((s) => s.slug === 'new-voter-card')!;
    const msgBn = renderServiceDocumentChecklist(voter, 'bn', DEFAULT_DOCUMENT_FORMATTING);

    expect(msgBn).toContain('📌 জরুরি ডকুমেন্ট');
    expect(msgBn).toContain('✅ আধার কার্ড');
    expect(msgBn).toContain('✅ পাসপোর্ট সাইজ ছবি');
    expect(msgBn).toContain('📄 অতিরিক্ত ডকুমেন্ট (প্রয়োজন হলে)');
    expect(msgBn).toContain('- ঠিকানার প্রমাণপত্র (রেশন কার্ড');
    expect(msgBn).toContain('📍 সন্ধ্যা এন্টারপ্রাইজ');
    expect(msgBn).toContain('📞 8145586606');

    // Never show additional-only document with Mandatory checkmark
    expect(msgBn).not.toContain('✅ ঠিকানার প্রমাণপত্র');

    // Never invent an unconfigured price
    expect(msgBn).not.toContain('সার্ভিস চার্জ');

    const msgEn = renderServiceDocumentChecklist(voter, 'en', DEFAULT_DOCUMENT_FORMATTING);
    expect(msgEn).toContain('✅ Aadhaar Card');
    expect(msgEn).toContain('- Address Proof');
    expect(msgEn).not.toContain('✅ Address Proof');
  });

  it('provides all 14 customer-facing WhatsApp reply design templates', () => {
    expect(DEFAULT_WHATSAPP_REPLY_TEMPLATES).toHaveLength(14);
    const keys = DEFAULT_WHATSAPP_REPLY_TEMPLATES.map((t) => t.template_key);
    expect(keys).toContain('welcome');
    expect(keys).toContain('service_list');
    expect(keys).toContain('service_selection');
    expect(keys).toContain('status_check_menu');
    expect(keys).toContain('closing_thank_you');
    expect(keys).toContain('human_support');
    for (const tpl of DEFAULT_WHATSAPP_REPLY_TEMPLATES) {
      expect(tpl.body_bn.trim().length).toBeGreaterThan(10);
      expect(tpl.body_en.trim().length).toBeGreaterThan(10);
    }
  });

  it('parses Bengali Admin AI Teaching instructions into Additional vs Mandatory proposals accurately', () => {
    const services: AiServiceRecord[] = [
      makeMockService({
        id: 'svc-voter',
        slug: 'new-voter-card',
        name_bn: 'নতুন ভোটার কার্ড',
        name_en: 'New Voter Card',
        mandatory_documents: [
          { id: 'd1', name_bn: 'আধার কার্ড', name_en: 'Aadhaar Card', note: '', needs_review: false, sort_order: 0 },
        ],
        additional_documents: [
          { id: 'd2', name_bn: 'রেশন কার্ড', name_en: 'Ration Card', note: '', needs_review: false, sort_order: 0 },
        ],
      }),
    ];

    // Example 1: Adding Education Proof as Additional Document
    const addProp = parseTeachingInstructionDeterministic(
      'নতুন ভোটার কার্ড করার জন্য এবার থেকে শিক্ষাগত যোগ্যতার প্রমাণপত্রও অতিরিক্ত ডকুমেন্ট হিসেবে যোগ হয়েছে। তুমি Service Documents-এ এটি যোগ করে নাও।',
      services,
    );
    expect(addProp.targetServiceId).toBe('svc-voter');
    expect(addProp.docCategory).toBe('additional');
    expect(addProp.documentNameBn).toBe('শিক্ষাগত যোগ্যতার প্রমাণপত্র');
    expect(addProp.documentNameEn).toBe('Educational Qualification Proof');
    expect(addProp.needsClarification).toBe(false);
    expect(addProp.conflicts).toHaveLength(0);

    // Example 2: Moving Ration Card into Mandatory Documents triggers conflict notice (transfer notice)
    const moveProp = parseTeachingInstructionDeterministic(
      'নতুন ভোটার কার্ড করার জন্য রেশন কার্ড এখন থেকে অবশ্যই লাগবে।',
      services,
    );
    expect(moveProp.targetServiceId).toBe('svc-voter');
    expect(moveProp.docCategory).toBe('mandatory');
    expect(moveProp.documentNameBn).toBe('রেশন কার্ড');
    expect(moveProp.conflicts.length).toBeGreaterThan(0);

    // Example 3: Unclear category asks admin for clarification rather than guessing
    const unclearProp = parseTeachingInstructionDeterministic(
      'নতুন ভোটার কার্ডের জন্য ব্যাংক পাসবই যোগ করো।',
      services,
    );
    expect(unclearProp.targetServiceId).toBe('svc-voter');
    expect(unclearProp.docCategory).toBeNull();
    expect(unclearProp.needsClarification).toBe(true);
    expect(unclearProp.clarificationQuestion).toContain('Mandatory');
  });

  it('distinguishes status check inquiries from new applications and suppresses duplicate welcomes', () => {
    const statusAnalysis = analyzeConversationTurn([
      { role: 'assistant', content: '🙏 নমস্কার! সন্ধ্যা এন্টারপ্রাইজ-এ আপনাকে আন্তরিক স্বাগতম।\n01. নতুন ভোটার কার্ড\n02. প্যান কার্ড' },
      { role: 'user', content: 'আমার ভোটার কার্ডের আবেদনের স্ট্যাটাস চেক করতে চাই' },
    ]);
    expect(statusAnalysis.hasWelcomedAlready).toBe(true);
    expect(statusAnalysis.contextHints.some((h) => /CHECK STATUS/i.test(h))).toBe(true);
    expect(statusAnalysis.contextHints.some((h) => /Do NOT repeat/i.test(h))).toBe(true);

    const englishAnalysis = analyzeConversationTurn([
      { role: 'user', content: 'What documents are required for New PAN Card?' },
    ]);
    expect(englishAnalysis.language).toBe('en');
    expect(englishAnalysis.contextHints.some((h) => /reply in clear, polite English/i.test(h))).toBe(true);
  });
});
