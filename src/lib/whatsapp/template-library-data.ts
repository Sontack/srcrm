import { GENERAL_LIBRARY_TEMPLATES } from './template-library-general';
import { GOV_AND_OPS_LIBRARY_TEMPLATES } from './template-library-gov-ops';
import type { ReadyMadeTemplateEntry } from './template-library-types';

export {
  WHATSAPP_LIBRARY_CATEGORIES,
  type LibraryCategoryMeta,
  type ReadyMadeTemplateEntry,
} from './template-library-types';

/**
 * Complete bilingual (English en_US + Bengali bn) catalog of 74 business &
 * citizen-service template topics (148 ready-to-edit WhatsApp templates).
 */
export const WHATSAPP_TEMPLATE_LIBRARY: ReadyMadeTemplateEntry[] = [
  ...GENERAL_LIBRARY_TEMPLATES,
  ...GOV_AND_OPS_LIBRARY_TEMPLATES,
];
