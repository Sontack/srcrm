import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { WINDOWS_PRINT_AGENT_VERSION } from '@/lib/print-studio/windows-agent-bundle';

/**
 * POST /api/print-studio/devices/pair  (admin+)
 * Called by /print-studio/pair during one-click SRCRM-Print-Agent-Setup.exe installation
 * so no secrets are ever embedded inside the public installer binary.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-pair:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => ({}));
    const rawName =
      typeof body?.device_name === 'string' && body.device_name.trim()
        ? body.device_name.trim().slice(0, 80)
        : 'Shop Counter Windows PC';
    const agentVersion =
      typeof body?.agent_version === 'string' && body.agent_version.trim()
        ? body.agent_version.trim().slice(0, 24)
        : WINDOWS_PRINT_AGENT_VERSION;

    const rawToken = `prtagent_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const tokenHint = `••••${rawToken.slice(-6)}`;

    // Reuse existing record with same hostname if re-pairing cleanly instead of duplicating
    const { data: existing } = await supabase
      .from('print_devices')
      .select('id')
      .eq('account_id', accountId)
      .eq('device_name', rawName)
      .maybeSingle();

    if (existing?.id) {
      const { data: updated, error } = await supabase
        .from('print_devices')
        .update({
          hostname: rawName,
          agent_version: agentVersion,
          device_token_hash: tokenHash,
          device_token_hint: tokenHint,
          is_enabled: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select('id, device_name, device_token_hint')
        .single();

      if (error || !updated) {
        return NextResponse.json({ error: error?.message ?? 'Failed to re-pair device' }, { status: 500 });
      }
      return NextResponse.json({
        device: updated,
        token: rawToken,
      });
    }

    const { data: created, error } = await supabase
      .from('print_devices')
      .insert({
        account_id: accountId,
        device_name: rawName,
        hostname: rawName,
        os_platform: 'windows',
        agent_version: agentVersion,
        device_token_hash: tokenHash,
        device_token_hint: tokenHint,
        status: 'offline',
        is_enabled: true,
        created_by: userId,
      })
      .select('id, device_name, device_token_hint')
      .single();

    if (error || !created) {
      return NextResponse.json({ error: error?.message ?? 'Failed to pair device' }, { status: 500 });
    }

    return NextResponse.json(
      {
        device: created,
        token: rawToken,
      },
      { status: 201 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
