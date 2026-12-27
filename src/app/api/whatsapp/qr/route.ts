import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { decrypt } from '@/lib/whatsapp/encryption';

/**
 * Formats a WhatsApp phone number to international digit string for `wa.me/<digits>`.
 * Defaults 10-digit Indian numbers (or leading-0 11-digit numbers) to country code 91.
 */
export function formatWhatsAppInternationalDigits(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppChatLink(rawPhone: string, customMsg?: string): {
  digitsOnly: string;
  formattedPhone: string;
  waLink: string;
} {
  const digitsOnly = formatWhatsAppInternationalDigits(rawPhone);
  if (!digitsOnly) {
    return { digitsOnly: '', formattedPhone: '', waLink: '' };
  }
  const cleanMsg = (customMsg ?? '').trim();
  const waLink = cleanMsg
    ? `https://wa.me/${digitsOnly}?text=${encodeURIComponent(cleanMsg)}`
    : `https://wa.me/${digitsOnly}`;
  return {
    digitsOnly,
    formattedPhone: `+${digitsOnly}`,
    waLink,
  };
}

/**
 * GET /api/whatsapp/qr?message=...
 * Generates a verified WhatsApp Business Click-to-Chat link (wa.me) and QR code (SVG + PNG data URL)
 * directly from the connected WhatsApp Business configuration (`whatsapp_config.display_phone_number`).
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const url = new URL(request.url);
    const customMsg = url.searchParams.get('message')?.trim() ?? '';

    const { data: config, error: cfgErr } = await supabase
      .from('whatsapp_config')
      .select('id, display_phone_number, phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle();

    if (cfgErr) {
      return NextResponse.json({ error: cfgErr.message }, { status: 500 });
    }

    let displayPhone = config?.display_phone_number
      ? String(config.display_phone_number).trim()
      : '';

    // Automatically resolve live business phone number from Meta Graph API if missing
    if (!displayPhone && config?.phone_number_id && config?.access_token) {
      try {
        const token = decrypt(String(config.access_token));
        const res = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(String(config.phone_number_id))}?fields=display_phone_number,verified_name`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(8000),
          },
        );
        if (res.ok) {
          const info = (await res.json()) as { display_phone_number?: string };
          if (info.display_phone_number) {
            displayPhone = info.display_phone_number.trim();
            await supabase
              .from('whatsapp_config')
              .update({
                display_phone_number: displayPhone,
                updated_at: new Date().toISOString(),
              })
              .eq('id', config.id);
          }
        }
      } catch {
        // Non-fatal fallback
      }
    }

    const { digitsOnly, formattedPhone, waLink } = buildWhatsAppChatLink(
      displayPhone,
      customMsg,
    );

    if (!digitsOnly || !waLink) {
      return NextResponse.json({
        connected: false,
        phoneNumber: null,
        digitsOnly: null,
        waLink: null,
        svg: null,
        pngDataUrl: null,
        message:
          'Save your WhatsApp Business number below or connect WhatsApp under Settings → WhatsApp to generate your QR code.',
      });
    }

    const [svg, pngDataUrl] = await Promise.all([
      QRCode.toString(waLink, {
        type: 'svg',
        width: 340,
        margin: 2,
        errorCorrectionLevel: 'M',
      }),
      QRCode.toDataURL(waLink, {
        width: 800,
        margin: 2,
        errorCorrectionLevel: 'M',
      }),
    ]);

    return NextResponse.json({
      connected: true,
      phoneNumber: formattedPhone,
      digitsOnly,
      waLink,
      svg,
      pngDataUrl,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * PATCH /api/whatsapp/qr
 * Updates `display_phone_number` on the workspace's WhatsApp configuration and validates international format.
 */
export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const body = await request.json().catch(() => null);
    const rawPhone = String(body?.phoneNumber ?? '').trim();
    const digitsOnly = formatWhatsAppInternationalDigits(rawPhone);

    if (!digitsOnly || digitsOnly.length < 11 || digitsOnly.length > 15) {
      return NextResponse.json(
        {
          error:
            'Enter a valid 10-digit Indian mobile number or international number with country code.',
        },
        { status: 400 },
      );
    }

    const formatted = `+${digitsOnly}`;
    const { data: existing } = await supabase
      .from('whatsapp_config')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        {
          error:
            'Connect your WhatsApp Cloud API credentials under Settings → WhatsApp first.',
        },
        { status: 400 },
      );
    }

    const { error } = await supabase
      .from('whatsapp_config')
      .update({
        display_phone_number: formatted,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      phoneNumber: formatted,
      digitsOnly,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
