import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  buildWindowsAgentInstallerBat,
  buildWindowsPrintAgentPs1,
  WINDOWS_PRINT_AGENT_VERSION,
} from '@/lib/print-studio/windows-agent-bundle';

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { data, error } = await supabase
      .from('print_devices')
      .select(
        'id, account_id, device_name, hostname, os_platform, agent_version, device_token_hint, printers, default_printer_name, status, last_heartbeat_at, last_error, is_enabled, created_at, updated_at',
      )
      .eq('account_id', accountId)
      .order('created_at', { ascending: false });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const now = Date.now();
    const normalized = (data ?? []).map((d) => {
      const hb = d.last_heartbeat_at ? new Date(String(d.last_heartbeat_at)).getTime() : 0;
      const effectiveStatus =
        hb > 0 && now - hb <= 120_000 && d.status === 'online' ? 'online' : 'offline';
      return {
        ...d,
        status: effectiveStatus,
      };
    });

    return NextResponse.json({
      devices: normalized,
      latestAgentVersion: WINDOWS_PRINT_AGENT_VERSION,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-devices:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => ({}));
    const deviceName =
      typeof body?.device_name === 'string' && body.device_name.trim()
        ? body.device_name.trim()
        : 'Shop Counter Windows PC';

    const rawToken = `prtagent_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const tokenHint = `••••${rawToken.slice(-6)}`;

    const { data: created, error } = await supabase
      .from('print_devices')
      .insert({
        account_id: accountId,
        device_name: deviceName,
        os_platform: 'windows',
        agent_version: WINDOWS_PRINT_AGENT_VERSION,
        device_token_hash: tokenHash,
        device_token_hint: tokenHint,
        status: 'offline',
        is_enabled: true,
        created_by: userId,
      })
      .select(
        'id, account_id, device_name, hostname, os_platform, agent_version, device_token_hint, printers, default_printer_name, status, last_heartbeat_at, last_error, is_enabled, created_at, updated_at',
      )
      .single();

    if (error || !created) {
      return NextResponse.json({ error: error?.message ?? 'Failed to register device' }, { status: 500 });
    }

    const origin =
      request.headers.get('origin') ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://srcrm-ten.vercel.app';

    return NextResponse.json(
      {
        device: created,
        agentScriptPs1: buildWindowsPrintAgentPs1({
          serverBaseUrl: origin,
          deviceId: String(created.id),
          deviceToken: rawToken,
        }),
        installerBat: buildWindowsAgentInstallerBat(),
      },
      { status: 201 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-devices-del:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Device id is required' }, { status: 400 });

    const { error } = await supabase
      .from('print_devices')
      .delete()
      .eq('account_id', accountId)
      .eq('id', id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return toErrorResponse(err);
  }
}
