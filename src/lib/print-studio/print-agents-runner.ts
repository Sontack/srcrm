import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';
import { maskApiKey } from '@/lib/ai/keys-helper';
import { PRINT_AGENT_ROLE_META } from './constants';
import {
  executeWithPrintKeyPool,
  type PrintKeyCandidate,
} from './central-key-pool';
import type { PrintAgentConfigRecord, PrintAgentRole } from '@/types';

export interface OcrResult {
  text: string;
  confidence: number;
  uncertainAreas: Array<{ area: string; text: string; reason: string }>;
  cacheHit: boolean;
  providerUsed: string;
  modelUsed: string;
  tokensUsed: number;
}

export interface QualityCheckResult {
  isReadable: boolean;
  recommendation: 'good' | 'needs_review' | 'poor_rejected';
  issues: string[];
  customerNoticeBn: string | null;
  cacheHit: boolean;
}

function defaultBaseUrlForProvider(provider: string, customBaseUrl?: string | null): string {
  if (customBaseUrl?.trim()) return customBaseUrl.trim().replace(/\/+$/, '');
  if (provider === 'openrouter') return 'https://openrouter.ai/api/v1';
  if (provider === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta/openai';
  return 'https://api.openai.com/v1';
}

export async function listPrintAgentConfigs(
  db: SupabaseClient,
  accountId: string,
): Promise<PrintAgentConfigRecord[]> {
  const { data } = await db
    .from('print_agent_configs')
    .select(
      'id, account_id, agent_role, provider, model, base_url, key_hint, is_enabled, fallback_provider, fallback_model, fallback_base_url, last_tested_at, last_test_status, last_error, updated_at',
    )
    .eq('account_id', accountId);

  const byRole = new Map<string, Record<string, unknown>>(
    (data ?? []).map((row) => [String(row.agent_role), row as Record<string, unknown>]),
  );

  const roles: PrintAgentRole[] = [
    'document_processing',
    'ocr_recognition',
    'image_enhancement',
    'passport_photo',
    'quality_check',
  ];

  return roles.map((role) => {
    const existing = byRole.get(role);
    const meta = PRINT_AGENT_ROLE_META[role];
    if (!existing) {
      return {
        account_id: accountId,
        agent_role: role,
        provider: meta.defaultProvider,
        model: meta.defaultModel,
        base_url: null,
        key_hint: null,
        has_api_key: false,
        is_enabled: false,
        fallback_provider: null,
        fallback_model: null,
        fallback_base_url: null,
        last_tested_at: null,
        last_test_status: null,
        last_error: null,
      };
    }

    return {
      id: String(existing.id),
      account_id: accountId,
      agent_role: role,
      provider: String(existing.provider),
      model: String(existing.model),
      base_url: (existing.base_url as string | null) ?? null,
      key_hint: (existing.key_hint as string | null) ?? null,
      has_api_key: Boolean(existing.key_hint),
      is_enabled: Boolean(existing.is_enabled),
      fallback_provider: (existing.fallback_provider as string | null) ?? null,
      fallback_model: (existing.fallback_model as string | null) ?? null,
      fallback_base_url: (existing.fallback_base_url as string | null) ?? null,
      last_tested_at: (existing.last_tested_at as string | null) ?? null,
      last_test_status: (existing.last_test_status as string | null) ?? null,
      last_error: (existing.last_error as string | null) ?? null,
    };
  });
}

export async function savePrintAgentConfig(
  db: SupabaseClient,
  args: {
    accountId: string;
    userId: string;
    agentRole: PrintAgentRole;
    provider: string;
    model: string;
    baseUrl?: string | null;
    apiKey?: string | null;
    isEnabled: boolean;
    fallbackProvider?: string | null;
    fallbackModel?: string | null;
    fallbackBaseUrl?: string | null;
  },
): Promise<PrintAgentConfigRecord> {
  const { data: existing } = await db
    .from('print_agent_configs')
    .select('api_key_encrypted, key_hint')
    .eq('account_id', args.accountId)
    .eq('agent_role', args.agentRole)
    .maybeSingle();

  let apiKeyEncrypted = (existing?.api_key_encrypted as string | null) ?? null;
  let keyHint = (existing?.key_hint as string | null) ?? null;

  if (args.apiKey && args.apiKey.trim() && !args.apiKey.includes('••••')) {
    const cleanKey = args.apiKey.trim();
    apiKeyEncrypted = encrypt(cleanKey);
    keyHint = maskApiKey(cleanKey);
  }

  const { data: saved, error } = await db
    .from('print_agent_configs')
    .upsert(
      {
        account_id: args.accountId,
        agent_role: args.agentRole,
        provider: args.provider.trim(),
        model: args.model.trim(),
        base_url: args.baseUrl?.trim() || null,
        api_key_encrypted: apiKeyEncrypted,
        key_hint: keyHint,
        is_enabled: args.isEnabled,
        fallback_provider: args.fallbackProvider?.trim() || null,
        fallback_model: args.fallbackModel?.trim() || null,
        fallback_base_url: args.fallbackBaseUrl?.trim() || null,
        updated_by: args.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id,agent_role' },
    )
    .select(
      'id, account_id, agent_role, provider, model, base_url, key_hint, is_enabled, fallback_provider, fallback_model, fallback_base_url, last_tested_at, last_test_status, last_error',
    )
    .single();

  if (error || !saved) {
    throw new Error(error?.message ?? 'Failed to save Print Agent config');
  }

  return {
    ...(saved as unknown as PrintAgentConfigRecord),
    has_api_key: Boolean(saved.key_hint),
  };
}

async function isAgentRoleEnabled(
  db: SupabaseClient,
  accountId: string,
  role: PrintAgentRole,
): Promise<boolean> {
  const { data } = await db
    .from('print_agent_configs')
    .select('is_enabled')
    .eq('account_id', accountId)
    .eq('agent_role', role)
    .maybeSingle();

  // Default ON when using Central Key Pool unless explicitly disabled by admin
  return data ? Boolean(data.is_enabled) : true;
}

async function resolveFallbackLegacyKey(
  db: SupabaseClient,
  accountId: string,
  role: PrintAgentRole,
): Promise<PrintKeyCandidate | null> {
  const { data } = await db
    .from('print_agent_configs')
    .select('provider, model, base_url, api_key_encrypted, is_enabled')
    .eq('account_id', accountId)
    .eq('agent_role', role)
    .maybeSingle();

  if (!data || !data.is_enabled || !data.api_key_encrypted) {
    return null;
  }

  try {
    const apiKey = decrypt(String(data.api_key_encrypted));
    if (!apiKey) return null;
    return {
      id: `legacy-${role}`,
      label: `Legacy ${role}`,
      provider: String(data.provider),
      providerName: String(data.provider),
      model: String(data.model),
      baseUrl: defaultBaseUrlForProvider(String(data.provider), data.base_url as string | null),
      apiKey,
      isPrimary: false,
      priority: 99,
    };
  } catch {
    return null;
  }
}

export async function testPrintAgentConnection(
  db: SupabaseClient,
  args: {
    accountId: string;
    agentRole: PrintAgentRole;
    overrideKey?: string | null;
    provider?: string;
    model?: string;
    baseUrl?: string | null;
  },
): Promise<{ ok: boolean; message: string }> {
  let provider = args.provider ?? 'openai';
  let model = args.model ?? 'gpt-4o-mini';
  let baseUrl = defaultBaseUrlForProvider(provider, args.baseUrl);
  let apiKey = args.overrideKey?.trim() && !args.overrideKey.includes('••••')
    ? args.overrideKey.trim()
    : '';

  if (!apiKey) {
    const { data } = await db
      .from('print_agent_configs')
      .select('provider, model, base_url, api_key_encrypted')
      .eq('account_id', args.accountId)
      .eq('agent_role', args.agentRole)
      .maybeSingle();
    if (!data?.api_key_encrypted) {
      return { ok: false, message: 'No API key saved for this Print Agent yet.' };
    }
    provider = String(data.provider);
    model = String(data.model);
    baseUrl = defaultBaseUrlForProvider(provider, data.base_url as string | null);
    apiKey = decrypt(String(data.api_key_encrypted));
  }

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 12,
        messages: [{ role: 'user', content: 'Reply with OK' }],
      }),
      signal: AbortSignal.timeout(12000),
    });

    const json = await res.json().catch(() => ({}));
    const ok = res.ok;
    const msg = ok
      ? `Connected (${provider} / ${model})`
      : String(json?.error?.message ?? `Provider returned HTTP ${res.status}`);

    await db
      .from('print_agent_configs')
      .update({
        last_tested_at: new Date().toISOString(),
        last_test_status: ok ? 'ok' : 'error',
        last_error: ok ? null : msg,
      })
      .eq('account_id', args.accountId)
      .eq('agent_role', args.agentRole);

    return { ok, message: msg };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed';
    await db
      .from('print_agent_configs')
      .update({
        last_tested_at: new Date().toISOString(),
        last_test_status: 'error',
        last_error: msg,
      })
      .eq('account_id', args.accountId)
      .eq('agent_role', args.agentRole);

    return { ok: false, message: msg };
  }
}

/**
 * Checks SHA-256 usage cache so identical documents never trigger repeat paid AI calls.
 */
async function lookupCachedAgentResult<T>(
  db: SupabaseClient,
  accountId: string,
  agentRole: PrintAgentRole,
  fileSha256: string,
): Promise<T | null> {
  const { data } = await db
    .from('print_agent_usage')
    .select('result_summary')
    .eq('account_id', accountId)
    .eq('agent_role', agentRole)
    .eq('file_sha256', fileSha256)
    .eq('status', 'completed')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return (data?.result_summary as T | null) ?? null;
}

async function logPrintAgentUsage(
  db: SupabaseClient,
  args: {
    accountId: string;
    printJobId?: string | null;
    agentRole: PrintAgentRole;
    provider: string;
    model: string;
    fileSha256?: string | null;
    tokens: number;
    cacheHit: boolean;
    status: 'completed' | 'failed' | 'cached';
    resultSummary?: unknown;
    errorMessage?: string | null;
    latencyMs: number;
  },
) {
  await db.from('print_agent_usage').insert({
    account_id: args.accountId,
    print_job_id: args.printJobId ?? null,
    agent_role: args.agentRole,
    provider: args.provider,
    model: args.model,
    file_sha256: args.fileSha256 ?? null,
    estimated_tokens: args.tokens,
    actual_tokens: args.cacheHit ? 0 : args.tokens,
    cache_hit: args.cacheHit,
    status: args.status,
    result_summary: args.resultSummary ?? null,
    error_message: args.errorMessage ?? null,
    latency_ms: args.latencyMs,
  });
}

/**
 * Dedicated OCR & Text Recognition Agent.
 * Strictly NEVER fabricates or guesses unclear names, dates, Aadhaar/PAN IDs, or addresses.
 * Marks unreadable text inside `uncertainAreas` for manual human verification.
 */
export async function runDedicatedOcrAgent(
  db: SupabaseClient,
  args: {
    accountId: string;
    printJobId: string;
    fileSha256: string;
    imageBase64DataUrl: string;
  },
): Promise<OcrResult> {
  const startedAt = Date.now();
  const cached = await lookupCachedAgentResult<OcrResult>(
    db,
    args.accountId,
    'ocr_recognition',
    args.fileSha256,
  );
  if (cached) {
    await logPrintAgentUsage(db, {
      accountId: args.accountId,
      printJobId: args.printJobId,
      agentRole: 'ocr_recognition',
      provider: cached.providerUsed,
      model: cached.modelUsed,
      fileSha256: args.fileSha256,
      tokens: 0,
      cacheHit: true,
      status: 'cached',
      resultSummary: cached,
      latencyMs: Date.now() - startedAt,
    });
    return { ...cached, cacheHit: true };
  }

  const roleEnabled = await isAgentRoleEnabled(db, args.accountId, 'ocr_recognition');
  if (!roleEnabled) {
    return {
      text: '',
      confidence: 0,
      uncertainAreas: [
        {
          area: 'OCR Agent Paused',
          text: '[MANUAL REVIEW]',
          reason: 'OCR & Text Recognition Agent is currently disabled in Print Studio Settings.',
        },
      ],
      cacheHit: false,
      providerUsed: 'local',
      modelUsed: 'disabled',
      tokensUsed: 0,
    };
  }

  try {
    const legacyFallback = await resolveFallbackLegacyKey(db, args.accountId, 'ocr_recognition');
    const exec = await executeWithPrintKeyPool(
      db,
      args.accountId,
      async (key) => {
        const res = await fetch(`${key.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key.apiKey}`,
          },
          body: JSON.stringify({
            model: key.model,
            temperature: 0,
            max_tokens: 1400,
            messages: [
              {
                role: 'system',
                content: `You are a strict Bengali + English Document OCR Transcription Agent.
RULES:
1. Transcribe ONLY clearly visible printed or handwritten text verbatim in original Bengali/English.
2. NEVER invent, guess, autocomplete, or infer blurry digits, names, dates, Aadhaar/PAN numbers, or addresses.
3. For any unreadable or faint section, mark it as "[UNCLEAR]" and list it in uncertainAreas.
Return STRICT JSON only:
{"text":"...", "confidence": 0-100, "uncertainAreas":[{"area":"...", "text":"[UNCLEAR]", "reason":"..."}]}`,
              },
              {
                role: 'user',
                content: [
                  { type: 'text', text: 'Extract exact Bengali/English text from this document image.' },
                  { type: 'image_url', image_url: { url: args.imageBase64DataUrl } },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error?.message ?? `OCR provider HTTP ${res.status}`);
        }
        return json;
      },
      {
        maxAttempts: 4,
        overrideCandidates: legacyFallback ? [legacyFallback] : undefined,
      },
    );

    const json = exec.result;
    const rawContent = String(json?.choices?.[0]?.message?.content ?? '');
    const tokensUsed = Number(json?.usage?.total_tokens ?? 0);
    const match = rawContent.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : { text: rawContent, confidence: 75, uncertainAreas: [] };

    const result: OcrResult = {
      text: String(parsed.text ?? ''),
      confidence: Math.max(0, Math.min(100, Number(parsed.confidence ?? 80))),
      uncertainAreas: Array.isArray(parsed.uncertainAreas) ? parsed.uncertainAreas : [],
      cacheHit: false,
      providerUsed: exec.keyUsed.providerName,
      modelUsed: exec.keyUsed.model,
      tokensUsed,
    };

    await logPrintAgentUsage(db, {
      accountId: args.accountId,
      printJobId: args.printJobId,
      agentRole: 'ocr_recognition',
      provider: exec.keyUsed.provider,
      model: exec.keyUsed.model,
      fileSha256: args.fileSha256,
      tokens: tokensUsed,
      cacheHit: false,
      status: 'completed',
      resultSummary: result,
      latencyMs: Date.now() - startedAt,
    });

    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OCR request failed';
    await logPrintAgentUsage(db, {
      accountId: args.accountId,
      printJobId: args.printJobId,
      agentRole: 'ocr_recognition',
      provider: 'central-pool',
      model: 'auto',
      fileSha256: args.fileSha256,
      tokens: 0,
      cacheHit: false,
      status: 'failed',
      errorMessage: msg,
      latencyMs: Date.now() - startedAt,
    });
    return {
      text: '',
      confidence: 0,
      uncertainAreas: [{ area: 'OCR Notice', text: '[MANUAL REVIEW NEEDED]', reason: msg }],
      cacheHit: false,
      providerUsed: 'central-pool',
      modelUsed: 'none',
      tokensUsed: 0,
    };
  }
}

/**
 * Dedicated Print Quality Checking Agent — coordinates with WhatsApp Chatting Agent
 * without creating infinite loops when scans/photos are genuinely blurry.
 */
export async function runQualityCheckAgent(
  db: SupabaseClient,
  args: {
    accountId: string;
    printJobId: string;
    fileSha256: string;
    localIssues: string[];
    localStatus: 'good' | 'needs_review' | 'poor_rejected';
    imageBase64DataUrl?: string | null;
  },
): Promise<QualityCheckResult> {
  // Fast zero-cost local check first when issues are decisive
  if (args.localStatus === 'poor_rejected') {
    return {
      isReadable: false,
      recommendation: 'poor_rejected',
      issues: args.localIssues,
      customerNoticeBn:
        'আপনার পাঠানো ডকুমেন্টটির ছবি পরিষ্কার নয়। অনুগ্রহ করে আরও পরিষ্কার ছবি বা PDF পাঠান।',
      cacheHit: false,
    };
  }

  const roleEnabled = await isAgentRoleEnabled(db, args.accountId, 'quality_check');
  if (!roleEnabled || !args.imageBase64DataUrl) {
    return {
      isReadable: true,
      recommendation: args.localStatus,
      issues: args.localIssues,
      customerNoticeBn: null,
      cacheHit: false,
    };
  }

  const cached = await lookupCachedAgentResult<QualityCheckResult>(
    db,
    args.accountId,
    'quality_check',
    args.fileSha256,
  );
  if (cached) {
    return { ...cached, cacheHit: true };
  }

  const startedAt = Date.now();
  try {
    const exec = await executeWithPrintKeyPool(db, args.accountId, async (key) => {
      const res = await fetch(`${key.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key.apiKey}`,
        },
        body: JSON.stringify({
          model: key.model,
          temperature: 0,
          max_tokens: 300,
          messages: [
            {
              role: 'system',
              content:
                'Assess whether this customer image/scan is clear enough to print. Return STRICT JSON: {"isReadable":boolean,"recommendation":"good"|"needs_review"|"poor_rejected","issues":string[]}',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Check print clarity, blur, glare, and cut-off edges.' },
                { type: 'image_url', image_url: { url: args.imageBase64DataUrl } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(15000),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message ?? 'Quality check failed');
      return json;
    });

    const json = exec.result;
    const rawContent = String(json?.choices?.[0]?.message?.content ?? '');
    const tokensUsed = Number(json?.usage?.total_tokens ?? 0);
    const match = rawContent.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : {};

    const rec: QualityCheckResult['recommendation'] =
      parsed.recommendation === 'poor_rejected'
        ? 'poor_rejected'
        : parsed.recommendation === 'needs_review'
          ? 'needs_review'
          : args.localStatus;

    const result: QualityCheckResult = {
      isReadable: parsed.isReadable !== false && rec !== 'poor_rejected',
      recommendation: rec,
      issues: [
        ...args.localIssues,
        ...(Array.isArray(parsed.issues) ? parsed.issues.map(String) : []),
      ],
      customerNoticeBn:
        rec === 'poor_rejected'
          ? 'আপনার পাঠানো ডকুমেন্টটির ছবি পরিষ্কার নয়। অনুগ্রহ করে আরও পরিষ্কার ছবি বা PDF পাঠান।'
          : null,
      cacheHit: false,
    };

    await logPrintAgentUsage(db, {
      accountId: args.accountId,
      printJobId: args.printJobId,
      agentRole: 'quality_check',
      provider: exec.keyUsed.provider,
      model: exec.keyUsed.model,
      fileSha256: args.fileSha256,
      tokens: tokensUsed,
      cacheHit: false,
      status: 'completed',
      resultSummary: result,
      latencyMs: Date.now() - startedAt,
    });

    return result;
  } catch {
    return {
      isReadable: true,
      recommendation: args.localStatus,
      issues: args.localIssues,
      customerNoticeBn: null,
      cacheHit: false,
    };
  }
}
