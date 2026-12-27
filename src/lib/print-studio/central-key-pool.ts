import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';
import { maskApiKey, classifyAiError, getCooldownMs, isAuthError, isRateLimitOrQuotaError } from '@/lib/ai/keys-helper';
import { autoDetectAiCredentials, detectProviderFromKey } from '@/lib/ai/auto-detect';
import type { PrintAiKeyRecord } from '@/types';

export interface PrintKeyCandidate {
  id: string;
  label: string;
  provider: string;
  providerName: string;
  model: string;
  baseUrl: string;
  apiKey: string;
  isPrimary: boolean;
  priority: number;
}

const memoryKeyCooldowns = new Map<string, number>();

export function defaultBaseUrlForPrintProvider(provider: string, customBaseUrl?: string | null): string {
  if (customBaseUrl?.trim()) return customBaseUrl.trim().replace(/\/+$/, '');
  if (provider === 'openrouter') return 'https://openrouter.ai/api/v1';
  if (provider === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta/openai';
  return 'https://api.openai.com/v1';
}

export function isPrintKeyAvailable(
  row: {
    id: string;
    is_active: boolean;
    status: string;
    rate_limited_until?: string | null;
    daily_limit?: number | null;
    requests_today?: number | null;
    quota_reset_at?: string | null;
  },
  nowMs = Date.now(),
): boolean {
  if (!row.is_active) return false;
  if (row.status === 'invalid' || row.status === 'disabled') return false;

  const memUntil = memoryKeyCooldowns.get(row.id) ?? 0;
  if (memUntil > nowMs) return false;

  if (row.rate_limited_until) {
    const dbUntil = new Date(row.rate_limited_until).getTime();
    if (Number.isFinite(dbUntil) && dbUntil > nowMs) return false;
  }

  // Daily quota limit enforcement (resets automatically once quota_reset_at passes)
  if (row.daily_limit && row.daily_limit > 0) {
    const resetAtMs = row.quota_reset_at ? new Date(row.quota_reset_at).getTime() : 0;
    const activeCount = resetAtMs && nowMs >= resetAtMs ? 0 : Number(row.requests_today ?? 0);
    if (activeCount >= row.daily_limit) return false;
  }

  return true;
}

export function sortPrintKeyCandidates<
  T extends { is_primary: boolean; priority: number; created_at?: string },
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.is_primary && !b.is_primary) return -1;
    if (!a.is_primary && b.is_primary) return 1;
    if ((a.priority ?? 10) !== (b.priority ?? 10)) return (a.priority ?? 10) - (b.priority ?? 10);
    return String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
  });
}

export async function listCentralPrintKeys(
  db: SupabaseClient,
  accountId: string,
): Promise<PrintAiKeyRecord[]> {
  const { data } = await db
    .from('print_ai_keys')
    .select(
      'id, account_id, label, provider, provider_name, model, base_url, key_hint, is_primary, is_active, priority, daily_limit, requests_today, quota_reset_at, total_requests, successful_requests, failed_requests, rate_limit_errors, status, rate_limited_until, last_used_at, last_tested_at, last_error, created_at, updated_at',
    )
    .eq('account_id', accountId)
    .order('is_primary', { ascending: false })
    .order('priority', { ascending: true })
    .order('created_at', { ascending: true });

  return (data ?? []) as PrintAiKeyRecord[];
}

export async function saveCentralPrintKey(
  db: SupabaseClient,
  args: {
    accountId: string;
    userId: string;
    id?: string;
    label?: string;
    apiKey?: string;
    provider?: string;
    model?: string;
    baseUrl?: string | null;
    isPrimary?: boolean;
    isActive?: boolean;
    priority?: number;
    dailyLimit?: number | null;
    skipRemoteDetect?: boolean;
  },
): Promise<PrintAiKeyRecord> {
  const nowIso = new Date().toISOString();

  if (args.isPrimary) {
    await db
      .from('print_ai_keys')
      .update({ is_primary: false })
      .eq('account_id', args.accountId);
  }

  let provider = args.provider?.trim() || '';
  let providerName = '';
  let model = args.model?.trim() || '';
  let baseUrl = args.baseUrl?.trim() || null;
  let cleanKey = args.apiKey?.trim() || '';

  if (cleanKey.startsWith('Bearer ')) cleanKey = cleanKey.slice(7).trim();

  if (cleanKey && !cleanKey.includes('••••')) {
    const guess = detectProviderFromKey(cleanKey, baseUrl ?? undefined);
    if (!provider) provider = guess.provider;
    providerName = guess.providerName;
    if (!baseUrl && guess.baseUrl) baseUrl = guess.baseUrl;

    if (!args.skipRemoteDetect && (!args.model || !args.provider)) {
      const detected = await autoDetectAiCredentials({
        apiKey: cleanKey,
        baseUrl: baseUrl ?? undefined,
      });
      if (!detected.ok) {
        throw new Error(detected.error || 'Could not validate or auto-detect Print Studio AI key.');
      }
      provider = detected.provider;
      providerName = detected.providerName;
      if (!model) model = detected.model;
      if (!baseUrl && detected.baseUrl) baseUrl = detected.baseUrl;
    }
  }

  if (args.id && (!cleanKey || cleanKey.includes('••••'))) {
    // Metadata / priority / enable update on existing key
    const updatePatch: Record<string, unknown> = {
      updated_at: nowIso,
    };
    if (args.label !== undefined) updatePatch.label = args.label.trim();
    if (args.isPrimary !== undefined) updatePatch.is_primary = args.isPrimary;
    if (args.isActive !== undefined) {
      updatePatch.is_active = args.isActive;
      updatePatch.status = args.isActive ? (args.isPrimary ? 'active' : 'backup') : 'disabled';
    }
    if (args.priority !== undefined) updatePatch.priority = args.priority;
    if (args.dailyLimit !== undefined) updatePatch.daily_limit = args.dailyLimit;
    if (args.model) updatePatch.model = args.model.trim();

    const { data: updated, error } = await db
      .from('print_ai_keys')
      .update(updatePatch)
      .eq('account_id', args.accountId)
      .eq('id', args.id)
      .select(
        'id, account_id, label, provider, provider_name, model, base_url, key_hint, is_primary, is_active, priority, daily_limit, requests_today, quota_reset_at, total_requests, successful_requests, failed_requests, rate_limit_errors, status, rate_limited_until, last_used_at, last_tested_at, last_error, created_at, updated_at',
      )
      .single();

    if (error || !updated) throw new Error(error?.message ?? 'Failed to update key');
    return updated as PrintAiKeyRecord;
  }

  if (!cleanKey) throw new Error('API key is required.');
  if (!model) model = 'gpt-4o-mini';
  if (!providerName) {
    providerName = detectProviderFromKey(cleanKey, baseUrl ?? undefined).providerName;
  }

  const rowPayload = {
    account_id: args.accountId,
    label: args.label?.trim() || `${providerName} Print Key`,
    provider: provider || 'openai',
    provider_name: providerName,
    model,
    base_url: baseUrl,
    api_key_encrypted: encrypt(cleanKey),
    key_hint: maskApiKey(cleanKey),
    is_primary: Boolean(args.isPrimary),
    is_active: args.isActive !== false,
    priority: Number(args.priority ?? (args.isPrimary ? 1 : 10)),
    daily_limit: args.dailyLimit && args.dailyLimit > 0 ? args.dailyLimit : null,
    status: args.isActive === false ? 'disabled' : args.isPrimary ? 'active' : 'backup',
    last_tested_at: nowIso,
    last_error: null,
    created_by: args.userId,
    updated_at: nowIso,
  };

  const res = args.id
    ? await db
        .from('print_ai_keys')
        .update(rowPayload)
        .eq('account_id', args.accountId)
        .eq('id', args.id)
        .select(
          'id, account_id, label, provider, provider_name, model, base_url, key_hint, is_primary, is_active, priority, daily_limit, requests_today, quota_reset_at, total_requests, successful_requests, failed_requests, rate_limit_errors, status, rate_limited_until, last_used_at, last_tested_at, last_error, created_at, updated_at',
        )
        .single()
    : await db
        .from('print_ai_keys')
        .insert(rowPayload)
        .select(
          'id, account_id, label, provider, provider_name, model, base_url, key_hint, is_primary, is_active, priority, daily_limit, requests_today, quota_reset_at, total_requests, successful_requests, failed_requests, rate_limit_errors, status, rate_limited_until, last_used_at, last_tested_at, last_error, created_at, updated_at',
        )
        .single();

  if (res.error || !res.data) {
    throw new Error(res.error?.message ?? 'Failed to save Print AI key');
  }
  return res.data as PrintAiKeyRecord;
}

export async function testCentralPrintKey(
  db: SupabaseClient,
  accountId: string,
  keyId: string,
): Promise<{ ok: boolean; message: string }> {
  const { data: row } = await db
    .from('print_ai_keys')
    .select('*')
    .eq('account_id', accountId)
    .eq('id', keyId)
    .maybeSingle();

  if (!row?.api_key_encrypted) {
    return { ok: false, message: 'API key not found.' };
  }

  const plainKey = decrypt(String(row.api_key_encrypted));
  const baseUrl = defaultBaseUrlForPrintProvider(String(row.provider), row.base_url as string | null);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${plainKey}`,
      },
      body: JSON.stringify({
        model: String(row.model),
        max_tokens: 10,
        messages: [{ role: 'user', content: 'OK' }],
      }),
      signal: AbortSignal.timeout(12000),
    });
    const json = await res.json().catch(() => ({}));
    const ok = res.ok;
    const msg = ok
      ? `Verified ${row.provider_name} (${row.model})`
      : String(json?.error?.message ?? `Provider returned HTTP ${res.status}`);

    await db
      .from('print_ai_keys')
      .update({
        status: ok ? (row.is_primary ? 'active' : 'backup') : res.status === 401 ? 'invalid' : 'rate_limited',
        last_tested_at: new Date().toISOString(),
        last_error: ok ? null : msg,
        updated_at: new Date().toISOString(),
      })
      .eq('id', keyId);

    return { ok, message: msg };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection test failed';
    await db
      .from('print_ai_keys')
      .update({
        last_tested_at: new Date().toISOString(),
        last_error: msg,
        updated_at: new Date().toISOString(),
      })
      .eq('id', keyId);
    return { ok: false, message: msg };
  }
}

export async function getCandidatePrintKeys(
  db: SupabaseClient,
  accountId: string,
): Promise<PrintKeyCandidate[]> {
  const { data } = await db
    .from('print_ai_keys')
    .select('*')
    .eq('account_id', accountId);

  const now = Date.now();
  const rows = sortPrintKeyCandidates((data ?? []) as Array<Record<string, unknown> & { is_primary: boolean; priority: number }>);
  const candidates: PrintKeyCandidate[] = [];

  for (const r of rows) {
    if (
      !isPrintKeyAvailable(
        {
          id: String(r.id),
          is_active: Boolean(r.is_active),
          status: String(r.status),
          rate_limited_until: r.rate_limited_until as string | null,
          daily_limit: r.daily_limit as number | null,
          requests_today: r.requests_today as number | null,
          quota_reset_at: r.quota_reset_at as string | null,
        },
        now,
      )
    ) {
      continue;
    }
    try {
      const apiKey = decrypt(String(r.api_key_encrypted));
      if (!apiKey) continue;
      candidates.push({
        id: String(r.id),
        label: String(r.label),
        provider: String(r.provider),
        providerName: String(r.provider_name || r.provider),
        model: String(r.model),
        baseUrl: defaultBaseUrlForPrintProvider(String(r.provider), r.base_url as string | null),
        apiKey,
        isPrimary: Boolean(r.is_primary),
        priority: Number(r.priority ?? 10),
      });
    } catch {
      // Skip malformed key
    }
  }

  return candidates;
}

export async function recordCentralPrintKeyOutcome(
  db: SupabaseClient,
  keyId: string,
  outcome: { success: boolean; error?: unknown },
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { data: row } = await db.from('print_ai_keys').select('*').eq('id', keyId).maybeSingle();
  if (!row) return;

  const resetMs = row.quota_reset_at ? new Date(String(row.quota_reset_at)).getTime() : 0;
  const resetDue = !resetMs || Date.now() >= resetMs;
  const nextReqToday = resetDue ? 1 : Number(row.requests_today ?? 0) + 1;
  const nextResetAt = resetDue
    ? new Date(Date.now() + 86400_000).toISOString()
    : String(row.quota_reset_at);

  if (outcome.success) {
    const dailyLimit = row.daily_limit ? Number(row.daily_limit) : null;
    const hitLimit = dailyLimit !== null && nextReqToday >= dailyLimit;
    await db
      .from('print_ai_keys')
      .update({
        requests_today: nextReqToday,
        quota_reset_at: nextResetAt,
        total_requests: Number(row.total_requests ?? 0) + 1,
        successful_requests: Number(row.successful_requests ?? 0) + 1,
        last_used_at: nowIso,
        last_error: null,
        status: hitLimit ? 'exhausted' : row.is_primary ? 'active' : 'backup',
        updated_at: nowIso,
      })
      .eq('id', keyId);
    return;
  }

  const errMsg = (
    outcome.error instanceof Error ? outcome.error.message : String(outcome.error ?? 'Error')
  ).slice(0, 500);
  const kind = classifyAiError(outcome.error);
  const cooldownMs = getCooldownMs(kind);
  memoryKeyCooldowns.set(keyId, Date.now() + cooldownMs);

  const patch: Record<string, unknown> = {
    requests_today: nextReqToday,
    quota_reset_at: nextResetAt,
    total_requests: Number(row.total_requests ?? 0) + 1,
    failed_requests: Number(row.failed_requests ?? 0) + 1,
    last_used_at: nowIso,
    last_error: errMsg,
    updated_at: nowIso,
  };

  if (isAuthError(outcome.error)) {
    patch.status = 'invalid';
  } else if (isRateLimitOrQuotaError(outcome.error)) {
    patch.rate_limit_errors = Number(row.rate_limit_errors ?? 0) + 1;
    patch.rate_limited_until = new Date(Date.now() + cooldownMs).toISOString();
    patch.status = /quota|exceeded|insufficient/i.test(errMsg) ? 'exhausted' : 'rate_limited';
  }

  await db.from('print_ai_keys').update(patch).eq('id', keyId);
}

/**
 * Executes a Print Studio AI call across all eligible keys in the Central Key Pool,
 * automatically falling back to the next key/provider on quota, rate-limit, or auth errors,
 * bounded by `maxAttempts` to prevent runaway API spend.
 */
export async function executeWithPrintKeyPool<T>(
  db: SupabaseClient,
  accountId: string,
  fn: (key: PrintKeyCandidate) => Promise<T>,
  opts?: { maxAttempts?: number; overrideCandidates?: PrintKeyCandidate[] },
): Promise<{ result: T; keyUsed: PrintKeyCandidate; attempts: number }> {
  const candidates =
    opts?.overrideCandidates ?? (await getCandidatePrintKeys(db, accountId));
  if (candidates.length === 0) {
    throw new Error(
      'No active API key configured in Print Studio Central AI Key Pool.',
    );
  }

  const maxAttempts = Math.min(candidates.length, opts?.maxAttempts ?? 4);
  let lastError: unknown = null;

  for (let i = 0; i < maxAttempts; i++) {
    const key = candidates[i];
    try {
      const result = await fn(key);
      if (!opts?.overrideCandidates) {
        await recordCentralPrintKeyOutcome(db, key.id, { success: true });
      }
      return { result, keyUsed: key, attempts: i + 1 };
    } catch (err) {
      lastError = err;
      if (!opts?.overrideCandidates) {
        await recordCentralPrintKeyOutcome(db, key.id, { success: false, error: err });
      }
      // Continue automatically to next key / compatible provider
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError ?? 'All Print Studio AI keys failed.'));
}
