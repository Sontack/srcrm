import type {
  MessageTemplate,
  TemplateButton,
  TemplateSampleValues,
  WhatsAppLibraryCategory,
  WhatsAppTemplateKind,
} from '@/types';

export interface LibraryCategoryMeta {
  id: WhatsAppLibraryCategory;
  label: string;
  shortLabel: string;
  description: string;
}

export const WHATSAPP_LIBRARY_CATEGORIES: LibraryCategoryMeta[] = [
  {
    id: 'business_communication',
    label: 'A. Business & Customer Communication',
    shortLabel: 'Business Comm.',
    description: 'Welcome, onboarding, announcements, holidays & support responses.',
  },
  {
    id: 'offers_marketing',
    label: 'B. Offers & Marketing',
    shortLabel: 'Offers & Marketing',
    description: 'Promotions, festival campaigns, discount codes & re-engagement.',
  },
  {
    id: 'payment_transaction',
    label: 'C. Payment & Transaction',
    shortLabel: 'Payments & Invoices',
    description: 'Payment reminders, confirmations, invoices, dues & refunds.',
  },
  {
    id: 'government_services',
    label: 'D. Government & Online Services',
    shortLabel: 'Govt & Online Services',
    description: 'PAN, Aadhaar, Voter, Ration, Certificates & Central/State citizen services.',
  },
  {
    id: 'application_updates',
    label: 'E. Application & Document Updates',
    shortLabel: 'Application Updates',
    description: 'Document checklists, verification, status tracking & certificate pickup.',
  },
  {
    id: 'appointment_booking',
    label: 'F. Appointment & Booking',
    shortLabel: 'Appointments',
    description: 'Confirmations, rescheduling, cancellations, visit reminders & delivery.',
  },
  {
    id: 'customer_relationship',
    label: 'G. Customer Relationship',
    shortLabel: 'Relationship',
    description: 'Follow-ups, returning customer offers, renewals & birthday wishes.',
  },
];

export interface ReadyMadeTemplateEntry {
  name: string;
  language: 'en_US' | 'bn';
  category: MessageTemplate['category'];
  library_category: WhatsAppLibraryCategory;
  template_kind: WhatsAppTemplateKind;
  description: string;
  header_type?: 'text';
  header_content?: string;
  body_text: string;
  footer_text?: string;
  buttons: TemplateButton[];
  sample_values: TemplateSampleValues;
}

interface BilingualLocaleCopy {
  description: string;
  header_content?: string;
  body_text: string;
  footer_text?: string;
  buttons: TemplateButton[];
  sample_values: TemplateSampleValues;
}

export interface BilingualTopicInput {
  name: string;
  category: MessageTemplate['category'];
  library_category: WhatsAppLibraryCategory;
  template_kind: WhatsAppTemplateKind;
  en: BilingualLocaleCopy;
  bn: BilingualLocaleCopy;
}

/**
 * Expand a bilingual topic definition into synchronized English (`en_US`)
 * and Bengali (`bn`) template entries sharing the canonical Meta template key.
 */
export function buildBilingualEntries(
  topics: BilingualTopicInput[],
): ReadyMadeTemplateEntry[] {
  const entries: ReadyMadeTemplateEntry[] = [];
  for (const topic of topics) {
    entries.push({
      name: topic.name,
      language: 'en_US',
      category: topic.category,
      library_category: topic.library_category,
      template_kind: topic.template_kind,
      description: topic.en.description,
      ...(topic.en.header_content
        ? { header_type: 'text', header_content: topic.en.header_content }
        : {}),
      body_text: topic.en.body_text,
      ...(topic.en.footer_text ? { footer_text: topic.en.footer_text } : {}),
      buttons: topic.en.buttons,
      sample_values: topic.en.sample_values,
    });
    entries.push({
      name: topic.name,
      language: 'bn',
      category: topic.category,
      library_category: topic.library_category,
      template_kind: topic.template_kind,
      description: topic.bn.description,
      ...(topic.bn.header_content
        ? { header_type: 'text', header_content: topic.bn.header_content }
        : {}),
      body_text: topic.bn.body_text,
      ...(topic.bn.footer_text ? { footer_text: topic.bn.footer_text } : {}),
      buttons: topic.bn.buttons,
      sample_values: topic.bn.sample_values,
    });
  }
  return entries;
}
