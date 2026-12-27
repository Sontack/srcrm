import type {
  AiReplyFormattingConfig,
  AiServiceRecord,
  ServiceDocumentItem,
} from '@/types';

export interface SeedDocumentInput {
  name_bn: string;
  name_en: string;
  note?: string;
  needs_review?: boolean;
}

export interface SeedServiceInput {
  service_number: number | null;
  name_bn: string;
  name_en: string;
  slug: string;
  category: string;
  short_description: string;
  mandatory_documents: SeedDocumentInput[];
  additional_documents: SeedDocumentInput[];
  special_instructions: string;
  eligibility?: string;
  application_process?: string;
  official_url?: string;
  estimated_time?: string;
  service_price?: string;
  info_source?: string;
  needs_review?: boolean;
}

function doc(
  name_bn: string,
  name_en: string,
  note = '',
  needs_review = false,
): SeedDocumentInput {
  return { name_bn, name_en, note, needs_review };
}

export const DEFAULT_SERVICE_DOCUMENTS: SeedServiceInput[] = [
  {
    service_number: 1,
    slug: 'new-voter-card',
    name_bn: 'নতুন ভোটার কার্ড আবেদন',
    name_en: 'New Voter Card',
    category: 'Identity & Government Docs',
    short_description:
      '১৮ বছর বা তার বেশি বয়সী নাগরিকদের জন্য নতুন ভোটার পরিচয়পত্র (Form-6) আবেদন।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'পরিচয় ও ঠিকানা যাচাইয়ের জন্য'),
      doc('পাসপোর্ট সাইজ ছবি', 'Passport Size Photo', 'সাম্প্রতিক রঙিন ছবি (১-২ কপি)'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP ও স্ট্যাটাস আপডেটের জন্য'),
    ],
    additional_documents: [
      doc('বয়সের প্রমাণপত্র / জন্ম সার্টিফিকেট / মাধ্যমিক অ্যাডমিট', 'Birth Certificate / Class 10 Admit Card', 'বয়স প্রমাণের জন্য প্রয়োজন অনুযায়ী'),
      doc('বাবা/মা বা পরিবারের ভোটার কার্ড (EPIC)', 'Parents / Family Member Voter Card (EPIC)', 'আত্মীয়ের নাম ও পার্ট নম্বর যাচাইয়ের জন্য'),
      doc('ঠিকানার প্রমাণপত্র (রেশন কার্ড / বিদ্যুৎ বিল / পাসবুক)', 'Address Proof (Ration Card / Electricity Bill / Bank Passbook)', 'যদি আধার ঠিকানা আলাদা হয়', true),
    ],
    special_instructions:
      'আবেদনের ধরন ও সরকারি পোর্টালের (NVSP / Voters Service Portal) নিয়ম অনুযায়ী অতিরিক্ত ডকুমেন্ট বা ফ্যামিলি EPIC নম্বর প্রয়োজন হতে পারে।',
    eligibility: '১৮ বছর পূর্ণ হওয়া ভারতীয় নাগরিক।',
    application_process: 'ফর্ম-৬ অনলাইনে পূরণ, ডকুমেন্ট আপলোড এবং BLO যাচাইয়ের পর অনুমোদন।',
    official_url: 'https://voters.eci.gov.in/',
    info_source: 'Election Commission of India (Form-6 standard checklist)',
    needs_review: true,
  },
  {
    service_number: 2,
    slug: 'voter-card-correction',
    name_bn: 'ভোটার কার্ড সংশোধন / আপডেট',
    name_en: 'Voter Card Correction',
    category: 'Identity & Government Docs',
    short_description:
      'ভোটার কার্ডে নাম, ঠিকানা, জন্মতারিখ, ছবি বা সম্পর্কের তথ্য সংশোধন / ট্রান্সফার (Form-8)।',
    mandatory_documents: [
      doc('বর্তমান ভোটার কার্ড (EPIC)', 'Existing Voter Card (EPIC)', 'সংশোধনের জন্য মূল বা কপি'),
      doc('আধার কার্ড', 'Aadhaar Card', 'পরিচয় যাচাইয়ের জন্য'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP ভেরিফিকেশনের জন্য'),
    ],
    additional_documents: [
      doc('সঠিক নামের / বয়সের প্রমাণপত্র (জন্ম সার্টিফিকেট / মাধ্যমিক অ্যাডমিট / প্যান)', 'Supporting Name/DOB Proof', 'নাম বা জন্মতারিখ বদলালে লাগবে'),
      doc('নতুন ঠিকানার প্রমাণপত্র', 'New Address Proof', 'ঠিকানা পরিবর্তন বা ট্রান্সফার করলে'),
      doc('পাসপোর্ট সাইজ ছবি', 'Passport Size Photo', 'ছবি পরিবর্তন করতে চাইলে'),
    ],
    special_instructions:
      'যে তথ্য সংশোধন করবেন, সরকারি নিয়ম অনুযায়ী তার বৈধ সহায়ক নথি অবশ্যই থাকতে হবে।',
    official_url: 'https://voters.eci.gov.in/',
    info_source: 'Election Commission of India (Form-8 checklist)',
    needs_review: true,
  },
  {
    service_number: 3,
    slug: 'new-pan-card',
    name_bn: 'নতুন প্যান কার্ড আবেদন',
    name_en: 'New PAN Card',
    category: 'Identity & Government Docs',
    short_description:
      'নতুন পার্মানেন্ট অ্যাকাউন্ট নম্বর (PAN) কার্ড আবেদন (Form 49A)।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'পরিচয়, জন্মতারিখ ও ঠিকানার জন্য'),
      doc('পাসপোর্ট সাইজ ছবি (২ কপি)', 'Passport Size Photos (2 copies)', 'সাদা ব্যাকগ্রাউন্ড সহ'),
      doc('সচল মোবাইল নম্বর', 'Active Mobile Number', 'আপডেট ও OTP-এর জন্য'),
    ],
    additional_documents: [
      doc('ইমেইল আইডি', 'Email ID', 'e-PAN PDF পাওয়ার জন্য'),
      doc('স্বাক্ষর (সাদা কাগজে)', 'Signature on white paper', 'ফিজিক্যাল কার্ডে স্বাক্ষরের জন্য'),
      doc('অভিভাবকের নথি (অপ্রাপ্তবয়স্ক হলে)', 'Parent Identity Proof (for Minor)', '১৮ বছরের কম বয়সীদের ক্ষেত্রে'),
    ],
    special_instructions:
      'আধার কার্ডে মোবাইল নম্বর যুক্ত থাকলে e-KYC বা ইনস্ট্যান্ট প্রক্রিয়া সহজ হয়।',
    official_url: 'https://www.onlineservices.nsdl.com/',
    info_source: 'NSDL / UTIITSL PAN Guidelines',
    needs_review: false,
  },
  {
    service_number: 4,
    slug: 'pan-card-correction',
    name_bn: 'প্যান কার্ড সংশোধন / আপডেট',
    name_en: 'PAN Card Correction',
    category: 'Identity & Government Docs',
    short_description:
      'প্যান কার্ডে নাম, বাবার নাম, জন্মতারিখ, ছবি বা স্বাক্ষর সংশোধন / রিপ্রিন্ট।',
    mandatory_documents: [
      doc('বর্তমান প্যান কার্ড / প্যান নম্বর', 'Existing PAN Card / PAN Number', 'আগে ইস্যু হওয়া প্যানের তথ্য'),
      doc('আধার কার্ড', 'Aadhaar Card', 'সঠিক তথ্য যাচাইয়ের জন্য'),
      doc('পাসপোর্ট সাইজ ছবি (২ কপি)', 'Passport Size Photos (2 copies)', 'নতুন কার্ডের ছবির জন্য'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP ও ট্র্যাকিংয়ের জন্য'),
    ],
    additional_documents: [
      doc('সঠিক জন্মতারিখ বা নামের প্রমাণ (মাধ্যমিক অ্যাডমিট / জন্ম সার্টিফিকেট / ভোটার)', 'Supporting Proof for Change', 'যে তথ্য সংশোধন হচ্ছে তার প্রমাণ'),
      doc('গেজেট বা বিবাহের প্রমাণপত্র', 'Gazette / Marriage Certificate', 'বিয়ের পর পদবি বা নাম বদলালে', true),
    ],
    special_instructions:
      'বাবার নাম বা জন্মতারিখ বড় পরিবর্তনের ক্ষেত্রে উপযুক্ত সরকারি প্রমাণপত্র লাগতে পারে।',
    official_url: 'https://www.onlineservices.nsdl.com/',
    info_source: 'NSDL / UTIITSL PAN Correction Guidelines',
    needs_review: true,
  },
  {
    service_number: 5,
    slug: 'new-aadhaar-card',
    name_bn: 'নতুন আধার কার্ড আবেদন',
    name_en: 'New Aadhaar Card',
    category: 'Identity & Government Docs',
    short_description:
      'নতুন আধার এনরোলমেন্ট সংক্রান্ত সহায়তা ও অ্যাপয়েন্টমেন্ট / নথি প্রস্তুতি।',
    mandatory_documents: [
      doc('জন্ম সার্টিফিকেট (অথবা বৈধ জন্মতারিখ প্রমাণ)', 'Birth Certificate / Valid DOB Proof', 'নতুন এনরোলমেন্টের জন্য আবশ্যিক'),
      doc('পরিচয় ও ঠিকানার বৈধ প্রমাণপত্র', 'Valid Identity & Address Proof', 'সরকারি অনুমোদিত নথি'),
    ],
    additional_documents: [
      doc('অভিভাবকের আধার কার্ড (৫ বছরের কম শিশু হলে / HoF ভিত্তিক)', 'Parent / Head of Family Aadhaar Card', 'শিশু বা পারিবারিক ঠিকানা যাচাইয়ে'),
      doc('স্কুল আইডি বা রেসিডেন্সিয়াল সার্টিফিকেট', 'School ID / Residential Certificate', 'প্রয়োজন অনুযায়ী সহায়ক নথি', true),
    ],
    special_instructions:
      'নতুন আধার এনরোলমেন্টের ক্ষেত্রে বায়োমেট্রিকের জন্য আবেদনকারীকে সরাসরি আধার কেন্দ্রে উপস্থিত থাকতে হয়।',
    official_url: 'https://uidai.gov.in/',
    info_source: 'UIDAI Document Checklist',
    needs_review: true,
  },
  {
    service_number: 6,
    slug: 'aadhaar-update',
    name_bn: 'আধার কার্ড সংশোধন / আপডেট',
    name_en: 'Aadhaar Update',
    category: 'Identity & Government Docs',
    short_description:
      'আধার কার্ডে নাম, ঠিকানা, জন্মতারিখ বা ডকুমেন্ট আপডেট সংক্রান্ত পরিষেবা।',
    mandatory_documents: [
      doc('মূল আধার কার্ড', 'Original Aadhaar Card', 'বর্তমান আধার নম্বর'),
      doc('রেজিস্টার্ড মোবাইল নম্বর', 'Registered Mobile Number', 'অনলাইন আপডেটে OTP-এর জন্য'),
    ],
    additional_documents: [
      doc('ভোটার কার্ড / রেশন কার্ড / বিদ্যুৎ বিল / পাসবুক', 'Voter Card / Ration Card / Utility Bill / Passbook', 'ঠিকানা আপডেটের জন্য'),
      doc('জন্ম সার্টিফিকেট / মাধ্যমিক অ্যাডমিট / পাসপোর্ট', 'Birth Certificate / Admit Card / Passport', 'জন্মতারিখ বা নাম সংশোধনের জন্য'),
      doc('রেসিডেন্সিয়াল / গ্যাজেটেড ফর্ম', 'Residential Certificate / UIDAI Standard Certificate', 'যদি নিজস্ব প্রমাণ না থাকে', true),
    ],
    special_instructions:
      'মোবাইল নম্বর ও বায়োমেট্রিক আপডেট শুধুমাত্র অনুমোদিত আধার সেবা কেন্দ্রে হয়। অনলাইন ঠিকানা ও ডকুমেন্ট আপডেট পোর্টাল থেকে করা যায়।',
    official_url: 'https://myaadhaar.uidai.gov.in/',
    info_source: 'UIDAI List of Supporting Documents',
    needs_review: true,
  },
  {
    service_number: 8,
    slug: 'pan-aadhaar-linking',
    name_bn: 'আধার–প্যান লিঙ্ক',
    name_en: 'PAN-Aadhaar Linking',
    category: 'Identity & Government Docs',
    short_description: 'ইনকাম ট্যাক্স পোর্টালের মাধ্যমে প্যান কার্ডের সাথে আধার লিঙ্ক ও স্ট্যাটাস যাচাই।',
    mandatory_documents: [
      doc('প্যান কার্ড', 'PAN Card', 'সঠিক প্যান নম্বর'),
      doc('আধার কার্ড', 'Aadhaar Card', 'নাম ও জন্মতারিখ মিল থাকা আবশ্যিক'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP যাচাইয়ের জন্য'),
    ],
    additional_documents: [
      doc('চালান / পেমেন্ট রসিদ (যদি সরকারি লেট ফি প্রযোজ্য হয়)', 'Government Fee Challan Receipt', 'ইনকাম ট্যাক্স নিয়ম অনুযায়ী প্রযোজ্য হলে', true),
    ],
    special_instructions:
      'প্যান এবং আধার কার্ডের নাম, জন্মতারিখ ও লিঙ্গ হুবহু মিল থাকতে হবে, নাহলে আগে সংশোধন করতে হবে।',
    official_url: 'https://www.incometax.gov.in/',
    info_source: 'Income Tax e-Filing Portal',
    needs_review: false,
  },
  {
    service_number: 9,
    slug: 'new-ration-card',
    name_bn: 'নতুন রেশন কার্ড আবেদন',
    name_en: 'New Ration Card',
    category: 'Identity & Government Docs',
    short_description: 'নতুন ডিজিটাল রেশন কার্ড আবেদন (Form-3 / Form-4 অনুযায়ী)।',
    mandatory_documents: [
      doc('আধার কার্ড (সকল সদস্যের)', 'Aadhaar Card of Applicant(s)', 'পরিচয় ও e-KYC-এর জন্য'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'আধার লিঙ্কড মোবাইল নম্বর'),
    ],
    additional_documents: [
      doc('পরিবারের প্রধান বা বর্তমান রেশন কার্ড', 'Existing Family Head Ration Card', 'পরিবারে নাম যুক্ত হলে'),
      doc('জন্ম সার্টিফিকেট (শিশুর জন্য)', 'Birth Certificate', '৫ বছরের কম বা নতুন শিশুর ক্ষেত্রে'),
      doc('ভোটার কার্ড / বিয়ের প্রমাণপত্র / ট্রান্সফার নথি', 'Voter Card / Marriage Proof', 'বিবাহ বা ঠিকানা পরিবর্তনের ক্ষেত্রে', true),
    ],
    special_instructions:
      'পশ্চিমবঙ্গ খাদ্য ও সরবরাহ দপ্তরের ফর্ম (Form 3 / Form 4) ও আবেদনের ধরন অনুযায়ী ডকুমেন্ট আলাদা হতে পারে।',
    official_url: 'https://food.wb.gov.in/',
    info_source: 'WB Food & Supplies Portal',
    needs_review: true,
  },
  {
    service_number: 10,
    slug: 'ration-card-correction',
    name_bn: 'রেশন কার্ড সংশোধন / আপডেট',
    name_en: 'Ration Card Correction',
    category: 'Identity & Government Docs',
    short_description: 'রেশন কার্ডে নাম, অভিভাবকের নাম, জন্মতারিখ, ঠিকানা বা আধার লিঙ্ক সংশোধন (Form-5 / Form-6)।',
    mandatory_documents: [
      doc('মূল রেশন কার্ড', 'Existing Ration Card', 'যে কার্ডে সংশোধন হবে'),
      doc('আধার কার্ড', 'Aadhaar Card', 'আবেদনকারীর আধার'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP ভেরিফিকেশনের জন্য'),
    ],
    additional_documents: [
      doc('সঠিক নামের / বয়সের / ঠিকানার প্রমাণপত্র (ভোটার / জন্ম সার্টিফিকেট)', 'Proof for Requested Correction', 'সংশোধনের ধরন অনুযায়ী'),
      doc('ডেথ সার্টিফিকেট বা ম্যারেজ সার্টিফিকেট (সদস্য বাদ/ট্রান্সফার হলে)', 'Death or Marriage Certificate', 'Form-6/7/14 প্রয়োজন অনুযায়ী', true),
    ],
    special_instructions: 'ফ্যামিলির রেশন ডিলার বা নির্দিষ্ট ফর্ম অনুযায়ী অতিরিক্ত যাচাই হতে পারে।',
    official_url: 'https://food.wb.gov.in/',
    info_source: 'WB Food & Supplies Portal',
    needs_review: true,
  },
  {
    service_number: 12,
    slug: 'birth-certificate',
    name_bn: 'জন্ম সার্টিফিকেট',
    name_en: 'Birth Certificate',
    category: 'Identity & Government Docs',
    short_description: 'অনলাইন জন্ম সার্টিফিকেট আবেদন, সংশোধন বা ডিজিটাল কপি ডাউনলোড সহায়তা।',
    mandatory_documents: [
      doc('হাসপাতাল ডিসচার্জ সার্টিফিকেট / জন্মের প্রমাণ', 'Hospital Discharge Slip / Birth Report', 'জন্মের তারিখ ও স্থান প্রমাণের জন্য'),
      doc('বাবা ও মায়ের আধার কার্ড', 'Parents Aadhaar Cards', 'অভিভাবকের পরিচয়ের জন্য'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'আবেদন ট্র্যাকিংয়ের জন্য'),
    ],
    additional_documents: [
      doc('বাবা-মায়ের ভোটার / রেশন কার্ড', 'Parents Voter / Ration Card', 'ঠিকানা যাচাইয়ে'),
      doc('অ্যাফিডেভিট ও BDO/SDO অনুমতি (বিলম্বিত রেজিস্ট্রেশন হলে)', 'Delayed Registration Affidavit', '১ বছরের বেশি দেরিতে আবেদনের ক্ষেত্রে', true),
    ],
    special_instructions: 'জন্মের সময় অনুযায়ী গ্রাম পঞ্চায়েত, মিউনিসিপ্যালিটি বা স্বাস্থ্য পোর্টাল নিয়ম প্রযোজ্য।',
    official_url: 'https://janma-mrityutathya.wb.gov.in/',
    info_source: 'Janma-Mrityu Tathya Portal',
    needs_review: true,
  },
  {
    service_number: 15,
    slug: 'caste-certificate',
    name_bn: 'কাস্ট সার্টিফিকেট (SC / ST / OBC)',
    name_en: 'Caste Certificate (SC/ST/OBC)',
    category: 'Identity & Government Docs',
    short_description: 'তফসিলি জাতি, উপজাতি ও অন্যান্য অনগ্রসর শ্রেণীর (SC/ST/OBC) সার্টিফিকেট আবেদন।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'আবেদনকারীর পরিচয়'),
      doc('পাসপোর্ট সাইজ ছবি', 'Passport Size Photo', 'আবেদন ফর্মের জন্য'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'স্ট্যাটাস জানার জন্য'),
      doc('পারিবারিক বংশগত ও জাতিগত প্রমাণ (বাবার/রক্তের সম্পর্কের কাস্ট সার্টিফিকেট বা বংশলতিকা)', 'Paternal Caste Proof / Family Lineage Record', 'বাবার বা কাকার বৈধ সার্টিফিকেট বা জমি/বাসস্থান দলিল'),
    ],
    additional_documents: [
      doc('জন্ম সার্টিফিকেট / মাধ্যমিক অ্যাডমিট', 'Birth Certificate / Class 10 Admit Card', 'বয়স ও পিতার নামের প্রমাণে'),
      doc('জমির দলিল / পুরোনো পর্চা / ROR (১৯৫০/১৯৯৩ পূর্ববর্তী বসবাস)', 'Land Deed / ROR / Old Records', 'আদি বসবাস যাচাইয়ের জন্য'),
      doc('ভোটার কার্ড ও রেশন কার্ড', 'Voter Card & Ration Card', 'বর্তমান ঠিকানার প্রমাণে'),
      doc('আয়ের প্রমাণপত্র (OBC-র ক্ষেত্রে নন-ক্রিমি লেয়ার যাচাই)', 'Income Proof (for OBC NCL)', 'OBC আবেদনের ক্ষেত্রে', true),
    ],
    special_instructions:
      'পশ্চিমবঙ্গ অনগ্রসর শ্রেণী কল্যাণ দপ্তরের নিয়ম অনুযায়ী মূল নথি সহ BDO/SDO অফিসে ভেরিফিকেশনের প্রয়োজন হয়।',
    official_url: 'https://castcertificatewb.gov.in/',
    info_source: 'WB Backward Classes Welfare Portal',
    needs_review: true,
  },
  {
    service_number: 16,
    slug: 'income-certificate',
    name_bn: 'ইনকাম সার্টিফিকেট',
    name_en: 'Income Certificate',
    category: 'Identity & Government Docs',
    short_description: 'ই-ডিস্ট্রিক্ট (e-District) পোর্টালের মাধ্যমে সরকারি আয়ের শংসাপত্র আবেদন।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'পরিচয় ও ঠিকানা'),
      doc('পাসপোর্ট সাইজ ছবি', 'Passport Size Photo', '১ কপি রঙিন ছবি'),
      doc('আয়ের উৎস/ঘোষণা পত্র (পঞ্চায়েত / কাউন্সিলর প্রধানের সার্টিফিকেট)', 'Local Income Declaration (Panchayat / Councillor Certificate)', 'মাসিক বা বার্ষিক আয়ের উল্লেখসহ'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP ও ডাউনলোডের জন্য'),
    ],
    additional_documents: [
      doc('রেশন কার্ড / ভোটার কার্ড', 'Ration Card / Voter Card', 'ঠিকানা ও পরিবারের প্রমাণে'),
      doc('পে-স্লিপ বা জমি/ব্যবসার তথ্য', 'Salary Slip / Work Details', 'চাকরি বা নির্দিষ্ট পেশা হলে', true),
    ],
    special_instructions: 'পঞ্চায়েত প্রধান বা পৌরসভা প্রদত্ত আয়ের প্রশংসাপত্র সাথে থাকা প্রয়োজন।',
    official_url: 'https://edistrict.wb.gov.in/',
    info_source: 'WB e-District Portal',
    needs_review: true,
  },
  {
    service_number: 17,
    slug: 'residential-certificate',
    name_bn: 'রেসিডেন্সিয়াল / ডোমিসাইল সার্টিফিকেট',
    name_en: 'Residential Certificate',
    category: 'Identity & Government Docs',
    short_description: 'স্থায়ী বা অস্থায়ী বসবাসের সরকারি শংসাপত্র (e-District) আবেদন।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'পরিচয়পত্র'),
      doc('পাসপোর্ট সাইজ ছবি', 'Passport Size Photo', 'সাম্প্রতিক ছবি'),
      doc('স্থানীয় বসবাসের প্রশংসাপত্র (পঞ্চায়েত / কাউন্সিলর)', 'Local Residential Certificate (Panchayat / Councillor)', 'স্থায়ী বসবাস উল্লেখসহ'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'আপডেটের জন্য'),
    ],
    additional_documents: [
      doc('জন্ম সার্টিফিকেট / মাধ্যমিক অ্যাডমিট', 'Birth Certificate / Admit Card', 'জন্মস্থান ও বয়স যাচাইয়ে'),
      doc('ভোটার কার্ড / রেশন কার্ড / জমির পর্চা / বিদ্যুৎ বিল', 'Voter / Ration Card / Land Record / Electric Bill', 'স্থায়ী ঠিকানা প্রমাণের জন্য'),
    ],
    special_instructions: 'ডোমিসাইল (A1/A2/B) বা সাধারণ রেসিডেন্সিয়াল আবেদনের ধরন অনুযায়ী অতিরিক্ত কাগজ লাগতে পারে।',
    official_url: 'https://edistrict.wb.gov.in/',
    info_source: 'WB e-District Portal',
    needs_review: true,
  },
  {
    service_number: 30,
    slug: 'e-shram-card',
    name_bn: 'ই-শ্রম কার্ড (E-Shram Card)',
    name_en: 'E-Shram Card',
    category: 'Welfare & Schemes',
    short_description: 'অসংগঠিত ক্ষেত্রের কর্মীদের জন্য কেন্দ্রীয় ই-শ্রম রেজিস্ট্রেশন ও কার্ড প্রিন্ট।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'আধার নম্বর আবশ্যিক'),
      doc('ব্যাংক পাসবুক (অ্যাকাউন্ট নম্বর ও IFSC)', 'Bank Passbook (Account No & IFSC)', 'প্রকল্পের সুবিধার জন্য'),
      doc('মোবাইল নম্বর (আধার লিঙ্ক থাকলে ভালো)', 'Mobile Number', 'OTP যাচাইয়ের জন্য'),
    ],
    additional_documents: [
      doc('নমিনির নাম ও তথ্য', 'Nominee Name & Relationship', 'নমিনি যুক্ত করার জন্য'),
      doc('পেশা ও শিক্ষাগত তথ্য', 'Occupation & Qualification Details', 'ফর্ম পূরণের সময় জানানোর জন্য'),
    ],
    special_instructions: 'পেশা অনুযায়ী নথিপত্র যাচাই করা হয়; আয়করদাতা বা EPFO/ESIC সদস্য হলে প্রযোজ্য নয়।',
    official_url: 'https://eshram.gov.in/',
    info_source: 'e-Shram Official Portal',
    needs_review: false,
  },
  {
    service_number: 31,
    slug: 'ayushman-bharat-card',
    name_bn: 'আয়ুষ্মান ভারত কার্ড (PM-JAY)',
    name_en: 'Ayushman Bharat Card',
    category: 'Welfare & Schemes',
    short_description: 'প্রধানমন্ত্রী জন আরোগ্য যোজনা (Ayushman Bharat) e-KYC, তালিকা যাচাই ও কার্ড ডাউনলোড।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'e-KYC ও পরিচয়ের জন্য'),
      doc('রেশন কার্ড / পরিবারের তালিকাভুক্তি নথি', 'Ration Card / Eligible Family ID', 'SECC / সুবিধাভোগী তালিকায় নাম মিলানোর জন্য'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP যাচাইয়ের জন্য'),
    ],
    additional_documents: [
      doc('৭০+ বয়স্ক নাগরিক প্রমাণে আধার (সিনিয়র সিটিজেন ক্যাটাগরি)', 'Senior Citizen Aadhaar (70+ age)', 'বয়স-ভিত্তিক ক্যাটাগরির জন্য', true),
    ],
    special_instructions: 'সরকারি পোর্টালে তালিকাভুক্ত (Eligible) থাকলে বা ৭০+ বয়সী ক্যাটাগরিতে পড়লে কার্ড তৈরি হয়।',
    official_url: 'https://beneficiary.nha.gov.in/',
    info_source: 'NHA PM-JAY Beneficiary Portal',
    needs_review: true,
  },
  {
    service_number: 52,
    slug: 'electricity-bill-payment',
    name_bn: 'ইলেকট্রিসিটি বিল পেমেন্ট',
    name_en: 'Electricity Bill Payment',
    category: 'Online Services',
    short_description: 'WBSEDCL সহ সমস্ত ইলেকট্রিসিটি বিল পেমেন্ট ও তাৎক্ষণিক পেমেন্ট রসিদ।',
    mandatory_documents: [
      doc('কনজিউমার আইডি / পুরোনো বিদ্যুৎ বিল', 'Consumer ID / Previous Electricity Bill', 'সঠিক কনজিউমার নম্বর ও বিলের তথ্যের জন্য'),
    ],
    additional_documents: [
      doc('মোবাইল নম্বর', 'Mobile Number', 'রসিদ ও পেমেন্ট কনফার্মেশন পাঠানোর জন্য'),
    ],
    special_instructions: 'বিল পেমেন্টের জন্য গ্রাহককে কনজিউমার আইডি শেয়ার করতে হবে।',
    info_source: 'Shop Utility Billing Standard',
    needs_review: false,
  },
  {
    service_number: 53,
    slug: 'mobile-recharge',
    name_bn: 'মোবাইল রিচার্জ',
    name_en: 'Mobile Recharge',
    category: 'Online Services',
    short_description: 'সমস্ত প্রিপেইড/পোস্টপেইড মোবাইল ও DTH রিচার্জ পরিষেবা।',
    mandatory_documents: [
      doc('মোবাইল নম্বর', 'Mobile Number', 'যে নম্বরে রিচার্জ করা হবে'),
      doc('অপারেটর ও রিচার্জ প্ল্যান / টাকার পরিমাণ', 'Operator Name & Recharge Plan/Amount', 'যেমন Jio / Airtel / Vi / BSNL'),
    ],
    additional_documents: [],
    special_instructions: 'সঠিক নম্বর ও প্ল্যান কনফার্ম করার পরই রিচার্জ করা হয়।',
    info_source: 'Shop Recharge Service Standard',
    needs_review: false,
  },
  {
    service_number: 54,
    slug: 'online-form-fill-up',
    name_bn: 'অনলাইন ফর্ম ফিলাপ',
    name_en: 'Online Form Fill-up',
    category: 'Online Services',
    short_description: 'কলেজ, ইউনিভার্সিটি, সরকারি চাকরি, পরীক্ষা ও যেকোনো অনলাইন পোর্টাল ফর্ম ফিলাপ।',
    mandatory_documents: [
      doc('আধার কার্ড / পরিচয়পত্র', 'Aadhaar Card / ID Proof', 'সঠিক নাম ও জন্মতারিখের জন্য'),
      doc('পাসপোর্ট সাইজ ছবি ও স্বাক্ষর', 'Passport Photo & Signature', 'পোর্টালে আপলোডের জন্য'),
      doc('সচল মোবাইল নম্বর ও ইমেইল', 'Active Mobile Number & Email', 'লগইন ও অ্যাডমিট আপডেটের জন্য'),
    ],
    additional_documents: [
      doc('শিক্ষাগত যোগ্যতার মার্কশিট ও সার্টিফিকেট', 'Educational Marksheets & Certificates', 'কলেজ বা চাকরির ফর্ম অনুযায়ী'),
      doc('কাস্ট / ইনকাম / ডোমিসাইল সার্টিফিকেট', 'Caste / Income / Domicile Certificate', 'যদি সংরক্ষণ বা ছাড়ের জন্য প্রযোজ্য হয়', true),
    ],
    special_instructions: 'প্রতিটি পরীক্ষার বা পোর্টালের বিজ্ঞপ্তি অনুযায়ী নথির মাপ ও তালিকা ভিন্ন হতে পারে।',
    info_source: 'Standard Online Portal Requirements',
    needs_review: true,
  },
  {
    service_number: 19,
    slug: 'yuva-sathi-application',
    name_bn: 'যুবসাথী / যুবশ্রী প্রকল্প',
    name_en: 'Yuva Sathi Application',
    category: 'Welfare & Schemes',
    short_description: 'যুব প্রকল্প সংক্রান্ত আবেদন, তথ্য যাচাই ও স্ট্যাটাস সংক্রান্ত সহায়তা।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'পরিচয় ও ঠিকানা যাচাই'),
      doc('পাসপোর্ট সাইজ ছবি', 'Passport Size Photo', 'আবেদন ফর্মের জন্য'),
      doc('ব্যাংক পাসবুক (আধার লিঙ্কড)', 'Bank Passbook (DBT / Aadhaar Linked)', 'আর্থিক সহায়তার জন্য'),
      doc('মোবাইল নম্বর', 'Mobile Number', 'OTP ও স্ট্যাটাস আপডেট'),
    ],
    additional_documents: [
      doc('শিক্ষাগত যোগ্যতার প্রমাণপত্র (মাধ্যমিক / উচ্চমাধ্যমিক / স্নাতক)', 'Educational Qualification Proof', 'প্রকল্পের শর্ত অনুযায়ী', true),
      doc('ভোটার / রেশন কার্ড ও Employment Bank ID', 'Voter Card / Employment Exchange Registration', 'যদি পোর্টালে প্রযোজ্য হয়', true),
    ],
    special_instructions: 'প্রকল্পের সর্বশেষ সরকারি বিজ্ঞপ্তি ও যোগ্যতার নিয়ম দোকানে এসে বা যোগাযোগ করে নিশ্চিত করে নেবেন।',
    info_source: 'Pending Official Notification Review',
    needs_review: true,
  },
  {
    service_number: 27,
    slug: 'lakshmir-bhandar',
    name_bn: 'লক্ষ্মীর ভাণ্ডার আবেদন ও স্ট্যাটাস সহায়তা',
    name_en: 'Lakshmir Bhandar Application',
    category: 'Welfare & Schemes',
    short_description: 'লক্ষ্মীর ভাণ্ডার প্রকল্পের নথি প্রস্তুতি, স্ট্যাটাস চেক ও ব্যাংক/e-KYC সহায়তা।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'আবেদনকারীর আধার নম্বর'),
      doc('স্বাস্থ্য সাথী কার্ড', 'Swasthya Sathi Card', 'স্বাস্থ্য সাথী নম্বর'),
      doc('একক নামের ব্যাংক পাসবুক (আধার ও DBT লিঙ্কড)', 'Single-Holder Bank Passbook (Aadhaar Seeded)', 'সরাসরি অ্যাকাউন্টে টাকা আসার জন্য'),
      doc('পাসপোর্ট সাইজ ছবি ও মোবাইল নম্বর', 'Passport Photo & Mobile Number', 'আবেদন ও ট্র্যাকিংয়ের জন্য'),
    ],
    additional_documents: [
      doc('কাস্ট সার্টিফিকেট (SC/ST হলে)', 'Caste Certificate (if SC/ST)', 'SC/ST সুবিধার জন্য'),
      doc('অ্যাপ্লিকেশন আইডি (স্ট্যাটাস চেকের জন্য)', 'Application ID / Mobile / Aadhaar', 'পুরোনো আবেদনের স্ট্যাটাস দেখার জন্য'),
    ],
    special_instructions: 'নতুন আবেদন সাধারণত দুয়ারে সরকার বা BDO/পৌরসভার নির্ধারিত প্রক্রিয়ায় জমা হয়; আমরা স্ট্যাটাস চেক ও নথি প্রস্তুতিতে সাহায্য করি।',
    official_url: 'https://socialsecurity.wb.gov.in/',
    info_source: 'WB Social Security / Lakshmir Bhandar Portal',
    needs_review: true,
  },
  {
    service_number: 23,
    slug: 'pm-kisan-application',
    name_bn: 'পিএম-কিষাণ (PM-KISAN)',
    name_en: 'PM-Kisan Application',
    category: 'Welfare & Schemes',
    short_description: 'PM-KISAN নতুন রেজিস্ট্রেশন, e-KYC, ল্যান্ড সিডিং ও কিস্তির স্ট্যাটাস চেক।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'e-KYC ও রেজিস্ট্রেশনের জন্য'),
      doc('জমির খতিয়ান / পর্চা (ROR)', 'Land Record / Khatian / Parcha', 'নিজ নামে কৃষিজমির প্রমাণ'),
      doc('ব্যাংক পাসবুক (DBT সক্রিয়)', 'Bank Passbook (NPCI / DBT Active)', 'কিস্তির টাকা পাওয়ার জন্য'),
      doc('মোবাইল নম্বর (আধার লিঙ্কড)', 'Aadhaar-linked Mobile Number', 'OTP e-KYC-এর জন্য'),
    ],
    additional_documents: [
      doc('রেশন কার্ড ও ভোটার কার্ড', 'Ration Card & Voter Card', 'যাচাইকরণের প্রয়োজন অনুযায়ী'),
      doc('রেজিস্ট্রেশন নম্বর (স্ট্যাটাস চেক বা e-KYC-এর জন্য)', 'PM-KISAN Registration No', 'পুরোনো কিস্তি বা স্ট্যাটাস দেখতে'),
    ],
    special_instructions: 'কিস্তি পেতে e-KYC এবং ব্যাংক অ্যাকাউন্টে DBT/Aadhaar Seeding চালু থাকা বাধ্যতামূলক।',
    official_url: 'https://pmkisan.gov.in/',
    info_source: 'PM-KISAN Official Portal',
    needs_review: false,
  },
  {
    service_number: 22,
    slug: 'krishak-bandhu',
    name_bn: 'কৃষক বন্ধু প্রকল্প',
    name_en: 'Krishak Bandhu',
    category: 'Welfare & Schemes',
    short_description: 'কৃষক বন্ধু নতুন আবেদন, স্ট্যাটাস চেক ও জমির তথ্য সংক্রান্ত সহায়তা।',
    mandatory_documents: [
      doc('ভোটার কার্ড (আবশ্যিক)', 'Voter Card (EPIC)', 'কৃষক বন্ধু পোর্টালে স্ট্যাটাস ও আবেদনের মূল পরিচয়'),
      doc('আধার কার্ড', 'Aadhaar Card', 'পরিচয় যাচাইয়ের জন্য'),
      doc('জমির সাম্প্রতিক পর্চা / খতিয়ান', 'Latest Land Record / Parcha', 'নিজ নামে চাষযোগ্য জমির প্রমাণ'),
      doc('ব্যাংক পাসবুক ও মোবাইল নম্বর', 'Bank Passbook & Mobile Number', 'সহায়তা ও OTP-এর জন্য'),
    ],
    additional_documents: [
      doc('পাসপোর্ট সাইজ ছবি', 'Passport Size Photo', 'অফলাইন/দুয়ারে সরকার ফর্মের জন্য'),
      doc('পারিবারিক বন্টননামা বা ওয়ারিশ নথি (যদি প্রযোজ্য)', 'Legal Heir / Partition Document', 'বিশেষ ক্ষেত্রে প্রযোজ্য হলে', true),
    ],
    special_instructions: 'নতুন আবেদন সাধারণত দুয়ারে সরকার ক্যাম্প বা কৃষি দপ্তরের মাধ্যমে গৃহীত হয়; অনলাইনে স্ট্যাটাস চেক করা যায়।',
    official_url: 'https://krishakbandhu.wb.gov.in/',
    info_source: 'WB Krishak Bandhu Portal',
    needs_review: true,
  },
  {
    service_number: 24,
    slug: 'farmer-id',
    name_bn: 'ফার্মার আইডি (Farmer ID / AgriStack)',
    name_en: 'Farmer ID',
    category: 'Welfare & Schemes',
    short_description: 'কৃষকদের ডিজিটাল Farmer Registry / Farmer ID রেজিস্ট্রেশন।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'e-KYC যাচাইয়ের জন্য'),
      doc('জমির খতিয়ান / পর্চা (ROR)', 'Land Record / Khatian / Parcha', 'জমির দাগ ও খতিয়ান যুক্ত করতে'),
      doc('আধার লিঙ্কড মোবাইল নম্বর', 'Aadhaar-linked Mobile Number', 'OTP ভেরিফিকেশনের জন্য'),
    ],
    additional_documents: [
      doc('কৃষক বন্ধু / PM-KISAN আইডি (যদি থাকে)', 'Krishak Bandhu / PM-KISAN ID', 'তথ্য মেলানোর জন্য সহায়ক', true),
    ],
    special_instructions: 'জমির দাগ ও খতিয়ানের সাথে আধারের নাম সঠিক থাকতে হবে।',
    info_source: 'AgriStack Farmer Registry Guidelines',
    needs_review: true,
  },
  {
    service_number: 41,
    slug: 'scholarship-applications',
    name_bn: 'স্কলারশিপ আবেদন (কন্যাশ্রী / ঐক্যশ্রী / স্বামী বিবেকানন্দ / প্রি ও পোস্ট-ম্যাট্রিক)',
    name_en: 'Scholarship Applications',
    category: 'Education & Scholarships',
    short_description: 'ছাত্রছাত্রীদের জন্য সরকারি স্কলারশিপ আবেদন, রিনিউয়াল ও স্ট্যাটাস চেক।',
    mandatory_documents: [
      doc('পূর্ববর্তী পরীক্ষার মার্কশিট', 'Last Examination Marksheet', 'যোগ্যতার নম্বর যাচাইয়ের জন্য'),
      doc('বর্তমান ক্লাসে ভর্তির রসিদ', 'Current Admission Receipt', 'বর্তমান পড়াশোনার প্রমাণ'),
      doc('আধার কার্ড ও ব্যাংক পাসবুক', 'Aadhaar Card & Bank Passbook', 'ছাত্র/ছাত্রীর নিজ ব্যাংক অ্যাকাউন্ট'),
      doc('পাসপোর্ট সাইজ ছবি ও মোবাইল নম্বর', 'Passport Photo & Mobile Number', 'পোর্টাল লগইন ও OTP'),
    ],
    additional_documents: [
      doc('ইনকাম সার্টিফিকেট', 'Income Certificate', 'SVMCM / পোষ্ট-ম্যাট্রিক স্কলারশিপের জন্য সাধারণত প্রয়োজন'),
      doc('কাস্ট সার্টিফিকেট (SC/ST/OBC হলে)', 'Caste Certificate', 'ওয়েসিস / সংরক্ষিত স্কলারশিপের জন্য'),
      doc('বাংলা শিক্ষা আইডি / ইনস্টিটিউশন ভেরিফিকেশন ফর্ম', 'Banglar Shiksha ID / Headmaster Verification', 'স্কুল/কলেজ পোর্টাল অনুযায়ী', true),
    ],
    special_instructions: 'কোন স্কলারশিপ (কন্যাশ্রী, শিক্ষাশ্রী, SVMCM, ঐক্যশ্রী বা ওয়েসিস) করছেন তার উপর ডকুমেন্ট নির্ভর করে।',
    official_url: 'https://svmcm.wbhed.gov.in/',
    info_source: 'WB Scholarship Portals',
    needs_review: true,
  },
  {
    service_number: 59,
    slug: 'other-government-schemes',
    name_bn: 'অন্যান্য সরকারি প্রকল্প ও অনলাইন ডকুমেন্ট পরিষেবা',
    name_en: 'Other Government Schemes',
    category: 'Online Services',
    short_description: 'অন্যান্য রাজ্য ও কেন্দ্রীয় সরকারি প্রকল্প, স্ট্যাটাস চেক ও ডিজিটাল পরিষেবা।',
    mandatory_documents: [
      doc('আধার কার্ড', 'Aadhaar Card', 'প্রাথমিক পরিচয়পত্র'),
      doc('সচল মোবাইল নম্বর', 'Active Mobile Number', 'যোগাযোগ ও OTP-এর জন্য'),
    ],
    additional_documents: [
      doc('ভোটার / রেশন কার্ড / ব্যাংক পাসবুক / ছবি', 'Voter / Ration Card / Bank Passbook / Photo', 'প্রকল্পের ধরন অনুযায়ী প্রয়োজন হতে পারে', true),
    ],
    special_instructions:
      'নির্দিষ্ট প্রকল্প বা কাজের নাম জানালে আমাদের দোকানের প্রতিনিধি সঠিক ডকুমেন্ট তালিকা জানিয়ে দেবেন।',
    info_source: 'Shop General Guidelines (Needs service-specific review)',
    needs_review: true,
  },
];

export interface ParsedListEntry {
  service_number: number;
  title: string;
  category: string;
}

/**
 * Parses any numbered lines (e.g. `01. ভোটার কার্ড – নতুন আবেদন`) and
 * section headers (`A. পরিচয়পত্র ও সরকারি নথি`) from the account's existing
 * COMPLETE SERVICE LIST KB document so existing services are preserved cleanly.
 */
export function parseServiceListDocument(content: string): ParsedListEntry[] {
  const entries: ParsedListEntry[] = [];
  let currentCategory = 'General Services';

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const sectionMatch = line.match(/^[A-Z]\.\s+(.+)$/);
    if (sectionMatch) {
      currentCategory = sectionMatch[1].trim();
      continue;
    }

    const itemMatch = line.match(/^0*(\d{1,3})[.)]\s+(.+)$/);
    if (itemMatch) {
      entries.push({
        service_number: Number(itemMatch[1]),
        title: itemMatch[2].trim(),
        category: currentCategory,
      });
    }
  }
  return entries;
}

export function slugifyServiceName(name: string, fallbackNum?: number | null): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii) return ascii;
  return fallbackNum ? `service-${fallbackNum}` : `service-${Date.now()}`;
}

export function mapRawListCategory(raw: string): string {
  const l = raw.toLowerCase();
  if (/পরিচয়পত্র|identity|নথি/.test(l)) return 'Identity & Government Docs';
  if (/প্রকল্প|welfare|জনকল্যাণ/.test(l)) return 'Welfare & Schemes';
  if (/শিক্ষা|education|ছাত্র/.test(l)) return 'Education & Scholarships';
  if (/ব্যবসা|business|লাইসেন্স/.test(l)) return 'Business & Licenses';
  return 'Online Services';
}

export function buildMergedSeedServices(completeServiceListContent?: string | null): SeedServiceInput[] {
  const byNumber = new Map<number, SeedServiceInput>();
  const unnumbered: SeedServiceInput[] = [];
  for (const seed of DEFAULT_SERVICE_DOCUMENTS) {
    if (seed.service_number !== null) {
      byNumber.set(seed.service_number, seed);
    } else {
      unnumbered.push(seed);
    }
  }

  if (completeServiceListContent) {
    const parsed = parseServiceListDocument(completeServiceListContent);
    for (const item of parsed) {
      if (byNumber.has(item.service_number)) continue;
      byNumber.set(item.service_number, {
        service_number: item.service_number,
        slug: slugifyServiceName(item.title, item.service_number),
        name_bn: item.title,
        name_en: item.title,
        category: mapRawListCategory(item.category),
        short_description: `${item.title} সংক্রান্ত অনলাইন আবেদন ও তথ্য সহায়তা।`,
        mandatory_documents: [
          doc('আধার কার্ড', 'Aadhaar Card', 'প্রাথমিক পরিচয় যাচাই'),
          doc('মোবাইল নম্বর', 'Mobile Number', 'OTP ও আপডেটের জন্য'),
        ],
        additional_documents: [
          doc('ভোটার / রেশন কার্ড / ব্যাংক পাসবুক / প্রাসঙ্গিক নথি', 'Supporting Documents (as applicable)', 'পরিষেবা ও সরকারি পোর্টাল অনুযায়ী প্রয়োজন হতে পারে', true),
        ],
        special_instructions:
          'সঠিক ডকুমেন্ট তালিকা সরকারি পোর্টালের নিয়ম ও আবেদনের ধরন অনুযায়ী সামান্য পরিবর্তিত হতে পারে — দোকানে যোগাযোগ করে নিশ্চিত হয়ে নিন।',
        info_source: 'Auto-synced from existing COMPLETE SERVICE LIST (Needs detailed review)',
        needs_review: true,
      });
    }
  }

  return [
    ...Array.from(byNumber.values()).sort(
      (a, b) => (a.service_number ?? 999) - (b.service_number ?? 999),
    ),
    ...unnumbered,
  ];
}

export interface DefaultReplyTemplateInput {
  template_key: string;
  name: string;
  description: string;
  category: string;
  language: 'bn' | 'en' | 'bilingual';
  body_bn: string;
  body_en: string;
  formatting_config: AiReplyFormattingConfig;
  is_default: boolean;
  sort_order: number;
}

export const DEFAULT_DOCUMENT_FORMATTING: AiReplyFormattingConfig = {
  headingEmoji: '📌',
  headingTextBn: 'জরুরি ডকুমেন্ট',
  headingTextEn: 'Mandatory Documents',
  mandatoryHeadingBn: 'এই কাজের জন্য নিচের ডকুমেন্টগুলো অবশ্যই প্রয়োজন:',
  mandatoryHeadingEn: 'The following documents are strictly required:',
  mandatorySymbol: '✅',
  additionalHeadingBn: '📄 অতিরিক্ত ডকুমেন্ট (প্রয়োজন হলে)',
  additionalHeadingEn: '📄 Additional Documents (If Required)',
  additionalSymbol: '-',
  numberingFormat: '01.',
  lineSpacing: 'normal',
  footerShopName: 'সন্ধ্যা এন্টারপ্রাইজ',
  footerPhone: '8145586606',
  specialNotePrefix: 'ℹ️ বিশেষ তথ্য:',
};

export const DEFAULT_WHATSAPP_REPLY_TEMPLATES: DefaultReplyTemplateInput[] = [
  {
    template_key: 'welcome',
    name: '1. Welcome Message',
    description: 'Sent once when a new conversation or greeting begins.',
    category: 'greeting',
    language: 'bilingual',
    body_bn:
      'নমস্কার! 🙏\n{{shop_name}}-এ আপনাকে আন্তরিক স্বাগতম। আমি প্রিয়া, আপনার ভার্চুয়াল অ্যাসিস্ট্যান্ট।\n\nআপনার কোন পরিষেবা বা ডকুমেন্টের তথ্য প্রয়োজন বলুন (সার্ভিসের নাম বা নম্বর লিখলেই হবে)।\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    body_en:
      'Hello! 🙏\nWelcome to {{shop_name}}. I am Priya, your virtual assistant.\n\nPlease tell me which service or document checklist you need (type the service name or number).\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 1,
  },
  {
    template_key: 'service_list',
    name: '2. Complete Service List',
    description: 'Consistent numbered service menu rendered from Service Documents catalog.',
    category: 'menu',
    language: 'bilingual',
    body_bn:
      '📋 *{{shop_name}} — পরিষেবা তালিকা*\n\n{{service_menu_items}}\n\nযে পরিষেবার তথ্য ও ডকুমেন্ট জানতে চান, শুধু তার নম্বর বা নাম লিখে পাঠান।\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    body_en:
      '📋 *{{shop_name}} — Service List*\n\n{{service_menu_items}}\n\nReply with the service number or name to see required documents and details.\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    formatting_config: { ...DEFAULT_DOCUMENT_FORMATTING, numberingFormat: '01.' },
    is_default: true,
    sort_order: 2,
  },
  {
    template_key: 'service_selection',
    name: '3. Service Selection Response',
    description: 'Shown immediately when a customer picks a service by number or name.',
    category: 'service',
    language: 'bilingual',
    body_bn:
      '🔹 *{{service_name}}*\n{{short_description}}\n\n{{mandatory_block}}\n\n{{additional_block}}\n\n{{special_note}}\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    body_en:
      '🔹 *{{service_name}}*\n{{short_description}}\n\n{{mandatory_block}}\n\n{{additional_block}}\n\n{{special_note}}\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 3,
  },
  {
    template_key: 'mandatory_docs',
    name: '4. Mandatory Documents Message',
    description: 'Focused mandatory checklist template (green checkmarks).',
    category: 'documents',
    language: 'bilingual',
    body_bn:
      '{{heading_emoji}} {{heading_text}}\n\nএই কাজের জন্য নিচের ডকুমেন্টগুলো অবশ্যই প্রয়োজন:\n\n{{mandatory_items}}\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    body_en:
      '{{heading_emoji}} {{heading_text}}\n\nThe following documents are mandatory for {{service_name}}:\n\n{{mandatory_items}}\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 4,
  },
  {
    template_key: 'additional_docs',
    name: '5. Additional Documents Message',
    description: 'Separate conditional/optional documents section.',
    category: 'documents',
    language: 'bilingual',
    body_bn:
      '{{additional_heading}}\n\n{{additional_items}}\n\nℹ️ এগুলো সবার ক্ষেত্রে বাধ্যতামূলক নয়; আবেদনের ধরন অনুযায়ী প্রয়োজন হতে পারে।',
    body_en:
      '{{additional_heading}}\n\n{{additional_items}}\n\nℹ️ Additional documents are conditional and depend on your specific application case.',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 5,
  },
  {
    template_key: 'application_instructions',
    name: '6. Application Instructions',
    description: 'Step-by-step application guidance when configured in the KB.',
    category: 'process',
    language: 'bilingual',
    body_bn:
      '📝 *{{service_name}} — আবেদনের নিয়ম*\n\n{{application_process}}\n\n{{special_note}}\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    body_en:
      '📝 *{{service_name}} — Application Process*\n\n{{application_process}}\n\n{{special_note}}\n\n📍 {{shop_name}}\n📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 6,
  },
  {
    template_key: 'status_check_menu',
    name: '7. Service Status Check Menu',
    description: 'Triggered when customer asks to check application/scheme status (never confused with new application).',
    category: 'status',
    language: 'bilingual',
    body_bn:
      '🔍 *আবেদনের স্ট্যাটাস চেক মেনু*\n\nআপনি কোন পরিষেবার স্ট্যাটাস জানতে চান?\n1. ভোটার / প্যান / আধার স্ট্যাটাস\n2. রেশন কার্ড স্ট্যাটাস\n3. কাস্ট / ইনকাম / রেসিডেন্সিয়াল সার্টিফিকেট\n4. লক্ষ্মীর ভাণ্ডার / বিধবা বা বার্ধক্য ভাতা\n5. PM-KISAN / কৃষক বন্ধু / স্কলারশিপ\n\nপরিষেবার নাম ও আপনার Application ID / রেফারেন্স নম্বর জানাবেন।',
    body_en:
      '🔍 *Application Status Check Menu*\n\nWhich application status would you like to check?\n1. Voter / PAN / Aadhaar Status\n2. Ration Card Status\n3. Caste / Income / Residential Certificate\n4. Lakshmir Bhandar / Pension\n5. PM-KISAN / Krishak Bandhu / Scholarship\n\nPlease share the service name and your Application ID / Reference number.',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 7,
  },
  {
    template_key: 'status_info',
    name: '8. Application Status Information',
    description: 'Honest response guide for status-check requests.',
    category: 'status',
    language: 'bilingual',
    body_bn:
      '📊 *আবেদনের স্ট্যাটাস তথ্য*\n\nআপনার {{service_name}} আবেদনের স্ট্যাটাস যাচাই করতে দয়া করে আপনার Application Reference নম্বর / মোবাইল নম্বর দিন অথবা সরাসরি দোকানে যোগাযোগ করুন।\n\n📞 {{shop_phone}}',
    body_en:
      '📊 *Application Status Information*\n\nTo check your {{service_name}} status, please share your Application Reference number or contact our shop directly.\n\n📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 8,
  },
  {
    template_key: 'appointment_booking',
    name: '9. Appointment Booking Message',
    description: 'Customer appointment/visit slot coordination.',
    category: 'appointment',
    language: 'bilingual',
    body_bn:
      '📅 *দোকানে আসার সময় বুকিং*\n\nদোকান খোলা থাকে: {{shop_timings}}\nআপনার সুবিধামতো সময় ও কাজের নাম লিখুন—আমাদের টিম নিশ্চিত করে দেবে।\n\n📍 {{shop_address}}\n📞 {{shop_phone}}',
    body_en:
      '📅 *Shop Visit / Appointment*\n\nOpening Hours: {{shop_timings}}\nPlease let us know your preferred time and service name so our team can confirm.\n\n📍 {{shop_address}}\n📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 9,
  },
  {
    template_key: 'shop_visit',
    name: '10. Shop Visit Invitation',
    description: 'Location, timings, and phone number for shop visit.',
    category: 'shop',
    language: 'bilingual',
    body_bn:
      '📍 *দোকানে আসার ঠিকানা ও সময়*\n\nপ্রতিষ্ঠান: {{shop_name}}\nঠিকানা: {{shop_address}}\nসময়: {{shop_timings}}\nফোন / WhatsApp: {{shop_phone}}\n\nআসার সময় মূল ডকুমেন্টগুলো সাথে নিয়ে আসবেন।',
    body_en:
      '📍 *Visit {{shop_name}}*\n\nAddress: {{shop_address}}\nHours: {{shop_timings}}\nPhone / WhatsApp: {{shop_phone}}\n\nPlease bring your original documents when visiting.',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 10,
  },
  {
    template_key: 'price_info',
    name: '11. Price Information',
    description: 'Only displays configured & verified fee, otherwise directs to shop honestly.',
    category: 'pricing',
    language: 'bilingual',
    body_bn:
      '💰 *{{service_name}} — চার্জ সংক্রান্ত তথ্য*\n\n{{price_statement}}\n\n📞 {{shop_phone}}',
    body_en:
      '💰 *{{service_name}} — Fee Information*\n\n{{price_statement}}\n\n📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 11,
  },
  {
    template_key: 'customer_follow_up',
    name: '12. Customer Follow-up',
    description: 'Polite follow-up asking if customer needs further assistance.',
    category: 'followup',
    language: 'bilingual',
    body_bn:
      'আপনার ডকুমেন্টগুলো প্রস্তুত থাকলে জানাবেন বা দোকানে নিয়ে আসতে পারেন। {{service_name}} নিয়ে আর কোনো প্রশ্ন আছে কি?\n\n📍 {{shop_name}} | 📞 {{shop_phone}}',
    body_en:
      'Please let us know once your documents are ready or if you have any questions regarding {{service_name}}.\n\n📍 {{shop_name}} | 📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 12,
  },
  {
    template_key: 'closing_thank_you',
    name: '13. Closing / Thank You Message',
    description: 'Short, warm closing response without repeating welcome or full service menu.',
    category: 'closing',
    language: 'bilingual',
    body_bn:
      'আপনাকেও ধন্যবাদ! 🙏 পরবর্তীতে কোনো সাহায্যের প্রয়োজন হলে নির্দ্বিধায় মেসেজ করবেন।\n\n📍 {{shop_name}}',
    body_en:
      "You're welcome! 🙏 Feel free to message us anytime if you need help.\n\n📍 {{shop_name}}",
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 13,
  },
  {
    template_key: 'human_support',
    name: '14. Human Support Message',
    description: 'Shown when customer confirms they want a live human representative.',
    category: 'handoff',
    language: 'bilingual',
    body_bn:
      'নিশ্চয়ই! আমাদের দোকানের প্রতিনিধি ({{owner_name}}) খুব শীঘ্রই আপনার সাথে সরাসরি কথা বলবেন। জরুরি হলে কল করতে পারেন: 📞 {{shop_phone}}',
    body_en:
      'Certainly! Our shop representative ({{owner_name}}) will connect with you shortly. For urgent queries you may call: 📞 {{shop_phone}}',
    formatting_config: DEFAULT_DOCUMENT_FORMATTING,
    is_default: true,
    sort_order: 14,
  },
];

/**
 * Renders the customer-facing WhatsApp document checklist using the exact
 * editable formatting config and database-verified service requirements.
 */
type ChecklistDocShape = Pick<ServiceDocumentItem, 'name_bn' | 'name_en'> &
  Partial<Pick<ServiceDocumentItem, 'note' | 'needs_review'>>;

export function renderServiceDocumentChecklist(
  service: Pick<AiServiceRecord, 'name_bn' | 'name_en'> & {
    mandatory_documents: ChecklistDocShape[];
    additional_documents: ChecklistDocShape[];
  } & Partial<
      Pick<
        AiServiceRecord,
        | 'service_number'
        | 'short_description'
        | 'special_instructions'
        | 'service_price'
        | 'estimated_time'
        | 'official_url'
      >
    >,
  language: 'bn' | 'en' = 'bn',
  fmt: AiReplyFormattingConfig = DEFAULT_DOCUMENT_FORMATTING,
): string {
  const cfg = { ...DEFAULT_DOCUMENT_FORMATTING, ...fmt };
  const sep = cfg.lineSpacing === 'relaxed' ? '\n\n' : '\n';
  const itemSep = cfg.lineSpacing === 'compact' ? '\n' : '\n';
  const mandatorySym = cfg.mandatorySymbol || '✅';
  const additionalSym = cfg.additionalSymbol || '-';

  const serviceName =
    language === 'en'
      ? service.name_en || service.name_bn
      : service.name_bn || service.name_en;

  const mandatoryDocs: ChecklistDocShape[] = service.mandatory_documents ?? [];
  const additionalDocs: ChecklistDocShape[] = service.additional_documents ?? [];

  const mandatoryHeading = `${cfg.headingEmoji || '📌'} ${
    language === 'en'
      ? cfg.headingTextEn || 'Mandatory Documents'
      : cfg.headingTextBn || 'জরুরি ডকুমেন্ট'
  }`;

  const mandatorySub =
    language === 'en'
      ? cfg.mandatoryHeadingEn || 'The following documents are strictly required:'
      : cfg.mandatoryHeadingBn || 'এই কাজের জন্য নিচের ডকুমেন্টগুলো অবশ্যই প্রয়োজন:';

  const mandatoryLines =
    mandatoryDocs.length > 0
      ? mandatoryDocs
          .map((d) => {
            const label =
              language === 'en' ? d.name_en || d.name_bn : d.name_bn || d.name_en;
            return `${mandatorySym} ${label}${d.needs_review ? ' (যাচাইসাপেক্ষ)' : ''}`;
          })
          .join(itemSep)
      : language === 'en'
        ? '- No mandatory checklist verified yet — please contact the shop.'
        : '- এখনো নিশ্চিত ডকুমেন্ট তালিকা আপডেট করা হয়নি — দয়া করে দোকানে যোগাযোগ করুন।';

  const parts: string[] = [
    `🔹 *${serviceName}*`,
  ];

  if (service.short_description?.trim()) {
    parts.push(service.short_description.trim());
  }

  parts.push(`${mandatoryHeading}\n\n${mandatorySub}\n\n${mandatoryLines}`);

  if (additionalDocs.length > 0) {
    const addHeading =
      language === 'en'
        ? cfg.additionalHeadingEn || '📄 Additional Documents (If Required)'
        : cfg.additionalHeadingBn || '📄 অতিরিক্ত ডকুমেন্ট (প্রয়োজন হলে)';
    const addLines = additionalDocs
      .map((d) => {
        const label =
          language === 'en' ? d.name_en || d.name_bn : d.name_bn || d.name_en;
        return `${additionalSym} ${label}${d.note ? ` (${d.note})` : ''}`;
      })
      .join(itemSep);
    parts.push(`${addHeading}\n\n${addLines}`);
  }

  if (service.special_instructions?.trim()) {
    parts.push(`${cfg.specialNotePrefix || 'ℹ️ বিশেষ তথ্য:'}\n${service.special_instructions.trim()}`);
  } else {
    parts.push(
      `${cfg.specialNotePrefix || 'ℹ️ বিশেষ তথ্য:'}\n${
        language === 'en'
          ? 'Additional documents may be requested depending on the application type and portal rules.'
          : 'আবেদনের ধরন ও সরকারি পোর্টালের নিয়ম অনুযায়ী অতিরিক্ত ডকুমেন্ট প্রয়োজন হতে পারে।'
      }`,
    );
  }

  if (service.service_price?.trim()) {
    parts.push(
      language === 'en'
        ? `💰 Service Fee: ${service.service_price.trim()}`
        : `💰 সার্ভিস চার্জ: ${service.service_price.trim()}`,
    );
  }

  if (service.estimated_time?.trim()) {
    parts.push(
      language === 'en'
        ? `⏳ Estimated Processing Time: ${service.estimated_time.trim()}`
        : `⏳ সম্ভাব্য সময়: ${service.estimated_time.trim()}`,
    );
  }

  const footer = [
    cfg.footerShopName ? `📍 ${cfg.footerShopName}` : '',
    cfg.footerPhone ? `📞 ${cfg.footerPhone}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (footer) parts.push(footer);

  return parts.join(cfg.lineSpacing === 'compact' ? '\n\n' : `${sep}\n`);
}
