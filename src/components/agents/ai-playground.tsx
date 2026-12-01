'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import {
  Bot,
  RotateCcw,
  Send,
  Loader2,
  UserCircle2,
  ArrowRight,
  Cpu,
  VolumeX,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { SkillExecutionTrace } from '@/lib/ai/skill-engine';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** assistant-only: the agent signalled a human handoff on this turn. */
  handoff?: boolean;
  /** assistant-only: reply intentionally suppressed (e.g. closing loop / duplicate guard). */
  suppressed?: boolean;
  suppressedReason?: string | null;
  trace?: SkillExecutionTrace;
}

const PRESET_MESSAGES = [
  'Hi',
  'দশম শ্রেণী',
  'আমি দশম শ্রেণীতে পড়ি',
  'রোল নম্বর ৪২',
  'দশম শ্রেণীর সার্টিফিকেট লাগবে',
  'PAN Card করতে চাই',
  'এটা করতে কি কি ডকুমেন্ট লাগবে?',
  'ধন্যবাদ',
  'Thanks',
];

export function AiPlayground({ onGoToSetup }: { onGoToSetup?: () => void }) {
  const t = useTranslations('Agents.playground');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turns, sending]);

  const sendText = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    const next: Turn[] = [...turns, { role: 'user', content: text }];
    setTurns(next);
    setInput('');
    setSending(true);
    try {
      // Only pass actual non-suppressed message turns to preserve real chat context
      const transcriptPayload = next
        .filter((turn) => !turn.suppressed && turn.content.trim().length > 0)
        .map((turn) => ({ role: turn.role, content: turn.content }));

      const res = await fetch('/api/ai/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: transcriptPayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === 'ai_not_configured') {
          toast.error(t('notConfigured'));
        } else {
          toast.error(data.error ?? t('noReply'));
        }
        setTurns(turns);
        setInput(text);
        return;
      }
      setTurns([
        ...next,
        {
          role: 'assistant',
          content:
            typeof data.reply === 'string' && data.reply.trim()
              ? data.reply
              : '',
          handoff: Boolean(data.handoff),
          suppressed: Boolean(data.suppressed),
          suppressedReason: data.suppressedReason ?? null,
          trace: data.trace,
        },
      ]);
    } catch {
      toast.error(t('unreachable'));
      setTurns(turns);
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  const send = () => sendText(input);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="flex h-[68vh] min-h-[480px] flex-col rounded-xl border border-border bg-card">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium text-foreground">{t('title')}</span>
          <span className="text-xs text-muted-foreground">{t('subtitle')}</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setTurns([])}
          disabled={turns.length === 0 || sending}
          className="text-muted-foreground"
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> {t('reset')}
        </Button>
      </div>

      {/* Quick Scenario Test Strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 bg-muted/20 px-4 py-2">
        <span className="text-[11px] font-medium text-muted-foreground mr-1">
          Quick Scenarios:
        </span>
        {PRESET_MESSAGES.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={sending}
            onClick={() => void sendText(preset)}
            className="rounded-full border border-border bg-background/80 px-2.5 py-0.5 text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50"
          >
            {preset}
          </button>
        ))}
      </div>

      {/* Transcript */}
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
        {turns.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center text-sm text-muted-foreground">
            <Bot className="mb-2 h-8 w-8 text-muted-foreground/60" />
            <p>{t('emptyTitle')}</p>
            <p className="mt-1 text-xs">{t('emptyDesc')}</p>
            {onGoToSetup && (
              <Button
                variant="link"
                size="sm"
                onClick={onGoToSetup}
                className="mt-1 h-auto p-0 text-xs"
              >
                {t('goToSetup')} <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            )}
          </div>
        )}

        {turns.map((turn, i) => (
          <div
            key={i}
            className={cn(
              'flex gap-2',
              turn.role === 'user' ? 'justify-end' : 'justify-start',
            )}
          >
            {turn.role === 'assistant' && (
              <Bot className="mt-1 h-5 w-5 shrink-0 text-primary" />
            )}
            <div className="max-w-[85%] space-y-1.5">
              <div
                className={cn(
                  'rounded-2xl px-3.5 py-2 text-sm',
                  turn.role === 'user'
                    ? 'rounded-br-sm bg-primary text-primary-foreground'
                    : turn.suppressed
                      ? 'rounded-bl-sm border border-amber-500/30 bg-amber-500/10 text-amber-300'
                      : 'rounded-bl-sm bg-muted text-foreground',
                )}
              >
                {turn.suppressed ? (
                  <div className="flex items-center gap-1.5 text-xs">
                    <VolumeX className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      <strong>No Reply Sent ({turn.trace?.outcome}):</strong>{' '}
                      {turn.suppressedReason || 'Closing/duplicate safeguard stayed silent.'}
                    </span>
                  </div>
                ) : (
                  turn.content && <p className="whitespace-pre-wrap">{turn.content}</p>
                )}

                {turn.role === 'assistant' && turn.handoff && (
                  <p
                    className={cn(
                      'flex items-center gap-1 text-xs text-amber-500',
                      turn.content && 'mt-1.5 border-t border-border/50 pt-1.5',
                    )}
                  >
                    <UserCircle2 className="h-3.5 w-3.5" />
                    {t('handoff')}
                  </p>
                )}
              </div>

              {/* Skill Execution Trace */}
              {turn.role === 'assistant' && turn.trace && (
                <div className="flex flex-wrap items-center gap-1.5 px-1 text-[10px] text-muted-foreground">
                  <Badge variant="outline" className="gap-1 text-[10px] font-normal">
                    <Cpu className="h-2.5 w-2.5 text-primary" />
                    Intent: {turn.trace.intent} ({turn.trace.language})
                  </Badge>
                  {turn.trace.activeServiceContext && (
                    <Badge variant="secondary" className="text-[10px] font-normal">
                      Topic: {turn.trace.activeServiceContext}
                    </Badge>
                  )}
                  {turn.trace.selectedSkills.slice(0, 4).map((s) => (
                    <Badge key={s.id} variant="outline" className="text-[10px] font-normal">
                      {s.name}
                    </Badge>
                  ))}
                  {turn.trace.selectedSkills.length > 4 && (
                    <span>+{turn.trace.selectedSkills.length - 4} more skills</span>
                  )}
                  <span>• {turn.trace.latencyMs}ms</span>
                </div>
              )}
            </div>
            {turn.role === 'user' && (
              <UserCircle2 className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
            )}
          </div>
        ))}

        {sending && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Bot className="h-5 w-5 text-primary" />
            <Loader2 className="h-4 w-4 animate-spin" /> {t('thinking')}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="flex items-end gap-2 border-t border-border p-3">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('placeholder')}
          rows={1}
          className="flex-1 resize-none rounded-xl border border-border bg-muted px-4 py-2.5 text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
        />
        <Button
          size="sm"
          onClick={send}
          disabled={!input.trim() || sending}
          className="h-9 w-9 shrink-0 p-0"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
