import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiConfig } from './types';
import { BUILTIN_AI_SKILLS } from './builtin-skills';
import { auditKnowledgeEntries } from './kb-audit';
import { analyzeConversationTurn } from './intent-analyzer';

const h = vi.hoisted(() => ({
  generateReply: vi.fn(),
  retrieveKnowledge: vi.fn(),
}));

vi.mock('./generate', () => ({
  generateReply: h.generateReply,
}));

vi.mock('./knowledge', () => ({
  retrieveKnowledge: h.retrieveKnowledge,
}));

import { executeAiSkillPipeline, selectRelevantSkills, resolveInstructionConflicts } from './skill-engine';

function makeConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    provider: 'openai_compatible',
    model: 'models/gemini-2.5-flash-lite',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiKey: 'AIzaSyTest',
    systemPrompt:
      'তুমি প্রিয়া, সন্ধ্যা এন্টারপ্রাইজ-এর AI Assistant। কাস্টমারের ভাষা অনুযায়ী উত্তর দেবে (বাংলায় লিখলে বাংলায়, ইংরেজিতে লিখলে ইংরেজিতে)।',
    isActive: true,
    autoReplyEnabled: true,
    autoReplyMaxPerConversation: 20,
    handoffAgentId: null,
    embeddingsApiKey: null,
    ...overrides,
  };
}

function makeMockDb(kbDocs: Array<{ id: string; title: string; category: string; content: string; metadata?: Record<string, unknown> }> = []) {
  const executionsLogged: Record<string, unknown>[] = [];
  const skills = BUILTIN_AI_SKILLS.map((seed, idx) => ({
    id: `skill-${idx + 1}`,
    account_id: 'acct-1',
    slug: seed.slug,
    name: seed.name,
    description: seed.description,
    category: seed.category,
    instructions: seed.instructions,
    examples: seed.examples,
    trigger_intents: seed.triggerIntents,
    trigger_keywords: seed.triggerKeywords,
    is_enabled: seed.isEnabled,
    is_builtin: true,
    always_active: seed.alwaysActive,
    priority: seed.priority,
    execution_order: seed.executionOrder,
    version: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }));

  const db = {
    from: (table: string) => {
      if (table === 'ai_skills') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
            resolve({ data: skills, error: null }),
        };
        return chain;
      }
      if (table === 'ai_skill_executions') {
        return {
          insert: (row: Record<string, unknown>) => {
            executionsLogged.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }
      if (table === 'ai_knowledge_documents') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => Promise.resolve({ data: kbDocs, error: null }),
        };
        return chain;
      }
      if (table === 'ai_knowledge_chunks') {
        const chunks = kbDocs.map((d, i) => ({
          id: `chunk-${i}`,
          document_id: d.id,
          chunk_index: 0,
          content: d.content,
        }));
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => Promise.resolve({ data: chunks, error: null }),
        };
        return chain;
      }
      return {
        select: () => ({
          eq: () => Promise.resolve({ data: [], error: null }),
        }),
      };
    },
  };

  return { db: db as unknown as SupabaseClient, executionsLogged };
}

beforeEach(() => {
  h.generateReply.mockReset();
  h.retrieveKnowledge.mockReset();
  h.retrieveKnowledge.mockResolvedValue([]);
});

describe('Intelligent Skill Execution Engine', () => {
  it('selects relevant skills dynamically by intent & priority instead of running unrelated skills', () => {
    const analysis = analyzeConversationTurn([{ role: 'user', content: 'Thanks' }]);
    const builtinAsSkills = BUILTIN_AI_SKILLS.map((s, i) => ({
      ...s,
      id: `s-${i}`,
      accountId: 'acct-1',
      version: 1,
      createdAt: '',
      updatedAt: '',
    }));

    const selected = selectRelevantSkills(builtinAsSkills, analysis);
    const slugs = selected.map((s) => s.slug);

    // Always active + Closing skill should be selected; Greeting & Handoff should NOT
    expect(slugs).toContain('human_language_understanding');
    expect(slugs).toContain('smart_thank_you_and_closing');
    expect(slugs).not.toContain('smart_greeting_management');
    expect(slugs).not.toContain('human_takeover_and_notification');
  });

  it('suppresses repeated closing loops ("ধন্যবাদ" after "স্বাগতম") without calling LLM', async () => {
    const { db, executionsLogged } = makeMockDb();
    const res = await executeAiSkillPipeline({
      db,
      accountId: 'acct-1',
      config: makeConfig(),
      messages: [
        { role: 'user', content: 'ধন্যবাদ' },
        { role: 'assistant', content: 'আপনাকে স্বাগতম! 😊' },
        { role: 'user', content: 'ধন্যবাদ! 😊' },
      ],
      mode: 'auto_reply',
      source: 'auto_reply',
    });

    expect(res.shouldReply).toBe(false);
    expect(res.trace.outcome).toBe('suppressed_closing');
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(executionsLogged).toHaveLength(1);
    expect(executionsLogged[0].outcome).toBe('suppressed_closing');
  });

  it('prevents duplicate identical bot replies before sending', async () => {
    const { db, executionsLogged } = makeMockDb();
    h.generateReply.mockResolvedValue({
      text: 'আমাদের দোকান সকাল ৭টা থেকে খোলা থাকে।',
      handoff: false,
      usage: null,
    });

    const res = await executeAiSkillPipeline({
      db,
      accountId: 'acct-1',
      config: makeConfig(),
      messages: [
        { role: 'user', content: 'কখন খোলা থাকে?' },
        { role: 'assistant', content: 'আমাদের দোকান সকাল ৭টা থেকে খোলা থাকে।' },
        { role: 'user', content: 'দোকান কি খোলা?' },
      ],
      mode: 'auto_reply',
      source: 'auto_reply',
    });

    expect(res.shouldReply).toBe(false);
    expect(res.trace.outcome).toBe('suppressed_duplicate');
    expect(executionsLogged[0].outcome).toBe('suppressed_duplicate');
  });

  it('excludes discontinued KB docs and retrieves all active docs contiguously (items 01–59 + Owner)', async () => {
    const { db } = makeMockDb([
      {
        id: 'doc-rules',
        title: 'AI AGENT RULES & WORKFLOW LOGIC',
        category: 'rule',
        content: 'সবসময় বাংলায় এবং বাংলা অক্ষরে উত্তর দেবে। কাস্টমার ইংরেজিতে লিখলেও কখনো ইংরেজিতে উত্তর দেবে না।',
      },
      {
        id: 'doc-services',
        title: 'COMPLETE SERVICE LIST',
        category: 'service',
        content: '03. প্যান কার্ড – নতুন আবেদন\n59. অন্যান্য অনলাইন ডকুমেন্ট পরিষেবা',
      },
      {
        id: 'doc-old',
        title: 'Old Discontinued Pricing 2023',
        category: 'price_list',
        content: 'Old fee Rs 50 (outdated)',
        metadata: { discontinued: true },
      },
    ]);

    h.generateReply.mockResolvedValue({
      text: 'Yes, we offer PAN Card services.',
      handoff: false,
      usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
    });

    const res = await executeAiSkillPipeline({
      db,
      accountId: 'acct-1',
      config: makeConfig(),
      messages: [{ role: 'user', content: 'Do you do PAN card service?' }],
      mode: 'auto_reply',
      source: 'playground',
    });

    expect(res.shouldReply).toBe(true);
    expect(res.trace.knowledgeDocsUsed).toContain('COMPLETE SERVICE LIST');
    expect(res.trace.knowledgeDocsUsed).not.toContain('Old Discontinued Pricing 2023');

    // System prompt should contain conflict resolution overriding old "never English" rule
    const systemPrompt = h.generateReply.mock.calls[0][0].systemPrompt as string;
    expect(systemPrompt).not.toContain('Old fee Rs 50');
    expect(systemPrompt).toContain('59. অন্যান্য অনলাইন ডকুমেন্ট পরিষেবা');
    expect(res.trace.conflictResolutions.length).toBeGreaterThan(0);
  });

  it('audits real Sandhya Enterprise KB conflicts non-destructively', () => {
    const report = auditKnowledgeEntries(makeConfig().systemPrompt, [
      {
        id: 'doc-1',
        title: 'AI AGENT RULES & WORKFLOW LOGIC',
        category: 'rule',
        content:
          'ঠিকানা: সত্যনারায়ণ বাজার, আমলামেথী খেয়াঘাট। কখনো ইংরেজিতে উত্তর দেবে না। যাই এসএমএস করুক না কেন প্রথমেই ওয়েলকাম মেসেজ পুরো সার্ভিস লিস্ট পাঠাবে। বাকি সব ক্ষেত্রে যেকোনো একক সংখ্যা মানেই সার্ভিস লিস্টের নম্বর।',
        updated_at: '2026-11-23T00:00:00Z',
      },
      {
        id: 'doc-2',
        title: 'Owner Info',
        category: 'faq',
        content: 'ঠিকানা: সত্যনারায়ণপুর বাজার, আমলামেথী খেয়াঘাট।',
        updated_at: '2026-11-22T00:00:00Z',
      },
    ]);

    const titles = report.findings.map((f) => f.title);
    expect(titles).toContain('Language Rule Conflict Detected');
    expect(titles).toContain('Unconditional Welcome Loop Rule in Knowledge Base');
    expect(titles).toContain('Shop Address Spelling Variation Across Records');
    expect(report.emptyRecommendedCategories).toContain('document');
    expect(report.emptyRecommendedCategories).toContain('price_list');
  });

  it('tests an individual skill in isolation via forcedSkill even when disabled', async () => {
    const { db } = makeMockDb();
    h.generateReply.mockResolvedValue({
      text: 'Custom skill reply ok',
      handoff: false,
      usage: null,
    });

    const customDisabledSkill = {
      ...BUILTIN_AI_SKILLS[0],
      id: 'custom-1',
      accountId: 'acct-1',
      slug: 'custom_test_skill',
      name: 'My Custom Draft Skill',
      isEnabled: false,
      isBuiltin: false,
      version: 1,
      createdAt: '',
      updatedAt: '',
    };

    const res = await executeAiSkillPipeline({
      db,
      accountId: 'acct-1',
      config: makeConfig(),
      messages: [{ role: 'user', content: 'দশম শ্রেণী' }],
      mode: 'auto_reply',
      source: 'skill_test',
      forcedSkill: customDisabledSkill,
    });

    expect(res.shouldReply).toBe(true);
    expect(res.trace.selectedSkills).toHaveLength(1);
    expect(res.trace.selectedSkills[0].name).toBe('My Custom Draft Skill');
  });

  it('resolves conflict when contextual entity like "রোল নম্বর ৪২" hits single-number KB rule', () => {
    const analysis = analyzeConversationTurn([{ role: 'user', content: 'রোল নম্বর ৪২' }]);
    const conflicts = resolveInstructionConflicts(
      makeConfig(),
      analysis,
      ['বাকি সব ক্ষেত্রে যেকোনো একক সংখ্যা মানেই সার্ভিস লিস্টের নম্বর।'],
      [],
    );
    expect(conflicts.some((c) => c.includes('রোল নম্বর ৪২'))).toBe(true);
  });
});
