import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { seedWhatsAppTemplateLibraryForAccount } from '@/lib/whatsapp/template-library';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

/**
 * Idempotently populates any missing templates from the built-in 148-template
 * bilingual library for the caller's account without overwriting user edits.
 */
export async function POST() {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');

    const limit = checkRateLimit(
      `whatsapp-admin:${userId}`,
      RATE_LIMITS.whatsappAdmin,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const summary = await seedWhatsAppTemplateLibraryForAccount(supabase, {
      accountId,
      userId,
    });

    return NextResponse.json(summary);
  } catch (err) {
    return toErrorResponse(err);
  }
}
