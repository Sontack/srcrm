import type { ChatMessage } from './types'
import type { SkillIntentType } from './builtin-skills'

export type DetectedLanguage = 'bn' | 'en' | 'mixed'

export interface ConversationAnalysis {
  customerMessage: string
  intent: SkillIntentType
  confidence: number
  language: DetectedLanguage
  isGreeting: boolean
  isClosing: boolean
  isRepeatedClosing: boolean
  isUnsupportedEvent: boolean
  hasWelcomedAlready: boolean
  isHandoffRequest: boolean
  isHandoffConfirmation: boolean
  isDocumentQuestion: boolean
  isPronounFollowUp: boolean
  contextualEntity: { type: string; value: string } | null
  activeServiceContext: string | null
  expandedKnowledgeQuery: string
  contextHints: string[]
  recentAssistantMessages: string[]
}

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
}

export function normalizeDigits(text: string): string {
  return text.replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] ?? d)
}

const INTERNAL_CRM_BOT_PREFIXES = [
  '🤖 Conversation returned to AI Assistant',
  '👤 Human takeover activated',
  '🤖 Human takeover request dismissed',
  '🔔 Customer requested human assistance',
]

export function isInternalCrmSystemMessage(text: string): boolean {
  const trimmed = text.trim()
  return INTERNAL_CRM_BOT_PREFIXES.some((prefix) => trimmed.startsWith(prefix))
}

export function detectLanguage(text: string): DetectedLanguage {
  const hasBengali = /[\u0980-\u09FF]/.test(text)
  const latinWords = text
    .replace(/https?:\/\/\S+/g, ' ')
    .match(/[A-Za-z]{2,}/g)

  if (hasBengali) {
    // Allow short English service names inside a Bengali sentence ("PAN Card করতে চাই" -> bn)
    if (latinWords && latinWords.length >= 4 && text.replace(/[^\u0980-\u09FF]/g, '').length < 8) {
      return 'mixed'
    }
    return 'bn'
  }

  const lower = text.toLowerCase()
  const banglishMarkers = [
    'korte',
    'korbo',
    'lagbe',
    'koto',
    'ki ki',
    'kagoj',
    'amake',
    'amar',
    'dhonnobad',
    'kemon',
    'achen',
    'apni',
    'ami',
    'dokan',
    'taka',
    'khobor',
    'shreni',
    'pori',
  ]
  if (banglishMarkers.some((m) => new RegExp(`\\b${m}\\b`, 'i').test(lower))) {
    return 'mixed'
  }

  return 'en'
}

const CLOSING_PHRASES = new Set([
  'thanks',
  'thank you',
  'thank you so much',
  'thanks a lot',
  'many thanks',
  'thx',
  'thnx',
  'ty',
  'tysm',
  'ok thanks',
  'okay thanks',
  'ok thank you',
  'okay thank you',
  'bye',
  'goodbye',
  'good bye',
  'see you',
  'ok',
  'okay',
  'kk',
  'alright',
  'got it',
  'noted',
  'dhonnobad',
  'dhanyabad',
  'onek dhonnobad',
  'thik ache',
  'accha',
  'acha',
  'bhalo thakben',
  'ধন্যবাদ',
  'অনেক ধন্যবাদ',
  'অসংখ্য ধন্যবাদ',
  'ধন্যবাদ আপনাকে',
  'ঠিক আছে',
  'আচ্ছা',
  'ওকে',
  'বেশ',
  'ভালো থাকবেন',
  'বিদায়',
  'বাই',
])

const QUESTION_OR_SERVICE_SIGNALS = [
  '?',
  'কত',
  'দাম',
  'কী',
  'কি',
  'কীভাবে',
  'কিভাবে',
  'ডকুমেন্ট',
  'কাগজ',
  'সার্ভিস',
  'পরিষেবা',
  'লাগবে',
  'করতে',
  'চাই',
  'জানতে',
  'ঠিকানা',
  'কখন',
  'খোলা',
  'ওনার',
  'মালিক',
  'price',
  'cost',
  'fee',
  'how',
  'what',
  'when',
  'where',
  'which',
  'document',
  'service',
  'need',
  'want',
  'apply',
]

function stripDecorators(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isClosingMessage(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 60) return false
  const lower = trimmed.toLowerCase()

  for (const sig of QUESTION_OR_SERVICE_SIGNALS) {
    if (lower.includes(sig)) return false
  }

  const clean = stripDecorators(trimmed)
  // Pure emoji reaction like 🙏 or 👍
  if (!clean && /[\u{1F44D}\u{1F64F}\u{1F44C}\u{2764}]/u.test(trimmed)) {
    return true
  }
  if (!clean) return false

  if (CLOSING_PHRASES.has(clean)) return true
  const words = clean.split(' ')
  if (words.length <= 3 && words.every((w) => CLOSING_PHRASES.has(w))) {
    return true
  }
  return false
}

const GREETING_PHRASES = new Set([
  'hi',
  'hii',
  'hiii',
  'hello',
  'helo',
  'hey',
  'hiya',
  'heya',
  'hi there',
  'hello there',
  'hey there',
  'good morning',
  'good afternoon',
  'good evening',
  'namaste',
  'nomoshkar',
  'nomoskar',
  'salam',
  'assalamu alaikum',
  'as salamu alaykum',
  'adab',
  'হাই',
  'হ্যালো',
  'নমস্কার',
  'নমস্তে',
  'আসসালামু আলাইকুম',
  'সালাম',
  'আদাব',
  'কেমন আছেন',
  'শুভ সকাল',
  'শুভ বিকাল',
  'শুভ সন্ধ্যা',
])

export function isPureGreeting(raw: string): boolean {
  const clean = stripDecorators(raw)
  if (!clean || clean.length > 45) return false
  if (GREETING_PHRASES.has(clean)) return true
  const words = clean.split(' ')
  return words.length <= 3 && words.every((w) => GREETING_PHRASES.has(w))
}

const SERVICE_CATALOG_ALIASES: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'প্যান কার্ড (PAN Card)', patterns: [/প্যান|পান\s*কার্ড|\bp[ae]?n\s*card\b|\bpna\b|\bpan\b/i] },
  { canonical: 'ভোটার কার্ড (Voter Card)', patterns: [/ভোটার|\bvoter\b|\bepic\b/i] },
  { canonical: 'আধার কার্ড (Aadhaar Card)', patterns: [/আধার|\baadh?a+r\b|\badhar\b/i] },
  { canonical: 'রেশন কার্ড (Ration Card)', patterns: [/রেশন|\bration\b|\bresan\b/i] },
  { canonical: 'জন্ম সার্টিফিকেট (Birth Certificate)', patterns: [/জন্ম\s*সার্টিফিকেট|বার্থ|\bbirth\s*cert/i] },
  { canonical: 'মৃত্যু সার্টিফিকেট (Death Certificate)', patterns: [/মৃত্যু\s*সার্টিফিকেট|\bdeath\s*cert/i] },
  { canonical: 'বিবাহ সার্টিফিকেট (Marriage Certificate)', patterns: [/বিবাহ\s*সার্টিফিকেট|\bmarriage\s*cert/i] },
  { canonical: 'কাস্ট সার্টিফিকেট (Caste Certificate SC/ST/OBC)', patterns: [/কাস্ট|\bcaste\b|\bsc\s*\/\s*st|\bobc\b/i] },
  { canonical: 'ইনকাম সার্টিফিকেট (Income Certificate)', patterns: [/ইনকাম|\bincome\s*cert/i] },
  { canonical: 'রেসিডেন্সিয়াল / ডোমিসাইল সার্টিফিকেট', patterns: [/রেসিডেন্সিয়াল|ডোমিসাইল|\bdomicile\b|\bresidential\b/i] },
  { canonical: 'EWS সার্টিফিকেট', patterns: [/\bews\b/i] },
  { canonical: 'লক্ষ্মীর ভাণ্ডার (Lakshmir Bhandar)', patterns: [/লক্ষ্মীর\s*ভ[াা]ণ্ডার|লক্ষ্মীর\s*ভান্ডার|lakshmir|lokkhir|laxmir/i] },
  { canonical: 'কন্যাশ্রী (Kanyashree)', patterns: [/কন্যাশ্রী|\bkanyashree\b/i] },
  { canonical: 'রূপশ্রী (Rupashree)', patterns: [/রূপশ্রী|\brupashree\b/i] },
  { canonical: 'শিক্ষাশ্রী / মেধাশ্রী', patterns: [/শিক্ষাশ্রী|মেধাশ্রী|sikshashree|medhashree/i] },
  { canonical: 'স্বামী বিবেকানন্দ স্কলারশিপ (SVMCM)', patterns: [/বিবেকানন্দ|স্কলারশিপ|\bscholarship\b|\bsvmcm\b/i] },
  { canonical: 'স্টুডেন্ট ক্রেডিট কার্ড', patterns: [/ক্রেডিট\s*কার্ড|\bstudent\s*credit\b/i] },
  { canonical: 'কৃষক বন্ধু / PM-KISAN', patterns: [/কৃষক\s*বন্ধু|\bkrishak\b|\bpm[-\s]?kisan\b|\bfarmer\s*id\b/i] },
  { canonical: 'স্বাস্থ্য সাথী / আয়ুষ্মান ভারত', patterns: [/স্বাস্থ্য\s*সাথী|\bswasthya\b|\bayushman\b|\bpm[-\s]?jay\b/i] },
  { canonical: 'যুবসাথী / যুবশ্রী প্রকল্প', patterns: [/যুবসাথী|যুবশ্রী|\byuva/i] },
  { canonical: 'বিধবা ভাতা / বার্ধক্য ভাতা', patterns: [/বিধবা\s*ভাতা|বার্ধক্য\s*ভাতা|\bwidow\b|\bold\s*age\b/i] },
  { canonical: 'ই-শ্রম কার্ড (E-Shram)', patterns: [/শ্রম|\be[-\s]?shram\b/i] },
  { canonical: 'ট্রেড লাইসেন্স (Trade License)', patterns: [/ট্রেড\s*লাইসেন্স|\btrade\s*licen/i] },
  { canonical: 'Udyam / MSME / GST', patterns: [/\budyam\b|\bmsme\b|\bgst\b/i] },
  { canonical: 'পাসপোর্ট / ড্রাইভিং লাইসেন্স', patterns: [/পাসপোর্ট|\bpassport\b|ড্রাইভিং|\bdriving\b/i] },
  { canonical: 'অ্যাডমিট কার্ড / রেজাল্ট / ফর্ম ফিলাপ', patterns: [/অ্যাডমিট|\badmit\b|রেজাল্ট|\bresult\b|ফর্ম\s*ফিলাপ|\bform\s*fill/i] },
]

export function extractServiceMention(text: string): string | null {
  for (const entry of SERVICE_CATALOG_ALIASES) {
    if (entry.patterns.some((re) => re.test(text))) {
      return entry.canonical
    }
  }
  return null
}

function isClosingAssistantReply(text: string): boolean {
  const lower = text.toLowerCase()
  return (
    lower.includes('স্বাগতম') ||
    lower.includes('আপনাকেও ধন্যবাদ') ||
    lower.includes("you're welcome") ||
    lower.includes('you are welcome') ||
    lower.includes('নিঃসঙ্কোচে জানাবেন') ||
    lower.includes('নির্দ্বিধায় মেসেজ') ||
    lower.includes('feel free to reach out') ||
    lower.includes('feel free to message')
  )
}

function isWelcomeOrMenuAssistantReply(text: string): boolean {
  const lower = text.toLowerCase()
  return (
    lower.includes('service list') ||
    lower.includes('service menu') ||
    lower.includes('পরিষেবার তালিকা') ||
    lower.includes('পরিষেবা তালিকা') ||
    lower.includes('ভার্চুয়াল এজেন্ট') ||
    lower.includes('welcome to sandhya') ||
    lower.includes('আন্তরিক স্বাগতম')
  )
}

export function extractContextualEntity(
  text: string,
): { type: string; value: string } | null {
  const trimmed = text.trim()

  // Educational class / qualification (e.g. "দশম শ্রেণী", "আমি দশম শ্রেণীতে পড়ি", "Class 10")
  if (
    /দশম|একাদশ|দ্বাদশ|নবম|অষ্টম|সপ্তম|শ্রেণী|শ্রেণি|মাধ্যমিক|উচ্চ\s*মাধ্যমিক|\bclass\s*\d{1,2}\b|\b(8th|9th|10th|11th|12th)\b|\bmadhyamik\b/i.test(
      trimmed,
    )
  ) {
    return { type: 'education_qualification', value: trimmed }
  }

  // Roll / registration / reference numbers (e.g. "রোল নম্বর ৪২", "রোল নাম্বার ৪২", "9261-075645")
  if (
    /রোল|নাম্বার|নম্বর|\broll\b|\breg(istration)?\b|subject\s*combination|\bdob\b|জন্ম\s*তারিখ|তারিখ/i.test(
      trimmed,
    ) ||
    /^\d{3,}-\d{3,}/.test(normalizeDigits(trimmed))
  ) {
    return { type: 'contextual_detail', value: trimmed }
  }

  return null
}

function isStandaloneServiceNumber(text: string, lastAssistantText: string): boolean {
  const normalized = normalizeDigits(text).trim()
  if (!/^\d{1,2}$/.test(normalized)) return false
  const num = Number(normalized)
  if (num < 1 || num > 65) return false

  // If the assistant just asked for age, roll number, phone, OTP, or quantity, do not interpret as menu selection
  const lowerPrev = lastAssistantText.toLowerCase()
  if (
    /রোল|বয়স|কত\s*টাকা|রিচার্জ|মোবাইল\s*নম্বর|age|roll|amount|phone/.test(lowerPrev)
  ) {
    return false
  }
  return true
}

function isExplicitHandoffRequest(text: string): boolean {
  return /মানুষের\s*সাথে|এজেন্টের\s*(সাথে|সঙ্গে)|সরাসরি\s*কথা|মালিকের\s*(সাথে|সঙ্গে)|ওনারের\s*(সাথে|সঙ্গে)|\bspeak\s*(to|with)\s*(a\s*)?(human|agent|person|manager|owner)\b|\btalk\s*(to|with)\s*(a\s*)?(human|agent|person|manager|owner)\b|\bhuman\s*agent\b|\blive\s*agent\b|\bcustomer\s*care\s*executive\b/i.test(
    text,
  )
}

function isConfirmingHandoff(text: string, lastAssistantText: string): boolean {
  const clean = stripDecorators(text)
  const affirmative = new Set(['হ্যাঁ', 'হ্যা', 'হাঁ', 'yes', 'yeah', 'yep', 'ha', 'han', 'ji', 'জি'])
  if (!affirmative.has(clean)) return false
  return /এজেন্টের\s*(সাথে|সঙ্গে)\s*কথা\s*বলতে\s*চান|human\s*agent|connect\s*you\s*to/i.test(
    lastAssistantText,
  )
}

export function analyzeConversationTurn(
  messages: ChatMessage[],
  explicitCustomerMessage?: string,
): ConversationAnalysis {
  const cleanHistory = messages.filter(
    (m) => m.content && !isInternalCrmSystemMessage(m.content),
  )

  const customerMessage =
    explicitCustomerMessage?.trim() ??
    [...cleanHistory].reverse().find((m) => m.role === 'user')?.content.trim() ??
    ''

  const assistantMsgs = cleanHistory
    .filter((m) => m.role === 'assistant')
    .map((m) => m.content.trim())
  const lastAssistantMessage = assistantMsgs[assistantMsgs.length - 1] ?? ''

  const hasWelcomedAlready = assistantMsgs.some(isWelcomeOrMenuAssistantReply)
  const language = detectLanguage(customerMessage)
  const isUnsupportedEvent = /^\[unsupported message type/i.test(customerMessage)

  const isGreeting = isPureGreeting(customerMessage)
  const isClosing = isClosingMessage(customerMessage)

  // Detect closing repetition loop:
  // If the current message is a closing/thank-you AND the immediately preceding assistant message
  // was ALREADY a closing response (e.g. customer: "ধন্যবাদ" -> bot: "আপনাকে স্বাগতম!" -> customer: "ধন্যবাদ"),
  // suppress another automatic closing reply.
  let isRepeatedClosing = false
  if (isClosing && lastAssistantMessage && isClosingAssistantReply(lastAssistantMessage)) {
    isRepeatedClosing = true
  }

  const isHandoffRequest = isExplicitHandoffRequest(customerMessage)
  const isHandoffConfirmation = isConfirmingHandoff(customerMessage, lastAssistantMessage)

  const isDocumentQuestion =
    /ডকুমেন্ট|কাগজ|নথি|কী\s*কী\s*লাগবে|কি\s*কি\s*লাগবে|\bdocument(s)?\b|\bkagoj\b|\brequired\b|\bchecklist\b/i.test(
      customerMessage,
    )

  const isPronounFollowUp =
    /^(এটা|এইটা|ওটা|এটার|ওটার|এর\s*জন্য|তার\s*জন্য|this|that|it)\b|এটা\s*করতে|এর\s*জন্য\s*কি|for\s*this|for\s*that/i.test(
      customerMessage.trim(),
    )

  // Find active service context from current message or previous turns (newest first)
  let activeServiceContext = extractServiceMention(customerMessage)
  if (!activeServiceContext) {
    for (let i = cleanHistory.length - 1; i >= 0; i--) {
      const mentioned = extractServiceMention(cleanHistory[i].content)
      if (mentioned) {
        activeServiceContext = mentioned
        break
      }
    }
  }

  const contextualEntity = extractContextualEntity(customerMessage)
  const isServiceNumber = isStandaloneServiceNumber(customerMessage, lastAssistantMessage)

  const isStatusCheckQuery =
    /(?:স্ট্যাটাস|অবস্থা\s*(?:কী|কি|জানতে|চেক)|কতদূর\s*হল|হয়েছে\s*কিনা|status\s*check|check\s*status|application\s*status|track\s*(?:application|request|status))/i.test(
      customerMessage,
    ) &&
    !/নতুন\s*(?:করে\s*)?(?:আবেদন|করব|করতে\s*চাই)|\bapply\s*new\b/i.test(customerMessage)

  const asksPrice =
    /(?:^|[\s,।?!])(দাম|কত|খরচ|ফি|টাকা|চার্জ)(?:$|[\s,।?!])|\bprice\b|\bfee(s)?\b|\bcost\b|\bcharge(s)?\b|\bkoto\b/i.test(
      customerMessage,
    )
  const isSelfSharedNameOrAddress =
    /(?:আমার\s+(?:পুরো\s+)?নাম|আমার\s+(?:নতুন\s+|সঠিক\s+|সম্পূর্ণ\s+)?ঠিকানা|ঠিকানা\s*[:：\-–—=]|my\s+(?:full\s+)?name\s+is|my\s+(?:new\s+|correct\s+|full\s+)?address\s+is|address\s*[:：\-–—=])/i.test(
      customerMessage,
    ) &&
    !/আপনাদের|তোমাদের|দোকান|কোথায়|\byour\b|\bshop\b|\bwhere\b|\?/i.test(customerMessage)
  const asksOwnerOrShop =
    !isSelfSharedNameOrAddress &&
    /ওনার|মালিক|ঠিকানা|লোকেশন|কখন\s*খোলা|সময়|দোকান|\bowner\b|\baddress\b|\blocation\b|\btiming\b|\bopen\b|\bcontact\b/i.test(
      customerMessage,
    )
  const mentionsServiceWork =
    Boolean(extractServiceMention(customerMessage)) ||
    /করতে\s*চাই|আবেদন|সার্টিফিকেট|সংশোধন|আপডেট|রিনিউ|সার্ভিস|পরিষেবা|\bapply\b|\bcertificate\b|\brenew\b|\bupdate\b|\bcorrection\b/i.test(
      customerMessage,
    )

  // Determine primary intent
  let intent: SkillIntentType = 'general_question'
  let confidence = 0.85

  if (isHandoffRequest || isHandoffConfirmation) {
    intent = 'handoff_request'
    confidence = 0.98
  } else if (isClosing) {
    intent = 'closing'
    confidence = 0.96
  } else if (isGreeting) {
    intent = 'greeting'
    confidence = 0.97
  } else if (isDocumentQuestion) {
    intent = 'document_inquiry'
    confidence = 0.93
  } else if (isServiceNumber) {
    intent = 'service_number'
    confidence = 0.95
  } else if ((contextualEntity || isSelfSharedNameOrAddress) && !mentionsServiceWork) {
    intent = 'contextual_info'
    confidence = 0.94
  } else if (asksOwnerOrShop) {
    intent = 'owner_or_shop_info'
    confidence = 0.92
  } else if (asksPrice) {
    intent = 'price_inquiry'
    confidence = 0.9
  } else if (mentionsServiceWork) {
    intent = 'service_inquiry'
    confidence = 0.9
  } else if (customerMessage.length <= 35 && !activeServiceContext) {
    intent = 'unclear'
    confidence = 0.72
  }

  // Build context hints for the prompt & execution trace
  const contextHints: string[] = []

  if (language === 'en') {
    contextHints.push('Customer wrote in English — reply in clear, polite English.')
  } else if (language === 'bn') {
    contextHints.push('Customer wrote in Bengali — reply in natural, polite Bengali.')
  } else {
    contextHints.push(
      'Customer wrote in mixed Bengali-English / Banglish — respond naturally in clear Bengali or matching clear bilingual phrasing.',
    )
  }

  if (hasWelcomedAlready) {
    contextHints.push(
      'Welcome greeting and service list were ALREADY sent earlier in this thread. Do NOT repeat the full welcome or dump the 59-item service menu again.',
    )
  } else if (intent === 'greeting') {
    contextHints.push(
      'This is the first greeting in this conversation. Send a warm welcome and share the configured service menu ONCE.',
    )
  }

  if (contextualEntity?.type === 'education_qualification') {
    contextHints.push(
      `Customer mentioned their educational class/qualification ("${contextualEntity.value}"). NEVER say "${contextualEntity.value} নামে আমাদের কোনো পরিষেবা নেই". Acknowledge their class naturally and clarify what student/school certificate, scholarship, admit/result, or document work they need.`,
    )
  } else if (contextualEntity?.type === 'contextual_detail') {
    contextHints.push(
      `Customer shared contextual personal/reference details ("${contextualEntity.value}"), NOT a service menu number or unknown service name. Never reply "নামে কোনো পরিষেবা নেই". Connect it to the previous turn and ask politely how you can help with it.`,
    )
  }

  if (isStatusCheckQuery) {
    contextHints.push(
      'Customer is asking to CHECK STATUS of an existing application, NOT to submit a new application. Do NOT list new-application mandatory/additional documents unless asked; follow the Service Status Check template and ask for Application ID / Reference number, applicant name, and service name.',
    )
  }

  if (isServiceNumber && !isStatusCheckQuery) {
    contextHints.push(
      'Customer selected a numbered service from the menu. Match the exact number in [AUTHORITATIVE SERVICE LIST] and respond with that service’s Mandatory (✅) and Additional (-) documents following [WHATSAPP REPLY TEMPLATES].',
    )
  }

  if (activeServiceContext && (isPronounFollowUp || isDocumentQuestion || asksPrice)) {
    contextHints.push(
      `Active conversation topic resolved from previous messages: ${activeServiceContext}. Answer this follow-up specifically for ${activeServiceContext}. Keep Mandatory (✅) and Additional (-) documents strictly separated and never invent prices or documents.`,
    )
  }

  if (intent === 'closing' && !isRepeatedClosing) {
    contextHints.push(
      'Customer sent a thank-you/closing message. Reply with ONE short, polite closing sentence only. Do NOT repeat welcome messages or the service list.',
    )
  }

  // Build expanded KB retrieval query so follow-ups ("এটা করতে কি কি ডকুমেন্ট লাগবে?")
  // actually hit the active service's KB chunks.
  const expandedParts = [customerMessage]
  if (activeServiceContext && !customerMessage.toLowerCase().includes(activeServiceContext.toLowerCase())) {
    expandedParts.push(activeServiceContext)
  }
  const expandedKnowledgeQuery = expandedParts.filter(Boolean).join(' ')

  return {
    customerMessage,
    intent,
    confidence,
    language,
    isGreeting,
    isClosing,
    isRepeatedClosing,
    isUnsupportedEvent,
    hasWelcomedAlready,
    isHandoffRequest,
    isHandoffConfirmation,
    isDocumentQuestion,
    isPronounFollowUp,
    contextualEntity,
    activeServiceContext,
    expandedKnowledgeQuery,
    contextHints,
    recentAssistantMessages: assistantMsgs.slice(-5),
  }
}

/**
 * Checks whether a newly generated reply is an exact or near-duplicate of one
 * of the bot's recent outgoing messages on the same thread.
 */
export function isDuplicateBotReply(
  candidateReply: string,
  recentAssistantMessages: string[],
): boolean {
  const normCandidate = stripDecorators(candidateReply)
  if (!normCandidate) return false

  for (const prev of recentAssistantMessages.slice(-2)) {
    const normPrev = stripDecorators(prev)
    if (!normPrev) continue
    if (normCandidate === normPrev) return true

    // Prevent consecutive identical "আপনাকে স্বাগতম..." closing spam
    if (isClosingAssistantReply(candidateReply) && isClosingAssistantReply(prev)) {
      return true
    }

    // Token Jaccard similarity check for near-duplicate outputs (>25 chars)
    if (normCandidate.length > 25 && normPrev.length > 25) {
      const setA = new Set(normCandidate.split(' '))
      const setB = new Set(normPrev.split(' '))
      let intersection = 0
      for (const tok of setA) {
        if (setB.has(tok)) intersection++
      }
      const union = setA.size + setB.size - intersection
      if (union > 0 && intersection / union >= 0.92) {
        return true
      }
    }
  }
  return false
}
