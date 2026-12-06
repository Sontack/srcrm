import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';

/**
 * Non-secret Meta connection readiness check for the WhatsApp Template Builder UI.
 * Never returns tokens, app secrets, or encrypted credentials.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer');

    const { data: config } = await supabase
      .from('whatsapp_config')
      .select('waba_id, phone_number_id, is_connected, updated_at')
      .eq('account_id', accountId)
      .maybeSingle();

    return NextResponse.json({
      hasConfig: Boolean(config),
      isConnected: Boolean(config?.is_connected),
      hasWabaId: Boolean(config?.waba_id),
      hasPhoneNumberId: Boolean(config?.phone_number_id),
      wabaIdMasked: config?.waba_id
        ? `••••${String(config.waba_id).slice(-4)}`
        : null,
      hasMetaAppId: Boolean(process.env.META_APP_ID),
      dryRun: process.env.WHATSAPP_TEMPLATES_DRY_RUN === '1',
      webhookPath: '/api/whatsapp/webhook',
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
