import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  buildDuplicatedBroadcastPayload,
  getBroadcastEditCapabilities,
} from '@/lib/whatsapp/broadcast-management';
import type { Broadcast } from '@/types';

/**
 * POST /api/whatsapp/broadcast/[id]/duplicate
 * Creates an editable Draft copy of an existing broadcast without sending it.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const { id } = await params;

    const body = (await request.json().catch(() => ({}))) as {
      name?: string;
    };

    const { data: sourceRow, error: sourceError } = await supabase
      .from('broadcasts')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (sourceError || !sourceRow) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    const payload = buildDuplicatedBroadcastPayload(
      sourceRow as Broadcast,
      userId,
      accountId,
      {
        name: typeof body?.name === 'string' ? body.name : undefined,
      },
    );

    const { data: created, error: insertError } = await supabase
      .from('broadcasts')
      .insert(payload)
      .select('*')
      .single();

    if (insertError || !created) {
      return NextResponse.json(
        { error: insertError?.message ?? 'Failed to duplicate broadcast' },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        broadcast: created,
        capabilities: getBroadcastEditCapabilities(created as Broadcast),
      },
      { status: 201 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
