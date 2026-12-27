'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Bot,
  CheckCircle2,
  KeyRound,
  Loader2,
  Save,
  TestTube2,
  XCircle,
} from 'lucide-react';
import type { PrintAgentConfigRecord, PrintAgentRole } from '@/types';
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
  const [agents, setAgents] = useState<PrintAgentConfigRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiKeyDrafts, setApiKeyDrafts] = useState<Record<string, string>>({});
  const [savingRole, setSavingRole] = useState<string | null>(null);
  const [testingRole, setTestingRole] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/print-studio/agents', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        setAgents(data.agents ?? []);
        setUsageLogs(data.usageLogs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateLocal = (role: PrintAgentRole, patch: Partial<PrintAgentConfigRecord>) => {
    setAgents((prev) =>
      prev.map((a) => (a.agent_role === role ? { ...a, ...patch } : a)),
    );
  };

  const handleSave = async (agent: PrintAgentConfigRecord) => {
    setSavingRole(agent.agent_role);
    try {
      const res = await fetch('/api/print-studio/agents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...agent,
          api_key: apiKeyDrafts[agent.agent_role] ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save Print Agent config');
        return;
      }
      setApiKeyDrafts((d) => ({ ...d, [agent.agent_role]: '' }));
      toast.success(`${PRINT_AGENT_ROLE_META[agent.agent_role].title} configuration saved securely`);
      await load();
    } finally {
      setSavingRole(null);
    }
  };

  const handleTest = async (agent: PrintAgentConfigRecord) => {
    setTestingRole(agent.agent_role);
    try {
      const res = await fetch('/api/print-studio/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent_role: agent.agent_role,
          provider: agent.provider,
          model: agent.model,
          base_url: agent.base_url,
          api_key: apiKeyDrafts[agent.agent_role] ?? undefined,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(data.message);
      } else {
        toast.error(data.message ?? 'Connection test failed');
      }
      await load();
    } finally {
      setTestingRole(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading dedicated Print Studio AI Agents...
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs space-y-1">
        <div className="font-bold flex items-center gap-1.5 text-primary">
          <KeyRound className="size-4" />
          Cost-Optimized &amp; Isolated AI Architecture
        </div>
        <p className="text-muted-foreground">
          These API keys are encrypted at rest and completely separate from your WhatsApp Chatting AI. Standard resize, crop, border cleanup, passport sheet grids, and PDF combining run locally via Sharp &amp; pdf-lib at zero AI cost. Document OCR &amp; quality results are cached by SHA-256 hash so identical files never repeat paid calls.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {agents.map((agent) => {
          const meta = PRINT_AGENT_ROLE_META[agent.agent_role];
          return (
            <div
              key={agent.agent_role}
              className="rounded-xl border border-border bg-card p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold flex items-center gap-1.5">
                    <Bot className="size-4 text-primary" />
                    {meta.title}
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {meta.description}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Switch
                    checked={agent.is_enabled}
                    disabled={!canEdit}
                    onCheckedChange={(v) =>
                      updateLocal(agent.agent_role, { is_enabled: v })
                    }
                  />
                </div>
              </div>

              <div className="rounded-lg bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                {meta.costNote}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <Label className="text-[11px]">Provider</Label>
                  <select
                    value={agent.provider}
                    disabled={!canEdit}
                    onChange={(e) =>
                      updateLocal(agent.agent_role, { provider: e.target.value })
                    }
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="openai">OpenAI</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="openrouter">OpenRouter</option>
                    <option value="openai_compatible">Custom Compatible API</option>
                  </select>
                </div>
                <div>
                  <Label className="text-[11px]">Model</Label>
                  <Input
                    value={agent.model}
                    disabled={!canEdit}
                    onChange={(e) =>
                      updateLocal(agent.agent_role, { model: e.target.value })
                    }
                    placeholder="e.g. gpt-4o-mini / gemini-2.5-flash"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div className="col-span-2">
                  <Label className="text-[11px]">
                    Encrypted API Key{' '}
                    {agent.key_hint ? `(Saved: ${agent.key_hint})` : '(Not set)'}
                  </Label>
                  <Input
                    type="password"
                    disabled={!canEdit}
                    value={apiKeyDrafts[agent.agent_role] ?? ''}
                    onChange={(e) =>
                      setApiKeyDrafts((d) => ({
                        ...d,
                        [agent.agent_role]: e.target.value,
                      }))
                    }
                    placeholder={
                      agent.has_api_key
                        ? 'Leave blank to keep existing encrypted key'
                        : 'Paste dedicated API key...'
                    }
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div className="col-span-2">
                  <Label className="text-[11px]">Custom Base URL (Optional)</Label>
                  <Input
                    value={agent.base_url ?? ''}
                    disabled={!canEdit}
                    onChange={(e) =>
                      updateLocal(agent.agent_role, { base_url: e.target.value })
                    }
                    placeholder="Leave empty for provider default"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5 text-[11px]">
                  {agent.last_test_status === 'ok' && (
                    <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 gap-1">
                      <CheckCircle2 className="size-3" /> Verified
                    </Badge>
                  )}
                  {agent.last_test_status === 'error' && (
                    <Badge variant="outline" className="border-rose-500/40 text-rose-400 gap-1">
                      <XCircle className="size-3" /> {agent.last_error || 'Error'}
                    </Badge>
                  )}
                </div>

                {canEdit && (
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={testingRole === agent.agent_role}
                      onClick={() => handleTest(agent)}
                      className="h-7 gap-1 text-xs"
                    >
                      {testingRole === agent.agent_role ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <TestTube2 className="size-3" />
                      )}
                      Test
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingRole === agent.agent_role}
                      onClick={() => handleSave(agent)}
                      className="h-7 gap-1 text-xs"
                    >
                      {savingRole === agent.agent_role ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Save className="size-3" />
                      )}
                      Save
                    </Button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Dedicated Agent Usage & Cache Logs */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h4 className="font-bold text-sm">Recent Print AI Usage &amp; Cache Savings</h4>
        {usageLogs.length === 0 ? (
          <div className="text-muted-foreground py-4 text-center">
            No Print Studio AI API usage recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Agent</th>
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
