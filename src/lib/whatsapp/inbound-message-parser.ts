import type {
  ContentType,
  Message,
  MessageMetadata,
  WhatsAppOrderItem,
  WhatsAppSharedContact,
} from '@/types';

export interface MetaMessageError {
  code?: number;
  title?: string;
  message?: string;
  error_data?: { details?: string };
}

export interface IncomingWhatsAppMessage {
  id: string;
  from?: string;
  to?: string;
  from_user_id?: string;
  from_parent_user_id?: string;
  to_user_id?: string;
  timestamp: string;
  type: string;
  text?: { body?: string };
  image?: { id?: string; mime_type?: string; caption?: string; sha256?: string };
  video?: { id?: string; mime_type?: string; caption?: string; sha256?: string };
  document?: {
    id?: string;
    mime_type?: string;
    filename?: string;
    caption?: string;
    sha256?: string;
  };
  audio?: { id?: string; mime_type?: string; voice?: boolean; sha256?: string };
  voice?: { id?: string; mime_type?: string; voice?: boolean };
  sticker?: { id?: string; mime_type?: string; animated?: boolean; sha256?: string };
  location?: {
    latitude?: number;
    longitude?: number;
    name?: string;
    address?: string;
    url?: string;
  };
  contacts?: WhatsAppSharedContact[];
  order?: {
    catalog_id?: string;
    text?: string;
    product_items?: WhatsAppOrderItem[];
  };
  system?: {
    body?: string;
    type?: string;
    identity?: string;
    wa_id?: string;
    new_wa_id?: string;
  };
  referral?: {
    source_url?: string;
    source_id?: string;
    source_type?: string;
    headline?: string;
    body?: string;
  };
  reaction?: { message_id?: string; emoji?: string };
  interactive?: {
    type?: 'button_reply' | 'list_reply' | 'nfm_reply' | string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
    nfm_reply?: { name?: string; body?: string; response_json?: string };
  };
  button?: { text?: string; payload?: string };
  context?: {
    id?: string;
    from?: string;
    forwarded?: boolean;
    frequently_forwarded?: boolean;
    referred_product?: {
      catalog_id?: string;
      product_retailer_id?: string;
    };
  };
  /** Verified Meta message edit envelope (e.g. smb_message_echoes / edit event) */
  edit?: {
    original_message_id?: string;
    message_id?: string;
    text?: { body?: string };
    body?: string;
  };
  /** Verified Meta message revoke / delete-for-everyone envelope */
  revoke?: {
    original_message_id?: string;
    message_id?: string;
  };
  /** Meta Cloud API unsupported payload wrapper (often paired with errors[0].code = 131051) */
  unsupported?: {
    type?: string;
  };
  errors?: MetaMessageError[];
}

export interface MediaResolveResult {
  url: string | null;
  mimeType: string | null;
  fileSize: number | null;
  status: 'ready' | 'failed';
  error?: string | null;
}

export type ResolveMediaFn = (args: {
  mediaId: string;
  fileName?: string | null;
  declaredMimeType?: string | null;
}) => Promise<MediaResolveResult>;

export interface ParsedWhatsAppMessage {
  contentType: ContentType;
  contentText: string | null;
  mediaUrl: string | null;
  mediaType: string | null;
  interactiveReplyId: string | null;
  metadata: MessageMetadata;
  conversationPreview: string;
  isForwarded: boolean;
  /** Whether AI auto-reply should treat this message as meaningful conversational input. */
  aiEligible: boolean;
  /** Media status when an attachment was present, for activity logging. */
  mediaOutcome?: {
    mediaId: string;
    status: 'ready' | 'failed';
    error?: string | null;
  };
}

const UNSUPPORTED_TYPE_EXPLANATIONS: Record<string, string> = {
  edit: 'Customer edited a previously sent message on WhatsApp, but the WhatsApp Cloud API did not expose the updated text.',
  revoke: 'Customer deleted a message for everyone on WhatsApp.',
  delete: 'Customer deleted a message on WhatsApp.',
  poll_creation: 'Customer created a WhatsApp Poll, which the WhatsApp Cloud API does not deliver.',
  poll_update: 'Customer voted in a WhatsApp Poll, which the WhatsApp Cloud API does not deliver.',
  view_once: 'Customer sent a view-once photo/video, which is blocked by WhatsApp privacy rules for Business API.',
  gif: 'Customer sent an animated GIF format not supported by this API webhook.',
  group_invite: 'Customer sent a WhatsApp Group invite link card not supported by the Cloud API.',
  contacts: 'Customer shared a contact card in a format the WhatsApp Cloud API could not translate.',
  ephemeral: 'Customer sent a disappearing message notification.',
};

export function describeUnsupportedMessage(
  unsupportedType: string | null | undefined,
  err?: MetaMessageError | null,
): { title: string; detail: string } {
  const cleanType = unsupportedType?.trim() || null;
  const explained = cleanType ? UNSUPPORTED_TYPE_EXPLANATIONS[cleanType] : null;
  const providerReason = err?.error_data?.details || err?.message || err?.title || null;

  if (cleanType === 'edit') {
    return {
      title: 'Message edited in WhatsApp (updated text not exposed by WhatsApp API)',
      detail: explained ?? providerReason ?? '',
    };
  }
  if (cleanType === 'revoke' || cleanType === 'delete') {
    return {
      title: 'This message was deleted by the customer on WhatsApp',
      detail: explained ?? providerReason ?? '',
    };
  }
  if (cleanType) {
    return {
      title: `WhatsApp ${cleanType.replace(/_/g, ' ')} message`,
      detail:
        explained ??
        providerReason ??
        `WhatsApp Cloud API did not expose the body of this "${cleanType}" message.`,
    };
  }
  return {
    title: 'Unsupported WhatsApp message',
    detail:
      providerReason ??
      'This WhatsApp message type cannot be displayed directly because WhatsApp Cloud API did not expose its content.',
  };
}

export function formatSharedContactsSummary(contacts: WhatsAppSharedContact[]): string {
  if (!contacts || contacts.length === 0) return 'Shared contact card';
  return contacts
    .map((c) => {
      const name =
        c.name?.formatted_name ||
        [c.name?.first_name, c.name?.last_name].filter(Boolean).join(' ').trim() ||
        'Unnamed contact';
      const phone = c.phones?.[0]?.phone || c.phones?.[0]?.wa_id || '';
      return phone ? `${name} (${phone})` : name;
    })
    .join(', ');
}

export function formatOrderSummary(order: NonNullable<IncomingWhatsAppMessage['order']>): string {
  const items = order.product_items ?? [];
  const itemSummary = items
    .map((item) => {
      const price =
        typeof item.item_price === 'number' && item.currency
          ? ` — ${item.currency} ${item.item_price}`
          : '';
      return `${item.quantity}x ${item.product_retailer_id}${price}`;
    })
    .join(', ');
  const parts = [`Catalog order (${items.length} item${items.length === 1 ? '' : 's'})`];
  if (itemSummary) parts.push(itemSummary);
  if (order.text) parts.push(order.text);
  return parts.join(': ');
}

export function formatFileSize(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Normalizes any incoming Meta WhatsApp webhook `message` payload into the
 * internal CRM `messages` representation without discarding metadata or
 * silently dropping events.
 */
export async function parseIncomingWhatsAppMessage(
  message: IncomingWhatsAppMessage,
  resolveMedia: ResolveMediaFn,
): Promise<ParsedWhatsAppMessage> {
  const isForwarded = Boolean(
    message.context?.forwarded || message.context?.frequently_forwarded,
  );
  const referral = message.referral
    ? {
        source_url: message.referral.source_url,
        source_id: message.referral.source_id,
        source_type: message.referral.source_type,
        headline: message.referral.headline,
        body: message.referral.body,
      }
    : undefined;

  const baseMetadata: MessageMetadata = {
    providerRawType: message.type,
    ...(referral ? { referral } : {}),
  };

  const resolveMediaAttachment = async (
    mediaId: string | undefined,
    fileName?: string | null,
    declaredMimeType?: string | null,
  ) => {
    if (!mediaId) {
      return {
        url: null,
        mimeType: declaredMimeType ?? null,
        fileSize: null,
        status: 'failed' as const,
        error: 'No media ID provided by WhatsApp webhook',
      };
    }
    const res = await resolveMedia({ mediaId, fileName, declaredMimeType });
    return {
      url: res.url,
      mimeType: res.mimeType ?? declaredMimeType ?? null,
      fileSize: res.fileSize,
      status: res.status,
      error: res.error ?? null,
    };
  };

  switch (message.type) {
    case 'text': {
      const body = message.text?.body ?? '';
      return {
        contentType: 'text',
        contentText: body || null,
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: baseMetadata,
        conversationPreview: body || '[Text message]',
        isForwarded,
        aiEligible: Boolean(body.trim()),
      };
    }

    case 'image': {
      const caption = message.image?.caption || null;
      const media = await resolveMediaAttachment(
        message.image?.id,
        null,
        message.image?.mime_type,
      );
      return {
        contentType: 'image',
        contentText: caption,
        mediaUrl: media.url,
        mediaType: media.mimeType,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          mediaId: message.image?.id,
          mimeType: media.mimeType,
          fileSize: media.fileSize,
          mediaStatus: media.status,
          mediaError: media.error,
        },
        conversationPreview: caption || '📷 Photo',
        isForwarded,
        aiEligible: Boolean(caption?.trim()),
        ...(message.image?.id
          ? {
              mediaOutcome: {
                mediaId: message.image.id,
                status: media.status,
                error: media.error,
              },
            }
          : {}),
      };
    }

    case 'video': {
      const caption = message.video?.caption || null;
      const media = await resolveMediaAttachment(
        message.video?.id,
        null,
        message.video?.mime_type,
      );
      return {
        contentType: 'video',
        contentText: caption,
        mediaUrl: media.url,
        mediaType: media.mimeType,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          mediaId: message.video?.id,
          mimeType: media.mimeType,
          fileSize: media.fileSize,
          mediaStatus: media.status,
          mediaError: media.error,
        },
        conversationPreview: caption || '🎥 Video',
        isForwarded,
        aiEligible: Boolean(caption?.trim()),
        ...(message.video?.id
          ? {
              mediaOutcome: {
                mediaId: message.video.id,
                status: media.status,
                error: media.error,
              },
            }
          : {}),
      };
    }

    case 'document': {
      const doc = message.document;
      const fileName = doc?.filename || null;
      const caption = doc?.caption || null;
      const media = await resolveMediaAttachment(
        doc?.id,
        fileName,
        doc?.mime_type,
      );
      return {
        contentType: 'document',
        contentText: caption || fileName || null,
        mediaUrl: media.url,
        mediaType: media.mimeType,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          mediaId: doc?.id,
          fileName,
          fileSize: media.fileSize,
          mimeType: media.mimeType,
          mediaStatus: media.status,
          mediaError: media.error,
        },
        conversationPreview: caption
          ? `📄 ${fileName ? `${fileName}: ` : ''}${caption}`
          : `📄 ${fileName || 'Document'}`,
        isForwarded,
        aiEligible: Boolean((caption || fileName || '').trim()),
        ...(doc?.id
          ? {
              mediaOutcome: {
                mediaId: doc.id,
                status: media.status,
                error: media.error,
              },
            }
          : {}),
      };
    }

    case 'audio':
    case 'voice': {
      const audioObj = message.voice ?? message.audio;
      const isVoiceNote =
        message.type === 'voice' || Boolean(audioObj?.voice);
      const contentType: ContentType = isVoiceNote ? 'voice' : 'audio';
      const media = await resolveMediaAttachment(
        audioObj?.id,
        null,
        audioObj?.mime_type,
      );
      return {
        contentType,
        contentText: null,
        mediaUrl: media.url,
        mediaType: media.mimeType,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          mediaId: audioObj?.id,
          voice: isVoiceNote,
          mimeType: media.mimeType,
          fileSize: media.fileSize,
          mediaStatus: media.status,
          mediaError: media.error,
        },
        conversationPreview: isVoiceNote ? '🎤 Voice message' : '🎵 Audio',
        isForwarded,
        aiEligible: false,
        ...(audioObj?.id
          ? {
              mediaOutcome: {
                mediaId: audioObj.id,
                status: media.status,
                error: media.error,
              },
            }
          : {}),
      };
    }

    case 'sticker': {
      const sticker = message.sticker;
      const media = await resolveMediaAttachment(
        sticker?.id,
        null,
        sticker?.mime_type,
      );
      return {
        contentType: 'sticker',
        contentText: null,
        mediaUrl: media.url,
        mediaType: media.mimeType,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          mediaId: sticker?.id,
          animated: Boolean(sticker?.animated),
          mimeType: media.mimeType,
          fileSize: media.fileSize,
          mediaStatus: media.status,
          mediaError: media.error,
        },
        conversationPreview: 'Sticker',
        isForwarded,
        aiEligible: false,
        ...(sticker?.id
          ? {
              mediaOutcome: {
                mediaId: sticker.id,
                status: media.status,
                error: media.error,
              },
            }
          : {}),
      };
    }

    case 'location': {
      const loc = message.location;
      const coords =
        typeof loc?.latitude === 'number' && typeof loc?.longitude === 'number'
          ? `${loc.latitude},${loc.longitude}`
          : null;
      const mapsUrl = coords
        ? `https://www.google.com/maps?q=${encodeURIComponent(coords)}`
        : loc?.url || null;
      const label = [loc?.name, loc?.address, coords]
        .filter(Boolean)
        .join(' — ');
      return {
        contentType: 'location',
        contentText: label || 'Location shared',
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          location: {
            latitude: loc?.latitude,
            longitude: loc?.longitude,
            name: loc?.name ?? null,
            address: loc?.address ?? null,
            url: mapsUrl,
          },
        },
        conversationPreview: `📍 ${label || 'Location shared'}`,
        isForwarded,
        aiEligible: Boolean(label),
      };
    }

    case 'contacts': {
      const contacts = Array.isArray(message.contacts) ? message.contacts : [];
      const summary = formatSharedContactsSummary(contacts);
      return {
        contentType: 'contacts',
        contentText: summary,
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          contacts,
        },
        conversationPreview: `👤 ${summary}`,
        isForwarded,
        aiEligible: contacts.length > 0,
      };
    }

    case 'order': {
      const order = message.order ?? {};
      const summary = formatOrderSummary(order);
      return {
        contentType: 'order',
        contentText: summary,
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          order: {
            catalog_id: order.catalog_id,
            text: order.text ?? null,
            product_items: order.product_items ?? [],
          },
        },
        conversationPreview: `🛍️ ${summary}`,
        isForwarded,
        aiEligible: true,
      };
    }

    case 'interactive': {
      const inter = message.interactive;
      const reply = inter?.button_reply ?? inter?.list_reply;
      if (reply?.id || reply?.title) {
        const title = reply.title || reply.id || '[Interactive reply]';
        return {
          contentType: 'interactive',
          contentText: title,
          mediaUrl: null,
          mediaType: null,
          interactiveReplyId: reply.id ?? title,
          metadata: {
            ...baseMetadata,
            interactiveType: inter?.type,
            interactiveDescription:
              inter?.list_reply?.description ?? null,
          },
          conversationPreview: title,
          isForwarded,
          aiEligible: false,
        };
      }
      if (inter?.nfm_reply) {
        const nfmBody =
          inter.nfm_reply.body ||
          inter.nfm_reply.response_json ||
          inter.nfm_reply.name ||
          'WhatsApp Flow response submitted';
        return {
          contentType: 'interactive',
          contentText: nfmBody,
          mediaUrl: null,
          mediaType: null,
          interactiveReplyId: inter.nfm_reply.name || 'nfm_reply',
          metadata: {
            ...baseMetadata,
            interactiveType: 'nfm_reply',
            interactiveDescription: inter.nfm_reply.response_json ?? null,
          },
          conversationPreview: nfmBody,
          isForwarded,
          aiEligible: true,
        };
      }
      return {
        contentType: 'interactive',
        contentText: '[Interactive reply]',
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: { ...baseMetadata, interactiveType: inter?.type },
        conversationPreview: '[Interactive reply]',
        isForwarded,
        aiEligible: false,
      };
    }

    case 'button': {
      const payload = message.button?.payload || null;
      const label = message.button?.text || null;
      return {
        contentType: 'interactive',
        contentText: label || payload || '[Quick reply]',
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: payload || label,
        metadata: {
          ...baseMetadata,
          interactiveType: 'template_button',
        },
        conversationPreview: label || payload || '[Quick reply]',
        isForwarded,
        aiEligible: false,
      };
    }

    case 'system': {
      const sysBody =
        message.system?.body ||
        `WhatsApp system notice (${message.system?.type || 'update'})`;
      return {
        contentType: 'system',
        contentText: sysBody,
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          system: {
            type: message.system?.type,
            body: message.system?.body,
            identity: message.system?.identity,
            wa_id: message.system?.new_wa_id || message.system?.wa_id,
          },
        },
        conversationPreview: sysBody,
        isForwarded,
        aiEligible: false,
      };
    }

    case 'request_welcome': {
      return {
        contentType: 'system',
        contentText: 'Customer opened the WhatsApp chat.',
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          system: { type: 'request_welcome' },
        },
        conversationPreview: 'Started chat',
        isForwarded,
        aiEligible: false,
      };
    }

    case 'unsupported':
    default: {
      const rawUnsupportedType =
        message.unsupported?.type ??
        (message.type !== 'unsupported' ? message.type : null);
      const err = message.errors?.[0] ?? null;
      const described = describeUnsupportedMessage(rawUnsupportedType, err);

      return {
        contentType: 'unsupported',
        contentText: described.title,
        mediaUrl: null,
        mediaType: null,
        interactiveReplyId: null,
        metadata: {
          ...baseMetadata,
          unsupportedType: rawUnsupportedType,
          providerErrorCode: typeof err?.code === 'number' ? err.code : null,
          providerErrorTitle: err?.title ?? null,
          providerErrorDetails:
            err?.error_data?.details ?? (described.detail || err?.message || null),
        },
        conversationPreview: described.title,
        isForwarded,
        aiEligible: false,
      };
    }
  }
}

/**
 * Extracts meaningful text representation from a stored `Message` for the
 * AI Assistant's conversation context window, skipping deleted messages,
 * internal notices, and unsupported placeholders.
 */
export function extractAiContextText(message: Pick<
  Message,
  'content_type' | 'content_text' | 'is_deleted' | 'message_metadata'
>): string | null {
  if (message.is_deleted) return null;
  if (
    message.content_type === 'unsupported' ||
    message.content_type === 'system'
  ) {
    return null;
  }

  const rawText = message.content_text?.trim() ?? '';
  if (rawText.startsWith('[Unsupported message type:')) {
    return null;
  }

  if (message.content_type === 'text') {
    return rawText || null;
  }

  if (
    message.content_type === 'image' ||
    message.content_type === 'video' ||
    message.content_type === 'document'
  ) {
    if (!rawText) return null;
    if (message.content_type === 'document') {
      const fileName = message.message_metadata?.fileName;
      return fileName && rawText !== fileName
        ? `[Document ${fileName}]: ${rawText}`
        : `[Document]: ${rawText}`;
    }
    return `[${message.content_type === 'image' ? 'Image' : 'Video'} caption]: ${rawText}`;
  }

  if (message.content_type === 'location') {
    return rawText ? `[Shared Location]: ${rawText}` : null;
  }

  if (message.content_type === 'contacts') {
    return rawText ? `[Shared Contact]: ${rawText}` : null;
  }

  if (message.content_type === 'order') {
    return rawText ? `[Catalog Order]: ${rawText}` : null;
  }

  return rawText || null;
}
