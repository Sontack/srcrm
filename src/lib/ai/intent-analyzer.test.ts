import { describe, expect, it } from 'vitest';
import {
  analyzeConversationTurn,
  detectLanguage,
  isDuplicateBotReply,
  isInternalCrmSystemMessage,
} from './intent-analyzer';
import type { ChatMessage } from './types';

describe('AI Intent & Conversation Context Analyzer', () => {
  it('detects Bengali, English, and Banglish accurately', () => {
    expect(detectLanguage('দশম শ্রেণী')).toBe('bn');
    expect(detectLanguage('PAN Card করতে চাই')).toBe('bn');
    expect(detectLanguage('What documents are required for PAN card?')).toBe('en');
    expect(detectLanguage('pan card korte ki ki kagoj lagbe')).toBe('mixed');
  });

  it('Scenario 1: Understands "দশম শ্রেণী" as educational qualification, NOT unavailable service', () => {
    const res = analyzeConversationTurn([{ role: 'user', content: 'দশম শ্রেণী' }]);
    expect(res.intent).toBe('contextual_info');
    expect(res.contextualEntity?.type).toBe('education_qualification');
    expect(res.contextHints.join(' ')).toContain('নামে আমাদের কোনো পরিষেবা নেই');
  });

  it('Scenario 2: Understands "আমি দশম শ্রেণীতে পড়ি" as school class', () => {
    const res = analyzeConversationTurn([{ role: 'user', content: 'আমি দশম শ্রেণীতে পড়ি' }]);
    expect(res.intent).toBe('contextual_info');
    expect(res.contextualEntity?.type).toBe('education_qualification');
    expect(res.language).toBe('bn');
  });

  it('Scenario 3: Treats "রোল নম্বর ৪২" as contextual answer, NOT Service #42', () => {
    const history: ChatMessage[] = [
      { role: 'user', content: 'আমি দশম শ্রেণীতে পড়ি' },
      { role: 'assistant', content: 'আপনার রোল নম্বর এবং কোন পরিষেবা লাগবে জানাবেন?' },
      { role: 'user', content: 'রোল নম্বর ৪২' },
    ];
    const res = analyzeConversationTurn(history);
    expect(res.intent).toBe('contextual_info');
    expect(res.contextualEntity?.type).toBe('contextual_detail');
    expect(res.contextHints.join(' ').toLowerCase()).toContain('not a service menu number');
  });

  it('Scenario 4: Handles first "ধন্যবাদ" as single closing, suppresses repeated "ধন্যবাদ" loop', () => {
    // First thank-you after normal help
    const firstThanks = analyzeConversationTurn([
      { role: 'user', content: 'PAN Card করতে চাই' },
      { role: 'assistant', content: 'আমাদের এখানে প্যান কার্ডের পরিষেবা রয়েছে।' },
      { role: 'user', content: 'ধন্যবাদ' },
    ]);
    expect(firstThanks.intent).toBe('closing');
    expect(firstThanks.isRepeatedClosing).toBe(false);

    // Customer repeats "ধন্যবাদ! 😊" AFTER bot already replied "আপনাকে স্বাগতম!"
    const repeatedThanks = analyzeConversationTurn([
      { role: 'user', content: 'ধন্যবাদ' },
      {
        role: 'assistant',
        content: 'আপনাকে স্বাগতম! 😊 আপনার যদি কোনো প্রশ্ন থাকে জিজ্ঞাসা করতে পারেন।',
      },
      { role: 'user', content: 'ধন্যবাদ! 😊' },
    ]);
    expect(repeatedThanks.intent).toBe('closing');
    expect(repeatedThanks.isRepeatedClosing).toBe(true);
  });

  it('Scenario 5: Handles English "Thanks" cleanly without repeating welcome', () => {
    const res = analyzeConversationTurn([
      {
        role: 'assistant',
        content: 'নমস্কার! সন্ধ্যা এন্টারপ্রাইজে আপনাকে আন্তরিক স্বাগতম। SERVICE LIST: 01...',
      },
      { role: 'user', content: 'Thanks' },
    ]);
    expect(res.intent).toBe('closing');
    expect(res.language).toBe('en');
    expect(res.hasWelcomedAlready).toBe(true);
    expect(res.contextHints.join(' ').toLowerCase()).toContain('reply in clear, polite english');
  });

  it('Resumes normal assistance after closing when customer asks a new question', () => {
    const res = analyzeConversationTurn([
      { role: 'user', content: 'ধন্যবাদ' },
      { role: 'assistant', content: 'আপনাকে স্বাগতম!' },
      { role: 'user', content: 'আধার কার্ড সংশোধন করতে চাই' },
    ]);
    expect(res.intent).toBe('service_inquiry');
    expect(res.isClosing).toBe(false);
    expect(res.isRepeatedClosing).toBe(false);
    expect(res.activeServiceContext).toContain('আধার কার্ড');
  });

  it('Scenario 6: Recognizes "Hi" as first greeting vs already-welcomed repeat', () => {
    const freshHi = analyzeConversationTurn([{ role: 'user', content: 'Hi' }]);
    expect(freshHi.intent).toBe('greeting');
    expect(freshHi.hasWelcomedAlready).toBe(false);

    const midChatHi = analyzeConversationTurn([
      { role: 'user', content: 'Hi' },
      {
        role: 'assistant',
        content: 'Welcome to Sandhya Enterprise! SERVICE LIST: 01. Voter Card...',
      },
      { role: 'user', content: 'Hi' },
    ]);
    expect(midChatHi.intent).toBe('greeting');
    expect(midChatHi.hasWelcomedAlready).toBe(true);
  });

  it('Scenario 7: Understands "দশম শ্রেণীর সার্টিফিকেট লাগবে" as certificate/service request needing polite guidance', () => {
    const res = analyzeConversationTurn([
      { role: 'user', content: 'দশম শ্রেণীর সার্টিফিকেট লাগবে' },
    ]);
    expect(res.intent).toBe('service_inquiry');
    expect(res.contextualEntity?.type).toBe('education_qualification');
  });

  it('Scenario 8 & 9: Resolves "PAN Card করতে চাই" and follow-up "এটা করতে কি কি ডকুমেন্ট লাগবে?"', () => {
    const step1 = analyzeConversationTurn([{ role: 'user', content: 'PAN Card করতে চাই' }]);
    expect(step1.intent).toBe('service_inquiry');
    expect(step1.activeServiceContext).toContain('PAN Card');

    const step2 = analyzeConversationTurn([
      { role: 'user', content: 'PAN Card করতে চাই' },
      {
        role: 'assistant',
        content: 'হ্যাঁ, আমাদের এখানে প্যান কার্ডের পরিষেবা (03/04) রয়েছে।',
      },
      { role: 'user', content: 'এটা করতে কি কি ডকুমেন্ট লাগবে?' },
    ]);
    expect(step2.intent).toBe('document_inquiry');
    expect(step2.isPronounFollowUp).toBe(true);
    expect(step2.activeServiceContext).toContain('PAN Card');
    expect(step2.expandedKnowledgeQuery).toContain('PAN Card');
  });

  it('Filters internal CRM takeover/resume notices and detects duplicate bot replies', () => {
    expect(
      isInternalCrmSystemMessage(
        '🤖 Conversation returned to AI Assistant by Suman. AI auto-reply is now active.',
      ),
    ).toBe(true);
    expect(
      isInternalCrmSystemMessage('👤 Human takeover activated by Suman. AI auto-reply is now paused.'),
    ).toBe(true);

    expect(
      isDuplicateBotReply(
        'আপনাকে স্বাগতম! আমাদের কোনো পরিষেবা জানতে চাইলে বলুন।',
        ['আপনাকে স্বাগতম! 😊 আমাদের কোনো পরিষেবা জানতে চাইলে বলুন।'],
      ),
    ).toBe(true);
  });
});
