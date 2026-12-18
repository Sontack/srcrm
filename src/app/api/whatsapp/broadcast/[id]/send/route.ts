import { after, NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitResponse,
} from '@/lib/rate-limit';
import {
  BroadcastError,
  deliverBroadcast,
  finalizeBroadcastStatus,
} from '@/lib/whatsapp/broadcast-core';
import { prepareExistingBroadcastLaunch } from '@/lib/whatsapp/broadcast-management';
import {
  claimBroadcastDelivery,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume';

export const maxDuration = 300;

/**
 * POST /api/whatsapp/broadcast/[id]/send
 * Launches an existing Draft or Scheduled broadcast server-side via Meta API.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let claimedId: string | null = null;

  try {
    const { supabase, accountId, userId } = await requireRole('agent');

    const limit = checkRateLimit(
      `broadcast-send:${userId}`,
      RATE_LIMITS.broadcast,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;

    const claimed = await claimBroadcastDelivery(supabase, accountId, id);
    if (!claimed) {
      return NextResponse.json(
        {
          error:
            'This broadcast could not be locked for sending (either it does not exist or delivery is already running).',
        },
        { status: 409 },
      );
    }
    claimedId = id;

    const { plan, totalRecipients, skippedInvalidPhones } =
      await prepareExistingBroadcastLaunch(supabase, accountId, userId, id);

    claimedId = null; // Ownership passes to after()
    const admin = supabaseAdmin();

    after(async () => {
      try {
        await deliverBroadcast(admin, plan);
      } catch (err) {
        console.error(
          '[broadcast-send] delivery failed:',
          err instanceof Error ? err.message : err,
        );
        await finalizeBroadcastStatus(admin, id).catch(() => {});
      } finally {
        await releaseBroadcastDelivery(admin, id);
      }
    });

    return NextResponse.json(
      {
        success: true,
        broadcast_id: id,
        total_recipients: totalRecipients,
        skipped_invalid_phones: skippedInvalidPhones,
      },
      { status: 202 },
    );
  } catch (error) {
    if (claimedId) {
      await releaseBroadcastDelivery(supabaseAdmin(), claimedId).catch(
        () => {},
      );
    }
    if (error instanceof BroadcastError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    return toErrorResponse(error);
  }
}
