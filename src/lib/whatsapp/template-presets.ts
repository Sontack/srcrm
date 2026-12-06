import type {
  MessageTemplate,
  TemplateButton,
  TemplateHeaderLocation,
  TemplateSampleValues,
  WhatsAppTemplateKind,
} from '@/types';

export interface TemplateBlueprint {
  kind: WhatsAppTemplateKind;
  label: string;
  description: string;
  suggestedCategory: MessageTemplate['category'];
  suggestedName: string;
  header_type: MessageTemplate['header_type'] | 'none';
  header_content?: string;
  header_location?: TemplateHeaderLocation | null;
  body_text: string;
  footer_text?: string;
  buttons: TemplateButton[];
  sample_values: TemplateSampleValues;
}

export const WHATSAPP_TEMPLATE_KIND_META: Record<
  WhatsAppTemplateKind,
  { label: string; badgeClass: string }
> = {
  standard: {
    label: 'Text / Standard',
    badgeClass: 'bg-slate-500/10 text-slate-300 border-slate-500/20',
  },
  promotional: {
    label: 'Promotional',
    badgeClass: 'bg-purple-500/10 text-purple-300 border-purple-500/20',
  },
  offer_discount: {
    label: 'Offer & Discount',
    badgeClass: 'bg-pink-500/10 text-pink-300 border-pink-500/20',
  },
  service_announcement: {
    label: 'Service Announcement',
    badgeClass: 'bg-sky-500/10 text-sky-300 border-sky-500/20',
  },
  document_requirement: {
    label: 'Document Requirement',
    badgeClass: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
  },
  payment_reminder: {
    label: 'Payment Reminder',
    badgeClass: 'bg-orange-500/10 text-orange-300 border-orange-500/20',
  },
  appointment_confirmation: {
    label: 'Appointment Confirmation',
    badgeClass: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  },
  order_booking: {
    label: 'Order & Booking',
    badgeClass: 'bg-blue-500/10 text-blue-300 border-blue-500/20',
  },
  customer_support: {
    label: 'Customer Support',
    badgeClass: 'bg-teal-500/10 text-teal-300 border-teal-500/20',
  },
  media_image: {
    label: 'Image Header',
    badgeClass: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20',
  },
  media_video: {
    label: 'Video Header',
    badgeClass: 'bg-violet-500/10 text-violet-300 border-violet-500/20',
  },
  media_document: {
    label: 'Document / PDF Header',
    badgeClass: 'bg-yellow-500/10 text-yellow-300 border-yellow-500/20',
  },
  location_interactive: {
    label: 'Location & Interactive',
    badgeClass: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20',
  },
};

export const WHATSAPP_TEMPLATE_BLUEPRINTS: TemplateBlueprint[] = [
  {
    kind: 'standard',
    label: 'Text Message',
    description: 'Clean utility notification with dynamic customer & update variables.',
    suggestedCategory: 'Utility',
    suggestedName: 'general_customer_update',
    header_type: 'text',
    header_content: 'Account Update',
    body_text: 'Hello {{1}}, thank you for contacting {{2}}. Your reference number is {{3}}.',
    footer_text: 'Reply to this message if you need assistance.',
    buttons: [{ type: 'QUICK_REPLY', text: 'Need Help' }],
    sample_values: { body: ['Suman', 'SR CRM', 'REF-2048'] },
  },
  {
    kind: 'promotional',
    label: 'Promotional Campaign',
    description: 'Drive awareness and engagement with quick replies and a store CTA link.',
    suggestedCategory: 'Marketing',
    suggestedName: 'seasonal_promo_campaign',
    header_type: 'text',
    header_content: 'Special Season Highlight',
    body_text:
      'Hi {{1}}, our new {{2}} collection is live! Enjoy priority benefits available until {{3}}.',
    footer_text: 'Reply STOP to opt out of promotional messages.',
    buttons: [
      { type: 'QUICK_REPLY', text: 'See Highlights' },
      { type: 'URL', text: 'Explore Now', url: 'https://example.com/offers' },
    ],
    sample_values: { body: ['Suman', 'Festive', 'Sunday'] },
  },
  {
    kind: 'offer_discount',
    label: 'Offer & Discount Code',
    description: 'Includes a one-tap Copy Code button plus shop CTA.',
    suggestedCategory: 'Marketing',
    suggestedName: 'exclusive_discount_offer',
    header_type: 'text',
    header_content: 'Limited-Time {{1}} Off',
    body_text:
      'Hello {{1}}, unlock {{2}} off your next order with code {{3}}. Valid through {{4}}.',
    footer_text: 'Terms apply.',
    buttons: [
      { type: 'COPY_CODE', text: 'Copy Offer Code', example: 'SAVE20' },
      { type: 'URL', text: 'Redeem Offer', url: 'https://example.com/redeem' },
    ],
    sample_values: { header: ['20%'], body: ['Suman', '20%', 'SAVE20', '31 Dec'] },
  },
  {
    kind: 'service_announcement',
    label: 'Service Announcement',
    description: 'Communicate schedule updates, new services, or maintenance windows.',
    suggestedCategory: 'Utility',
    suggestedName: 'service_announcement_notice',
    header_type: 'text',
    header_content: 'Important Service Update',
    body_text:
      'Dear {{1}}, please note that {{2}} will take place on {{3}}. Contact us if you have questions.',
    footer_text: 'Customer Service Desk',
    buttons: [{ type: 'PHONE_NUMBER', text: 'Call Support', phone_number: '+919800000000' }],
    sample_values: { body: ['Suman', 'branch hours expansion', 'Monday at 10:00 AM'] },
  },
  {
    kind: 'document_requirement',
    label: 'Document Requirement',
    description: 'Request KYC, invoice, or verification documents with clear status tracking.',
    suggestedCategory: 'Utility',
    suggestedName: 'document_submission_request',
    header_type: 'text',
    header_content: 'Action Required: Document Needed',
    body_text:
      'Hello {{1}}, to complete request {{2}}, please share your {{3}} before {{4}}.',
    footer_text: 'Reply directly here with a clear photo or PDF.',
    buttons: [
      { type: 'QUICK_REPLY', text: 'Uploading Now' },
      { type: 'QUICK_REPLY', text: 'Need Extension' },
    ],
    sample_values: { body: ['Suman', 'APP-902', 'address proof', 'Friday 5 PM'] },
  },
  {
    kind: 'payment_reminder',
    label: 'Payment Reminder',
    description: 'Invoice due reminder with secure payment link and billing support.',
    suggestedCategory: 'Utility',
    suggestedName: 'payment_due_reminder',
    header_type: 'text',
    header_content: 'Payment Reminder',
    body_text:
      'Hi {{1}}, invoice {{2}} for {{3}} is due on {{4}}. Please complete payment at your convenience.',
    footer_text: 'Ignore if already paid.',
    buttons: [
      { type: 'URL', text: 'Pay Invoice', url: 'https://example.com/pay/{{1}}', example: 'INV-101' },
      { type: 'QUICK_REPLY', text: 'Already Paid' },
    ],
    sample_values: { body: ['Suman', 'INV-101', '₹2,500', '15 Dec'] },
  },
  {
    kind: 'appointment_confirmation',
    label: 'Appointment Confirmation',
    description: 'Confirm bookings with quick reschedule or cancel interactive replies.',
    suggestedCategory: 'Utility',
    suggestedName: 'appointment_confirmation_msg',
    header_type: 'text',
    header_content: 'Appointment Confirmed',
    body_text:
      'Hello {{1}}, your appointment for {{2}} is confirmed on {{3}} at {{4}}.',
    footer_text: 'Please arrive 10 minutes early.',
    buttons: [
      { type: 'QUICK_REPLY', text: 'Confirm' },
      { type: 'QUICK_REPLY', text: 'Reschedule' },
    ],
    sample_values: { body: ['Suman', 'Consultation', '18 Dec', '11:30 AM'] },
  },
  {
    kind: 'order_booking',
    label: 'Order & Booking Update',
    description: 'Track shipment, dispatch, or reservation milestones in real time.',
    suggestedCategory: 'Utility',
    suggestedName: 'order_status_notification',
    header_type: 'text',
    header_content: 'Order Update #{{1}}',
    body_text:
      'Hi {{1}}, your order {{2}} is now {{3}}. Expected delivery: {{4}}.',
    footer_text: 'Thank you for choosing us.',
    buttons: [
      { type: 'URL', text: 'Track Order', url: 'https://example.com/track/{{1}}', example: 'ORD-442' },
    ],
    sample_values: { header: ['ORD-442'], body: ['Suman', 'ORD-442', 'Out for delivery', 'Today by 6 PM'] },
  },
  {
    kind: 'customer_support',
    label: 'Customer Support Follow-up',
    description: 'Ticket resolution check-in with fast feedback & callback options.',
    suggestedCategory: 'Utility',
    suggestedName: 'support_ticket_followup',
    header_type: 'text',
    header_content: 'Support Ticket #{{1}}',
    body_text:
      'Hello {{1}}, we have updated your support request {{2}}: {{3}}. Did this resolve your issue?',
    footer_text: 'Our team is happy to help anytime.',
    buttons: [
      { type: 'QUICK_REPLY', text: 'Yes, Resolved' },
      { type: 'QUICK_REPLY', text: 'Need More Help' },
    ],
    sample_values: { header: ['SUP-77'], body: ['Suman', 'SUP-77', 'Address updated successfully'] },
  },
  {
    kind: 'media_image',
    label: 'Image Header Template',
    description: 'Rich product or banner JPEG/PNG header with promotional copy.',
    suggestedCategory: 'Marketing',
    suggestedName: 'featured_image_announcement',
    header_type: 'image',
    body_text:
      'Hello {{1}}, take a look at our featured {{2}} update now available for you!',
    footer_text: 'Tap below for details.',
    buttons: [{ type: 'URL', text: 'View Details', url: 'https://example.com/featured' }],
    sample_values: { body: ['Suman', 'product launch'] },
  },
  {
    kind: 'media_video',
    label: 'Video Header Template',
    description: 'Short MP4 video showcase header with customer walkthrough copy.',
    suggestedCategory: 'Marketing',
    suggestedName: 'video_showcase_template',
    header_type: 'video',
    body_text:
      'Hi {{1}}, watch this quick preview of {{2}} and reply with any questions.',
    footer_text: 'Thank you for watching.',
    buttons: [{ type: 'QUICK_REPLY', text: 'Tell Me More' }],
    sample_values: { body: ['Suman', 'our new service'] },
  },
  {
    kind: 'media_document',
    label: 'Document / PDF Header',
    description: 'Send brochures, invoices, receipts, or schedules as PDF headers.',
    suggestedCategory: 'Utility',
    suggestedName: 'document_attachment_notice',
    header_type: 'document',
    body_text:
      'Hello {{1}}, please review the attached document for {{2}} (Ref: {{3}}).',
    footer_text: 'Keep this copy for your records.',
    buttons: [{ type: 'PHONE_NUMBER', text: 'Call Office', phone_number: '+919800000000' }],
    sample_values: { body: ['Suman', 'your quotation', 'QT-310'] },
  },
  {
    kind: 'location_interactive',
    label: 'Location & Interactive Buttons',
    description: 'Share pickup/store location pin header paired with interactive buttons.',
    suggestedCategory: 'Utility',
    suggestedName: 'pickup_location_update',
    header_type: 'location',
    header_location: {
      latitude: 22.5726,
      longitude: 88.3639,
      name: 'Main Service Center',
      address: 'Satyanarayanpur Market Road',
    },
    body_text:
      'Hello {{1}}, your order {{2}} is ready at our location shown above. Let us know when you visit!',
    footer_text: 'Open Mon–Sat, 10 AM – 7 PM',
    buttons: [
      { type: 'QUICK_REPLY', text: 'On My Way' },
      { type: 'PHONE_NUMBER', text: 'Call Desk', phone_number: '+919800000000' },
    ],
    sample_values: { body: ['Suman', 'ORD-512'] },
  },
];

export function buildTemplateSnapshot(
  template: Partial<MessageTemplate>,
): Record<string, unknown> {
  return {
    name: template.name ?? '',
    category: template.category ?? 'Utility',
    language: template.language ?? 'en_US',
    template_kind: template.template_kind ?? 'standard',
    library_category: template.library_category ?? null,
    description: template.description ?? null,
    is_library_template: template.is_library_template ?? false,
    header_type: template.header_type ?? null,
    header_content: template.header_content ?? null,
    header_media_url: template.header_media_url ?? null,
    header_location: template.header_location ?? null,
    body_text: template.body_text ?? '',
    footer_text: template.footer_text ?? null,
    buttons: template.buttons ?? [],
    sample_values: template.sample_values ?? {},
    variables_meta: template.variables_meta ?? [],
    components_json: template.components_json ?? null,
    rejection_reason: template.rejection_reason ?? null,
  };
}
