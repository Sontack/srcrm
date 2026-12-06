import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiConfig, ChatMessage } from './types';

const h = vi.hoisted(() => ({
  generateReply: vi.fn(),
  findExistingContact: vi.fn(),
}));

vi.mock('./generate', () => ({
  generateReply: h.generateReply,
}));

vi.mock('@/lib/contacts/dedupe', () => ({
  findExistingContact: h.findExistingContact,
  isUniqueViolation: (err: unknown) =>
    Boolean(err && typeof err === 'object' && (err as { code?: string }).code === '23505'),
}));

import {
  extractContactInfoDeterministic,
  extractContactInfoWithAi,
  shouldUpdateContactAddress,
  syncExtractedContact,
} from './contact-extraction';
import { analyzeConversationTurn } from './intent-analyzer';

function makeConfig(): AiConfig {
  return {
    provider: 'openai',
    model: 'gpt-4o-mini',
    baseUrl: null,
    apiKey: 'sk-test',
    systemPrompt: null,
    isActive: true,
    autoReplyEnabled: true,
    autoReplyMaxPerConversation: 20,
    handoffAgentId: null,
    embeddingsApiKey: null,
  };
}

describe('contact-extraction (Bengali & English)', () => {
  beforeEach(() => {
    h.generateReply.mockReset();
    h.findExistingContact.mockReset();
  });

  it('extracts Bengali name and address accurately preserving spelling', () => {
    const messages: ChatMessage[] = [
      {
        role: 'user',
        content: 'আমার নাম সুমন মণ্ডল, ঠিকানা সত্যনারায়ণপুর বাজার।',
      },
    ];
    const res = extractContactInfoDeterministic(messages);
    expect(res.name).toBe('সুমন মণ্ডল');
    expect(res.address).toBe('সত্যনারায়ণপুর বাজার');
    expect(res.addressConfidence).toBe('high');
    expect(res.needsAddressClarification).toBe(false);
  });

  it('extracts English name and address accurately', () => {
    const messages: ChatMessage[] = [
      {
        role: 'user',
        content: 'My name is Suman Mandal. My address is Satyanarayanpur Bazar.',
      },
    ];
    const res = extractContactInfoDeterministic(messages);
    expect(res.name).toBe('Suman Mandal');
    expect(res.address).toBe('Satyanarayanpur Bazar');
    expect(res.addressConfidence).toBe('high');
    expect(res.needsAddressClarification).toBe(false);
  });

  it('recognizes name and address provided across multiple messages', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'আমার নাম সুমন মণ্ডল' },
      { role: 'assistant', content: 'ধন্যবাদ! আপনার সম্পূর্ণ ঠিকানাটি জানাবেন?' },
      { role: 'user', content: 'সত্যনারায়ণপুর বাজার' },
    ];
    const res = extractContactInfoDeterministic(messages);
    expect(res.name).toBe('সুমন মণ্ডল');
    expect(res.address).toBe('সত্যনারায়ণপুর বাজার');
    expect(res.addressConfidence).toBe('high');
  });

  it('does NOT extract customer address when customer asks for shop address', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'আপনাদের ঠিকানা কোথায়?' },
    ];
    const res = extractContactInfoDeterministic(messages);
    expect(res.address).toBeNull();
    expect(res.addressConfidence).toBe('none');
  });

  it('flags vague/unclear addresses for clarification instead of guessing', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'আমার ঠিকানা বাজারের কাছে' },
    ];
    const res = extractContactInfoDeterministic(messages);
    expect(res.address).toBeNull();
    expect(res.addressConfidence).toBe('low');
    expect(res.needsAddressClarification).toBe(true);
  });

  it('never overwrites a complete existing address with shorter or uncertain info', () => {
    const shorter = extractContactInfoDeterministic([
      { role: 'user', content: 'My address is Satyanarayanpur' },
    ]);
    expect(
      shouldUpdateContactAddress('Satyanarayanpur Bazar, South 24 Parganas', shorter)
    ).toBe(false);

    // Allows expanding with more detail
    const richer = extractContactInfoDeterministic([
      {
        role: 'user',
        content: 'My address is Satyanarayanpur Bazar, South 24 Parganas, PIN 743347',
      },
    ]);
    expect(
      shouldUpdateContactAddress('Satyanarayanpur Bazar, South 24 Parganas', richer)
    ).toBe(true);

    // Allows explicit update
    const explicit = extractContactInfoDeterministic([
      { role: 'user', content: 'আমার নতুন ঠিকানা কুলপি রোড, বারুইপুর' },
    ]);
    expect(shouldUpdateContactAddress('সত্যনারায়ণপুর বাজার', explicit)).toBe(true);
  });

  it('uses AI extraction fallback for conversational phrasing without inventing data', async () => {
    h.generateReply.mockResolvedValue({
      text: JSON.stringify({
        name: 'Suman Mandal',
        address: 'Satyanarayanpur Bazar, Mathurapur',
        address_confidence: 'high',
        needs_address_clarification: false,
        is_explicit_address_update: false,
      }),
      usage: null,
    });

    const db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const res = await extractContactInfoWithAi({
      db,
      accountId: 'acct-1',
      config: makeConfig(),
      messages: [
        {
          role: 'user',
          content: 'Hello, I am Suman Mandal from Satyanarayanpur Bazar, Mathurapur.',
        },
      ],
    });
    expect(res.name).toBe('Suman Mandal');
    expect(res.address).toBe('Satyanarayanpur Bazar, Mathurapur');
    expect(res.addressConfidence).toBe('high');
  });

  it('matches existing contact by phone and updates only relevant fields', async () => {
    const updates: Record<string, unknown>[] = [];
    h.findExistingContact.mockResolvedValue({
      id: 'ct-1',
      name: '+919876543210',
      phone: '+919876543210',
      address: null,
      email: 'existing@example.com',
    });

    const db = {
      from: (table: string) => {
        expect(table).toBe('contacts');
        return {
          update: (payload: Record<string, unknown>) => {
            updates.push(payload);
            return {
              eq: () => ({
                eq: () => Promise.resolve({ error: null }),
              }),
            };
          },
        };
      },
    } as unknown as SupabaseClient;

    const extraction = extractContactInfoDeterministic([
      {
        role: 'user',
        content: 'আমার নাম সুমন মণ্ডল, ঠিকানা সত্যনারায়ণপুর বাজার।',
      },
    ]);

    const outcome = await syncExtractedContact({
      db,
      accountId: 'acct-1',
      phone: '+919876543210',
      extraction,
    });

    expect(outcome.contactId).toBe('ct-1');
    expect(outcome.updatedFields).toEqual(['name', 'address']);
    expect(updates).toHaveLength(1);
    expect(updates[0].name).toBe('সুমন মণ্ডল');
    expect(updates[0].address).toBe('সত্যনারায়ণপুর বাজার');
    expect(updates[0]).not.toHaveProperty('email');
    expect(updates[0]).not.toHaveProperty('phone');
  });

  it('classifies self-shared Bengali/English address as contextual_info, not shop inquiry', () => {
    const bn = analyzeConversationTurn([
      { role: 'user', content: 'আমার নাম সুমন মণ্ডল, ঠিকানা সত্যনারায়ণপুর বাজার।' },
    ]);
    expect(bn.intent).toBe('contextual_info');

    const en = analyzeConversationTurn([
      { role: 'user', content: 'My name is Suman Mandal. My address is Satyanarayanpur Bazar.' },
    ]);
    expect(en.intent).toBe('contextual_info');
  });
});
