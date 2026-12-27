import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { DEFAULT_PRINT_SETTINGS } from '@/lib/print-studio/constants';
import { runPrintRetentionCleanup } from '@/lib/print-studio/storage-helper';

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { data } = await supabase
      .from('print_settings')
      .select('*')
      .eq('account_id', accountId)
      .is('print_job_id', null)
      .maybeSingle();

    return NextResponse.json(
      data ?? {
        account_id: accountId,
        ...DEFAULT_PRINT_SETTINGS,
      },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid settings body' }, { status: 400 });
    }

    const { data: existing } = await supabase
      .from('print_settings')
      .select('id')
      .eq('account_id', accountId)
      .is('print_job_id', null)
      .maybeSingle();

    const payload = {
      account_id: accountId,
      print_job_id: null,
      printer_device_id: body.printer_device_id || null,
      printer_name: String(body.printer_name ?? ''),
      paper_size: String(body.paper_size ?? 'A4'),
      custom_width_mm: body.custom_width_mm ? Number(body.custom_width_mm) : null,
      custom_height_mm: body.custom_height_mm ? Number(body.custom_height_mm) : null,
      paper_type: String(body.paper_type ?? 'plain'),
      orientation: body.orientation === 'landscape' ? 'landscape' : 'portrait',
      color_mode:
        body.color_mode === 'grayscale' || body.color_mode === 'bw'
          ? body.color_mode
          : 'color',
      copies: Math.max(1, Math.min(500, Number(body.copies ?? 1))),
      page_range: String(body.page_range ?? 'all'),
      duplex_mode:
        body.duplex_mode === 'long_edge' || body.duplex_mode === 'short_edge'
          ? body.duplex_mode
          : 'single',
      print_quality:
        body.print_quality === 'draft' ||
        body.print_quality === 'normal' ||
        body.print_quality === 'photo'
          ? body.print_quality
          : 'high',
      paper_tray: String(body.paper_tray ?? 'auto'),
      scale_mode:
        body.scale_mode === 'actual' || body.scale_mode === 'custom'
          ? body.scale_mode
          : 'fit',
      scale_percent: Math.max(10, Math.min(400, Number(body.scale_percent ?? 100))),
      margin_top_mm: Number(body.margin_top_mm ?? 5),
      margin_right_mm: Number(body.margin_right_mm ?? 5),
      margin_bottom_mm: Number(body.margin_bottom_mm ?? 5),
      margin_left_mm: Number(body.margin_left_mm ?? 5),
      collate_copies: body.collate_copies !== false,
      retention_days: Math.max(1, Math.min(365, Number(body.retention_days ?? 7))),
      passport_presets: Array.isArray(body.passport_presets)
        ? body.passport_presets
        : DEFAULT_PRINT_SETTINGS.passport_presets,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };

    const res = existing?.id
      ? await supabase
          .from('print_settings')
          .update(payload)
          .eq('id', existing.id)
          .select('*')
          .single()
      : await supabase.from('print_settings').insert(payload).select('*').single();

    if (res.error) return NextResponse.json({ error: res.error.message }, { status: 500 });
    return NextResponse.json(res.data);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST() {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const cleaned = await runPrintRetentionCleanup(supabase, accountId);
    return NextResponse.json({ ok: true, ...cleaned });
  } catch (err) {
    return toErrorResponse(err);
  }
}
