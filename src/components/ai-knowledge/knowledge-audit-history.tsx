'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  History,
  RotateCcw,
  Loader2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
} from 'lucide-react';
import type { AiKnowledgeAuditRecord } from '@/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface KnowledgeAuditHistoryProps {
  canEdit: boolean;
  onRolledBack: () => Promise<void>;
}

const SOURCE_LABELS: Record<string, string> = {
  manual_edit: 'Manual Edit',
  ai_teaching: 'AI Teaching',
  rollback: 'Rollback',
  seed: 'Initial Seed',
};

export function KnowledgeAuditHistory({
  canEdit,
  onRolledBack,
}: KnowledgeAuditHistoryProps) {
  const [history, setHistory] = useState<AiKnowledgeAuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/knowledge-audit-history?limit=60', {
        cache: 'no-store',
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.history)) {
        setHistory(data.history);
      }
    } catch {
      toast.error('Failed to load version history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleRollback = async (entry: AiKnowledgeAuditRecord) => {
    if (
      !confirm(
        `Restore previous version of "${entry.entity_name}" (field: ${entry.changed_field})?`,
      )
    ) {
      return;
    }

    setRollingBackId(entry.id);
    try {
      const res = await fetch(
        `/api/ai/knowledge-audit-history/${entry.id}/rollback`,
        { method: 'POST' },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Rollback failed');
        return;
      }
      toast.success(`Restored previous version of "${entry.entity_name}"`);
      await Promise.all([loadHistory(), onRolledBack()]);
    } catch {
      toast.error('Network error during rollback');
    } finally {
      setRollingBackId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold flex items-center gap-1.5">
            <History className="size-4 text-primary" />
            Knowledge Base Version Control & Admin Audit History
          </h4>
          <p className="text-xs text-muted-foreground">
            Every manual edit and Admin AI Teaching change is recorded with before/after snapshots and one-click rollback.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={loadHistory}
          disabled={loading}
          className="h-7 gap-1 text-xs"
        >
          <RefreshCw className={loading ? 'size-3 animate-spin' : 'size-3'} />
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading audit history...
        </div>
      ) : history.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          No edits or AI teaching changes recorded yet. Updates to Service Documents or Reply Templates will appear here with full rollback support.
        </div>
      ) : (
        <div className="space-y-2">
          {history.map((entry) => {
            const expanded = expandedId === entry.id;
            const canRollback =
              canEdit &&
              Boolean(entry.previous_snapshot) &&
              entry.approval_status !== 'rolled_back' &&
              (entry.entity_type === 'service_document' ||
                entry.entity_type === 'reply_template');

            return (
              <div
                key={entry.id}
                className="rounded-xl border border-border/70 bg-background/50 p-3 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-semibold text-foreground">
                      {entry.entity_name}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {SOURCE_LABELS[entry.change_source] ?? entry.change_source}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${
                        entry.approval_status === 'rolled_back'
                          ? 'border-amber-500/40 text-amber-400'
                          : 'border-emerald-500/40 text-emerald-400'
                      }`}
                    >
                      {entry.approval_status}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      Changed: <code>{entry.changed_field}</code>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-muted-foreground">
                      {entry.admin_name || 'Admin'} •{' '}
                      {new Date(entry.created_at).toLocaleString()}
                    </span>

                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setExpandedId(expanded ? null : entry.id)}
                      className="h-6 px-2 text-[11px]"
                    >
                      {expanded ? (
                        <>
                          <ChevronUp className="size-3 mr-1" /> Hide Diff
                        </>
                      ) : (
                        <>
                          <ChevronDown className="size-3 mr-1" /> Compare
                        </>
                      )}
                    </Button>

                    {canRollback && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={rollingBackId === entry.id}
                        onClick={() => handleRollback(entry)}
                        className="h-6 gap-1 text-[11px] border-amber-500/40 text-amber-400 hover:bg-amber-500/10"
                      >
                        {rollingBackId === entry.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <RotateCcw className="size-3" />
                        )}
                        Restore Previous
                      </Button>
                    )}
                  </div>
                </div>

                {entry.teaching_instruction && (
                  <div className="rounded-lg bg-primary/5 border border-primary/20 px-2.5 py-1.5 text-[11px]">
                    <span className="font-semibold text-primary">Admin Instruction: </span>
                    &ldquo;{entry.teaching_instruction}&rdquo;
                  </div>
                )}

                {expanded && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                    <div className="rounded-lg border border-border/60 bg-muted/20 p-2">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground mb-1">
                        Previous Value
                      </div>
                      <pre className="text-[10px] whitespace-pre-wrap break-all font-mono max-h-48 overflow-y-auto">
                        {JSON.stringify(entry.previous_value, null, 2)}
                      </pre>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-muted/20 p-2">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground mb-1">
                        New Value
                      </div>
                      <pre className="text-[10px] whitespace-pre-wrap break-all font-mono max-h-48 overflow-y-auto">
                        {JSON.stringify(entry.new_value, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
