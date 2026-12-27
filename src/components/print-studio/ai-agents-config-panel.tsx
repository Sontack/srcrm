'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Bot,
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  Star,
  TestTube2,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  PrintAgentConfigRecord,
  PrintAgentRole,
  PrintAiKeyRecord,
} from '@/types';
import { PRINT_AGENT_ROLE_META } from '@/lib/print-studio/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';

interface UsageLogRow {
  id: string;
  agent_role: string;
  provider: string;
  model: string;
  estimated_tokens: number;
  actual_tokens: number;
  cache_hit: boolean;
  status: string;
  latency_ms: number | null;
  created_at: string;
}

export function AiAgentsConfigPanel({ canEdit }: { canEdit: boolean }) {
  const [keys, setKeys] = useState<PrintAiKeyRecord[]>([]);
  const [agents, setAgents] = useState<PrintAgentConfigRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLogRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Add Central Key Form (auto-detects provider & model)
  const [newLabel, setNewLabel] = useState('');
  const [newApiKey, setNewApiKey] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newBaseUrl, setNewBaseUrl] = useState('');
  const [newPriority, setNewPriority] = useState(1);
  const [newDailyLimit, setNewDailyLimit] = useState<string>('');
  const [newIsPrimary, setNewIsPrimary] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [keysRes, agentsRes] = await Promise.all([
        fetch('/api/print-studio/keys', { cache: 'no-store' }),
        fetch('/api/print-studio/agents', { cache: 'no-store' }),
      ]);
      const keysJson = await keysRes.json();
      const agentsJson = await agentsRes.json();
      if (keysRes.ok) setKeys(keysJson.keys ?? []);
      if (agentsRes.ok) {
        setAgents(agentsJson.agents ?? []);
        setUsageLogs(agentsJson.usageLogs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddKey = async () => {
    if (!newApiKey.trim()) {
      toast.error('Paste an API key (OpenAI, Gemini, OpenRouter, Groq, or compatible)');
      return;
    }
    setSavingKey(true);
    try {
      const res = await fetch('/api/print-studio/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: newLabel.trim() || undefined,
          api_key: newApiKey.trim(),
          model: newModel.trim() || undefined,
          base_url: newBaseUrl.trim() || undefined,
          priority: newPriority,
          daily_limit: newDailyLimit ? Number(newDailyLimit) : null,
          is_primary: newIsPrimary || keys.length === 0,
          is_active: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to add AI key');
        return;
      }
      toast.success(
        `Added "${data.key.label}" (${data.key.provider_name} / ${data.key.model}) cleanly`,
      );
      setNewLabel('');
      setNewApiKey('');
      setNewModel('');
      setNewBaseUrl('');
      setNewDailyLimit('');
      await load();
    } finally {
      setSavingKey(false);
    }
  };

  const handleKeyPatch = async (key: PrintAiKeyRecord, patch: Record<string, unknown>) => {
    const res = await fetch('/api/print-studio/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: key.id, ...patch }),
    });
    if (res.ok) {
      toast.success('Updated Central AI Key settings');
      await load();
    } else {
      const d = await res.json();
      toast.error(d.error ?? 'Failed to update key');
    }
  };

  const handleTestKey = async (id: string) => {
    setTestingKeyId(id);
    try {
      const res = await fetch('/api/print-studio/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', id }),
      });
      const data = await res.json();
      if (data.ok) toast.success(data.message);
      else toast.error(data.message ?? 'Connection test failed');
      await load();
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleDeleteKey = async (key: PrintAiKeyRecord) => {
    if (!confirm(`Delete "${key.label}" (${key.key_hint}) from the Central Key Pool?`)) return;
    const res = await fetch(`/api/print-studio/keys?id=${encodeURIComponent(key.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      toast.success('Removed key cleanly');
      await load();
    }
  };

  const toggleAgentRole = async (role: PrintAgentRole, enabled: boolean, agent: PrintAgentConfigRecord) => {
    const res = await fetch('/api/print-studio/agents', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent_role: role,
        provider: agent.provider,
        model: agent.model,
        is_enabled: enabled,
      }),
    });
    if (res.ok) {
      toast.success(`${PRINT_AGENT_ROLE_META[role].title} ${enabled ? 'enabled' : 'paused'}`);
      await load();
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading Central AI Key Pool &amp; Agent Roles...
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      {/* 1. CENTRAL AI API KEY POOL */}
      <div className="rounded-xl border border-primary/30 bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 pb-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <KeyRound className="size-4 text-primary" />
              1. Central AI API Key Pool (Shared by All Print Studio Agents)
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Add multiple API keys across OpenAI, Gemini, OpenRouter, or compatible providers in ONE place. When a key hits a quota or rate limit, Print Studio automatically rotates to the next healthy key. Local Sharp &amp; PDF-lib handle resize/rotate/crop at zero AI cost.
            </p>
          </div>
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-400">
            {keys.filter((k) => k.is_active && k.status !== 'invalid').length} Active Keys in Pool
          </Badge>
        </div>

        {/* Add Key Form */}
        {canEdit && (
          <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5 space-y-3">
            <div className="font-semibold">Add API Key to Central Pool (Auto-Detects Provider &amp; Model)</div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
              <div className="sm:col-span-2">
                <Label className="text-[11px]">API Key *</Label>
                <Input
                  type="password"
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  placeholder="sk-..., AIzaSy..., sk-or-..., gsk_..."
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Label (Optional)</Label>
                <Input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. Gemini Backup #2"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Model Override (Optional)</Label>
                <Input
                  value={newModel}
                  onChange={(e) => setNewModel(e.target.value)}
                  placeholder="Auto-detect"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Priority (1 = First)</Label>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={newPriority}
                  onChange={(e) => setNewPriority(Number(e.target.value))}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Daily Request Cap</Label>
                <Input
                  type="number"
                  min={0}
                  value={newDailyLimit}
                  onChange={(e) => setNewDailyLimit(e.target.value)}
                  placeholder="Unlimited"
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsPrimary}
                    onChange={(e) => setNewIsPrimary(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>Set as Primary Key</span>
                </label>
                <Input
                  value={newBaseUrl}
                  onChange={(e) => setNewBaseUrl(e.target.value)}
                  placeholder="Optional custom Base URL"
                  className="h-7 w-56 text-[11px]"
                />
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleAddKey}
                disabled={savingKey}
                className="h-8 gap-1.5 text-xs"
              >
                {savingKey ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                Validate &amp; Add to Pool
              </Button>
            </div>
          </div>
        )}

        {/* Saved Pool Table */}
        {keys.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-muted-foreground">
            No API keys added yet. Add 1 or more OpenAI / Gemini / OpenRouter keys above for smart OCR and quality checking.
          </div>
        ) : (
          <div className="space-y-2">
            {keys.map((k) => {
              const remaining =
                k.daily_limit && k.daily_limit > 0
                  ? Math.max(0, k.daily_limit - (k.requests_today ?? 0))
                  : null;
              return (
                <div
                  key={k.id}
                  className="rounded-xl border border-border/80 bg-background/50 p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {k.is_primary && (
                        <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 text-[10px]" variant="outline">
                          <Star className="size-3 mr-0.5" /> Primary
                        </Badge>
                      )}
                      <span className="font-bold text-sm">{k.label}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {k.provider_name} • {k.model}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {k.key_hint}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${
                          k.status === 'active' || k.status === 'backup'
                            ? 'border-emerald-500/40 text-emerald-400'
                            : 'border-rose-500/40 text-rose-400'
                        }`}
                      >
                        {k.status}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Priority #{k.priority} • Requests: {k.successful_requests}/{k.total_requests} ok
                      {remaining !== null && ` • Remaining today: ${remaining}/${k.daily_limit}`}
                      {k.last_error && (
                        <span className="text-rose-400 ml-2">• Error: {k.last_error}</span>
                      )}
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Switch
                        checked={k.is_active}
                        onCheckedChange={(v) => handleKeyPatch(k, { is_active: v })}
                      />
                      {!k.is_primary && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleKeyPatch(k, { is_primary: true })}
                          className="h-7 text-[11px]"
                        >
                          Make Primary
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={testingKeyId === k.id}
                        onClick={() => handleTestKey(k.id)}
                        className="h-7 gap-1 text-[11px]"
                      >
                        {testingKeyId === k.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <TestTube2 className="size-3" />
                        )}
                        Test
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDeleteKey(k)}
                        className="size-7 text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. LOGICAL AGENT ROLES SHARING THE CENTRAL POOL */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Bot className="size-4 text-primary" />
            2. AI Agent Roles (Logically Separated, Shared Central Pool)
          </h3>
          <p className="text-[11px] text-muted-foreground">
            All 5 Print Studio roles pull automatically from your Central Key Pool above with automatic fallback &amp; SHA-256 caching. Toggle individual roles on or off cleanly.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {agents.map((agent) => {
            const meta = PRINT_AGENT_ROLE_META[agent.agent_role];
            return (
              <div
                key={agent.agent_role}
                className="rounded-xl border border-border/80 bg-background/50 p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold">{meta.title}</div>
                  <Switch
                    checked={agent.is_enabled}
                    disabled={!canEdit}
                    onCheckedChange={(v) => toggleAgentRole(agent.agent_role, v, agent)}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">{meta.description}</p>
                <div className="text-[10px] rounded bg-muted/30 px-2 py-1 text-muted-foreground">
                  {meta.costNote}
                </div>
                {agent.last_test_status === 'error' && (
                  <div className="text-[10px] text-rose-400 flex items-center gap-1">
                    <XCircle className="size-3" /> {agent.last_error}
                  </div>
                )}
                {agent.last_test_status === 'ok' && (
                  <div className="text-[10px] text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="size-3" /> Healthy
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. USAGE & CACHE LOG */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h4 className="font-bold text-sm">AI Usage &amp; Cache Savings Log</h4>
        {usageLogs.length === 0 ? (
          <div className="text-muted-foreground py-4 text-center">
            No Print Studio AI API usage recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Agent Role</th>
                  <th className="py-2 pr-3">Provider / Model</th>
                  <th className="py-2 pr-3">Tokens</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Latency</th>
                  <th className="py-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {usageLogs.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-3 font-medium">{u.agent_role}</td>
                    <td className="py-2 pr-3">
                      {u.provider} / {u.model}
                    </td>
                    <td className="py-2 pr-3">
                      {u.cache_hit ? (
                        <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-400">
                          0 (Cached)
                        </Badge>
                      ) : (
                        u.actual_tokens
                      )}
                    </td>
                    <td className="py-2 pr-3">{u.status}</td>
                    <td className="py-2 pr-3">{u.latency_ms ?? '-'} ms</td>
                    <td className="py-2">{new Date(u.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
