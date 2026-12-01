// ============================================================
// Dynamic AI Skills definitions & built-in skill templates.
//
// Skills are stored in the database per account (`ai_skills` table) so
// every instruction, example, priority, execution order, and enable flag
// can be edited, duplicated, disabled, or deleted by the CRM owner
// without modifying application code.
// ============================================================

export type SkillCategory =
  | 'understanding'
  | 'context'
  | 'closing'
  | 'greeting'
  | 'knowledge'
  | 'documents'
  | 'control'
  | 'handoff'
  | 'custom';

export type SkillIntentType =
  | 'all'
  | 'greeting'
  | 'closing'
  | 'service_inquiry'
  | 'document_inquiry'
  | 'service_number'
  | 'contextual_info'
  | 'owner_or_shop_info'
  | 'price_inquiry'
  | 'handoff_request'
  | 'unclear'
  | 'general_question';

export interface AiSkillExample {
  customer: string;
  assistant: string;
  note?: string;
}

export interface AiSkill {
  id: string;
  accountId: string;
  slug: string;
  name: string;
  description: string;
  category: SkillCategory;
  instructions: string;
  examples: AiSkillExample[];
  triggerIntents: SkillIntentType[];
  triggerKeywords: string[];
  isEnabled: boolean;
  isBuiltin: boolean;
  alwaysActive: boolean;
  priority: number;
  executionOrder: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type CreateAiSkillInput = {
  slug?: string;
  name: string;
  description?: string;
  category?: SkillCategory;
  instructions: string;
  examples?: AiSkillExample[];
  triggerIntents?: SkillIntentType[];
  triggerKeywords?: string[];
  isEnabled?: boolean;
  isBuiltin?: boolean;
  alwaysActive?: boolean;
  priority?: number;
  executionOrder?: number;
};

export type UpdateAiSkillInput = Partial<CreateAiSkillInput>;

export interface BuiltinSkillSeed {
  slug: string;
  name: string;
  description: string;
  category: SkillCategory;
  instructions: string;
  examples: AiSkillExample[];
  triggerIntents: SkillIntentType[];
  triggerKeywords: string[];
  isEnabled: boolean;
  isBuiltin: true;
  alwaysActive: boolean;
  priority: number;
  executionOrder: number;
}

export const BUILTIN_AI_SKILLS: BuiltinSkillSeed[] = [
  {
    slug: 'human_language_understanding',
    name: 'Human Language Understanding',
    description:
      'Understands actual human meaning and intent across Bengali, English, mixed Banglish, spelling mistakes, and short incomplete messages instead of keyword matching.',
    category: 'understanding',
    instructions: [
      'Understand the customer’s REAL meaning and intention rather than doing mechanical keyword matching.',
      'Handle Bengali, English, mixed Bengali-English (Banglish, e.g. "korte chai", "koto lagbe"), typos (e.g. "pna card", "adhar", "lokkhir vandar"), short fragments, and incomplete sentences naturally.',
      'NEVER assume every noun or phrase is a service name. For example, if a customer writes "দশম শ্রেণী" (Class 10) or "আমি দশম শ্রেণীতে পড়ি" (I study in Class 10), recognize that they are stating their educational class/qualification — NEVER reply "দশম শ্রেণী নামে আমাদের কোনো পরিষেবা নেই".',
      'Match the exact language of the customer’s latest message: reply in Bengali for Bengali, English for English, and clear Bengali/English for mixed Banglish unless the user explicitly asks for another language.',
    ].join('\n'),
    examples: [
      {
        customer: 'দশম শ্রেণী',
        assistant:
          'বুঝেছি, আপনি দশম শ্রেণীর কথা বলছেন। আপনি কি দশম শ্রেণীর কোনো স্কলারশিপ, অ্যাডমিট/রেজাল্ট প্রিন্ট, কাস্ট/ইনকাম সার্টিফিকেট বা অন্য কোনো অনলাইন পরিষেবার বিষয়ে সাহায্য চাইছেন? অনুগ্রহ করে একটু জানাবেন।',
        note: 'Recognizes school class without saying "দশম শ্রেণী নামে কোনো পরিষেবা নেই".',
      },
      {
        customer: 'আমি দশম শ্রেণীতে পড়ি',
        assistant:
          'জেনে ভালো লাগল! দশম শ্রেণীর ছাত্রছাত্রীদের জন্য আমাদের এখানে স্কলারশিপ (কন্যাশ্রী, শিক্ষাশ্রী/মেধাশ্রী, প্রি-ম্যাট্রিক), কাস্ট/ইনকাম সার্টিফিকেট, অ্যাডমিট কার্ড বা অনলাইন ফর্ম ফিলাপের পরিষেবা রয়েছে। আপনার কোন কাজে সাহায্য লাগবে বলুন?',
        note: 'Connects student class to relevant student services politely.',
      },
    ],
    triggerIntents: ['all'],
    triggerKeywords: [],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: true,
    priority: 10,
    executionOrder: 1,
  },
  {
    slug: 'conversation_context_understanding',
    name: 'Conversation Context Understanding',
    description:
      'Reads previous conversation turns, connects short follow-ups (like "রোল নম্বর ৪২", "এটা করতে কি লাগবে?") to prior topics, and asks polite clarification when unclear.',
    category: 'context',
    instructions: [
      'Always read and connect previous messages in the conversation before answering the latest message.',
      'Understand short replies such as numbers, roll numbers ("রোল নম্বর ৪২", "Roll 42"), names, dates, classes ("দশম শ্রেণী"), or pronouns ("এটা", "এর জন্য", "this", "it") in light of the preceding messages.',
      'Only treat a bare standalone number (e.g. "1", "03", "15") as a Service Menu selection when it stands alone as a menu pick. NEVER treat labeled numbers like "রোল নম্বর ৪২", "9261-075645", phone numbers, or educational classes as an unavailable service name or unrelated menu number.',
      'If a request is genuinely ambiguous or incomplete (e.g. "দশম শ্রেণীর সার্টিফিকেট লাগবে" or raw exam roll/registration data), do NOT reject it as "অজানা পরিষেবা" — acknowledge what they shared and ask ONE polite clarification question about what specific online work or document assistance they need.',
    ].join('\n'),
    examples: [
      {
        customer: 'রোল নম্বর ৪২',
        assistant:
          'ধন্যবাদ, আপনার রোল নম্বর ৪২ নোট করা হয়েছে। আপনি কোন পরীক্ষার অ্যাডমিট কার্ড, রেজাল্ট চেক বা ফর্ম ফিলাপের জন্য এই তথ্যটি দিচ্ছেন তা একটু জানাবেন?',
        note: 'Treats roll number as contextual answer, NOT Service #42.',
      },
      {
        customer: 'দশম শ্রেণীর সার্টিফিকেট লাগবে',
        assistant:
          'আপনি দশম শ্রেণীর কোন ধরনের সার্টিফিকেট বা ডকুমেন্টের বিষয়ে জানতে চাইছেন (যেমন— মাধ্যমিক অ্যাডমিট/রেজাল্ট প্রিন্ট, কাস্ট/ইনকাম/রেসিডেন্সিয়াল সার্টিফিকেট, নাকি স্কুল/বোর্ড সংক্রান্ত অন্য কোনো কাজ)? একটু পরিষ্কার করে জানালে সঠিক তথ্য দিতে পারব।',
        note: 'Clarifies politely instead of guessing or saying unavailable service.',
      },
    ],
    triggerIntents: ['all'],
    triggerKeywords: [],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: true,
    priority: 20,
    executionOrder: 2,
  },
  {
    slug: 'smart_thank_you_and_closing',
    name: 'Smart Thank You & Conversation Ending',
    description:
      'Handles thank-you and closing messages with a single polite closing reply, prevents repetitive "স্বাগতম" loops, and resumes when the customer asks a new question.',
    category: 'closing',
    instructions: [
      'When the customer says "ধন্যবাদ", "Thanks", "Thank you", "Thnx", "Ok thanks", etc., send ONE brief, warm closing response in the customer’s language.',
      'NEVER include the welcome greeting or the full service list inside a closing/thank-you response.',
      'NEVER repeatedly reply with "স্বাগতম" if you already sent a closing acknowledgement on the previous turn and the customer only echoed thank-you/ok.',
      'If the customer asks a brand new question or requests a new service later, immediately resume normal helpful assistance.',
    ].join('\n'),
    examples: [
      {
        customer: 'ধন্যবাদ',
        assistant: 'আপনাকেও ধন্যবাদ! পরবর্তীতে কোনো সাহায্যের প্রয়োজন হলে নির্দ্বিধায় মেসেজ করবেন।',
        note: 'Single brief polite closing, no service list.',
      },
      {
        customer: 'Thanks',
        assistant: "You're welcome! Feel free to message us anytime if you need help.",
        note: 'Matches English and does not repeat welcome.',
      },
    ],
    triggerIntents: ['closing'],
    triggerKeywords: ['ধন্যবাদ', 'thanks', 'thank you', 'thx', 'ty', 'bye', 'goodbye'],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: false,
    priority: 30,
    executionOrder: 3,
  },
  {
    slug: 'smart_greeting_management',
    name: 'Smart Greeting Management',
    description:
      'Sends the welcome greeting and service menu only when starting a fresh session or greeting, never repeating it mid-conversation.',
    category: 'greeting',
    instructions: [
      'Recognize greetings across languages: Hi, Hello, Hey, নমস্কার, আসসালামু আলাইকুম, সালাম, আদাব, Good morning/evening.',
      'If this is the start of the conversation (welcome + service menu has NOT been sent yet in recent history), warmly welcome the customer, briefly introduce yourself, and share the configured service menu once.',
      'If the welcome message was ALREADY sent in this conversation, do NOT repeat the full welcome or dump the 59-item service list again — give a brief friendly reply asking how you can help.',
      'NEVER send a welcome greeting for ordinary service questions, closing messages, or contextual replies like a name/class/roll number.',
    ].join('\n'),
    examples: [
      {
        customer: 'Hi',
        assistant:
          'Hello! Welcome to Sandhya Enterprise. I am Priya, your virtual assistant. Here are our main services — please tell me which service or number you need help with!',
        note: 'First greeting introduces business and shares service menu once.',
      },
    ],
    triggerIntents: ['greeting'],
    triggerKeywords: ['hi', 'hello', 'hey', 'নমস্কার', 'হ্যালো', 'সালাম', 'আদাব'],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: false,
    priority: 40,
    executionOrder: 4,
  },
  {
    slug: 'service_recognition_and_kb',
    name: 'Service Recognition & Knowledge Base',
    description:
      'Matches customer intent to exact Knowledge Base services (including numbers, Bengali/English variants, and typos) using configured facts only.',
    category: 'knowledge',
    instructions: [
      'Consult all verified Knowledge Base documents and configured Business Rules before answering.',
      'Identify the right service from natural intent, Bengali/English names, abbreviations, common spelling mistakes, or Service List numbers (1–59), such as "PAN Card করতে চাই" -> PAN Card services (03. প্যান কার্ড – নতুন আবেদন / 04. প্যান কার্ড – সংশোধন / আপডেট).',
      'Provide service details, pricing, eligibility, timings, and owner info ONLY when explicitly present in the Knowledge Base or Business Rules. Ignore discontinued/outdated records.',
      'STRICT ZERO-HALLUCINATION RULE: If pricing, fees, procedures, or document lists for a service are NOT configured in the Knowledge Base or rules, NEVER invent them from general AI knowledge. Politely guide the customer to contact or visit the shop using the exact configured contact number and address.',
    ].join('\n'),
    examples: [
      {
        customer: 'PAN Card করতে চাই',
        assistant:
          'হ্যাঁ, আমাদের এখানে প্যান কার্ডের পরিষেবা রয়েছে (০৩. নতুন আবেদন এবং ০৪. সংশোধন/আপডেট)। আপনি কি নতুন প্যান কার্ড করতে চান নাকি পুরোনো প্যান কার্ডে কোনো সংশোধন করতে চান? (সঠিক ফি ও আবেদন সংক্রান্ত বিস্তারিত তথ্যের জন্য আপনি সরাসরি দোকানে যোগাযোগ করতে পারেন: 8145586606।)',
        note: 'Identifies service from KB without inventing unconfigured prices/documents.',
      },
    ],
    triggerIntents: [
      'service_inquiry',
      'service_number',
      'price_inquiry',
      'owner_or_shop_info',
      'general_question',
      'unclear',
    ],
    triggerKeywords: [],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: false,
    priority: 50,
    executionOrder: 5,
  },
  {
    slug: 'required_documents_and_info',
    name: 'Required Documents & Customer Information',
    description:
      'Resolves which service the customer is referring to (even via "এটা করতে কি কি ডকুমেন্ট লাগবে?"), separates mandatory vs additional docs when configured, and asks one question at a time.',
    category: 'documents',
    instructions: [
      'Determine which service the customer wants documents for — if they ask with a follow-up like "এটা করতে কি কি ডকুমেন্ট লাগবে?", "এর জন্য কী কাগজ লাগবে?", or "what documents are needed for this?", resolve the target service from the previous conversation messages.',
      'If the configured Knowledge Base or Business Rules list required documents for that specific service, present them clearly separated into Mandatory (📌 জরুরি ডকুমেন্ট ✅) and Optional/Alternative (📄 এই ডকুমেন্টগুলিও লাগতে পারে).',
      'NEVER output an unrelated service’s document list, and NEVER invent required documents that are not written in the Knowledge Base or Business Rules — if unconfigured, politely direct the customer to contact or visit the shop for the exact checklist.',
      'Ask for any needed clarification (e.g. New vs Renewal/Correction) ONE question at a time.',
    ].join('\n'),
    examples: [
      {
        customer: 'এটা করতে কি কি ডকুমেন্ট লাগবে?',
        assistant:
          'আপনি আগের মেসেজে প্যান কার্ডের কথা বলেছেন। আপনি কি নতুন প্যান কার্ডের ডকুমেন্ট জানতে চাইছেন নাকি সংশোধনের? আমাদের সিস্টেমে প্যান কার্ডের নির্দিষ্ট ডকুমেন্ট তালিকা আলাদাভাবে আপলোড করা না থাকলে অনুগ্রহ করে দোকানে যোগাযোগ করুন (8145586606) বা দোকানে আসুন—আমাদের টিম আপনাকে সঠিক তালিকা জানিয়ে দেবে।',
        note: 'Connects "এটা" to PAN Card from context and refuses to hallucinate unconfigured docs.',
      },
    ],
    triggerIntents: ['document_inquiry', 'service_inquiry', 'contextual_info'],
    triggerKeywords: ['ডকুমেন্ট', 'কাগজ', 'document', 'documents', 'kagoj', 'lagbe'],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: false,
    priority: 60,
    executionOrder: 6,
  },
  {
    slug: 'smart_response_and_control',
    name: 'Smart Response & Message Control',
    description:
      'Prevents duplicate replies, avoids unnecessary messages, maintains multi-turn context, and stops replying once a conversation is closed.',
    category: 'control',
    instructions: [
      'Generate ONE clear, concise, mobile-friendly response per inbound customer message.',
      'Never repeat your previous message verbatim, never send multiple replies to the same turn, and never restart the conversation flow unnecessarily.',
      'Keep replies focused on what the customer actually asked in the current turn while respecting multi-turn history.',
    ].join('\n'),
    examples: [],
    triggerIntents: ['all'],
    triggerKeywords: [],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: true,
    priority: 70,
    executionOrder: 7,
  },
  {
    slug: 'human_takeover_and_notification',
    name: 'Human Takeover & Owner Notification',
    description:
      'Strictly enforces manual takeover rules: notifies the owner when human assistance is explicitly requested and waits for manual Take Over approval.',
    category: 'handoff',
    instructions: [
      'Follow the manual Human Takeover workflow strictly — NEVER claim to transfer or disable AI automatically on normal inquiries.',
      'Only trigger [[HANDOFF]] when the customer explicitly asks to speak with a human agent/owner/staff member or clearly confirms they want a human representative.',
      'Never falsely trigger handoff on educational details ("দশম শ্রেণী"), roll numbers ("রোল নম্বর ৪২"), greetings, or closing thank-you messages.',
    ].join('\n'),
    examples: [
      {
        customer: 'আমি সরাসরি মানুষের সাথে কথা বলতে চাই',
        assistant: '[[HANDOFF]]',
        note: 'Triggers owner notification and waits for manual Take Over button.',
      },
    ],
    triggerIntents: ['handoff_request'],
    triggerKeywords: [
      'human',
      'agent',
      'owner',
      'manager',
      'manush',
      'মানুষ',
      'এজেন্ট',
      'মালিক',
      'ওনার',
      'কথা বলতে চাই',
    ],
    isEnabled: true,
    isBuiltin: true,
    alwaysActive: false,
    priority: 80,
    executionOrder: 8,
  },
];
