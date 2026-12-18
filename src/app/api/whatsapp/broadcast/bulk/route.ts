import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { hasActiveDeliveryLock } from '@/lib/whatsapp/broadcast-delivery-lease';
import type { Broadcast } from '@/types';

type BulkAction = 'archive' | 'unarchive' | 'delete';
const ALLOWED_ACTIONS: readonly BulkAction[] = [
  'archive',
  'unarchive',
  'delete',
];
const MAX_BULK_IDS = 100;

/**
 * POST /api/whatsapp/broadcast/bulk
 * Safely archive, unarchive, or delete multiple selected broadcasts.
 * Active sending campaigns are skipped and reported cleanly.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent');

    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      ids?: unknown;
    } | null;

    if (!body || !ALLOWED_ACTIONS.includes(body.action as BulkAction)) {
      return NextResponse.json(
        { error: 'Invalid bulk action. Expected archive, unarchive, or delete.' },
        { status: 400 },
      );
    }

    const action = body.action as BulkAction;
    const rawIds = Array.isArray(body.ids)
      ? body.ids.filter(
          (value): value is string =>
            typeof value === 'string' && value.trim().length > 0,
        )
      : [];
    const ids = [...new Set(rawIds)];

    if (ids.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one broadcast.' },
        { status: 400 },
      );
    }
    if (ids.length > MAX_BULK_IDS) {
      return NextResponse.json(
        { error: `Maximum ${MAX_BULK_IDS} broadcasts per bulk action.` },
        { status: 400 },
      );
    }

    const { data: rows, error: loadError } = await supabase
      .from('broadcasts')
      .select('id, status, delivery_locked_at, delivery_lease_until')
      .eq('account_id', accountId)
      .in('id', ids);

    if (loadError) {
      return NextResponse.json({ error: loadError.message }, { status: 500 });
    }

    const foundRows = (rows ?? []) as Pick<
      Broadcast,
      'id' | 'status' | 'delivery_locked_at' | 'delivery_lease_until'
    >[];

    const eligibleIds: string[] = [];
    const skippedSendingIds: string[] = [];

    for (const row of foundRows) {
      if (row.status === 'sending' || hasActiveDeliveryLock(row)) {
        skippedSendingIds.push(row.id);
      } else {
        eligibleIds.push(row.id);
      }
    }

    if (eligibleIds.length === 0) {
      return NextResponse.json(
        {
          action,
          processedIds: [],
          skippedSendingIds,
          message:
            skippedSendingIds.length > 0
              ? 'Selected broadcasts are currently sending and were skipped.'
              : 'No matching broadcasts found.',
        },
        { status: skippedSendingIds.length > 0 ? 409 : 404 },
      );
    }

    if (action === 'archive' || action === 'unarchive') {
      const archiving = action === 'archive';
      const nowIso = new Date().toISOString();
      const { error: updateErr } = await supabase
        .from('broadcasts')
        .update({
          is_archived: archiving,
          archived_at: archiving ? nowIso : null,
          updated_at: nowIso,
        })
        .eq('account_id', accountId)
        .in('id', eligibleIds);

      if (updateErr) {
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }
    } else {
      const { error: deleteErr } = await supabase
        .from('broadcasts')
        .delete()
        .eq('account_id', accountId)
        .in('id', eligibleIds);

      if (deleteErr) {
        return NextResponse.json({ error: deleteErr.message }, { status: 500 });
      }
    }

    return NextResponse.json({
      success: true,
      action,
      processedIds: eligibleIds,
      skippedSendingIds,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
