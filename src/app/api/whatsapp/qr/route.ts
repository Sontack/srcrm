import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { decrypt } from '@/lib/whatsapp/encryption';

/**
 * GET /api/whatsapp/qr?message=...
 * Generates a WhatsApp Business Click-to-Chat link (wa.me) and QR code (SVG + PNG data URL)
 * directly from the already-connected WhatsApp Business configuration without exposing credentials.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const url = new URL(request.url);
    const customMsg = url.searchParams.get('message')?.trim() ?? '';

    const { data: config } = await supabase
      .from('whatsapp_config')
      .select('phone_number, phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle();

    let displayPhone = config?.phone_number ? String(config.phone_number).trim() : '';

    // Automatically resolve live business phone number from Meta Graph API if missing in config row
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
          }
        }
      } catch {
        // Non-fatal fallback
      }
    }

    const digitsOnly = displayPhone.replace(/[^\d]/g, '');
    if (!digitsOnly) {
      return NextResponse.json({
        connected: false,
        phoneNumber: null,
        waLink: null,
        svg: null,
        pngDataUrl: null,
        message: 'Connect or save your WhatsApp Business phone number under Settings → WhatsApp first.',
      });
    }

    const waLink = customMsg
      ? `https://wa.me/${digitsOnly}?text=${encodeURIComponent(customMsg)}`
      : `https://wa.me/${digitsOnly}`;

    const [svg, pngDataUrl] = await Promise.all([
      QRCode.toString(waLink, {
        type: 'svg',
        width: 320,
        margin: 2,
        errorCorrectionLevel: 'M',
      }),
      QRCode.toDataURL(waLink, {
        width: 600,
        margin: 2,
        errorCorrectionLevel: 'M',
      }),
    ]);

    return NextResponse.json({
      connected: true,
      phoneNumber: displayPhone.startsWith('+') ? displayPhone : `+${digitsOnly}`,
      digitsOnly,
      waLink,
      svg,
      pngDataUrl,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
