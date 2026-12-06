import type { SupabaseClient } from '@supabase/supabase-js'
import { findExistingContact, isUniqueViolation } from '@/lib/contacts/dedupe'
import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils'
import { executeWithFailover } from './key-manager'
import { generateReply } from './generate'
import type { AiConfig, ChatMessage } from './types'

export type ExtractionConfidence = 'high' | 'low' | 'none'

export interface ContactExtractionResult {
  name: string | null
  nameConfidence: ExtractionConfidence
  isExplicitNameIntro: boolean
  address: string | null
  addressConfidence: ExtractionConfidence
  isExplicitAddressUpdate: boolean
  needsAddressClarification: boolean
  unclearAddressReason: string | null
  source: 'deterministic' | 'ai' | 'hybrid' | 'none'
}

export interface SyncContactOutcome {
  contactId: string | null
  created: boolean
  updatedFields: Array<'name' | 'address'>
  savedName: string | null
  savedAddress: string | null
  extraction: ContactExtractionResult
  contextHints: string[]
}

const SHOP_ADDRESS_QUESTION_RE =
  /আপনাদের\s*(দোকান(?:ের)?|অফিস(?:ের)?|শপ(?:ের)?|সেন্টার(?:ের)?)?\s*ঠিকানা|তোমাদের\s*ঠিকানা|দোকান(?:ের)?\s*ঠিকানা|কোথায়\s*(?:অবস্থিত|দোকান|অফিস|ঠিকানা)|ঠিকানা\s*(?:কোথায়|কী|কি|বলুন|জানান|দিন)\b|\b(?:your|shop|store|office|business|center|centre)\s*(?:'s)?\s*(?:address|location)\b|\bwhere\s+(?:is|are)\s+(?:you|your|the\s+(?:shop|store|office))\b/i

const ASSISTANT_ASKED_ADDRESS_RE =
  /আপনার\s*(?:নাম\s*(?:ও|এবং)\s*)?(?:সম্পূর্ণ\s*)?ঠিকানা|ঠিকানা(?:টি)?\s*(?:জানাবেন|বলবেন|লিখুন|দিন|পাঠান|কী|কি)|(?:full|complete|delivery)?\s*address|confirm\s+your\s+address/i

const ASSISTANT_ASKED_NAME_RE =
  /আপনার\s*(?:শুভ\s*)?নাম\s*(?:জানাবেন|বলবেন|কী|কি|লিখুন)|what\s+is\s+your\s+name|your\s+(?:full\s+)?name/i

const EXPLICIT_UPDATE_RE =
  /নতুন\s*ঠিকানা|সঠিক\s*ঠিকানা|ঠিকানা\s*(?:পরিবর্তন|বদলে|আপডেট|সংশোধন)|new\s*address|correct\s*address|update\s*(?:my\s*)?address|change\s*(?:my\s*)?address/i

const VAGUE_ADDRESS_VALUES = new Set([
  'home',
  'house',
  'shop',
  'bazar',
  'bazaar',
  'market',
  'station',
  'village',
  'gram',
  'here',
  'near bazar',
  'near bazaar',
  'near market',
  'near station',
  'near school',
  'near temple',
  'near mosque',
  'বাড়ি',
  'বাড়িতে',
  'বাসা',
  'গ্রাম',
  'গ্রামে',
  'বাজার',
  'বাজারে',
  'বাজারের কাছে',
  'স্টেশনের কাছে',
  'স্কুলের কাছে',
  'দোকানের কাছে',
  'দোকানের পাশে',
  'এখানে',
  'হ্যাঁ',
  'হ্যা',
  'না',
  'ok',
  'okay',
  'yes',
  'no',
  'n/a',
  'na',
  'unknown',
  'none',
])

const NON_ADDRESS_QUESTION_OR_NOISE_RE =
  /\?|কোথায়|কবে|কত\s*টাকা|দাম\s*কত|\bwhere\b|\bwhen\b|\bprice\b|\bfee\b|\bcost\b/i

function cleanExtractedText(raw: string): string {
  return raw
    .replace(/^[\s:：\-–—=.,;|।]+/, '')
    .replace(/[\s.,;|।]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isLikelyShopAddressQuestion(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (SHOP_ADDRESS_QUESTION_RE.test(trimmed)) return true
  // Question mark alongside address keyword without self-pronoun
  if (
    trimmed.includes('?') &&
    /(?:ঠিকানা|লোকেশন|\baddress\b|\blocation\b)/i.test(trimmed) &&
    !/(?:আমার\s*ঠিকানা|my\s+address)/i.test(trimmed)
  ) {
    return true
  }
  return false
}

export function assessExtractedAddress(raw: string | null | undefined): {
  value: string | null
  confidence: ExtractionConfidence
  needsClarification: boolean
  reason: string | null
} {
  if (!raw) {
    return { value: null, confidence: 'none', needsClarification: false, reason: null }
  }

  const cleaned = cleanExtractedText(raw)
  if (!cleaned) {
    return { value: null, confidence: 'none', needsClarification: false, reason: null }
  }

  if (NON_ADDRESS_QUESTION_OR_NOISE_RE.test(cleaned)) {
    return { value: null, confidence: 'none', needsClarification: false, reason: null }
  }

  // Reject pure phone numbers or pure digits
  if (/^[+\d\s().-]+$/.test(cleaned)) {
    return {
      value: null,
      confidence: 'low',
      needsClarification: true,
      reason: 'Digits/phone only — not a street/locality address',
    }
  }

  const lower = cleaned.toLowerCase()
  if (VAGUE_ADDRESS_VALUES.has(lower)) {
    return {
      value: cleaned,
      confidence: 'low',
      needsClarification: true,
      reason: 'Address is too generic/incomplete (missing locality or village/street name)',
    }
  }

  // Reject purely relative landmark phrases without a named locality ("near the market", "পাড়ার মোড়ে")
  if (
    /^(?:near|beside|opposite|behind|in front of)\s+(?:the\s+)?(?:market|bazar|bazaar|station|school|hospital|temple|mosque|bus\s*stand|shop)$/i.test(
      lower,
    ) ||
    /^(?:বাজার|স্টেশন|স্কুল|মন্দির|মসজিদ|দোকান|মোড়)(?:ের)?\s*(?:কাছে|পাশে|সামনে|পেছনে)$/.test(
      cleaned,
    )
  ) {
    return {
      value: cleaned,
      confidence: 'low',
      needsClarification: true,
      reason: 'Landmark-only phrase without a specific area or village/town name',
    }
  }

  // Meaningful character length check (preserve Bengali letters + combining marks)
  const letterCount = (cleaned.match(/[\p{L}\p{M}]/gu) ?? []).length
  if (letterCount < 3 || cleaned.length < 4) {
    return {
      value: cleaned,
      confidence: 'low',
      needsClarification: true,
      reason: 'Address is too short to be complete',
    }
  }

  return {
    value: cleaned,
    confidence: 'high',
    needsClarification: false,
    reason: null,
  }
}

function cleanNameCandidate(raw: string): string | null {
  const cleaned = cleanExtractedText(raw)
    .replace(/\s+(?:এবং|আর|ও|and|with)\s*$/i, '')
    .trim()
  if (!cleaned) return null
  if (cleaned.length < 2 || cleaned.length > 80) return null
  if (/\d{5,}/.test(cleaned) || /[?؟]/.test(cleaned)) return null
  const letters = (cleaned.match(/[\p{L}\p{M}]/gu) ?? []).length
  if (letters < 2) return null
  // Reject non-name fillers
  if (/^(?:ok|okay|yes|no|hi|hello|thanks|ধন্যবাদ|হ্যাঁ|না|ঠিকানা|address)$/i.test(cleaned)) {
    return null
  }
  return cleaned
}

function extractNameAndAddressFromMessage(
  text: string,
  prevAssistantText: string,
): {
  name: string | null
  isExplicitNameIntro: boolean
  addressRaw: string | null
  isExplicitAddressUpdate: boolean
} {
  const trimmed = text.trim()
  if (!trimmed || isLikelyShopAddressQuestion(trimmed)) {
    return {
      name: null,
      isExplicitNameIntro: false,
      addressRaw: null,
      isExplicitAddressUpdate: false,
    }
  }

  const isExplicitUpdate = EXPLICIT_UPDATE_RE.test(trimmed)
  let name: string | null = null
  let isExplicitNameIntro = false
  let addressRaw: string | null = null

  // 1. Extract explicit Name patterns (Bengali & English)
  // Stop before address markers, sentence boundaries, or connectors leading into address
  const bnNameMatch = trimmed.match(
    /(?:আমার\s+(?:পুরো\s+)?নাম|নাম\s*[:：\-–—=]?)\s*([^\n,।;?!]+?)(?=\s*(?:[,।;\n]|$|\s+(?:এবং|ও|আর)?\s*(?:আমার\s+)?(?:নতুন\s+|সঠিক\s+|সম্পূর্ণ\s+)?(?:ঠিকানা|গ্রাম|বাসা|থেকে|address)))/i,
  )
  const enNameMatch = trimmed.match(
    /(?:my\s+(?:full\s+)?name\s+is|i\s+am|i'm|name\s*[:：\-–—=])\s*([^\n,.;?!]+?)(?=\s*(?:[,.;\n]|$|\s+(?:from|living|staying|based)\b|\s+(?:and\s+)?(?:my\s+)?(?:new\s+|correct\s+|full\s+)?address))/i,
  )

  if (bnNameMatch?.[1]) {
    name = cleanNameCandidate(bnNameMatch[1])
    isExplicitNameIntro = Boolean(name)
  } else if (enNameMatch?.[1]) {
    name = cleanNameCandidate(enNameMatch[1])
    isExplicitNameIntro = Boolean(name)
  }

  // 2. Extract explicit Address patterns (Bengali & English)
  const bnAddressMatch = trimmed.match(
    /(?:(?:আমার\s+)?(?:নতুন\s+|সঠিক\s+|সম্পূর্ণ\s+|পুরো\s+)?ঠিকানা(?:\s*(?:হল|হলো|হচ্ছে))?\s*[:：\-–—=]?\s*)([^\n।?!]+(?:\n[^\n।?!]+)?)/i,
  )
  const enAddressMatch = trimmed.match(
    /(?:(?:my\s+)?(?:new\s+|correct\s+|full\s+|mailing\s+|delivery\s+)?address(?:\s+is)?\s*[:：\-–—=]?\s*)([^\n.?!]+(?:\n[^\n.?!]+)?)/i,
  )

  // Also check structured labeled lines like:
  // "Vill: Satyanarayanpur, PO: Satyanarayanpur Bazar" or "গ্রাম: ..., পোস্ট: ..."
  const structuredLocationMatch =
    !bnAddressMatch &&
    !enAddressMatch &&
    /(?:^|\n|,)\s*(?:vill(?:age)?|p\.?o\.?|post|p\.?s\.?|dist(?:rict)?|pin|gram|গ্রাম|ডাকঘর|পোস্ট|থানা|জেলা|পিন)\s*[:：\-–—=]/i.test(
      trimmed,
    )
      ? trimmed
      : null

  if (bnAddressMatch?.[1]) {
    addressRaw = bnAddressMatch[1]
  } else if (enAddressMatch?.[1]) {
    addressRaw = enAddressMatch[1]
  } else if (structuredLocationMatch) {
    addressRaw = structuredLocationMatch
  } else if (prevAssistantText && ASSISTANT_ASKED_ADDRESS_RE.test(prevAssistantText)) {
    // Multi-turn reply to assistant asking for the customer's address
    // Strip any leading name part if they sent both in reply
    if (name && trimmed.includes(',')) {
      const afterComma = trimmed.split(',').slice(1).join(',')
      addressRaw = afterComma || null
    } else if (!name && trimmed.length >= 3 && !/^[০-৯0-9+\s()-]+$/.test(trimmed)) {
      addressRaw = trimmed
    }
  } else if (!name && prevAssistantText && ASSISTANT_ASKED_NAME_RE.test(prevAssistantText)) {
    const candidate = cleanNameCandidate(trimmed)
    if (candidate) {
      name = candidate
      isExplicitNameIntro = true
    }
  }

  return {
    name,
    isExplicitNameIntro,
    addressRaw,
    isExplicitAddressUpdate: isExplicitUpdate,
  }
}

/**
 * Deterministic multi-turn extractor for Bengali & English customer names and addresses.
 * Scans recent conversation history oldest-first so information split across multiple
 * messages (e.g. name in message 1, address in message 2) is combined accurately.
 */
export function extractContactInfoDeterministic(
  messages: ChatMessage[],
): ContactExtractionResult {
  let latestName: string | null = null
  let isExplicitNameIntro = false
  let latestAddress: string | null = null
  let addressConfidence: ExtractionConfidence = 'none'
  let isExplicitAddressUpdate = false
  let needsAddressClarification = false
  let unclearAddressReason: string | null = null

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]
    if (msg.role !== 'user') continue

    let prevAssistant = ''
    for (let j = i - 1; j >= 0; j--) {
      if (messages[j].role === 'assistant') {
        prevAssistant = messages[j].content
        break
      }
    }

    const parsed = extractNameAndAddressFromMessage(msg.content, prevAssistant)
    if (parsed.name) {
      latestName = parsed.name
      if (parsed.isExplicitNameIntro) isExplicitNameIntro = true
    }

    if (parsed.addressRaw) {
      const assessed = assessExtractedAddress(parsed.addressRaw)
      if (assessed.confidence === 'high' && assessed.value) {
        latestAddress = assessed.value
        addressConfidence = 'high'
        needsAddressClarification = false
        unclearAddressReason = null
        if (parsed.isExplicitAddressUpdate) {
          isExplicitAddressUpdate = true
        }
      } else if (assessed.needsClarification) {
        // Only mark unclear if this happened on the latest user turn (or no later clear address arrived)
        addressConfidence = 'low'
        needsAddressClarification = true
        unclearAddressReason = assessed.reason
      }
    }
  }

  return {
    name: latestName,
    nameConfidence: latestName ? 'high' : 'none',
    isExplicitNameIntro,
    address: latestAddress,
    addressConfidence,
    isExplicitAddressUpdate,
    needsAddressClarification,
    unclearAddressReason,
    source: latestName || latestAddress || needsAddressClarification ? 'deterministic' : 'none',
  }
}

function conversationMightContainNameOrAddress(messages: ChatMessage[]): boolean {
  const recentUsers = messages.filter((m) => m.role === 'user').slice(-4)
  if (recentUsers.length === 0) return false
  const combined = recentUsers.map((m) => m.content).join('\n')
  if (isLikelyShopAddressQuestion(combined) && recentUsers.length === 1) {
    return false
  }
  const hasCue =
    /নাম|ঠিকানা|গ্রাম|বাসা|থানা|জেলা|পোস্ট|পিন|বাজার|পাড়া|রোড|লেন|\bname\b|\baddress\b|\bvill(?:age)?\b|\broad\b|\bstreet\b|\bbazar\b|\bbazaar\b|\bpin\b|\bdist(?:rict)?\b|\blive\s+in\b|\bfrom\b/i.test(
      combined,
    )
  if (hasCue) return true

  // Also trigger if the previous assistant message asked for name or address
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')?.content ?? ''
  return (
    ASSISTANT_ASKED_ADDRESS_RE.test(lastAssistant) ||
    ASSISTANT_ASKED_NAME_RE.test(lastAssistant)
  )
}

interface AiExtractionJson {
  name?: string | null
  address?: string | null
  address_confidence?: string | null
  needs_address_clarification?: boolean | null
  is_explicit_address_update?: boolean | null
  clarification_reason?: string | null
}

function parseAiExtractionJson(raw: string): AiExtractionJson | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = (fenced ? fenced[1] : raw).trim()
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as AiExtractionJson
  } catch {
    return null
  }
}

/**
 * Combines deterministic extraction with a structured LLM extraction pass
 * when conversational Bengali/English/Banglish cues appear across turns.
 */
export async function extractContactInfoWithAi(args: {
  db: SupabaseClient
  accountId: string
  config: AiConfig
  messages: ChatMessage[]
}): Promise<ContactExtractionResult> {
  const { db, accountId, config, messages } = args
  const deterministic = extractContactInfoDeterministic(messages)

  // If deterministic already found a clear address (and name if present), skip extra LLM call
  if (deterministic.addressConfidence === 'high' && deterministic.address) {
    return deterministic
  }

  if (!conversationMightContainNameOrAddress(messages)) {
    return deterministic
  }

  try {
    const extractionPrompt = [
      'Extract ONLY the customer\'s own personal name and postal/residential address from the conversation.',
      'Return valid JSON ONLY with keys:',
      '{"name": string|null, "address": string|null, "address_confidence": "high"|"low"|"none", "needs_address_clarification": boolean, "is_explicit_address_update": boolean, "clarification_reason": string|null}',
      'STRICT RULES:',
      '1. NEVER invent, guess, or complete missing address parts.',
      '2. Preserve exact original Bengali or English spelling from the customer messages.',
      '3. Combine address parts only if the customer clearly gave them across multiple messages (e.g., village in one message, district/PIN in next).',
      '4. If the customer is asking for the SHOP/BUSINESS address (e.g. "আপনাদের ঠিকানা কোথায়?", "where is your office?"), set address=null and address_confidence="none".',
      '5. If the customer gave an incomplete/vague location (like just "near bazar" or "বাজারের কাছে"), set address_confidence="low" and needs_address_clarification=true.',
    ].join('\n')

    const recentSlice = messages.slice(-8)
    const generation = await executeWithFailover(
      db,
      accountId,
      async (activeKey) =>
        generateReply({
          config: {
            ...config,
            provider: activeKey.provider,
            model: activeKey.model,
            baseUrl: activeKey.baseUrl,
            apiKey: activeKey.apiKey,
          },
          systemPrompt: extractionPrompt,
          messages: recentSlice,
          maxTokens: 250,
          temperature: 0,
        }),
      config,
    )

    const parsed = parseAiExtractionJson(generation.text)
    if (!parsed) return deterministic

    const aiName = parsed.name ? cleanNameCandidate(parsed.name) : null
    const aiAssessed = assessExtractedAddress(parsed.address)
    const aiConf: ExtractionConfidence =
      parsed.address_confidence === 'high' && aiAssessed.confidence === 'high'
        ? 'high'
        : aiAssessed.needsClarification || parsed.needs_address_clarification
          ? 'low'
          : 'none'

    const finalName = aiName ?? deterministic.name
    const finalAddress =
      deterministic.addressConfidence === 'high'
        ? deterministic.address
        : aiConf === 'high'
          ? aiAssessed.value
          : null

    const finalAddressConfidence: ExtractionConfidence =
      deterministic.addressConfidence === 'high'
        ? 'high'
        : aiConf

    const needsClarification =
      finalAddressConfidence !== 'high' &&
      (deterministic.needsAddressClarification ||
        Boolean(parsed.needs_address_clarification) ||
        aiAssessed.needsClarification)

    return {
      name: finalName,
      nameConfidence: finalName ? 'high' : 'none',
      isExplicitNameIntro: deterministic.isExplicitNameIntro || Boolean(aiName),
      address: finalAddress,
      addressConfidence: finalAddressConfidence,
      isExplicitAddressUpdate:
        deterministic.isExplicitAddressUpdate || Boolean(parsed.is_explicit_address_update),
      needsAddressClarification: needsClarification,
      unclearAddressReason:
        deterministic.unclearAddressReason ??
        aiAssessed.reason ??
        parsed.clarification_reason ??
        null,
      source: deterministic.source === 'deterministic' ? 'hybrid' : 'ai',
    }
  } catch (err) {
    console.warn('[ai contact-extraction] AI extraction pass failed, using deterministic fallback:', err)
    return deterministic
  }
}

export function shouldUpdateContactAddress(
  existingAddress: string | null | undefined,
  extraction: ContactExtractionResult,
): boolean {
  if (extraction.addressConfidence !== 'high' || !extraction.address) {
    return false
  }

  const next = extraction.address.trim()
  if (!next) return false

  const current = (existingAddress ?? '').trim()
  if (!current) return true

  // Already identical (case-insensitive)
  if (current.toLowerCase() === next.toLowerCase()) {
    return false
  }

  // Explicit correction / update request from customer
  if (extraction.isExplicitAddressUpdate) {
    return true
  }

  // Multi-message enrichment: allow updating if the new address strictly expands the existing one
  if (
    next.toLowerCase().includes(current.toLowerCase()) &&
    next.length > current.length
  ) {
    return true
  }

  // Never overwrite an existing complete address with shorter or uncertain text
  return false
}

export function shouldUpdateContactName(
  existingName: string | null | undefined,
  existingPhone: string | null | undefined,
  existingWaUsername: string | null | undefined,
  extraction: ContactExtractionResult,
): boolean {
  if (extraction.nameConfidence !== 'high' || !extraction.name) {
    return false
  }

  const next = extraction.name.trim()
  if (!next) return false

  const current = (existingName ?? '').trim()
  if (!current) return true
  if (current.toLowerCase() === next.toLowerCase()) return false

  const normalizedPhone = (existingPhone ?? '').replace(/\D/g, '')
  const normalizedCurrentDigits = current.replace(/\D/g, '')
  if (
    (normalizedPhone && normalizedCurrentDigits === normalizedPhone) ||
    current === existingPhone ||
    (existingWaUsername && current === existingWaUsername) ||
    current.toLowerCase() === 'customer'
  ) {
    return true
  }

  // Update when customer explicitly introduces their full name in chat
  return extraction.isExplicitNameIntro
}

/**
 * Persists extracted customer name/address onto the matched contact (by contactId or phone)
 * without overwriting complete existing data or creating duplicate contacts.
 */
export async function syncExtractedContact(args: {
  db: SupabaseClient
  accountId: string
  contactId?: string | null
  phone?: string | null
  configOwnerUserId?: string | null
  extraction: ContactExtractionResult
}): Promise<SyncContactOutcome> {
  const { db, accountId, contactId, phone, configOwnerUserId, extraction } = args

  const contextHints: string[] = []
  if (extraction.needsAddressClarification) {
    contextHints.push(
      'The customer attempted to share an address that looks incomplete or unclear. Do NOT guess or invent missing address details; politely ask them to confirm or provide their full address.',
    )
  }

  let contact: {
    id: string
    name?: string | null
    phone?: string | null
    wa_username?: string | null
    address?: string | null
  } | null = null
  let created = false

  if (contactId) {
    const { data } = await db
      .from('contacts')
      .select('id, name, phone, wa_username, address')
      .eq('id', contactId)
      .eq('account_id', accountId)
      .maybeSingle()
    contact = data ?? null
  }

  if (!contact && phone) {
    const existing = await findExistingContact(db, accountId, phone)
    if (existing) {
      contact = {
        id: existing.id,
        name: existing.name ?? null,
        phone: existing.phone,
        wa_username: (existing.wa_username as string | null) ?? null,
        address: (existing.address as string | null) ?? null,
      }
    } else if (configOwnerUserId && (extraction.name || extraction.address)) {
      const sanitizedPhone = parseInternationalPhone(phone) ?? phone.trim()
      const insertPayload: Record<string, unknown> = {
        account_id: accountId,
        user_id: configOwnerUserId,
        phone: sanitizedPhone,
        name: extraction.name ?? null,
        address:
          extraction.addressConfidence === 'high' ? extraction.address : null,
      }
      const { data: createdRow, error: createErr } = await db
        .from('contacts')
        .insert(insertPayload)
        .select('id, name, phone, wa_username, address')
        .single()

      if (createErr && isUniqueViolation(createErr)) {
        const raced = await findExistingContact(db, accountId, phone)
        if (raced) {
          contact = {
            id: raced.id,
            name: raced.name ?? null,
            phone: raced.phone,
            wa_username: (raced.wa_username as string | null) ?? null,
            address: (raced.address as string | null) ?? null,
          }
        }
      } else if (createdRow) {
        contact = createdRow
        created = true
        const updatedFields: Array<'name' | 'address'> = []
        if (createdRow.name) updatedFields.push('name')
        if (createdRow.address) updatedFields.push('address')
        if (createdRow.address || createdRow.name) {
          contextHints.push(
            `Customer contact saved in CRM (${[
              createdRow.name ? `Name: ${createdRow.name}` : null,
              createdRow.address ? `Address: ${createdRow.address}` : null,
            ]
              .filter(Boolean)
              .join(', ')}). Acknowledge politely without inventing extra details.`,
          )
        }
        return {
          contactId: createdRow.id,
          created: true,
          updatedFields,
          savedName: createdRow.name ?? null,
          savedAddress: createdRow.address ?? null,
          extraction,
          contextHints,
        }
      }
    }
  }

  if (!contact) {
    return {
      contactId: null,
      created: false,
      updatedFields: [],
      savedName: null,
      savedAddress: null,
      extraction,
      contextHints,
    }
  }

  const patch: Record<string, unknown> = {}
  const updatedFields: Array<'name' | 'address'> = []

  if (
    shouldUpdateContactName(
      contact.name,
      contact.phone,
      contact.wa_username,
      extraction,
    )
  ) {
    patch.name = extraction.name
    updatedFields.push('name')
  }

  if (shouldUpdateContactAddress(contact.address, extraction)) {
    patch.address = extraction.address
    updatedFields.push('address')
  }

  if (Object.keys(patch).length > 0) {
    const { error: updateErr } = await db
      .from('contacts')
      .update({
        ...patch,
        updated_at: new Date().toISOString(),
      })
      .eq('id', contact.id)
      .eq('account_id', accountId)

    if (updateErr) {
      console.error('[ai contact-extraction] failed updating contact:', updateErr)
      return {
        contactId: contact.id,
        created,
        updatedFields: [],
        savedName: contact.name ?? null,
        savedAddress: contact.address ?? null,
        extraction,
        contextHints,
      }
    }

    const savedName = (patch.name as string | undefined) ?? contact.name ?? null
    const savedAddress =
      (patch.address as string | undefined) ?? contact.address ?? null

    contextHints.push(
      `Customer details recorded in CRM (${[
        patch.name ? `Name: ${patch.name}` : null,
        patch.address ? `Address: ${patch.address}` : null,
      ]
        .filter(Boolean)
        .join(', ')}). Acknowledge politely without inventing extra details.`,
    )

    return {
      contactId: contact.id,
      created,
      updatedFields,
      savedName,
      savedAddress,
      extraction,
      contextHints,
    }
  }

  return {
    contactId: contact.id,
    created,
    updatedFields: [],
    savedName: contact.name ?? null,
    savedAddress: contact.address ?? null,
    extraction,
    contextHints,
  }
}
