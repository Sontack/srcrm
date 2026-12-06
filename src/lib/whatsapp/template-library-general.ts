import {
  buildBilingualEntries,
  type BilingualTopicInput,
} from './template-library-types';

const GENERAL_TOPICS: BilingualTopicInput[] = [
  // ==========================================================
  // A. Business & Customer Communication (10 topics)
  // ==========================================================
  {
    name: 'welcome_message',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'standard',
    en: {
      description: 'Greet new customers and introduce your support desk on WhatsApp.',
      header_content: 'Welcome to {{1}}',
      body_text:
        'Hello {{1}}, thank you for connecting with {{2}}. Our team is happy to assist you with {{3}}. Reply anytime if you need help.',
      footer_text: 'Save this number for quick updates',
      buttons: [
        { type: 'QUICK_REPLY', text: 'View Services' },
        { type: 'QUICK_REPLY', text: 'Talk to Support' },
      ],
      sample_values: {
        header: ['SR Digital Seva'],
        body: ['Suman', 'SR Digital Seva', 'your service inquiries'],
      },
    },
    bn: {
      description: 'নতুন গ্রাহককে স্বাগত জানানোর এবং সহায়তা ডেস্ক পরিচয় করানোর বার্তা।',
      header_content: '{{1}}-এ স্বাগতম',
      body_text:
        'নমস্কার {{1}}, {{2}}-এর সাথে যুক্ত হওয়ার জন্য ধন্যবাদ। {{3}} সংক্রান্ত যেকোনো সহায়তার জন্য আমরা প্রস্তুত। প্রয়োজনে এই নম্বরে মেসেজ করুন।',
      footer_text: 'দ্রুত আপডেটের জন্য নম্বরটি সেভ রাখুন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'সেবাগুলো দেখুন' },
        { type: 'QUICK_REPLY', text: 'সহায়তা নিন' },
      ],
      sample_values: {
        header: ['এসআর ডিজিটাল সেবা'],
        body: ['সুমন', 'এসআর ডিজিটাল সেবা', 'আপনার যেকোনো পরিষেবা'],
      },
    },
  },
  {
    name: 'new_customer_registration',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'standard',
    en: {
      description: 'Confirm new customer registration with editable customer reference details.',
      header_content: 'Registration Confirmed',
      body_text:
        'Hello {{1}}, your registration with {{2}} is complete. Your Customer ID is {{3}}. Keep this reference for future support.',
      footer_text: 'Thank you for registering with us',
      buttons: [{ type: 'QUICK_REPLY', text: 'Update Details' }],
      sample_values: { body: ['Suman', 'Our Center', 'CUST-1024'] },
    },
    bn: {
      description: 'নতুন গ্রাহক নিবন্ধন সম্পন্ন হওয়ার পর রেফারেন্স আইডিসহ নিশ্চিতকরণ বার্তা।',
      header_content: 'নিবন্ধন সম্পন্ন হয়েছে',
      body_text:
        'নমস্কার {{1}}, {{2}}-এ আপনার নিবন্ধন সফলভাবে সম্পন্ন হয়েছে। আপনার গ্রাহক আইডি হল {{3}}। ভবিষ্যতে সহায়তার জন্য এই নম্বরটি সংরক্ষণ করুন।',
      footer_text: 'আমাদের সাথে যুক্ত হওয়ার জন্য ধন্যবাদ',
      buttons: [{ type: 'QUICK_REPLY', text: 'তথ্য আপডেট করুন' }],
      sample_values: { body: ['সুমন', 'আমাদের কেন্দ্র', 'CUST-1024'] },
    },
  },
  {
    name: 'thank_you_message',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'standard',
    en: {
      description: 'Send a warm thank-you note after completing a visit or request.',
      header_content: 'Thank You',
      body_text:
        'Dear {{1}}, thank you for choosing {{2}} for {{3}}. We appreciate your trust and are always ready to assist you again.',
      footer_text: 'Have a wonderful day',
      buttons: [{ type: 'QUICK_REPLY', text: 'Contact Us Again' }],
      sample_values: { body: ['Suman', 'SR Center', 'your recent visit'] },
    },
    bn: {
      description: 'পরিষেবা বা ভিজিট সম্পন্ন হওয়ার পর গ্রাহককে আন্তরিক ধন্যবাদ জ্ঞাপন বার্তা।',
      header_content: 'আন্তরিক ধন্যবাদ',
      body_text:
        'প্রিয় {{1}}, {{3}}-এর জন্য {{2}}-কে বেছে নেওয়ায় আপনাকে অসংখ্য ধন্যবাদ। আপনার আস্থার জন্য আমরা কৃতজ্ঞ। প্রয়োজনে আবার যোগাযোগ করবেন।',
      footer_text: 'আপনার দিনটি শুভ হোক',
      buttons: [{ type: 'QUICK_REPLY', text: 'আবার যোগাযোগ করুন' }],
      sample_values: { body: ['সুমন', 'এসআর কেন্দ্র', 'সাম্প্রতিক পরিষেবা'] },
    },
  },
  {
    name: 'customer_followup',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'customer_support',
    en: {
      description: 'Check in with a customer after an inquiry or consultation.',
      header_content: 'Checking In With You',
      body_text:
        'Hi {{1}}, we are following up on your recent inquiry regarding {{2}} with {{3}}. Let us know if you would like us to assist further.',
      footer_text: 'Reply YES to continue with our team',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Need Assistance' },
        { type: 'QUICK_REPLY', text: 'Resolved Now' },
      ],
      sample_values: { body: ['Suman', 'service registration', 'our desk'] },
    },
    bn: {
      description: 'পূর্বের অনুসন্ধান বা পরামর্শের পর গ্রাহকের সাথে ফলো-আপ বার্তা।',
      header_content: 'আপনার অনুসন্ধানের ফলো-আপ',
      body_text:
        'নমস্কার {{1}}, {{3}}-এ {{2}} সংক্রান্ত আপনার সাম্প্রতিক অনুসন্ধানের বিষয়ে খোঁজ নিচ্ছি। এ বিষয়ে আরও কোনো সহায়তার প্রয়োজন হলে আমাদের জানান।',
      footer_text: 'সহায়তা পেতে নিচের বাটনে ট্যাপ করুন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'সহায়তা প্রয়োজন' },
        { type: 'QUICK_REPLY', text: 'কাজ সম্পন্ন হয়েছে' },
      ],
      sample_values: { body: ['সুমন', 'পরিষেবা নিবন্ধন', 'আমাদের অফিস'] },
    },
  },
  {
    name: 'customer_feedback_request',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'customer_support',
    en: {
      description: 'Collect customer feedback on recent service quality.',
      header_content: 'We Value Your Feedback',
      body_text:
        'Hello {{1}}, thank you for using {{2}} for {{3}}. How was your experience with our team? Your feedback helps us improve.',
      footer_text: 'Takes less than a minute',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Very Good' },
        { type: 'QUICK_REPLY', text: 'Could Be Better' },
      ],
      sample_values: { body: ['Suman', 'SR Services', 'your request'] },
    },
    bn: {
      description: 'পরিষেবা গ্রহণের পর গ্রাহকের মূল্যবান মতামত সংগ্রহের বার্তা।',
      header_content: 'আপনার মতামত আমাদের কাছে গুরুত্বপূর্ণ',
      body_text:
        'নমস্কার {{1}}, {{3}}-এর জন্য {{2}}-এর সেবা নেওয়ার জন্য ধন্যবাদ। আমাদের পরিষেবা আপনার কেমন লেগেছে? আপনার মতামত আমাদের মান উন্নত করতে সাহায্য করবে।',
      footer_text: 'মতামত দিতে নিচের বাটনে ক্লিক করুন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'খুব ভালো লেগেছে' },
        { type: 'QUICK_REPLY', text: 'আরও ভালো হতে পারত' },
      ],
      sample_values: { body: ['সুমন', 'এসআর সার্ভিসেস', 'আপনার আবেদন'] },
    },
  },
  {
    name: 'business_announcement',
    category: 'Marketing',
    library_category: 'business_communication',
    template_kind: 'service_announcement',
    en: {
      description: 'Share important business expansions, new hours, or center updates.',
      header_content: 'Important Update From {{1}}',
      body_text:
        'Hello {{1}}, we are pleased to share an update: {{2}}. Visit or message us on {{3}} for more details.',
      footer_text: 'Thank you for your continued support',
      buttons: [{ type: 'QUICK_REPLY', text: 'Know More' }],
      sample_values: {
        header: ['SR Center'],
        body: ['Suman', 'we have opened an additional customer support counter', 'Monday to Saturday'],
      },
    },
    bn: {
      description: 'ব্যবসার নতুন ঘোষণা, সময়সূচি বা গুরুত্বপূর্ণ পরিবর্তন জানানোর বার্তা।',
      header_content: '{{1}}-এর গুরুত্বপূর্ণ ঘোষণা',
      body_text:
        'নমস্কার {{1}}, আনন্দের সাথে জানাচ্ছি যে {{2}}। বিস্তারিত তথ্যের জন্য {{3}} আমাদের সাথে যোগাযোগ করুন বা ভিজিট করুন।',
      footer_text: 'আমাদের সাথে থাকার জন্য ধন্যবাদ',
      buttons: [{ type: 'QUICK_REPLY', text: 'বিস্তারিত জানুন' }],
      sample_values: {
        header: ['এসআর কেন্দ্র'],
        body: ['সুমন', 'আমরা নতুন গ্রাহক সেবা কাউন্টার চালু করেছি', 'সোম থেকে শনি'],
      },
    },
  },
  {
    name: 'holiday_notice',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'service_announcement',
    en: {
      description: 'Inform customers cleanly about upcoming holiday closures and reopening.',
      header_content: 'Office Closure Notice',
      body_text:
        'Dear {{1}}, please note that {{2}} will remain closed on {{3}} on account of holidays. Regular services will resume on the next working day.',
      footer_text: 'Thank you for your understanding',
      buttons: [{ type: 'QUICK_REPLY', text: 'Book Next Working Day' }],
      sample_values: { body: ['Suman', 'our office', 'Friday, 15 August'] },
    },
    bn: {
      description: 'সরকারি বা বিশেষ ছুটির কারণে অফিস বন্ধ ও পুনরায় খোলার নোটিশ।',
      header_content: 'ছুটির দিনের জরুরি বিজ্ঞপ্তি',
      body_text:
        'প্রিয় {{1}}, জানানো যাচ্ছে যে ছুটির কারণে {{2}} আগামী {{3}} তারিখে বন্ধ থাকবে। পরবর্তী কর্মদিবস থেকে নিয়মিত পরিষেবা পুনরায় চালু হবে।',
      footer_text: 'সহযোগিতার জন্য ধন্যবাদ',
      buttons: [{ type: 'QUICK_REPLY', text: 'পরবর্তী দিনের স্লট নিন' }],
      sample_values: { body: ['সুমন', 'আমাদের অফিস', '১৫ই আগস্ট'] },
    },
  },
  {
    name: 'service_availability_notice',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'service_announcement',
    en: {
      description: 'Notify customers about active counter hours or portal availability.',
      header_content: 'Service Availability Update',
      body_text:
        'Hello {{1}}, {{2}} is currently {{3}}. Reach out to us here if you would like to schedule or check details.',
      footer_text: 'Customer Assistance Desk',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Timings' }],
      sample_values: { body: ['Suman', 'online documentation service', 'open from 10 AM to 6 PM'] },
    },
    bn: {
      description: 'নির্দিষ্ট পরিষেবা বা কাউন্টারের প্রাপ্যতা ও সময়সূচি জানানোর বার্তা।',
      header_content: 'পরিষেবা সংক্রান্ত আপডেট',
      body_text:
        'নমস্কার {{1}}, বর্তমানে {{2}} পরিষেবাটি {{3}}। সময় নির্ধারণ বা বিস্তারিত জানতে এই মেসেজের উত্তর দিন।',
      footer_text: 'গ্রাহক সহায়তা ডেস্ক',
      buttons: [{ type: 'QUICK_REPLY', text: 'সময়সূচি জানুন' }],
      sample_values: { body: ['সুমন', 'অনলাইন ফর্ম ও নথি সহায়তা', 'সকাল ১০টা থেকে সন্ধ্যা ৬টা পর্যন্ত চালু'] },
    },
  },
  {
    name: 'customer_support_response',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'customer_support',
    en: {
      description: 'Acknowledge or respond to a customer support query outside the 24h window.',
      header_content: 'Support Update #{{1}}',
      body_text:
        'Hello {{1}}, regarding your support request {{2}}, our team shares the following update: {{3}}. Please let us know if you need more help.',
      footer_text: 'Support Team',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Issue Resolved' },
        { type: 'QUICK_REPLY', text: 'Need More Help' },
      ],
      sample_values: {
        header: ['SUP-108'],
        body: ['Suman', 'SUP-108', 'your query has been reviewed by our desk'],
      },
    },
    bn: {
      description: 'গ্রাহকের সাপোর্ট টিকিট বা প্রশ্নের জবাব ও সমাধান জানানোর বার্তা।',
      header_content: 'সাপোর্ট আপডেট #{{1}}',
      body_text:
        'নমস্কার {{1}}, আপনার অনুরোধ নম্বর {{2}}-এর বিষয়ে জানানো হচ্ছে: {{3}}। আরও কোনো সাহায্যের প্রয়োজন হলে নিচের বাটনে ট্যাপ করুন।',
      footer_text: 'গ্রাহক সহায়তা দল',
      buttons: [
        { type: 'QUICK_REPLY', text: 'সমাধান হয়েছে' },
        { type: 'QUICK_REPLY', text: 'আরও সাহায্য চাই' },
      ],
      sample_values: {
        header: ['SUP-108'],
        body: ['সুমন', 'SUP-108', 'আপনার অনুরোধটি যাচাই করা হয়েছে'],
      },
    },
  },
  {
    name: 'appointment_reminder',
    category: 'Utility',
    library_category: 'business_communication',
    template_kind: 'appointment_confirmation',
    en: {
      description: 'Remind customers ahead of a scheduled appointment or counter slot.',
      header_content: 'Appointment Reminder',
      body_text:
        'Hello {{1}}, this is a gentle reminder for your {{2}} scheduled on {{3}}. Please bring any required original documents.',
      footer_text: 'Reply to confirm or reschedule',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Confirm Visit' },
        { type: 'QUICK_REPLY', text: 'Reschedule' },
      ],
      sample_values: { body: ['Suman', 'consultation', 'Tomorrow at 11:00 AM'] },
    },
    bn: {
      description: 'নির্ধারিত অ্যাপয়েন্টমেন্ট বা সাক্ষাতের আগে গ্রাহককে মনে করিয়ে দেওয়ার বার্তা।',
      header_content: 'অ্যাপয়েন্টমেন্ট রিমাইন্ডার',
      body_text:
        'নমস্কার {{1}}, আগামী {{3}} তারিখে আপনার {{2}}-এর সময় নির্ধারিত রয়েছে। অনুগ্রহ করে প্রয়োজনীয় মূল কাগজপত্র সাথে নিয়ে আসবেন।',
      footer_text: 'নিশ্চিত করতে বা সময় বদলাতে উত্তর দিন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'নিশ্চিত করছি' },
        { type: 'QUICK_REPLY', text: 'সময় পরিবর্তন করুন' },
      ],
      sample_values: { body: ['সুমন', 'পরামর্শ সাক্ষাৎ', 'আগামীকাল সকাল ১১টা'] },
    },
  },

  // ==========================================================
  // B. Offers & Marketing (10 topics)
  // ==========================================================
  {
    name: 'special_discount_offer',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'offer_discount',
    en: {
      description: 'Promote a customizable special discount with an interactive copy-code button.',
      header_content: 'Special Offer for {{1}}',
      body_text:
        'Hi {{1}}, enjoy a special {{2}} benefit on {{3}} at our center. Mention your coupon code at billing or reply here.',
      footer_text: 'Terms and conditions apply',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Claim Offer' },
        { type: 'COPY_CODE', text: 'Copy Offer Code', example: 'SAVE10' },
      ],
      sample_values: {
        header: ['Valued Customer'],
        body: ['Suman', 'special', 'selected services'],
      },
    },
    bn: {
      description: 'গ্রাহকদের জন্য বিশেষ ছাড় বা অফারের প্রচারণামূলক বার্তা।',
      header_content: 'বিশেষ ছাড়ের অফার',
      body_text:
        'নমস্কার {{1}}, আমাদের কেন্দ্রে {{3}}-এর উপর পাচ্ছেন {{2}} বিশেষ সুবিধা। অফারটি নিতে নিচের কোডটি ব্যবহার করুন বা উত্তর দিন।',
      footer_text: 'শর্তাবলী প্রযোজ্য',
      buttons: [
        { type: 'QUICK_REPLY', text: 'অফারটি নিন' },
        { type: 'COPY_CODE', text: 'কোড কপি করুন', example: 'SAVE10' },
      ],
      sample_values: { body: ['সুমন', 'আকর্ষণীয়', 'নির্বাচিত পরিষেবা'] },
    },
  },
  {
    name: 'limited_time_offer',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'offer_discount',
    en: {
      description: 'Highlight an urgent limited-period promotional window.',
      header_content: 'Limited-Time Offer',
      body_text:
        'Hello {{1}}, our limited-period offer on {{2}} is available until {{3}}. Reach out soon so you do not miss out.',
      footer_text: 'Reply STOP to opt out of offers',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Get Offer Details' },
        { type: 'URL', text: 'Learn More', url: 'https://example.com/offer' },
      ],
      sample_values: { body: ['Suman', 'documentation packages', 'this Sunday'] },
    },
    bn: {
      description: 'সীমিত সময়ের জন্য প্রযোজ্য অফারের প্রচারণামূলক বার্তা।',
      header_content: 'সীমিত সময়ের অফার',
      body_text:
        'নমস্কার {{1}}, {{2}}-এর উপর আমাদের সীমিত সময়ের বিশেষ অফারটি আগামী {{3}} পর্যন্ত চলবে। সুবিধাটি পেতে আজই যোগাযোগ করুন।',
      footer_text: 'অফার বন্ধ করতে STOP লিখুন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'বিস্তারিত জানুন' },
        { type: 'URL', text: 'ভিজিট করুন', url: 'https://example.com/offer' },
      ],
      sample_values: { body: ['সুমন', 'সার্ভিস প্যাকেজ', 'আগামী রবিবার'] },
    },
  },
  {
    name: 'festival_offers',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'promotional',
    en: {
      description: 'Share warm festival wishes paired with a festive promotional offer.',
      header_content: 'Festive Greetings & Offer',
      body_text:
        'Warm {{2}} wishes to you, {{1}}! Celebrate this season with our festive {{3}} benefit. Message us to know more.',
      footer_text: 'Wishing you happiness and prosperity',
      buttons: [{ type: 'QUICK_REPLY', text: 'See Festive Offer' }],
      sample_values: { body: ['Suman', 'Durga Puja', 'festive privilege'] },
    },
    bn: {
      description: 'উৎসবের শুভেচ্ছা ও উৎসবকালীন বিশেষ অফার জানানোর বার্তা।',
      header_content: 'উৎসবের শুভেচ্ছা ও বিশেষ অফার',
      body_text:
        'প্রিয় {{1}}, আপনাকে জানাই {{2}}-এর আন্তরিক শুভেচ্ছা! এই আনন্দময় সময়ে {{3}} উপভোগ করতে আমাদের সাথে যোগাযোগ করুন।',
      footer_text: 'আপনার উৎসব আনন্দময় হোক',
      buttons: [{ type: 'QUICK_REPLY', text: 'অফার দেখুন' }],
      sample_values: { body: ['সুমন', 'শারদীয়া দুর্গাপূজা', 'উৎসবকালীন বিশেষ সুবিধা'] },
    },
  },
  {
    name: 'new_service_announcement',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'service_announcement',
    en: {
      description: 'Announce the launch of a new service at your center or business.',
      header_content: 'New Service Launched',
      body_text:
        'Hello {{1}}, we now offer {{2}} at {{3}}. Connect with us on WhatsApp to check required documents and get started.',
      footer_text: 'Ask us anything by replying here',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Book This Service' },
        { type: 'QUICK_REPLY', text: 'See Requirements' },
      ],
      sample_values: { body: ['Suman', 'MSME & Udyam assistance', 'our center'] },
    },
    bn: {
      description: 'আপনার প্রতিষ্ঠানে নতুন কোনো পরিষেবা চালুর ঘোষণা বার্তা।',
      header_content: 'নতুন পরিষেবা চালু হয়েছে',
      body_text:
        'নমস্কার {{1}}, এখন থেকে {{3}}-এ আপনি {{2}} পরিষেবাটি পাবেন। প্রয়োজনীয় নথি ও নিয়মাবলী জানতে আমাদের মেসেজ করুন।',
      footer_text: 'বিস্তারিত জানতে রিপ্লাই করুন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'বুকিং করুন' },
        { type: 'QUICK_REPLY', text: 'প্রয়োজনীয় নথি জানুন' },
      ],
      sample_values: { body: ['সুমন', 'উদ্যম ও ট্রেড লাইসেন্স সহায়তা', 'আমাদের কেন্দ্র'] },
    },
  },
  {
    name: 'promotional_campaign',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'promotional',
    en: {
      description: 'General campaign template for seasonal services or new launches.',
      header_content: 'Featured From {{1}}',
      body_text:
        'Hi {{1}}, discover {{2}} designed for {{3}}. Reply to get personalized guidance from our team today.',
      footer_text: 'Reply STOP to unsubscribe',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Interested' },
        { type: 'URL', text: 'Visit Website', url: 'https://example.com' },
      ],
      sample_values: {
        header: ['SR Services'],
        body: ['Suman', 'our streamlined digital desk', 'fast & reliable assistance'],
      },
    },
    bn: {
      description: 'সাধারণ প্রমোশনাল ক্যাম্পেইনের জন্য কাস্টমাইজযোগ্য বার্তা।',
      header_content: '{{1}}-এর বিশেষ ঘোষণা',
      body_text:
        'নমস্কার {{1}}, {{3}}-এর জন্য আমরা নিয়ে এসেছি {{2}}। আজই আমাদের টিমের সাথে কথা বলতে নিচের বাটনে ক্লিক করুন।',
      footer_text: 'বন্ধ করতে STOP লিখুন',
      buttons: [
        { type: 'QUICK_REPLY', text: 'আগ্রহী আছি' },
        { type: 'URL', text: 'ওয়েবসাইট দেখুন', url: 'https://example.com' },
      ],
      sample_values: {
        header: ['এসআর সার্ভিসেস'],
        body: ['সুমন', 'সহজ ও নির্ভরযোগ্য ডিজিটাল সহায়তা', 'আপনার প্রয়োজনীয় কাজের'],
      },
    },
  },
  {
    name: 'seasonal_offers',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'promotional',
    en: {
      description: 'Promote seasonal services or holiday-season discounts.',
      header_content: 'Seasonal Highlights',
      body_text:
        'Hello {{1}}, make the most of this {{2}} season with {{3}}. Reach out to our team before slots fill up.',
      footer_text: 'Limited slots available',
      buttons: [{ type: 'QUICK_REPLY', text: 'Check Availability' }],
      sample_values: { body: ['Suman', 'winter', 'priority service packages'] },
    },
    bn: {
      description: 'মৌসুমী বা বিশেষ সময়ের অফার ও প্যাকেজ জানানোর বার্তা।',
      header_content: 'মৌসুমী বিশেষ অফার',
      body_text:
        'নমস্কার {{1}}, এই {{2}} মৌসুমে উপভোগ করুন {{3}}। স্লট শেষ হওয়ার আগেই আমাদের সাথে যোগাযোগ করুন।',
      footer_text: 'সীমিত স্লট উপলব্ধ',
      buttons: [{ type: 'QUICK_REPLY', text: 'তথ্য নিন' }],
      sample_values: { body: ['সুমন', 'শীতকালীন', 'বিশেষ পরিষেবা প্যাকেজ'] },
    },
  },
  {
    name: 'customer_reengagement',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'promotional',
    en: {
      description: 'Reconnect warmly with customers who previously visited your business.',
      header_content: 'We Would Love To Help Again',
      body_text:
        'Hi {{1}}, it has been a while since we helped you with {{2}}. Whenever you need {{3}}, just drop us a message here.',
      footer_text: 'Always happy to serve you',
      buttons: [{ type: 'QUICK_REPLY', text: 'Start New Request' }],
      sample_values: { body: ['Suman', 'your paperwork', 'any online or office service'] },
    },
    bn: {
      description: 'পুরোনো গ্রাহকদের সাথে পুনরায় সংযোগ স্থাপনের বার্তা।',
      header_content: 'আপনার সাথে আবার যুক্ত হতে চাই',
      body_text:
        'নমস্কার {{1}}, অনেকদিন আগে আমরা আপনাকে {{2}}-এর বিষয়ে সহায়তা করেছিলাম। ভবিষ্যতে {{3}} প্রয়োজন হলে সরাসরি এখানে মেসেজ করতে পারেন।',
      footer_text: 'সবসময় আপনার পাশে আছি',
      buttons: [{ type: 'QUICK_REPLY', text: 'নতুন অনুরোধ জানান' }],
      sample_values: { body: ['সুমন', 'নথিপত্রের কাজে', 'যেকোনো অনলাইন পরিষেবা'] },
    },
  },
  {
    name: 'exclusive_customer_offer',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'offer_discount',
    en: {
      description: 'Reward loyal or VIP customers with an exclusive privilege code.',
      header_content: 'Exclusive For {{1}}',
      body_text:
        'Dear {{1}}, as a valued customer of {{2}}, you have unlocked an exclusive {{3}} benefit. Reply to redeem it at our desk.',
      footer_text: 'Exclusively for our registered customers',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Redeem Benefit' },
        { type: 'COPY_CODE', text: 'Copy Code', example: 'VIPCARE' },
      ],
      sample_values: {
        header: ['Valued Member'],
        body: ['Suman', 'SR Center', 'loyalty'],
      },
    },
    bn: {
      description: 'নিয়মিত ও বিশ্বস্ত গ্রাহকদের জন্য এক্সক্লুসিভ অফার ও কোড বার্তা।',
      header_content: 'আপনার জন্য বিশেষ অফার',
      body_text:
        'প্রিয় {{1}}, {{2}}-এর একজন বিশেষ গ্রাহক হিসেবে আপনার জন্য রয়েছে {{3}} সুবিধা। সুবিধাটি নিতে নিচের কোডটি ব্যবহার করুন বা উত্তর দিন।',
      footer_text: 'শুধুমাত্র আমাদের নিবন্ধিত গ্রাহকদের জন্য',
      buttons: [
        { type: 'QUICK_REPLY', text: 'অফার গ্রহণ করুন' },
        { type: 'COPY_CODE', text: 'কোড কপি করুন', example: 'VIPCARE' },
      ],
      sample_values: { body: ['সুমন', 'এসআর কেন্দ্র', 'লয়ালটি'] },
    },
  },
  {
    name: 'service_package_promotion',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'promotional',
    en: {
      description: 'Promote bundled service packages customized for your business.',
      header_content: 'Service Bundle Available',
      body_text:
        'Hello {{1}}, save effort with our {{2}} package covering {{3}}. Message us to customize a plan for your requirements.',
      footer_text: 'Customized to your needs',
      buttons: [{ type: 'QUICK_REPLY', text: 'Request Details' }],
      sample_values: { body: ['Suman', 'Business Compliance', 'registration & documentation'] },
    },
    bn: {
      description: 'একাধিক পরিষেবার সমন্বিত প্যাকেজ বা বান্ডিল প্রচারের বার্তা।',
      header_content: 'বিশেষ সার্ভিস প্যাকেজ',
      body_text:
        'নমস্কার {{1}}, আমাদের {{2}} প্যাকেজের মাধ্যমে {{3}} আরও সহজে করিয়ে নিন। আপনার প্রয়োজন অনুযায়ী বিস্তারিত জানতে উত্তর দিন।',
      footer_text: 'আপনার প্রয়োজন অনুযায়ী পরিষেবা',
      buttons: [{ type: 'QUICK_REPLY', text: 'বিস্তারিত জানতে চাই' }],
      sample_values: { body: ['সুমন', 'সম্পূর্ণ নথি সহায়তা', 'রেজিস্ট্রেশন ও ফর্ম ফিলাপ'] },
    },
  },
  {
    name: 'discount_expiry_reminder',
    category: 'Marketing',
    library_category: 'offers_marketing',
    template_kind: 'offer_discount',
    en: {
      description: 'Remind customers before their promotional offer validity ends.',
      header_content: 'Offer Ending Soon',
      body_text:
        'Hi {{1}}, your {{2}} offer is valid until {{3}}. Reply now if you would like to reserve it before it closes.',
      footer_text: 'Reply STOP to opt out',
      buttons: [{ type: 'QUICK_REPLY', text: 'Reserve Offer' }],
      sample_values: { body: ['Suman', 'promotional', 'tomorrow evening'] },
    },
    bn: {
      description: 'অফারের মেয়াদ শেষ হওয়ার আগে গ্রাহককে শেষ মুহূর্তের রিমাইন্ডার বার্তা।',
      header_content: 'অফারের মেয়াদ শীঘ্রই শেষ হচ্ছে',
      body_text:
        'নমস্কার {{1}}, আপনার {{2}} অফারটি {{3}} পর্যন্ত প্রযোজ্য রয়েছে। সময় শেষ হওয়ার আগে সুবিধাটি বুক করতে উত্তর দিন।',
      footer_text: 'বন্ধ করতে STOP লিখুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'এখনই বুক করুন' }],
      sample_values: { body: ['সুমন', 'বিশেষ ছাড়', 'আগামীকাল সন্ধ্যা'] },
    },
  },

  // ==========================================================
  // C. Payment & Transaction (8 topics)
  // ==========================================================
  {
    name: 'payment_reminder',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Friendly reminder for an upcoming or scheduled invoice payment.',
      header_content: 'Payment Reminder',
      body_text:
        'Hello {{1}}, this is a reminder regarding invoice {{2}} of {{3}}. Kindly complete the payment at your convenience and share confirmation.',
      footer_text: 'Ignore if already paid',
      buttons: [{ type: 'QUICK_REPLY', text: 'Already Paid' }],
      sample_values: { body: ['Suman', 'INV-1042', '₹1,200'] },
    },
    bn: {
      description: 'নির্ধারিত পেমেন্ট বা বিল পরিশোধের জন্য ভদ্র রিমাইন্ডার বার্তা।',
      header_content: 'পেমেন্ট রিমাইন্ডার',
      body_text:
        'নমস্কার {{1}}, আপনার বিল নম্বর {{2}} (পরিমাণ: {{3}})-এর পেমেন্ট সংক্রান্ত রিমাইন্ডার পাঠানো হলো। সুবিধামতো পরিশোধ করে স্ক্রিনশট শেয়ার করুন।',
      footer_text: 'ইতিমধ্যেই পরিশোধ করে থাকলে উপেক্ষা করুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'পরিশোধ করেছি' }],
      sample_values: { body: ['সুমন', 'INV-1042', '₹১,২০০'] },
    },
  },
  {
    name: 'payment_confirmation',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Confirm receipt of customer payment with reference number and amount.',
      header_content: 'Payment Received',
      body_text:
        'Thank you, {{1}}! We have received your payment of {{2}} towards reference {{3}}. Please retain this message as confirmation.',
      footer_text: 'Thank you for your prompt payment',
      buttons: [{ type: 'QUICK_REPLY', text: 'Need Receipt' }],
      sample_values: { body: ['Suman', '₹1,200', 'INV-1042'] },
    },
    bn: {
      description: 'গ্রাহকের কাছ থেকে পেমেন্ট পাওয়ার পর প্রাপ্তি স্বীকার ও নিশ্চিতকরণ বার্তা।',
      header_content: 'পেমেন্ট গৃহীত হয়েছে',
      body_text:
        'ধন্যবাদ {{1}}! রেফারেন্স নম্বর {{3}}-এর বিপরীতে আপনার {{2}} পেমেন্ট সফলভাবে গৃহীত হয়েছে। প্রমাণ হিসেবে এই মেসেজটি সংরক্ষণ করুন।',
      footer_text: 'সময়মতো পরিশোধের জন্য ধন্যবাদ',
      buttons: [{ type: 'QUICK_REPLY', text: 'রসিদ প্রয়োজন' }],
      sample_values: { body: ['সুমন', '₹১,২০০', 'INV-1042'] },
    },
  },
  {
    name: 'pending_payment_notice',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Notify a customer politely about an outstanding balance.',
      header_content: 'Pending Balance Notice',
      body_text:
        'Dear {{1}}, a balance of {{2}} is currently pending against {{3}}. Kindly clear the amount or contact us if you need billing details.',
      footer_text: 'Billing & Accounts Desk',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Send Payment Link' },
        { type: 'QUICK_REPLY', text: 'Already Cleared' },
      ],
      sample_values: { body: ['Suman', '₹850', 'Order #409'] },
    },
    bn: {
      description: 'বকেয়া পেমেন্ট বা অবশিষ্ট পাওনা সম্পর্কে গ্রাহককে অবহিত করার বার্তা।',
      header_content: 'বকেয়া পেমেন্টের বিজ্ঞপ্তি',
      body_text:
        'প্রিয় {{1}}, {{3}}-এর বিপরীতে {{2}} বকেয়া রয়েছে। অনুগ্রহ করে বকেয়া পরিশোধ করুন অথবা বিলের বিস্তারিত জানতে যোগাযোগ করুন।',
      footer_text: 'হিসাব ও বিলিং বিভাগ',
      buttons: [
        { type: 'QUICK_REPLY', text: 'পেমেন্ট তথ্য দিন' },
        { type: 'QUICK_REPLY', text: 'পরিশোধ করা হয়েছে' },
      ],
      sample_values: { body: ['সুমন', '₹৮৫০', 'অর্ডার #৪০৯'] },
    },
  },
  {
    name: 'advance_payment_request',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Request an agreed advance deposit before initiating service processing.',
      header_content: 'Advance Payment Request',
      body_text:
        'Hello {{1}}, to initiate {{2}}, kindly complete the advance payment of {{3}} and reply with confirmation so we can proceed.',
      footer_text: 'Proceeds begin after confirmation',
      buttons: [{ type: 'QUICK_REPLY', text: 'Shared Payment Proof' }],
      sample_values: { body: ['Suman', 'your service booking', '₹500'] },
    },
    bn: {
      description: 'কাজ শুরু করার আগে সম্মত অগ্রিম পেমেন্টের অনুরোধ বার্তা।',
      header_content: 'অগ্রিম পেমেন্টের অনুরোধ',
      body_text:
        'নমস্কার {{1}}, {{2}} শুরু করার জন্য অনুগ্রহ করে {{3}} অগ্রিম পরিশোধ করে পেমেন্টের প্রমাণ এখানে শেয়ার করুন।',
      footer_text: 'নিশ্চিত হওয়ার পর কাজ শুরু হবে',
      buttons: [{ type: 'QUICK_REPLY', text: 'পেমেন্ট করেছি' }],
      sample_values: { body: ['সুমন', 'আপনার বুকিং', '₹৫০০'] },
    },
  },
  {
    name: 'invoice_notification',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Send invoice number, total amount, and billing reference to a customer.',
      header_content: 'Invoice #{{1}} Generated',
      body_text:
        'Hello {{1}}, your invoice {{2}} for {{3}} has been generated. Please let us know if you need a PDF copy.',
      footer_text: 'Thank you for your business',
      buttons: [{ type: 'QUICK_REPLY', text: 'Send Invoice Copy' }],
      sample_values: {
        header: ['INV-882'],
        body: ['Suman', 'INV-882', '₹1,500'],
      },
    },
    bn: {
      description: 'নতুন ইনভয়েস বা বিল তৈরি হওয়ার পর নম্বর ও পরিমাণসহ বার্তা।',
      header_content: 'ইনভয়েস #{{1}} প্রস্তুত',
      body_text:
        'নমস্কার {{1}}, আপনার ইনভয়েস নম্বর {{2}} (মোট: {{3}}) তৈরি হয়েছে। পিডিএফ কপি বা বিস্তারিত জানতে উত্তর দিন।',
      footer_text: 'আমাদের সাথে লেনদেনের জন্য ধন্যবাদ',
      buttons: [{ type: 'QUICK_REPLY', text: 'ইনভয়েস কপি পাঠান' }],
      sample_values: {
        header: ['INV-882'],
        body: ['সুমন', 'INV-882', '₹১,৫০০'],
      },
    },
  },
  {
    name: 'transaction_confirmation',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Confirm a completed financial or portal fee transaction with TXN ID.',
      header_content: 'Transaction Confirmed',
      body_text:
        'Dear {{1}}, your transaction {{2}} of {{3}} has been recorded successfully. Contact us if you have any questions.',
      footer_text: 'Keep transaction ID for reference',
      buttons: [{ type: 'QUICK_REPLY', text: 'View Summary' }],
      sample_values: { body: ['Suman', 'TXN-99412', '₹750'] },
    },
    bn: {
      description: 'লেনদেন সম্পন্ন হওয়ার পর ট্রানজ্যাকশন আইডিসহ নিশ্চিতকরণ বার্তা।',
      header_content: 'লেনদেন সফল হয়েছে',
      body_text:
        'প্রিয় {{1}}, {{3}} পরিমাণের আপনার লেনদেন (আইডি: {{2}}) সফলভাবে সম্পন্ন হয়েছে। যেকোনো প্রশ্নে আমাদের সাথে যোগাযোগ করুন।',
      footer_text: 'ভবিষ্যতের জন্য আইডিটি সংরক্ষণ করুন',
      buttons: [{ type: 'QUICK_REPLY', text: 'বিস্তারিত দেখুন' }],
      sample_values: { body: ['সুমন', 'TXN-99412', '₹৭৫০'] },
    },
  },
  {
    name: 'refund_notification',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Inform customer that a refund has been initiated or processed.',
      header_content: 'Refund Update',
      body_text:
        'Hello {{1}}, a refund of {{2}} for reference {{3}} has been processed via your payment channel. Please check your statement and let us know.',
      footer_text: 'Accounts Support Desk',
      buttons: [{ type: 'QUICK_REPLY', text: 'Contact Accounts' }],
      sample_values: { body: ['Suman', '₹500', 'REF-310'] },
    },
    bn: {
      description: 'গ্রাহকের রিফান্ড বা অর্থ ফেরত প্রক্রিয়াকরণের আপডেট বার্তা।',
      header_content: 'রিফান্ড সংক্রান্ত আপডেট',
      body_text:
        'নমস্কার {{1}}, রেফারেন্স {{3}}-এর বিপরীতে আপনার {{2}} রিফান্ড প্রক্রিয়া সম্পন্ন করা হয়েছে। অনুগ্রহ করে আপনার অ্যাকাউন্ট স্টেটমেন্ট যাচাই করুন।',
      footer_text: 'হিসাব সহায়তা ডেস্ক',
      buttons: [{ type: 'QUICK_REPLY', text: 'সহায়তা নিন' }],
      sample_values: { body: ['সুমন', '₹৫০০', 'REF-310'] },
    },
  },
  {
    name: 'payment_due_reminder',
    category: 'Utility',
    library_category: 'payment_transaction',
    template_kind: 'payment_reminder',
    en: {
      description: 'Alert customers when an invoice due date is approaching.',
      header_content: 'Payment Due on {{1}}',
      body_text:
        'Hi {{1}}, please note that payment of {{2}} is due on {{3}}. Kindly clear it on time to avoid any service pause.',
      footer_text: 'Thank you for paying on time',
      buttons: [{ type: 'QUICK_REPLY', text: 'Pay Now' }],
      sample_values: {
        header: ['20 Dec'],
        body: ['Suman', '₹1,000', '20 Dec'],
      },
    },
    bn: {
      description: 'বিল পরিশোধের শেষ তারিখ নিকটবর্তী হলে গ্রাহককে অবহিত করার বার্তা।',
      header_content: 'পেমেন্টের শেষ তারিখ {{1}}',
      body_text:
        'নমস্কার {{1}}, আপনার {{2}} পেমেন্টের নির্ধারিত শেষ তারিখ {{3}}। নিরবচ্ছিন্ন পরিষেবার জন্য অনুগ্রহ করে সময়ের মধ্যে পরিশোধ করুন।',
      footer_text: 'সময়মতো পরিশোধের জন্য ধন্যবাদ',
      buttons: [{ type: 'QUICK_REPLY', text: 'পেমেন্ট তথ্য নিন' }],
      sample_values: {
        header: ['২০শে ডিসেম্বর'],
        body: ['সুমন', '₹১,০০০', '২০শে ডিসেম্বর'],
      },
    },
  },
];

export const GENERAL_LIBRARY_TEMPLATES = buildBilingualEntries(GENERAL_TOPICS);
