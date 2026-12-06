import {
  buildBilingualEntries,
  type BilingualTopicInput,
} from './template-library-types';

const GOV_AND_OPS_TOPICS: BilingualTopicInput[] = [
  // ==========================================================
  // D. Government & Online Services (23 topics)
  // ==========================================================
  {
    name: 'new_pan_card_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Guide applicants starting a new PAN Card application with required documents.',
      header_content: 'New PAN Card Application',
      body_text:
        'Hello {{1}}, we have initiated assistance for your New PAN Card application (Ref: {{2}}). Kindly keep {{3}} ready for verification.',
      footer_text: 'Subject to official department rules',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Share Documents' },
        { type: 'QUICK_REPLY', text: 'Ask Requirement' },
      ],
      sample_values: { body: ['Suman', 'PAN-101', 'Aadhaar Card & 2 photos'] },
    },
    bn: {
      description: 'নতুন প্যান কার্ড আবেদনের জন্য প্রয়োজনীয় নথি ও রেফারেন্স বার্তা।',
      header_content: 'নতুন প্যান কার্ড আবেদন',
      body_text:
        'নমস্কার {{1}}, আপনার নতুন প্যান কার্ড আবেদনের প্রক্রিয়া শুরু করা হয়েছে (রেফারেন্স: {{2}})। অনুগ্রহ করে যাচাইয়ের জন্য {{3}} প্রস্তুত রাখুন।',
      footer_text: 'সরকারি নিয়মাবলী ও যাচাই সাপেক্ষে',
      buttons: [
        { type: 'QUICK_REPLY', text: 'নথি পাঠান' },
        { type: 'QUICK_REPLY', text: 'নিয়ম জানুন' },
      ],
      sample_values: { body: ['সুমন', 'PAN-101', 'আধার কার্ড ও ২ কপি ছবি'] },
    },
  },
  {
    name: 'pan_card_correction',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Update applicant on PAN Card name, DOB, or father-name correction filing.',
      header_content: 'PAN Correction Assistance',
      body_text:
        'Hello {{1}}, your PAN Card correction request (Ref: {{2}}) requires supporting proof for {{3}}. Reply here to proceed.',
      footer_text: 'Official portal verification applies',
      buttons: [{ type: 'QUICK_REPLY', text: 'Upload Proof' }],
      sample_values: { body: ['Suman', 'PANC-204', 'name & date of birth'] },
    },
    bn: {
      description: 'প্যান কার্ড সংশোধনের (নাম/জন্মতারিখ) জন্য প্রয়োজনীয় তথ্যের বার্তা।',
      header_content: 'প্যান কার্ড সংশোধন সহায়তা',
      body_text:
        'নমস্কার {{1}}, আপনার প্যান কার্ড সংশোধনের আবেদনের (রেফারেন্স: {{2}}) জন্য {{3}}-এর সঠিক প্রমাণপত্র প্রয়োজন। জমা দিতে উত্তর দিন।',
      footer_text: 'সরকারি পোর্টাল যাচাই সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'প্রমাণপত্র পাঠান' }],
      sample_values: { body: ['সুমন', 'PANC-204', 'নাম ও জন্মতারিখ'] },
    },
  },
  {
    name: 'aadhaar_card_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Share enrollment checklist and center details for Aadhaar application.',
      header_content: 'Aadhaar Enrollment Checklist',
      body_text:
        'Hello {{1}}, for Aadhaar enrollment guidance (Ref: {{2}}), please carry original {{3}} to your authorized enrollment appointment.',
      footer_text: 'Original documents required at center',
      buttons: [{ type: 'QUICK_REPLY', text: 'See Checklist' }],
      sample_values: { body: ['Suman', 'AAD-301', 'POI & POA originals'] },
    },
    bn: {
      description: 'নতুন আধার কার্ড নথিভুক্তির জন্য মূল নথিপত্রের তালিকা বার্তা।',
      header_content: 'আধার কার্ড আবেদন সহায়তা',
      body_text:
        'নমস্কার {{1}}, আধার নথিভুক্তির সহায়তার জন্য (রেফারেন্স: {{2}}) অনুগ্রহ করে নির্ধারিত কেন্দ্রে যাওয়ার সময় {{3}} সাথে রাখুন।',
      footer_text: 'কেন্দ্রে আসল নথিপত্র দেখানো বাধ্যতামূলক',
      buttons: [{ type: 'QUICK_REPLY', text: 'তালিকা দেখুন' }],
      sample_values: { body: ['সুমন', 'AAD-301', 'পরিচয় ও ঠিকানার আসল প্রমাণপত্র'] },
    },
  },
  {
    name: 'aadhaar_update_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Guide customer on Aadhaar address, mobile, or document update steps.',
      header_content: 'Aadhaar Update Notice',
      body_text:
        'Hi {{1}}, regarding your Aadhaar {{2}} update request, please prepare {{3}} as per UIDAI document guidelines.',
      footer_text: 'Subject to UIDAI verification',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Accepted Docs' }],
      sample_values: { body: ['Suman', 'address/document', 'valid address proof'] },
    },
    bn: {
      description: 'আধার কার্ডে ঠিকানা, মোবাইল বা নথি আপডেটের নির্দেশিকা বার্তা।',
      header_content: 'আধার কার্ড আপডেট নির্দেশিকা',
      body_text:
        'নমস্কার {{1}}, আপনার আধার কার্ডের {{2}} আপডেটের জন্য UIDAI-এর নিয়ম অনুযায়ী {{3}} প্রস্তুত রাখুন। বিস্তারিত জানতে মেসেজ করুন।',
      footer_text: 'UIDAI যাচাই ও নিয়ম সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'গৃহীত নথি জানুন' }],
      sample_values: { body: ['সুমন', 'ঠিকানা ও নথি', 'বৈধ ঠিকানার প্রমাণপত্র'] },
    },
  },
  {
    name: 'voter_card_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Assist new voters with Form-6 / Voter ID registration requirements.',
      header_content: 'New Voter Card Application',
      body_text:
        'Hello {{1}}, to proceed with your New Voter ID form (Ref: {{2}}), please keep {{3}} ready for upload and ECI verification.',
      footer_text: 'Subject to Election Commission review',
      buttons: [{ type: 'QUICK_REPLY', text: 'Start Application' }],
      sample_values: { body: ['Suman', 'VOT-112', 'photo, age proof & address proof'] },
    },
    bn: {
      description: 'নতুন ভোটার কার্ড (ফর্ম-৬) আবেদনের নথি ও সহায়তা বার্তা।',
      header_content: 'নতুন ভোটার কার্ড আবেদন',
      body_text:
        'নমস্কার {{1}}, আপনার নতুন ভোটার কার্ডের আবেদনের জন্য (রেফারেন্স: {{2}}) অনুগ্রহ করে {{3}} প্রস্তুত রাখুন।',
      footer_text: 'নির্বাচন কমিশনের যাচাই সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'আবেদন শুরু করুন' }],
      sample_values: { body: ['সুমন', 'VOT-112', 'ছবি, বয়স ও ঠিকানার প্রমাণপত্র'] },
    },
  },
  {
    name: 'voter_card_correction',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Support Voter ID correction or constituency shifting requests (Form-8).',
      header_content: 'Voter Card Correction',
      body_text:
        'Hello {{1}}, for your Voter ID correction request (Ref: {{2}}), we require your EPIC number and {{3}}.',
      footer_text: 'Verification as per official rules',
      buttons: [{ type: 'QUICK_REPLY', text: 'Submit Details' }],
      sample_values: { body: ['Suman', 'VOTC-409', 'supporting correction proof'] },
    },
    bn: {
      description: 'ভোটার কার্ড সংশোধন বা স্থানান্তর (ফর্ম-৮) আবেদনের বার্তা।',
      header_content: 'ভোটার কার্ড সংশোধন',
      body_text:
        'নমস্কার {{1}}, আপনার ভোটার কার্ড সংশোধনের আবেদনের (রেফারেন্স: {{2}}) জন্য এপিক (EPIC) নম্বর এবং {{3}} প্রয়োজন।',
      footer_text: 'সরকারি নিয়ম অনুযায়ী যাচাই সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'তথ্য পাঠান' }],
      sample_values: { body: ['সুমন', 'VOTC-409', 'সঠিক নথিপত্র'] },
    },
  },
  {
    name: 'ration_card_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Communicate requirements for Ration Card application, split, or eKYC.',
      header_content: 'Ration Card Service Update',
      body_text:
        'Hello {{1}}, for your Ration Card service ({{2}}), please share {{3}} so we can prepare the submission.',
      footer_text: 'Subject to Food & Supplies verification',
      buttons: [{ type: 'QUICK_REPLY', text: 'Send Documents' }],
      sample_values: { body: ['Suman', 'New / Correction', 'Aadhaar & family card copy'] },
    },
    bn: {
      description: 'রেশন কার্ড আবেদন, সংশোধন বা পরিবারের সদস্য সংযুক্তিকরণের বার্তা।',
      header_content: 'রেশন কার্ড পরিষেবা আপডেট',
      body_text:
        'নমস্কার {{1}}, আপনার রেশন কার্ড সংক্রান্ত ({{2}}) কাজের জন্য অনুগ্রহ করে {{3}} পাঠান যাতে আমরা আবেদন প্রস্তুত করতে পারি।',
      footer_text: 'খাদ্য ও সরবরাহ দপ্তরের যাচাই সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'নথি পাঠান' }],
      sample_values: { body: ['সুমন', 'নতুন / সংশোধন', 'আধার ও পরিবারের কার্ডের কপি'] },
    },
  },
  {
    name: 'birth_certificate_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Checklist notice for Birth Certificate online registration or copy.',
      header_content: 'Birth Certificate Service',
      body_text:
        'Dear {{1}}, for Birth Certificate application assistance (Ref: {{2}}), kindly keep {{3}} ready for upload.',
      footer_text: 'Issued by local civic/health authority',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Required Docs' }],
      sample_values: { body: ['Suman', 'BC-215', 'hospital discharge & parents ID'] },
    },
    bn: {
      description: 'জন্ম শংসাপত্র (Birth Certificate) আবেদনের নথি সংক্রান্ত বার্তা।',
      header_content: 'জন্ম শংসাপত্র আবেদন সহায়তা',
      body_text:
        'প্রিয় {{1}}, জন্ম শংসাপত্রের আবেদনের (রেফারেন্স: {{2}}) জন্য অনুগ্রহ করে {{3}} প্রস্তুত রাখুন।',
      footer_text: 'সংশ্লিষ্ট পুরসভা বা পঞ্চায়েত অনুমোদন সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'প্রয়োজনীয় নথি জানুন' }],
      sample_values: { body: ['সুমন', 'BC-215', 'হাসপাতালের ডিসচার্জ স্লিপ ও অভিভাবকের পরিচয়পত্র'] },
    },
  },
  {
    name: 'caste_certificate_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Notify applicant of documents required for SC/ST/OBC Caste Certificate filing.',
      header_content: 'Caste Certificate Application',
      body_text:
        'Hello {{1}}, to submit your Caste Certificate application (Ref: {{2}}), please keep {{3}} ready as per portal norms.',
      footer_text: 'Subject to competent authority verification',
      buttons: [{ type: 'QUICK_REPLY', text: 'View Document List' }],
      sample_values: { body: ['Suman', 'CC-880', 'lineage proof, ID & photos'] },
    },
    bn: {
      description: 'জাতিগত শংসাপত্র (SC/ST/OBC) আবেদনের নথিপত্র ও সহায়তা বার্তা।',
      header_content: 'জাতিগত শংসাপত্র (Caste Certificate)',
      body_text:
        'নমস্কার {{1}}, আপনার জাতিগত শংসাপত্রের আবেদনের (রেফারেন্স: {{2}}) জন্য সরকারি নিয়ম অনুসারে {{3}} প্রস্তুত রাখুন।',
      footer_text: 'সংশ্লিষ্ট কর্তৃপক্ষের যাচাই সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'নথির তালিকা দেখুন' }],
      sample_values: { body: ['সুমন', 'CC-880', 'বংশতালিকা/পুরোনো শংসাপত্র ও পরিচয়পত্র'] },
    },
  },
  {
    name: 'income_certificate_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Assist customers requesting Income Certificate portal application.',
      header_content: 'Income Certificate Application',
      body_text:
        'Hello {{1}}, for your Income Certificate application (Ref: {{2}}), kindly provide {{3}} for portal entry.',
      footer_text: 'Approval subject to issuing authority',
      buttons: [{ type: 'QUICK_REPLY', text: 'Share Requirements' }],
      sample_values: { body: ['Suman', 'INC-510', 'ID proof, photo & local certificate'] },
    },
    bn: {
      description: 'আয়ের শংসাপত্র (Income Certificate) আবেদনের জন্য প্রয়োজনীয় তথ্যের বার্তা।',
      header_content: 'আয়ের শংসাপত্র আবেদন',
      body_text:
        'নমস্কার {{1}}, আপনার আয়ের শংসাপত্রের আবেদনের (রেফারেন্স: {{2}}) জন্য অনুগ্রহ করে {{3}} জমা দিন।',
      footer_text: 'উপযুক্ত কর্তৃপক্ষের অনুমোদন সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'নথি পাঠান' }],
      sample_values: { body: ['সুমন', 'INC-510', 'পরিচয়পত্র, ছবি ও স্থানীয় শংসাপত্র'] },
    },
  },
  {
    name: 'residential_certificate_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Required document guidance for Domicile / Residential Certificate.',
      header_content: 'Residential Certificate Service',
      body_text:
        'Hello {{1}}, to process your Residential Certificate request (Ref: {{2}}), please arrange {{3}} for verification.',
      footer_text: 'Subject to authority verification',
      buttons: [{ type: 'QUICK_REPLY', text: 'Confirm Docs' }],
      sample_values: { body: ['Suman', 'RES-332', 'address proof, photo & recommendation'] },
    },
    bn: {
      description: 'বাসিন্দা শংসাপত্র (Residential Certificate) আবেদনের নথি সংক্রান্ত বার্তা।',
      header_content: 'বাসিন্দা শংসাপত্র আবেদন',
      body_text:
        'নমস্কার {{1}}, আপনার বাসিন্দা শংসাপত্রের আবেদনের (রেফারেন্স: {{2}}) জন্য অনুগ্রহ করে {{3}} সংগ্রহে রাখুন।',
      footer_text: 'সরকারি যাচাই ও অনুমোদন সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'নথি নিশ্চিত করুন' }],
      sample_values: { body: ['সুমন', 'RES-332', 'ঠিকানার প্রমাণপত্র ও স্থানীয় সুপারিশ'] },
    },
  },
  {
    name: 'eshram_registration_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'E-Shram worker registration / profile update assistance message.',
      header_content: 'E-Shram Registration Help',
      body_text:
        'Hello {{1}}, for your E-Shram registration or update ({{2}}), please keep your Aadhaar-linked mobile number and {{3}} ready.',
      footer_text: 'Official E-Shram portal norms apply',
      buttons: [{ type: 'QUICK_REPLY', text: 'Book E-Shram Slot' }],
      sample_values: { body: ['Suman', 'New Card', 'bank account & occupation details'] },
    },
    bn: {
      description: 'ই-শ্রম (E-Shram) কার্ড নিবন্ধন বা তথ্য আপডেটের সহায়তা বার্তা।',
      header_content: 'ই-শ্রম কার্ড নিবন্ধন সহায়তা',
      body_text:
        'নমস্কার {{1}}, আপনার ই-শ্রম নিবন্ধন বা আপডেটের ({{2}}) জন্য আধার-লিঙ্কড মোবাইল নম্বর এবং {{3}} সাথে রাখুন।',
      footer_text: 'সরকারি ই-শ্রম পোর্টালের নিয়ম প্রযোজ্য',
      buttons: [{ type: 'QUICK_REPLY', text: 'সহায়তা নিন' }],
      sample_values: { body: ['সুমন', 'নতুন কার্ড', 'ব্যাংক অ্যাকাউন্ট ও পেশার বিবরণ'] },
    },
  },
  {
    name: 'ayushman_bharat_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Help applicants check eligibility or eKYC details for Ayushman Bharat.',
      header_content: 'Ayushman Bharat Assistance',
      body_text:
        'Hello {{1}}, regarding your Ayushman Bharat (PM-JAY) inquiry (Ref: {{2}}), please bring {{3}} to check beneficiary eligibility on the portal.',
      footer_text: 'Eligibility depends on official database',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Eligibility' }],
      sample_values: { body: ['Suman', 'PMJAY-14', 'Aadhaar & family ration card'] },
    },
    bn: {
      description: 'আয়ুষ্মান ভারত (PM-JAY) যোগ্যতা যাচাই ও ই-কেওয়াইসি সহায়তা বার্তা।',
      header_content: 'আয়ুষ্মান ভারত সহায়তা',
      body_text:
        'নমস্কার {{1}}, আয়ুষ্মান ভারত পোর্টালে আপনার নাম ও যোগ্যতা যাচাইয়ের জন্য (রেফারেন্স: {{2}}) অনুগ্রহ করে {{3}} সাথে নিয়ে আসুন।',
      footer_text: 'যোগ্যতা সরকারি তালিকার উপর নির্ভরশীল',
      buttons: [{ type: 'QUICK_REPLY', text: 'যোগ্যতা যাচাই করুন' }],
      sample_values: { body: ['সুমন', 'PMJAY-14', 'আধার ও রেশন কার্ড'] },
    },
  },
  {
    name: 'annapurna_scheme_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Provide customizable citizen assistance updates for Annapurna scheme inquiries.',
      header_content: 'Scheme Inquiry Update',
      body_text:
        'Hello {{1}}, regarding your Annapurna scheme assistance inquiry (Ref: {{2}}), please verify current scheme guidelines and share {{3}} if applicable.',
      footer_text: 'Subject to current official notifications',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Official Info' }],
      sample_values: { body: ['Suman', 'INQ-42', 'your valid ID & eligibility papers'] },
    },
    bn: {
      description: 'অন্নপূর্ণা প্রকল্প সংক্রান্ত বর্তমান সরকারি নির্দেশিকা ও নথি যাচাই বার্তা।',
      header_content: 'প্রকল্প তথ্য ও সহায়তা',
      body_text:
        'নমস্কার {{1}}, আপনার অন্নপূর্ণা প্রকল্প সংক্রান্ত অনুসন্ধানের (রেফারেন্স: {{2}}) বিষয়ে সাম্প্রতিক সরকারি বিজ্ঞপ্তি যাচাই করে {{3}} প্রস্তুত রাখুন।',
      footer_text: 'সর্বশেষ সরকারি নির্দেশিকা সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'তথ্য যাচাই করুন' }],
      sample_values: { body: ['সুমন', 'INQ-42', 'বৈধ পরিচয়পত্র ও প্রয়োজনীয় নথি'] },
    },
  },
  {
    name: 'lakshmir_bhandar_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Status check and documentation support for Lakshmir Bhandar applicants.',
      header_content: 'Lakshmir Bhandar Assistance',
      body_text:
        'Hello {{1}}, regarding your Lakshmir Bhandar inquiry ({{2}}), please keep {{3}} ready so we can assist with status or form verification.',
      footer_text: 'Subject to Government of WB norms',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Application Status' }],
      sample_values: { body: ['Ananya', 'Status Check', 'Swasthya Sathi & Aadhaar details'] },
    },
    bn: {
      description: 'লক্ষ্মীর ভাণ্ডার প্রকল্পের আবেদন স্ট্যাটাস ও নথি সংক্রান্ত সহায়তা বার্তা।',
      header_content: 'লক্ষ্মীর ভাণ্ডার সহায়তা',
      body_text:
        'নমস্কার {{1}}, লক্ষ্মীর ভাণ্ডার প্রকল্পের {{2}} সংক্রান্ত সহায়তার জন্য অনুগ্রহ করে {{3}} প্রস্তুত রাখুন।',
      footer_text: 'পশ্চিমবঙ্গ সরকারের নিয়ম ও যাচাই সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'স্ট্যাটাস জানুন' }],
      sample_values: { body: ['অনন্যা', 'স্ট্যাটাস যাচাই', 'স্বাস্থ্য সাথী, আধার ও ব্যাংকের তথ্য'] },
    },
  },
  {
    name: 'banglar_yuba_sathi_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Share verifiable inquiry guidance for Banglar Yuba Sathi portal requests.',
      header_content: 'Youth Scheme Assistance',
      body_text:
        'Hello {{1}}, for your Banglar Yuba Sathi inquiry (Ref: {{2}}), we can review the latest official portal guidelines and {{3}} together.',
      footer_text: 'Based on active official portal rules',
      buttons: [{ type: 'QUICK_REPLY', text: 'Review Details' }],
      sample_values: { body: ['Suman', 'YUB-19', 'eligibility & documents'] },
    },
    bn: {
      description: 'বাংলার যুব সাথী সংক্রান্ত সরকারি পোর্টাল তথ্য ও নথি যাচাই বার্তা।',
      header_content: 'যুব প্রকল্প সহায়তা',
      body_text:
        'নমস্কার {{1}}, বাংলার যুব সাথী সংক্রান্ত আপনার অনুসন্ধানের (রেফারেন্স: {{2}}) জন্য সাম্প্রতিক সরকারি পোর্টালের নিয়মাবলী ও {{3}} যাচাই করা যাবে।',
      footer_text: 'সক্রিয় সরকারি পোর্টালের নিয়ম সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'তথ্য দেখুন' }],
      sample_values: { body: ['সুমন', 'YUB-19', 'যোগ্যতা ও নথিপত্র'] },
    },
  },
  {
    name: 'pm_kisan_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Assist farmers with PM-KISAN eKYC, land seeding, or status checks.',
      header_content: 'PM-KISAN Portal Assistance',
      body_text:
        'Hello {{1}}, for your PM-KISAN {{2}} request, please keep your Aadhaar, bank passbook, and {{3}} ready for portal verification.',
      footer_text: 'Subject to PM-KISAN portal approval',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check eKYC Status' }],
      sample_values: { body: ['Ramesh', 'eKYC & status', 'land record (RoR) copy'] },
    },
    bn: {
      description: 'পিএম-কিষাণ (PM-KISAN) ই-কেওয়াইসি ও স্ট্যাটাস যাচাইয়ের সহায়তা বার্তা।',
      header_content: 'পিএম-কিষাণ পোর্টাল সহায়তা',
      body_text:
        'নমস্কার {{1}}, পিএম-কিষাণ {{2}} কাজের জন্য আপনার আধার কার্ড, ব্যাংকের বই এবং {{3}} সাথে রাখুন।',
      footer_text: 'সরকারি পোর্টালের যাচাই সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'ই-কেওয়াইসি দেখুন' }],
      sample_values: { body: ['রমেশ', 'ই-কেওয়াইসি ও স্ট্যাটাস', 'জমির পরচা/দলিলের কপি'] },
    },
  },
  {
    name: 'krishak_bandhu_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Assist farmers with Krishak Bandhu registration or beneficiary status.',
      header_content: 'Krishak Bandhu Service',
      body_text:
        'Hello {{1}}, regarding Krishak Bandhu {{2}}, please provide your voter ID, Aadhaar, and {{3}} to check or update portal status.',
      footer_text: 'Subject to Agriculture Dept verification',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Beneficiary Status' }],
      sample_values: { body: ['Ramesh', 'application update', 'current land record copy'] },
    },
    bn: {
      description: 'কৃষক বন্ধু প্রকল্পের আবেদন ও নাম যাচাই সংক্রান্ত সহায়তা বার্তা।',
      header_content: 'কৃষক বন্ধু পরিষেবা সহায়তা',
      body_text:
        'নমস্কার {{1}}, কৃষক বন্ধু {{2}}-এর জন্য আপনার ভোটার কার্ড, আধার এবং {{3}} নিয়ে যোগাযোগ করুন যাতে পোর্টালে তথ্য যাচাই করা যায়।',
      footer_text: 'কৃষি দপ্তরের অনুমোদন সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'স্ট্যাটাস যাচাই করুন' }],
      sample_values: { body: ['রমেশ', 'আবেদন ও স্ট্যাটাস', 'সাম্প্রতিক জমির পরচা'] },
    },
  },
  {
    name: 'farmer_id_registration',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Guide farmers through AgriStack / Farmer ID registration steps.',
      header_content: 'Farmer ID Registration',
      body_text:
        'Hello {{1}}, for Farmer ID registration (Ref: {{2}}), kindly carry your Aadhaar-linked phone and {{3}} to complete verification.',
      footer_text: 'Verify land details carefully',
      buttons: [{ type: 'QUICK_REPLY', text: 'Book Registration' }],
      sample_values: { body: ['Ramesh', 'FID-78', 'land khatian & mobile OTP'] },
    },
    bn: {
      description: 'ফার্মার আইডি (Farmer ID / AgriStack) নিবন্ধনের জন্য নথি সংক্রান্ত বার্তা।',
      header_content: 'ফার্মার আইডি নিবন্ধন',
      body_text:
        'নমস্কার {{1}}, ফার্মার আইডি নিবন্ধনের (রেফারেন্স: {{2}}) জন্য আপনার আধার-লিঙ্কড মোবাইল ফোন ও {{3}} সাথে রাখুন।',
      footer_text: 'জমির তথ্য সঠিকভাবে যাচাই করে নিন',
      buttons: [{ type: 'QUICK_REPLY', text: 'সময় বুক করুন' }],
      sample_values: { body: ['রমেশ', 'FID-78', 'জমির খতিয়ান ও মোবাইল'] },
    },
  },
  {
    name: 'trade_license_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Support businesses applying for or renewing municipal/panchayat Trade License.',
      header_content: 'Trade License Assistance',
      body_text:
        'Hello {{1}}, to initiate your Trade License {{2}} filing, please share your business name, address, and {{3}}.',
      footer_text: 'Subject to local body approval',
      buttons: [{ type: 'QUICK_REPLY', text: 'Share Shop Docs' }],
      sample_values: { body: ['Suman', 'new/renewal', 'rent agreement or tax receipt'] },
    },
    bn: {
      description: 'ট্রেড লাইসেন্স আবেদন বা নবায়নের জন্য প্রয়োজনীয় নথির বার্তা।',
      header_content: 'ট্রেড লাইসেন্স সহায়তা',
      body_text:
        'নমস্কার {{1}}, আপনার ট্রেড লাইসেন্স {{2}} আবেদনের জন্য ব্যবসার নাম, ঠিকানা এবং {{3}} শেয়ার করুন।',
      footer_text: 'স্থানীয় কর্তৃপক্ষের অনুমোদন সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'নথি পাঠান' }],
      sample_values: { body: ['সুমন', 'নতুন/নবায়ন', 'ভাড়ার চুক্তিপত্র বা খাজনার রসিদ'] },
    },
  },
  {
    name: 'msme_udyam_registration',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Help businesses complete MSME Udyam registration on the official portal.',
      header_content: 'MSME Udyam Registration',
      body_text:
        'Hello {{1}}, for MSME Udyam registration ({{2}}), please keep your Aadhaar OTP, PAN, bank IFSC, and {{3}} ready.',
      footer_text: 'Official Udyam portal filing',
      buttons: [{ type: 'QUICK_REPLY', text: 'Proceed With Filing' }],
      sample_values: { body: ['Suman', 'New Enterprise', 'business activity details'] },
    },
    bn: {
      description: 'ব্যবসার জন্য MSME উদ্যম (Udyam) নিবন্ধনের নথি সংক্রান্ত বার্তা।',
      header_content: 'MSME উদ্যম নিবন্ধন',
      body_text:
        'নমস্কার {{1}}, MSME উদ্যম নিবন্ধনের ({{2}}) জন্য আপনার আধার ওটিপি, প্যান, ব্যাংক অ্যাকাউন্ট এবং {{3}} প্রস্তুত রাখুন।',
      footer_text: 'সরকারি উদ্যম পোর্টালের নিয়ম প্রযোজ্য',
      buttons: [{ type: 'QUICK_REPLY', text: 'আবেদন শুরু করুন' }],
      sample_values: { body: ['সুমন', 'নতুন ব্যবসা', 'ব্যবসার ধরন ও বিবরণ'] },
    },
  },
  {
    name: 'online_form_fillup_service',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'Coordinate online admission, exam, or portal form fill-up requests.',
      header_content: 'Online Form Fill-up Help',
      body_text:
        'Hello {{1}}, we can assist with your online form fill-up for {{2}}. Please visit or share {{3}} before the portal deadline.',
      footer_text: 'Verify all entries before final submit',
      buttons: [{ type: 'QUICK_REPLY', text: 'Book Form Slot' }],
      sample_values: { body: ['Suman', 'entrance/portal form', 'photo, signature & certificates'] },
    },
    bn: {
      description: 'অনলাইন পরীক্ষা, ভর্তি বা চাকরির ফর্ম ফিলাপ সহায়তা বার্তা।',
      header_content: 'অনলাইন ফর্ম ফিলাপ সহায়তা',
      body_text:
        'নমস্কার {{1}}, {{2}}-এর অনলাইন ফর্ম ফিলাপের জন্য শেষ তারিখের আগেই {{3}} নিয়ে যোগাযোগ করুন।',
      footer_text: 'সাবমিটের আগে সমস্ত তথ্য ভালোভাবে মিলিয়ে নেবেন',
      buttons: [{ type: 'QUICK_REPLY', text: 'সময় বুক করুন' }],
      sample_values: { body: ['সুমন', 'ভর্তি/পরীক্ষার ফর্ম', 'ছবি, স্বাক্ষর ও মার্কশিট'] },
    },
  },
  {
    name: 'government_scheme_application',
    category: 'Utility',
    library_category: 'government_services',
    template_kind: 'document_requirement',
    en: {
      description: 'General citizen scheme eligibility check & documentation assistance template.',
      header_content: 'Scheme Application Support',
      body_text:
        'Hello {{1}}, regarding your application inquiry for {{2}} (Ref: {{3}}), please share the required ID and eligibility documents to proceed.',
      footer_text: 'No guaranteed approval; subject to rules',
      buttons: [{ type: 'QUICK_REPLY', text: 'View Requirements' }],
      sample_values: { body: ['Suman', 'citizen welfare scheme', 'GOV-901'] },
    },
    bn: {
      description: 'যেকোনো সরকারি প্রকল্পের আবেদন ও নথি সহায়তার সাধারণ টেমপ্লেট।',
      header_content: 'সরকারি প্রকল্প আবেদন সহায়তা',
      body_text:
        'নমস্কার {{1}}, {{2}} প্রকল্পে আপনার আবেদনের বিষয়ে (রেফারেন্স: {{3}}) এগোনোর জন্য অনুগ্রহ করে প্রয়োজনীয় পরিচয়পত্র ও যোগ্যতার নথি শেয়ার করুন।',
      footer_text: 'সরকারি নিয়ম ও অনুমোদন সাপেক্ষে',
      buttons: [{ type: 'QUICK_REPLY', text: 'প্রয়োজনীয় নথি দেখুন' }],
      sample_values: { body: ['সুমন', 'কল্যাণমূলক প্রকল্প', 'GOV-901'] },
    },
  },

  // ==========================================================
  // E. Application & Document Updates (12 topics)
  // ==========================================================
  {
    name: 'required_documents_notification',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'document_requirement',
    en: {
      description: 'Send a clear checklist of documents needed before filing an application.',
      header_content: 'Documents Required',
      body_text:
        'Hello {{1}}, to process your {{2}} request, please share clear copies of: {{3}}. Reply once ready.',
      footer_text: 'Please send legible scans or photos',
      buttons: [{ type: 'QUICK_REPLY', text: 'Sending Documents' }],
      sample_values: { body: ['Suman', 'certificate application', 'Aadhaar, photo & address proof'] },
    },
    bn: {
      description: 'আবেদন প্রক্রিয়া শুরুর আগে প্রয়োজনীয় নথির তালিকা পাঠানোর বার্তা।',
      header_content: 'প্রয়োজনীয় নথিপত্রের তালিকা',
      body_text:
        'নমস্কার {{1}}, আপনার {{2}} কাজটি শুরু করার জন্য অনুগ্রহ করে নিচের নথিগুলোর পরিষ্কার কপি পাঠান: {{3}}।',
      footer_text: 'অনুগ্রহ করে স্পষ্ট ছবি বা পিডিএফ পাঠাবেন',
      buttons: [{ type: 'QUICK_REPLY', text: 'নথি পাঠাচ্ছি' }],
      sample_values: { body: ['সুমন', 'শংসাপত্র আবেদন', 'আধার কার্ড, ছবি ও ঠিকানার প্রমাণপত্র'] },
    },
  },
  {
    name: 'application_received',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Confirm receipt of customer documents and log an internal tracking ID.',
      header_content: 'Application Received',
      body_text:
        'Hello {{1}}, we have received your application details for {{2}} under Reference ID {{3}}. Our team will review the files shortly.',
      footer_text: 'Keep reference ID for tracking',
      buttons: [{ type: 'QUICK_REPLY', text: 'Track Status' }],
      sample_values: { body: ['Suman', 'service filing', 'APP-2026-11'] },
    },
    bn: {
      description: 'গ্রাহকের নথি ও আবেদন পাওয়ার পর প্রাপ্তিস্বীকার বার্তা।',
      header_content: 'আবেদন গৃহীত হয়েছে',
      body_text:
        'নমস্কার {{1}}, {{2}}-এর জন্য আপনার আবেদন ও নথি আমরা পেয়েছি (রেফারেন্স আইডি: {{3}})। আমাদের দল শীঘ্রই নথিগুলো যাচাই করবে।',
      footer_text: 'ট্র্যাকিংয়ের জন্য রেফারেন্স নম্বরটি রাখুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'স্ট্যাটাস জানুন' }],
      sample_values: { body: ['সুমন', 'পরিষেবা আবেদন', 'APP-2026-11'] },
    },
  },
  {
    name: 'application_under_process',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Update customer that their file is actively under review/processing.',
      header_content: 'Application Under Process',
      body_text:
        'Hi {{1}}, your application {{2}} for {{3}} is currently under process. We will notify you as soon as there is an official update.',
      footer_text: 'Processing time depends on authority',
      buttons: [{ type: 'QUICK_REPLY', text: 'Ask Desk' }],
      sample_values: { body: ['Suman', 'APP-440', 'online registration'] },
    },
    bn: {
      description: 'আবেদনটি বর্তমানে প্রক্রিয়াধীন রয়েছে তা জানানোর আপডেট বার্তা।',
      header_content: 'আবেদনটি প্রক্রিয়াধীন রয়েছে',
      body_text:
        'নমস্কার {{1}}, {{3}}-এর জন্য আপনার আবেদন ({{2}}) বর্তমানে প্রক্রিয়াধীন রয়েছে। পরবর্তী সরকারি আপডেট এলেই আপনাকে জানানো হবে।',
      footer_text: 'সময়সীমা সংশ্লিষ্ট দপ্তরের প্রক্রিয়ার উপর নির্ভরশীল',
      buttons: [{ type: 'QUICK_REPLY', text: 'ডেস্কে জিজ্ঞাসা করুন' }],
      sample_values: { body: ['সুমন', 'APP-440', 'অনলাইন নিবন্ধন'] },
    },
  },
  {
    name: 'document_verification_notice',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'document_requirement',
    en: {
      description: 'Notify applicant when physical or portal document verification is scheduled.',
      header_content: 'Document Verification Notice',
      body_text:
        'Hello {{1}}, document verification for {{2}} (Ref: {{3}}) is scheduled. Please ensure original documents and your registered phone are available.',
      footer_text: 'Respond if you need assistance',
      buttons: [{ type: 'QUICK_REPLY', text: 'Ready for Verification' }],
      sample_values: { body: ['Suman', 'your application', 'VER-18'] },
    },
    bn: {
      description: 'নথিপত্র যাচাইকরণের (Document Verification) নির্ধারিত তথ্য জানানোর বার্তা।',
      header_content: 'নথিপত্র যাচাইকরণ বিজ্ঞপ্তি',
      body_text:
        'নমস্কার {{1}}, {{2}} (রেফারেন্স: {{3}})-এর জন্য নথি যাচাইকরণ নির্ধারিত হয়েছে। অনুগ্রহ করে মূল কাগজপত্র ও নিবন্ধিত ফোন নম্বর প্রস্তুত রাখুন।',
      footer_text: 'যেকোনো সহায়তার জন্য উত্তর দিন',
      buttons: [{ type: 'QUICK_REPLY', text: 'প্রস্তুত আছি' }],
      sample_values: { body: ['সুমন', 'আপনার আবেদন', 'VER-18'] },
    },
  },
  {
    name: 'missing_documents_notice',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'document_requirement',
    en: {
      description: 'Alert customer promptly about missing or unclear documents holding up filing.',
      header_content: 'Missing Document Alert',
      body_text:
        'Hello {{1}}, your application {{2}} is on hold because {{3}} is missing or unclear. Please share it on WhatsApp to continue.',
      footer_text: 'Action needed to avoid delay',
      buttons: [{ type: 'QUICK_REPLY', text: 'Upload Now' }],
      sample_values: { body: ['Suman', 'APP-512', 'a clear back-side ID scan'] },
    },
    bn: {
      description: 'আবেদনে কোনো নথি অসম্পূর্ণ বা অস্পষ্ট থাকলে গ্রাহককে তা দ্রুত জানানোর বার্তা।',
      header_content: 'অসম্পূর্ণ নথির বিজ্ঞপ্তি',
      body_text:
        'নমস্কার {{1}}, আপনার আবেদন {{2}} স্থগিত রয়েছে কারণ {{3}} পাওয়া যায়নি বা অস্পষ্ট। কাজটি এগোতে অনুগ্রহ করে নথিটি এখানে পাঠান।',
      footer_text: 'বিলম্ব এড়াতে দ্রুত নথি পাঠান',
      buttons: [{ type: 'QUICK_REPLY', text: 'এখনই পাঠাচ্ছি' }],
      sample_values: { body: ['সুমন', 'APP-512', 'পরিচয়পত্রের স্পষ্ট কপি'] },
    },
  },
  {
    name: 'application_submitted',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Confirm successful portal submission with official acknowledgment number.',
      header_content: 'Application Submitted',
      body_text:
        'Hello {{1}}, your application for {{2}} has been successfully submitted on the portal. Acknowledgement No: {{3}}.',
      footer_text: 'Save acknowledgement for status checks',
      buttons: [{ type: 'QUICK_REPLY', text: 'Request Slip Copy' }],
      sample_values: { body: ['Suman', 'income certificate', 'ACK-884120'] },
    },
    bn: {
      description: 'সরকারি পোর্টালে আবেদন জমা দেওয়ার পর একনলেজমেন্ট নম্বরসহ নিশ্চিতকরণ বার্তা।',
      header_content: 'আবেদন সফলভাবে জমা হয়েছে',
      body_text:
        'নমস্কার {{1}}, {{2}}-এর জন্য আপনার আবেদন পোর্টালে সফলভাবে জমা দেওয়া হয়েছে। একনলেজমেন্ট নম্বর: {{3}}।',
      footer_text: 'পরবর্তী স্ট্যাটাস দেখার জন্য রসিদ সংরক্ষণ করুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'রসিদের কপি চাই' }],
      sample_values: { body: ['সুমন', 'আয়ের শংসাপত্র', 'ACK-884120'] },
    },
  },
  {
    name: 'application_approved',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Notify applicant ONLY when official portal status confirms approval.',
      header_content: 'Official Status: Approved',
      body_text:
        'Hello {{1}}, official portal status confirms that application {{2}} has been approved (Approval Ref: {{3}}). Contact us for next steps.',
      footer_text: 'Based on verified portal status',
      buttons: [{ type: 'QUICK_REPLY', text: 'Collect Copy' }],
      sample_values: { body: ['Suman', 'APP-884', 'APR-2026-99'] },
    },
    bn: {
      description: 'শুধুমাত্র সরকারি পোর্টালে অনুমোদন নিশ্চিত হওয়ার পর গ্রাহককে জানানোর বার্তা।',
      header_content: 'আবেদন অনুমোদিত হয়েছে',
      body_text:
        'নমস্কার {{1}}, সরকারি পোর্টালের তথ্য অনুযায়ী আপনার আবেদন {{2}} অনুমোদিত হয়েছে (অনুমোদন রেফারেন্স: {{3}})। পরবর্তী পদক্ষেপের জন্য যোগাযোগ করুন।',
      footer_text: 'যাচাইকৃত পোর্টাল স্ট্যাটাস অনুযায়ী',
      buttons: [{ type: 'QUICK_REPLY', text: 'কপি সংগ্রহ করুন' }],
      sample_values: { body: ['সুমন', 'APP-884', 'APR-2026-99'] },
    },
  },
  {
    name: 'application_rejected',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Inform applicant clearly when an authority marks an application rejected, with reason.',
      header_content: 'Application Status Notice',
      body_text:
        'Dear {{1}}, official portal status shows application {{2}} was not approved due to: {{3}}. Please reply so we can review re-application options.',
      footer_text: 'We are here to assist with next steps',
      buttons: [{ type: 'QUICK_REPLY', text: 'Review Reason' }],
      sample_values: { body: ['Suman', 'APP-319', 'address mismatch in proof'] },
    },
    bn: {
      description: 'কোনো কারণে আবেদন বাতিল হলে কারণসহ গ্রাহককে জানানোর ও পুনরায় সহায়তার বার্তা।',
      header_content: 'আবেদনের স্ট্যাটাস বিজ্ঞপ্তি',
      body_text:
        'প্রিয় {{1}}, সরকারি পোর্টালের তথ্য অনুযায়ী আপনার আবেদন {{2}} এই কারণে মঞ্জুর হয়নি: {{3}}। সংশোধন বা পুনরায় আবেদনের বিষয়ে জানতে উত্তর দিন।',
      footer_text: 'পরবর্তী পদক্ষেপে আমরা সাহায্য করতে প্রস্তুত',
      buttons: [{ type: 'QUICK_REPLY', text: 'কারণ ও সমাধান জানুন' }],
      sample_values: { body: ['সুমন', 'APP-319', 'নথিতে ঠিকানার অসামঞ্জস্যতা'] },
    },
  },
  {
    name: 'application_correction_required',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'document_requirement',
    en: {
      description: 'Request corrections or resubmission when a portal raises an objection.',
      header_content: 'Correction Required',
      body_text:
        'Hello {{1}}, your application {{2}} requires the following correction: {{3}}. Please share updated details or visit our desk promptly.',
      footer_text: 'Submit within portal correction window',
      buttons: [{ type: 'QUICK_REPLY', text: 'Send Corrected Info' }],
      sample_values: { body: ['Suman', 'APP-614', 'spelling update to match Aadhaar'] },
    },
    bn: {
      description: 'পোর্টাল থেকে কোনো সংশোধনের নির্দেশ এলে গ্রাহককে জানানোর বার্তা।',
      header_content: 'তথ্য সংশোধন প্রয়োজন',
      body_text:
        'নমস্কার {{1}}, আপনার আবেদন {{2}}-এ নিচের সংশোধনটি প্রয়োজন: {{3}}। অনুগ্রহ করে সঠিক তথ্য পাঠান বা আমাদের অফিসে যোগাযোগ করুন।',
      footer_text: 'নির্ধারিত সময়ের মধ্যে সংশোধন জমা দিন',
      buttons: [{ type: 'QUICK_REPLY', text: 'সঠিক তথ্য পাঠান' }],
      sample_values: { body: ['সুমন', 'APP-614', 'আধার কার্ডের সাথে নামের বানান মিলানো'] },
    },
  },
  {
    name: 'application_status_update',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Flexible status update template for any portal or service ticket.',
      header_content: 'Status Update #{{1}}',
      body_text:
        'Hello {{1}}, current status for {{2}} (Ref: {{3}}): check our message or reply for the latest official tracking summary.',
      footer_text: 'Automated Service Desk',
      buttons: [{ type: 'QUICK_REPLY', text: 'Request Full Status' }],
      sample_values: {
        header: ['APP-702'],
        body: ['Suman', 'certificate verification', 'APP-702'],
      },
    },
    bn: {
      description: 'যেকোনো আবেদনের বর্তমান অবস্থা জানানোর কাস্টমাইজযোগ্য বার্তা।',
      header_content: 'স্ট্যাটাস আপডেট #{{1}}',
      body_text:
        'নমস্কার {{1}}, {{2}} (রেফারেন্স: {{3}})-এর বর্তমান অবস্থার বিষয়ে বিস্তারিত জানতে এই মেসেজের উত্তর দিন।',
      footer_text: 'গ্রাহক পরিষেবা ডেস্ক',
      buttons: [{ type: 'QUICK_REPLY', text: 'সম্পূর্ণ স্ট্যাটাস জানুন' }],
      sample_values: {
        header: ['APP-702'],
        body: ['সুমন', 'শংসাপত্র যাচাই', 'APP-702'],
      },
    },
  },
  {
    name: 'certificate_ready_collection',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Inform applicant their certificate or printed card is ready for pickup.',
      header_content: 'Ready For Collection',
      body_text:
        'Good news, {{1}}! Your {{2}} (Ref: {{3}}) is ready for collection at our office. Please bring your acknowledgement slip during working hours.',
      footer_text: 'Reply to confirm pickup time',
      buttons: [{ type: 'QUICK_REPLY', text: 'Confirm Pickup' }],
      sample_values: { body: ['Suman', 'certificate copy', 'APP-884'] },
    },
    bn: {
      description: 'শংসাপত্র বা প্রিন্টেড কার্ড সংগ্রহের জন্য প্রস্তুত হলে জানানোর বার্তা।',
      header_content: 'সংগ্রহের জন্য প্রস্তুত',
      body_text:
        'সুসংবাদ {{1}}! আপনার {{2}} (রেফারেন্স: {{3}}) আমাদের অফিস থেকে সংগ্রহের জন্য প্রস্তুত। কর্মদিবসে রসিদসহ এসে সংগ্রহ করুন।',
      footer_text: 'আসার সময় জানাতে রিপ্লাই করুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'সময় নিশ্চিত করুন' }],
      sample_values: { body: ['সুমন', 'শংসাপত্রের কপি', 'APP-884'] },
    },
  },
  {
    name: 'service_completion_notification',
    category: 'Utility',
    library_category: 'application_updates',
    template_kind: 'order_booking',
    en: {
      description: 'Confirm full completion of a customer service ticket or filing.',
      header_content: 'Service Completed',
      body_text:
        'Hello {{1}}, your request for {{2}} (Ref: {{3}}) has been completed. Thank you for choosing us—reply anytime if you need future support.',
      footer_text: 'Thank you for trusting us',
      buttons: [{ type: 'QUICK_REPLY', text: 'Share Feedback' }],
      sample_values: { body: ['Suman', 'Udyam Registration', 'SRV-550'] },
    },
    bn: {
      description: 'পরিষেবা সম্পূর্ণভাবে শেষ হওয়ার পর গ্রাহককে সমাপনী বার্তা।',
      header_content: 'পরিষেবা সম্পন্ন হয়েছে',
      body_text:
        'নমস্কার {{1}}, {{2}} সংক্রান্ত আপনার কাজটি (রেফারেন্স: {{3}}) সফলভাবে সম্পন্ন হয়েছে। আমাদের সাথে থাকার জন্য ধন্যবাদ।',
      footer_text: 'আপনার আস্থার জন্য কৃতজ্ঞ',
      buttons: [{ type: 'QUICK_REPLY', text: 'মতামত দিন' }],
      sample_values: { body: ['সুমন', 'উদ্যম নিবন্ধন', 'SRV-550'] },
    },
  },

  // ==========================================================
  // F. Appointment & Booking (6 topics)
  // ==========================================================
  {
    name: 'appointment_confirmation',
    category: 'Utility',
    library_category: 'appointment_booking',
    template_kind: 'appointment_confirmation',
    en: {
      description: 'Confirm customer appointment date, time slot, and service desk.',
      header_content: 'Appointment Confirmed',
      body_text:
        'Hello {{1}}, your appointment for {{2}} is confirmed for {{3}}. Kindly arrive 10 minutes early with your documents.',
      footer_text: 'Need changes? Tap below',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Confirm' },
        { type: 'QUICK_REPLY', text: 'Reschedule' },
      ],
      sample_values: { body: ['Suman', 'document submission', '18 Dec at 11:30 AM'] },
    },
    bn: {
      description: 'অ্যাপয়েন্টমেন্টের তারিখ ও সময় চূড়ান্ত নিশ্চিতকরণের বার্তা।',
      header_content: 'অ্যাপয়েন্টমেন্ট নিশ্চিত হয়েছে',
      body_text:
        'নমস্কার {{1}}, {{2}}-এর জন্য আপনার অ্যাপয়েন্টমেন্ট আগামী {{3}} তারিখে নিশ্চিত করা হয়েছে। নির্ধারিত সময়ের ১০ মিনিট আগে কাগজপত্রসহ আসবেন।',
      footer_text: 'সময় পরিবর্তন করতে নিচে ট্যাপ করুন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'ঠিক আছে' },
        { type: 'QUICK_REPLY', text: 'সময় পরিবর্তন করুন' },
      ],
      sample_values: { body: ['সুমন', 'নথি জমা', '১৮ই ডিসেম্বর সকাল ১১:৩০'] },
    },
  },
  {
    name: 'appointment_rescheduling',
    category: 'Utility',
    library_category: 'appointment_booking',
    template_kind: 'appointment_confirmation',
    en: {
      description: 'Notify customer about a rescheduled appointment date and time.',
      header_content: 'Appointment Rescheduled',
      body_text:
        'Dear {{1}}, your appointment for {{2}} has been rescheduled to {{3}}. Please confirm if this updated slot works for you.',
      footer_text: 'We apologize for any inconvenience',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Slot Works' },
        { type: 'QUICK_REPLY', text: 'Pick Another Time' },
      ],
      sample_values: { body: ['Suman', 'consultation', 'Friday at 2:00 PM'] },
    },
    bn: {
      description: 'অ্যাপয়েন্টমেন্টের সময় পরিবর্তন বা পুনর্নির্ধারণ জানানোর বার্তা।',
      header_content: 'অ্যাপয়েন্টমেন্টের নতুন সময়',
      body_text:
        'প্রিয় {{1}}, আপনার {{2}}-এর অ্যাপয়েন্টমেন্ট পরিবর্তন করে আগামী {{3}} নির্ধারণ করা হয়েছে। এই সময়টি আপনার সুবিধাজনক কি না জানান।',
      footer_text: 'অসুবিধার জন্য দুঃখিত',
      buttons: [
        { type: 'QUICK_REPLY', text: 'সুবিধাজনক' },
        { type: 'QUICK_REPLY', text: 'অন্য সময় দিন' },
      ],
      sample_values: { body: ['সুমন', 'পরামর্শ সাক্ষাৎ', 'শুক্রবার দুপুর ২টো'] },
    },
  },
  {
    name: 'appointment_cancellation',
    category: 'Utility',
    library_category: 'appointment_booking',
    template_kind: 'appointment_confirmation',
    en: {
      description: 'Confirm appointment cancellation and offer easy re-booking.',
      header_content: 'Appointment Cancelled',
      body_text:
        'Hello {{1}}, your appointment for {{2}} scheduled on {{3}} has been cancelled as requested. Message us anytime to book a fresh slot.',
      footer_text: 'Re-book whenever convenient',
      buttons: [{ type: 'QUICK_REPLY', text: 'Book New Slot' }],
      sample_values: { body: ['Suman', 'document check', '19 Dec'] },
    },
    bn: {
      description: 'অ্যাপয়েন্টমেন্ট বাতিল নিশ্চিতকরণ ও নতুন স্লট নেওয়ার বার্তা।',
      header_content: 'অ্যাপয়েন্টমেন্ট বাতিল হয়েছে',
      body_text:
        'নমস্কার {{1}}, {{3}} তারিখের {{2}}-এর নির্ধারিত অ্যাপয়েন্টমেন্টটি বাতিল করা হয়েছে। পরবর্তীতে নতুন সময় বুক করতে আমাদের মেসেজ করুন।',
      footer_text: 'সুবিধামতো যেকোনো সময় বুক করুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'নতুন সময় বুক করুন' }],
      sample_values: { body: ['সুমন', 'নথি যাচাই', '১৯শে ডিসেম্বর'] },
    },
  },
  {
    name: 'booking_confirmation',
    category: 'Utility',
    library_category: 'appointment_booking',
    template_kind: 'order_booking',
    en: {
      description: 'Confirm a customer service booking with booking reference ID.',
      header_content: 'Booking Confirmed #{{1}}',
      body_text:
        'Hello {{1}}, thank you! Your booking {{2}} for {{3}} is confirmed. We look forward to serving you.',
      footer_text: 'Keep booking number handy',
      buttons: [{ type: 'QUICK_REPLY', text: 'View Booking Info' }],
      sample_values: {
        header: ['BK-905'],
        body: ['Suman', 'BK-905', 'Priority Service Desk'],
      },
    },
    bn: {
      description: 'পরিষেবা বুকিং সম্পন্ন হওয়ার পর বুকিং নম্বরসহ নিশ্চিতকরণ বার্তা।',
      header_content: 'বুকিং নিশ্চিত হয়েছে #{{1}}',
      body_text:
        'নমস্কার {{1}}, ধন্যবাদ! {{3}}-এর জন্য আপনার বুকিং ({{2}}) নিশ্চিত করা হয়েছে। আমরা আপনাকে পরিষেবা দিতে প্রস্তুত।',
      footer_text: 'বুকিং নম্বরটি সংরক্ষণ করুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'বুকিং তথ্য দেখুন' }],
      sample_values: {
        header: ['BK-905'],
        body: ['সুমন', 'BK-905', 'প্রায়োরিটি সার্ভিস ডেস্ক'],
      },
    },
  },
  {
    name: 'visit_reminder',
    category: 'Utility',
    library_category: 'appointment_booking',
    template_kind: 'appointment_confirmation',
    en: {
      description: 'Remind customer of an upcoming office visit or home-visit slot.',
      header_content: 'Upcoming Visit Reminder',
      body_text:
        'Hi {{1}}, we are reminding you about your scheduled visit for {{2}} on {{3}}. Reply if you need directions or want to adjust timing.',
      footer_text: 'See you soon',
      buttons: [
        { type: 'QUICK_REPLY', text: 'On My Way' },
        { type: 'QUICK_REPLY', text: 'Need Directions' },
      ],
      sample_values: { body: ['Suman', 'application signing', 'Today at 4:00 PM'] },
    },
    bn: {
      description: 'অফিসে আসার বা ভিজিটের আগে সময় ও ঠিকানা মনে করিয়ে দেওয়ার বার্তা।',
      header_content: 'ভিজিট রিমাইন্ডার',
      body_text:
        'নমস্কার {{1}}, আগামী {{3}} তারিখে {{2}}-এর জন্য আপনার নির্ধারিত ভিজিটের কথা মনে করিয়ে দিচ্ছি। লোকেশন জানতে বা সময় বদলাতে উত্তর দিন।',
      footer_text: 'শীঘ্রই দেখা হবে',
      buttons: [
        { type: 'QUICK_REPLY', text: 'আসছি' },
        { type: 'QUICK_REPLY', text: 'লোকেশন পাঠান' },
      ],
      sample_values: { body: ['সুমন', 'ফর্ম স্বাক্ষর', 'আজ বিকেল ৪টা'] },
    },
  },
  {
    name: 'service_delivery_notification',
    category: 'Utility',
    library_category: 'appointment_booking',
    template_kind: 'order_booking',
    en: {
      description: 'Notify customer when their document, card, or service item is dispatched/delivered.',
      header_content: 'Delivery Notification',
      body_text:
        'Hello {{1}}, your {{2}} (Ref: {{3}}) is ready/dispatched for delivery. Reply if you need tracking or handover coordination.',
      footer_text: 'Delivery Support Desk',
      buttons: [{ type: 'QUICK_REPLY', text: 'Confirm Delivery' }],
      sample_values: { body: ['Suman', 'printed documents', 'DLV-301'] },
    },
    bn: {
      description: 'ডকুমেন্ট বা কার্ড ডেলিভারি ও হস্তান্তর সংক্রান্ত আপডেট বার্তা।',
      header_content: 'ডেলিভারি বিজ্ঞপ্তি',
      body_text:
        'নমস্কার {{1}}, আপনার {{2}} (রেফারেন্স: {{3}}) ডেলিভারির জন্য প্রস্তুত/পাঠানো হয়েছে। বিস্তারিত জানতে বা নিশ্চিত করতে উত্তর দিন।',
      footer_text: 'ডেলিভারি সহায়তা ডেস্ক',
      buttons: [{ type: 'QUICK_REPLY', text: 'হস্তান্তর নিশ্চিত করুন' }],
      sample_values: { body: ['সুমন', 'প্রিন্টেড নথিপত্র', 'DLV-301'] },
    },
  },

  // ==========================================================
  // G. Customer Relationship (5 topics)
  // ==========================================================
  {
    name: 'inactive_customer_followup',
    category: 'Marketing',
    library_category: 'customer_relationship',
    template_kind: 'customer_support',
    en: {
      description: 'Reach out gently to customers who have not visited recently.',
      header_content: 'Checking In From {{1}}',
      body_text:
        'Hello {{1}}, we hope you are doing well! Whenever you need help with {{2}} or {{3}}, our desk is only a WhatsApp message away.',
      footer_text: 'Reply STOP to opt out',
      buttons: [{ type: 'QUICK_REPLY', text: 'Need Service Help' }],
      sample_values: {
        header: ['SR Center'],
        body: ['Suman', 'document renewals', 'online services'],
      },
    },
    bn: {
      description: 'দীর্ঘদিন যোগাযোগ না থাকা গ্রাহকদের সাথে আন্তরিক ফলো-আপ বার্তা।',
      header_content: '{{1}} থেকে শুভেচ্ছা',
      body_text:
        'নমস্কার {{1}}, আশা করি ভালো আছেন! ভবিষ্যতে {{2}} বা {{3}} সংক্রান্ত যেকোনো কাজে আমাদের হোয়াটসঅ্যাপেই সরাসরি যোগাযোগ করতে পারেন।',
      footer_text: 'বন্ধ করতে STOP লিখুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'সহায়তা প্রয়োজন' }],
      sample_values: {
        header: ['এসআর কেন্দ্র'],
        body: ['সুমন', 'নথি নবায়ন', 'অনলাইন পরিষেবা'],
      },
    },
  },
  {
    name: 'returning_customer_offer',
    category: 'Marketing',
    library_category: 'customer_relationship',
    template_kind: 'offer_discount',
    en: {
      description: 'Welcome returning customers with a personalized privilege offer.',
      header_content: 'Welcome Back, {{1}}',
      body_text:
        'Thank you for coming back to {{2}}, {{1}}! Mention code {{3}} on your next service request to enjoy our returning customer benefit.',
      footer_text: 'Valid for returning customers',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Book Service' },
        { type: 'COPY_CODE', text: 'Copy Code', example: 'BACK10' },
      ],
      sample_values: {
        header: ['Suman'],
        body: ['Suman', 'our center', 'BACK10'],
      },
    },
    bn: {
      description: 'পুনরায় আসা গ্রাহকদের জন্য বিশেষ স্বাগত ও ডিসকাউন্ট কোড বার্তা।',
      header_content: 'স্বাগতম {{1}}',
      body_text:
        'আবার {{2}}-এ আসার জন্য ধন্যবাদ {{1}}! পরবর্তী পরিষেবায় {{3}} কোডটি ব্যবহার করে আমাদের পুরোনো গ্রাহকদের বিশেষ সুবিধা উপভোগ করুন।',
      footer_text: 'নিয়মিত গ্রাহকদের জন্য প্রযোজ্য',
      buttons: [
        { type: 'QUICK_REPLY', text: 'বুকিং করুন' },
        { type: 'COPY_CODE', text: 'কোড কপি করুন', example: 'BACK10' },
      ],
      sample_values: {
        header: ['সুমন'],
        body: ['সুমন', 'আমাদের কেন্দ্রে', 'BACK10'],
      },
    },
  },
  {
    name: 'service_renewal_reminder',
    category: 'Utility',
    library_category: 'customer_relationship',
    template_kind: 'service_announcement',
    en: {
      description: 'Remind clients ahead of Trade License, eKYC, or service renewal dates.',
      header_content: 'Renewal Reminder',
      body_text:
        'Hello {{1}}, your {{2}} is due for renewal on {{3}}. Reply here if you would like us to assist with the renewal process smoothly.',
      footer_text: 'Renew ahead of deadline',
      buttons: [{ type: 'QUICK_REPLY', text: 'Start Renewal' }],
      sample_values: { body: ['Suman', 'Trade License', '31 March'] },
    },
    bn: {
      description: 'ট্রেড লাইসেন্স, কেওয়াইসি বা যেকোনো পরিষেবা নবায়নের সময় হলে রিমাইন্ডার বার্তা।',
      header_content: 'নবায়ন (Renewal) রিমাইন্ডার',
      body_text:
        'নমস্কার {{1}}, আপনার {{2}} নবায়নের নির্ধারিত তারিখ {{3}}। ঝামেলামুক্তভাবে নবায়ন সম্পন্ন করতে আমাদের মেসেজ করুন।',
      footer_text: 'শেষ তারিখের আগেই নবায়ন করুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'নবায়ন শুরু করুন' }],
      sample_values: { body: ['সুমন', 'ট্রেড লাইসেন্স', '৩১শে মার্চ'] },
    },
  },
  {
    name: 'customer_birthday_greeting',
    category: 'Marketing',
    library_category: 'customer_relationship',
    template_kind: 'promotional',
    en: {
      description: 'Send warm birthday greetings from your business team.',
      header_content: 'Happy Birthday, {{1}}!',
      body_text:
        'Wishing you a wonderful birthday, {{1}}! From all of us at {{2}}, may the year ahead bring {{3}}. Thank you for being with us.',
      footer_text: 'Warm wishes on your special day',
      buttons: [{ type: 'QUICK_REPLY', text: 'Thank You' }],
      sample_values: {
        header: ['Suman'],
        body: ['Suman', 'SR Center', 'good health and success'],
      },
    },
    bn: {
      description: 'গ্রাহকের জন্মদিনে প্রতিষ্ঠানের পক্ষ থেকে আন্তরিক শুভেচ্ছা বার্তা।',
      header_content: 'শুভ জন্মদিন {{1}}!',
      body_text:
        'প্রিয় {{1}}, আপনাকে জানাই জন্মদিনের অনেক অনেক শুভেচ্ছা! {{2}}-এর পক্ষ থেকে কামনা করি আপনার আগামী দিনগুলো {{3}} ভরে উঠুক।',
      footer_text: 'আপনার বিশেষ দিনে আন্তরিক শুভেচ্ছা',
      buttons: [{ type: 'QUICK_REPLY', text: 'ধন্যবাদ' }],
      sample_values: {
        header: ['সুমন'],
        body: ['সুমন', 'এসআর কেন্দ্র', 'সুস্থতা ও সাফল্যে'],
      },
    },
  },
  {
    name: 'important_business_updates',
    category: 'Utility',
    library_category: 'customer_relationship',
    template_kind: 'service_announcement',
    en: {
      description: 'Communicate policy, portal rule, or contact-channel updates clearly.',
      header_content: 'Important Notice',
      body_text:
        'Hello {{1}}, please note an important update from {{2}}: {{3}}. Reach out anytime on WhatsApp if you need clarification.',
      footer_text: 'Official Customer Notice',
      buttons: [{ type: 'QUICK_REPLY', text: 'Ask Question' }],
      sample_values: {
        body: [
          'Suman',
          'our office',
          'updated document checklists are now active',
        ],
      },
    },
    bn: {
      description: 'নিয়মাবলী, পোর্টাল বা যোগাযোগ সংক্রান্ত গুরুত্বপূর্ণ বিজ্ঞপ্তি বার্তা।',
      header_content: 'গুরুত্বপূর্ণ বিজ্ঞপ্তি',
      body_text:
        'নমস্কার {{1}}, {{2}}-এর পক্ষ থেকে জানানো হচ্ছে: {{3}}। যেকোনো প্রশ্নে সরাসরি এখানে মেসেজ করুন।',
      footer_text: 'অফিশিয়াল গ্রাহক বিজ্ঞপ্তি',
      buttons: [{ type: 'QUICK_REPLY', text: 'প্রশ্ন করুন' }],
      sample_values: {
        body: ['সুমন', 'আমাদের অফিস', 'নতুন নথি যাচাইয়ের নির্দেশিকা কার্যকর হয়েছে'],
      },
    },
  },
];

export const GOV_AND_OPS_LIBRARY_TEMPLATES =
  buildBilingualEntries(GOV_AND_OPS_TOPICS);
