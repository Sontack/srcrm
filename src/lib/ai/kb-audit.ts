import type { SupabaseClient } from '@supabase/supabase-js'

export interface KnowledgeConflictFinding {
  id: string
  severity: 'conflict' | 'warning' | 'info'
  title: string
  description: string
  affectedSources: string[]
  recommendation: string
  documentId?: string
}

export interface KnowledgeAuditReport {
  totalDocuments: number
  discontinuedCount: number
  categoriesPresent: string[]
  emptyRecommendedCategories: string[]
  findings: KnowledgeConflictFinding[]
  scannedAt: string
}

const RECOMMENDED_CATEGORIES = [
  'price_list',
  'faq',
  'document',
  'service',
  'rule',
  'timing',
] as const

interface RawDoc {
  id: string
  title: string
  category: string
  content: string
  metadata?: Record<string, unknown> | null
  updated_at: string
}

/**
 * Non-destructive Knowledge Base & Business Rules auditor.
 * Preserves all existing records untouched while identifying contradictory
 * instructions, outdated entries, spelling variations, or empty categories
 * so the owner can review them without the AI silently inventing answers.
 */
export function auditKnowledgeEntries(
  systemPrompt: string | null | undefined,
  documents: RawDoc[],
): KnowledgeAuditReport {
  const activeDocs = documents.filter(
    (d) => !d.category?.startsWith('_ai_skill') && !d.metadata?.discontinued,
  )
  const discontinuedDocs = documents.filter(
    (d) => !d.category?.startsWith('_ai_skill') && Boolean(d.metadata?.discontinued),
  )

  const findings: KnowledgeConflictFinding[] = []
  const promptText = systemPrompt ?? ''
  const categoriesPresent = Array.from(new Set(activeDocs.map((d) => d.category || 'general')))

  // 1. Check language rule conflict between System Prompt and KB Rules
  const promptSupportsEnglish =
    /ইংরেজিতে লিখলে ইংরেজিতে|exact same language|english in english/i.test(promptText)
  for (const doc of activeDocs) {
    if (/কখনো ইংরেজিতে উত্তর দেবে না|ইংরেজিতে লিখলেও কখনো ইংরেজিতে/i.test(doc.content)) {
      findings.push({
        id: `conflict-lang-${doc.id}`,
        severity: 'conflict',
        title: 'Language Rule Conflict Detected',
        description:
          promptSupportsEnglish
            ? `Your Global System Prompt instructs the AI to reply in English when the customer writes in English, while "${doc.title}" states "কখনো ইংরেজিতে উত্তর দেবে না".`
            : `"${doc.title}" forbids English replies ("কখনো ইংরেজিতে উত্তর দেবে না"), which conflicts with multilingual Human Language Understanding.`,
        affectedSources: ['System Prompt', doc.title],
        recommendation:
          'Active AI Skills prioritize replying in the customer’s language. Update the old line in this KB document when convenient to remove ambiguity.',
        documentId: doc.id,
      })
    }

    // 2. Check unconditional welcome+menu repetition rule in KB
    if (
      /যাই এসএমএস করুক না কেন.*প্রথমেই.*ওয়েলকাম মেসেজ.*পুরো সার্ভিস লিস্ট/i.test(
        doc.content.replace(/\s+/g, ' '),
      )
    ) {
      findings.push({
        id: `conflict-welcome-${doc.id}`,
        severity: 'conflict',
        title: 'Unconditional Welcome Loop Rule in Knowledge Base',
        description: `"${doc.title}" instructs sending the welcome message and full 59-service list regardless of what the customer sends ("যাই এসএমএস করুক না কেন"). This caused repeated welcome messages and misinterpreting short replies.`,
        affectedSources: [doc.title, 'Smart Greeting Management Skill'],
        recommendation:
          'The Skill Execution Engine now overrides unconditional welcomes so greetings only fire once per session. You can soften this paragraph in the KB document for consistency.',
        documentId: doc.id,
      })
    }

    // 3. Check blanket "every single number = service number" rule
    if (/বাকি সব ক্ষেত্রে যেকোনো একক সংখ্যা মানেই সার্ভিস লিস্টের নম্বর/i.test(doc.content)) {
      findings.push({
        id: `conflict-number-${doc.id}`,
        severity: 'warning',
        title: 'Strict Single-Number Rule Can Misclassify Contextual Replies',
        description: `"${doc.title}" maps nearly every single number to a Service List item, which can clash with roll numbers, school classes, or age replies.`,
        affectedSources: [doc.title, 'Conversation Context Understanding Skill'],
        recommendation:
          'Context Skill now protects labeled numbers like "রোল নম্বর ৪২" and "দশম শ্রেণী". Review this clause if needed.',
        documentId: doc.id,
      })
    }
  }

  // 4. Address spelling inconsistency check across System Prompt and KB docs
  const combinedTexts = [
    { source: 'System Prompt', text: promptText },
    ...activeDocs.map((d) => ({ source: d.title, text: d.content, id: d.id })),
  ]
  const addrVariants = new Set<string>()
  const addrSources: string[] = []
  for (const item of combinedTexts) {
    const matches = item.text.match(/সত্যনারায়ণ(?:পুর)?\s*বাজার,\s*আমলা(?:মিথী|মেথী)\s*খেয়াঘাট/g)
    if (matches) {
      for (const m of matches) {
        addrVariants.add(m.replace(/\s+/g, ' ').trim())
      }
      addrSources.push(item.source)
    }
  }
  if (addrVariants.size > 1) {
    findings.push({
      id: 'conflict-address-spelling',
      severity: 'warning',
      title: 'Shop Address Spelling Variation Across Records',
      description: `Found multiple variations of the shop address (${Array.from(addrVariants).join(' vs ')}).`,
      affectedSources: Array.from(new Set(addrSources)),
      recommendation:
        'Verify the exact preferred Bengali spelling of your shop address so all documents match.',
    })
  }

  // 5. Category placement check (e.g. Owner Info placed in FAQ)
  const ownerDocInFaq = activeDocs.find(
    (d) => d.category === 'faq' && /owner info|ওনার সংক্রান্ত/i.test(d.title + ' ' + d.content),
  )
  if (ownerDocInFaq) {
    findings.push({
      id: `info-owner-cat-${ownerDocInFaq.id}`,
      severity: 'info',
      title: 'Owner Info Indexed Under FAQs Category',
      description: `"${ownerDocInFaq.title}" is saved under the FAQs category and remains active and searchable. Note that no separate documents exist under Required Documents or Prices & Services yet.`,
      affectedSources: [ownerDocInFaq.title],
      recommendation:
        'Safe to keep as-is, or optionally add service-specific document checklists under "Required Documents" and fee charts under "Prices & Services".',
      documentId: ownerDocInFaq.id,
    })
  }

  // 6. Empty recommended categories check
  const emptyRecommendedCategories = RECOMMENDED_CATEGORIES.filter(
    (cat) => !categoriesPresent.includes(cat),
  )
  if (emptyRecommendedCategories.length > 0) {
    findings.push({
      id: 'info-empty-categories',
      severity: 'info',
      title: 'Empty Knowledge Categories Protected Against Hallucination',
      description: `No separate documents are currently uploaded in: ${emptyRecommendedCategories.join(', ')}. The AI will NOT invent prices or document checklists and will refer customers to your shop (${promptText.includes('8145586606') ? '8145586606' : 'configured contact'}) when specific pricing/documents are missing.`,
      affectedSources: emptyRecommendedCategories,
      recommendation:
        'Add official documents under Required Documents or Prices & Services whenever you want the AI to quote them directly.',
    })
  }

  return {
    totalDocuments: activeDocs.length,
    discontinuedCount: discontinuedDocs.length,
    categoriesPresent,
    emptyRecommendedCategories,
    findings,
    scannedAt: new Date().toISOString(),
  }
}

export async function runAccountKnowledgeAudit(
  db: SupabaseClient,
  accountId: string,
): Promise<KnowledgeAuditReport> {
  const [{ data: cfg }, { data: docs }] = await Promise.all([
    db
      .from('ai_configs')
      .select('system_prompt')
      .eq('account_id', accountId)
      .maybeSingle(),
    db
      .from('ai_knowledge_documents')
      .select('id, title, category, content, metadata, updated_at')
      .eq('account_id', accountId)
      .order('updated_at', { ascending: false }),
  ])

  return auditKnowledgeEntries(
    (cfg as { system_prompt?: string | null } | null)?.system_prompt,
    (docs ?? []) as RawDoc[],
  )
}
