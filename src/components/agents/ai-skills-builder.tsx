'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Cpu,
  History,
  Info,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type {
  AiSkill,
  AiSkillExample,
  SkillCategory,
  SkillIntentType,
} from '@/lib/ai/builtin-skills';
import type { AiSkillExecutionRecord } from '@/lib/ai/skills-store';
import type { SkillExecutionTrace } from '@/lib/ai/skill-engine';

interface ExecutionSummary {
  total: number;
  errors: number;
  suppressedClosing: number;
  suppressedDuplicate: number;
  handoffs: number;
  avgLatencyMs: number;
  successRate: number;
}

const CATEGORY_LABELS: Record<SkillCategory, { label: string; badgeClass: string }> = {
  understanding: {
    label: 'Language & Meaning',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
  },
  context: {
    label: 'Context Memory',
    badgeClass: 'border-violet-500/30 bg-violet-500/10 text-violet-400',
  },
  closing: {
    label: 'Closing Control',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  },
  greeting: {
    label: 'Greeting Control',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  },
  knowledge: {
    label: 'Knowledge & Services',
    badgeClass: 'border-purple-500/30 bg-purple-500/10 text-purple-400',
  },
  documents: {
    label: 'Documents & Forms',
    badgeClass: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-400',
  },
  control: {
    label: 'Response Control',
    badgeClass: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-400',
  },
  handoff: {
    label: 'Human Takeover',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  },
  custom: {
    label: 'Custom Skill',
    badgeClass: 'border-primary/30 bg-primary/10 text-primary',
  },
};

const INTENT_OPTIONS: Array<{ value: SkillIntentType; label: string }> = [
  { value: 'all', label: 'All Intents (Global)' },
  { value: 'greeting', label: 'Greeting (Hi / নমস্কার)' },
  { value: 'closing', label: 'Closing / Thank You (ধন্যবাদ / Thanks)' },
  { value: 'service_inquiry', label: 'Service Inquiry' },
  { value: 'document_inquiry', label: 'Document Requirements' },
  { value: 'service_number', label: 'Service Menu Number (01–59)' },
  { value: 'contextual_info', label: 'Contextual Answer (Class / Roll / Name)' },
  { value: 'owner_or_shop_info', label: 'Owner / Shop Timing / Address' },
  { value: 'price_inquiry', label: 'Price / Fees Inquiry' },
  { value: 'handoff_request', label: 'Human Agent Request' },
  { value: 'unclear', label: 'Unclear / Needs Clarification' },
  { value: 'general_question', label: 'General Question' },
];

const QUICK_SCENARIOS: Array<{ label: string; prev?: string; message: string }> = [
  { label: 'দশম শ্রেণী', message: 'দশম শ্রেণী' },
  { label: 'আমি দশম শ্রেণীতে পড়ি', message: 'আমি দশম শ্রেণীতে পড়ি' },
  { label: 'রোল নম্বর ৪২', prev: 'আমি দশম শ্রেণীতে পড়ি', message: 'রোল নম্বর ৪২' },
  { label: 'দশম শ্রেণীর সার্টিফিকেট লাগবে', message: 'দশম শ্রেণীর সার্টিফিকেট লাগবে' },
  { label: 'PAN Card করতে চাই', message: 'PAN Card করতে চাই' },
  {
    label: 'এটা করতে কি কি ডকুমেন্ট লাগবে?',
    prev: 'PAN Card করতে চাই',
    message: 'এটা করতে কি কি ডকুমেন্ট লাগবে?',
  },
  { label: 'ধন্যবাদ', message: 'ধন্যবাদ' },
  { label: 'Thanks', message: 'Thanks' },
  { label: 'Hi', message: 'Hi' },
];

export function AiSkillsBuilder({ canEdit }: { canEdit: boolean }) {
  const [subTab, setSubTab] = useState<'skills' | 'history'>('skills');
  const [skills, setSkills] = useState<AiSkill[]>([]);
  const [usingFallbackStorage, setUsingFallbackStorage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');

  // Execution History & Metrics
  const [executions, setExecutions] = useState<AiSkillExecutionRecord[]>([]);
  const [summary, setSummary] = useState<ExecutionSummary>({
    total: 0,
    errors: 0,
    suppressedClosing: 0,
    suppressedDuplicate: 0,
    handoffs: 0,
    avgLatencyMs: 0,
    successRate: 100,
  });
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [outcomeFilter, setOutcomeFilter] = useState<string>('all');

  // Create / Edit Skill Dialog State
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSkill, setEditingSkill] = useState<AiSkill | null>(null);
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formCategory, setFormCategory] = useState<SkillCategory>('custom');
  const [formPriority, setFormPriority] = useState(50);
  const [formOrder, setFormOrder] = useState(10);
  const [formAlwaysActive, setFormAlwaysActive] = useState(false);
  const [formEnabled, setFormEnabled] = useState(true);
  const [formIntents, setFormIntents] = useState<SkillIntentType[]>(['service_inquiry']);
  const [formKeywords, setFormKeywords] = useState('');
  const [formInstructions, setFormInstructions] = useState('');
  const [formExamples, setFormExamples] = useState<AiSkillExample[]>([]);
  const [savingSkill, setSavingSkill] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Skill Playground Tester Dialog State
  const [testerOpen, setTesterOpen] = useState(false);
  const [testingSkill, setTestingSkill] = useState<AiSkill | null>(null);
  const [testFromEditor, setTestFromEditor] = useState(false);
  const [testPrevContext, setTestPrevContext] = useState('');
  const [testMessage, setTestMessage] = useState('দশম শ্রেণী');
  const [runningTest, setRunningTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    reply: string;
    handoff: boolean;
    trace: SkillExecutionTrace;
  } | null>(null);

  const fetchSkills = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/skills');
      const data = await res.json();
      if (res.ok && Array.isArray(data.skills)) {
        setSkills(data.skills);
        setUsingFallbackStorage(Boolean(data.usingFallbackStorage));
      } else {
        toast.error(data.error ?? 'Failed to load AI skills');
      }
    } catch {
      toast.error('Network error loading AI skills');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchExecutions = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch('/api/ai/skills/executions?limit=80');
      const data = await res.json();
      if (res.ok) {
        setExecutions(Array.isArray(data.executions) ? data.executions : []);
        if (data.summary) setSummary(data.summary);
      }
    } catch {
      // non-fatal
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void fetchSkills();
    void fetchExecutions();
  }, [fetchSkills, fetchExecutions]);

  const openCreateDialog = () => {
    setEditingSkill(null);
    setFormName('');
    setFormDescription('');
    setFormCategory('custom');
    setFormPriority(Math.max(10, (skills[skills.length - 1]?.priority ?? 80) + 10));
    setFormOrder(skills.length + 1);
    setFormAlwaysActive(false);
    setFormEnabled(true);
    setFormIntents(['service_inquiry', 'general_question']);
    setFormKeywords('');
    setFormInstructions('');
    setFormExamples([{ customer: '', assistant: '' }]);
    setEditorOpen(true);
  };

  const openEditDialog = (skill: AiSkill) => {
    setEditingSkill(skill);
    setFormName(skill.name);
    setFormDescription(skill.description);
    setFormCategory(skill.category);
    setFormPriority(skill.priority);
    setFormOrder(skill.executionOrder);
    setFormAlwaysActive(skill.alwaysActive);
    setFormEnabled(skill.isEnabled);
    setFormIntents(skill.triggerIntents.length > 0 ? skill.triggerIntents : ['all']);
    setFormKeywords(skill.triggerKeywords.join(', '));
    setFormInstructions(skill.instructions);
    setFormExamples(
      skill.examples.length > 0
        ? skill.examples.map((e) => ({ ...e }))
        : [{ customer: '', assistant: '' }],
    );
    setEditorOpen(true);
  };

  const handleToggleIntent = (intent: SkillIntentType) => {
    setFormIntents((prev) => {
      if (intent === 'all') {
        return prev.includes('all') ? [] : ['all'];
      }
      const withoutAll = prev.filter((i) => i !== 'all');
      if (withoutAll.includes(intent)) {
        return withoutAll.filter((i) => i !== intent);
      }
      return [...withoutAll, intent];
    });
  };

  const handleSaveSkill = async () => {
    if (!formName.trim() || !formInstructions.trim()) {
      toast.error('Skill name and instructions are required.');
      return;
    }

    setSavingSkill(true);
    const cleanedExamples = formExamples
      .map((ex) => ({
        customer: ex.customer.trim(),
        assistant: ex.assistant.trim(),
        note: ex.note?.trim() || undefined,
      }))
      .filter((ex) => ex.customer || ex.assistant);

    const payload = {
      name: formName.trim(),
      description: formDescription.trim(),
      category: formCategory,
      priority: Number(formPriority) || 50,
      executionOrder: Number(formOrder) || 50,
      alwaysActive: formAlwaysActive,
      isEnabled: formEnabled,
      triggerIntents: formAlwaysActive
        ? (['all'] as SkillIntentType[])
        : formIntents.length > 0
          ? formIntents
          : (['all'] as SkillIntentType[]),
      triggerKeywords: formKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      instructions: formInstructions.trim(),
      examples: cleanedExamples,
    };

    try {
      const isNew = !editingSkill;
      const res = await fetch(
        isNew ? '/api/ai/skills' : `/api/ai/skills/${editingSkill.id}`,
        {
          method: isNew ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (res.ok) {
        toast.success(isNew ? 'AI Skill created and saved!' : 'AI Skill updated!');
        setEditorOpen(false);
        await fetchSkills();
      } else {
        toast.error(data.error ?? 'Failed to save skill');
      }
    } catch {
      toast.error('Network error saving skill');
    } finally {
      setSavingSkill(false);
    }
  };

  const handleToggleEnabled = async (skill: AiSkill, nextEnabled: boolean) => {
    setSkills((prev) =>
      prev.map((s) => (s.id === skill.id ? { ...s, isEnabled: nextEnabled } : s)),
    );
    try {
      const res = await fetch(`/api/ai/skills/${skill.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isEnabled: nextEnabled }),
      });
      if (res.ok) {
        toast.success(`"${skill.name}" ${nextEnabled ? 'enabled' : 'disabled'}`);
      } else {
        toast.error('Failed to update skill status');
        await fetchSkills();
      }
    } catch {
      toast.error('Network error updating skill');
      await fetchSkills();
    }
  };

  const handleAdjustPriority = async (skill: AiSkill, delta: number) => {
    const nextPriority = Math.max(1, Math.min(999, skill.priority + delta));
    try {
      const res = await fetch(`/api/ai/skills/${skill.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priority: nextPriority }),
      });
      if (res.ok) {
        await fetchSkills();
      }
    } catch {
      toast.error('Failed to reorder skill priority');
    }
  };

  const handleDuplicate = async (skill: AiSkill) => {
    try {
      const res = await fetch(`/api/ai/skills/${skill.id}/duplicate`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Duplicated "${skill.name}" (disabled until you test & activate it)`);
        await fetchSkills();
      } else {
        toast.error(data.error ?? 'Failed to duplicate skill');
      }
    } catch {
      toast.error('Network error duplicating skill');
    }
  };

  const handleDelete = async (skill: AiSkill) => {
    if (!confirm(`Delete skill "${skill.name}"? This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/ai/skills/${skill.id}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success(`Deleted "${skill.name}"`);
        setSkills((prev) => prev.filter((s) => s.id !== skill.id));
      } else {
        const data = await res.json();
        toast.error(data.error ?? 'Failed to delete skill');
      }
    } catch {
      toast.error('Network error deleting skill');
    }
  };

  const handleRestoreDefaults = async () => {
    setRestoring(true);
    try {
      const res = await fetch('/api/ai/skills/restore-defaults', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        toast.success(
          data.added > 0
            ? `Restored ${data.added} missing built-in skill(s).`
            : 'All 8 built-in skills are already present.',
        );
        await fetchSkills();
      } else {
        toast.error(data.error ?? 'Failed to restore built-in skills');
      }
    } catch {
      toast.error('Network error restoring skills');
    } finally {
      setRestoring(false);
    }
  };

  const openSkillTester = (skill: AiSkill | null, fromEditor = false) => {
    setTestingSkill(skill);
    setTestFromEditor(fromEditor);
    setTestResult(null);
    const sample =
      fromEditor && formExamples[0]?.customer
        ? formExamples[0].customer
        : skill?.examples[0]?.customer || 'দশম শ্রেণী';
    setTestMessage(sample);
    setTestPrevContext('');
    setTesterOpen(true);
  };

  const runSkillTest = async () => {
    if (!testMessage.trim()) {
      toast.error('Enter a customer message to test.');
      return;
    }

    setRunningTest(true);
    setTestResult(null);

    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    if (testPrevContext.trim()) {
      messages.push({ role: 'user', content: testPrevContext.trim() });
    }
    messages.push({ role: 'user', content: testMessage.trim() });

    const targetId = testingSkill?.id || 'draft';
    const bodyPayload: Record<string, unknown> = { messages };

    if (testFromEditor) {
      bodyPayload.skillOverride = {
        name: formName.trim() || 'Draft Skill',
        description: formDescription.trim(),
        category: formCategory,
        instructions: formInstructions.trim(),
        examples: formExamples.filter((e) => e.customer.trim() || e.assistant.trim()),
        triggerIntents: formIntents,
        alwaysActive: formAlwaysActive,
        priority: formPriority,
      };
    }

    try {
      const res = await fetch(`/api/ai/skills/${targetId}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (res.ok) {
        setTestResult({
          reply: data.reply || '',
          handoff: Boolean(data.handoff),
          trace: data.trace,
        });
        void fetchExecutions();
      } else {
        toast.error(data.error ?? 'Skill test failed');
      }
    } catch {
      toast.error('Network error running skill test');
    } finally {
      setRunningTest(false);
    }
  };

  const filteredSkills = skills.filter((s) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'enabled' && s.isEnabled) ||
      (statusFilter === 'disabled' && !s.isEnabled);
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.instructions.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const filteredExecutions = executions.filter(
    (e) => outcomeFilter === 'all' || e.outcome === outcomeFilter,
  );

  const enabledCount = skills.filter((s) => s.isEnabled).length;

  return (
    <div className="space-y-6">
      {/* Header & Metrics Dashboard */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="bg-card/70">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Active Skills</div>
            <div className="mt-1 text-xl font-bold text-foreground">
              {enabledCount}
              <span className="text-xs font-normal text-muted-foreground"> / {skills.length}</span>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-card/70">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Executions</div>
            <div className="mt-1 text-xl font-bold text-foreground">{summary.total}</div>
          </CardContent>
        </Card>
        <Card className="bg-card/70">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Success Rate</div>
            <div className="mt-1 text-xl font-bold text-emerald-400">{summary.successRate}%</div>
          </CardContent>
        </Card>
        <Card className="bg-card/70">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Loops Stopped</div>
            <div className="mt-1 text-xl font-bold text-amber-400">
              {summary.suppressedClosing + summary.suppressedDuplicate}
            </div>
          </CardContent>
        </Card>
        <Card className="bg-card/70">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Avg Latency</div>
            <div className="mt-1 text-xl font-bold text-foreground">{summary.avgLatencyMs}ms</div>
          </CardContent>
        </Card>
        <Card className="bg-card/70">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Errors</div>
            <div
              className={`mt-1 text-xl font-bold ${
                summary.errors > 0 ? 'text-rose-400' : 'text-muted-foreground'
              }`}
            >
              {summary.errors}
            </div>
          </CardContent>
        </Card>
      </div>

      {usingFallbackStorage && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Fallback Storage Active:</strong> Your custom and built-in AI skills are
            persisted safely in workspace storage. Run{' '}
            <code className="rounded bg-black/30 px-1 py-0.5 font-mono">
              supabase/migrations/064_ai_skills_and_intelligence.sql
            </code>{' '}
            in Supabase SQL Editor to enable the dedicated relational analytics tables.
          </div>
        </div>
      )}

      {/* Main Sub-Tabs: Skills List vs Execution History */}
      <Tabs value={subTab} onValueChange={(v) => setSubTab(v as 'skills' | 'history')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="skills" className="gap-1.5">
              <Cpu className="h-4 w-4" /> AI Skills ({skills.length})
            </TabsTrigger>
            <TabsTrigger value="history" className="gap-1.5">
              <History className="h-4 w-4" /> Execution History &amp; Logs ({executions.length})
            </TabsTrigger>
          </TabsList>

          {subTab === 'skills' && canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleRestoreDefaults}
                disabled={restoring}
                className="gap-1.5 text-xs"
              >
                <RotateCcw className={restoring ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
                Restore Built-in Skills
              </Button>
              <Button
                size="sm"
                onClick={openCreateDialog}
                className="gap-1.5 bg-primary text-xs text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="h-3.5 w-3.5" />
                Create New Skill
              </Button>
            </div>
          )}

          {subTab === 'history' && (
            <Button
              variant="outline"
              size="sm"
              onClick={fetchExecutions}
              disabled={loadingHistory}
              className="gap-1.5 text-xs"
            >
              <RefreshCw className={loadingHistory ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
              Refresh Logs
            </Button>
          )}
        </div>

        {/* TAB 1: SKILLS BUILDER */}
        <TabsContent value="skills" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Sparkles className="h-4 w-4 text-primary" />
                    Dynamic AI Skills &amp; Execution Priority
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Skills replace rigid static prompts with modular reasoning. Lower priority
                    numbers take precedence when resolving conflicting rules. Multiple relevant
                    skills collaborate automatically on every message.
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                    {(['all', 'enabled', 'disabled'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setStatusFilter(f)}
                        className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                          statusFilter === f
                            ? 'bg-background font-medium text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-48">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Search skills..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {loading ? (
                <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading AI skills...
                </div>
              ) : filteredSkills.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center">
                  <Cpu className="mx-auto h-8 w-8 text-muted-foreground/60" />
                  <p className="mt-2 text-sm font-medium">No matching skills</p>
                  <p className="text-xs text-muted-foreground">
                    Create a new custom skill or restore built-in defaults.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredSkills.map((skill) => {
                    const catMeta = CATEGORY_LABELS[skill.category] || CATEGORY_LABELS.custom;
                    return (
                      <div
                        key={skill.id}
                        className={`rounded-xl border p-4 transition-colors ${
                          skill.isEnabled
                            ? 'border-border bg-background/60 hover:border-primary/40'
                            : 'border-border/50 bg-muted/20 opacity-75'
                        }`}
                      >
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                variant="outline"
                                className="font-mono text-[10px] border-primary/30 bg-primary/10 text-primary"
                                title="Lower number runs with higher priority"
                              >
                                P{skill.priority}
                              </Badge>
                              <span className="text-sm font-semibold text-foreground">
                                {skill.name}
                              </span>
                              <Badge variant="outline" className={`text-[10px] ${catMeta.badgeClass}`}>
                                {catMeta.label}
                              </Badge>
                              {skill.alwaysActive ? (
                                <Badge
                                  variant="outline"
                                  className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-400"
                                >
                                  Always Active
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] text-muted-foreground">
                                  Intent-Triggered ({skill.triggerIntents.length})
                                </Badge>
                              )}
                              {skill.isBuiltin && (
                                <Badge variant="secondary" className="text-[10px]">
                                  Built-in (Editable)
                                </Badge>
                              )}
                            </div>

                            {skill.description && (
                              <p className="text-xs text-muted-foreground">{skill.description}</p>
                            )}

                            <p className="line-clamp-2 rounded-md bg-muted/40 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                              {skill.instructions}
                            </p>

                            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-muted-foreground">
                              <span>Examples: {skill.examples.length}</span>
                              {!skill.alwaysActive && skill.triggerIntents.length > 0 && (
                                <>
                                  <span>•</span>
                                  <span>Intents: {skill.triggerIntents.join(', ')}</span>
                                </>
                              )}
                              <span>•</span>
                              <span>v{skill.version}</span>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-end sm:self-start">
                            {canEdit && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                  title="Increase priority (lower number)"
                                  onClick={() => handleAdjustPriority(skill, -5)}
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                  title="Decrease priority (higher number)"
                                  onClick={() => handleAdjustPriority(skill, 5)}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 gap-1 px-2.5 text-xs"
                              onClick={() => openSkillTester(skill, false)}
                              title="Test this skill in Playground"
                            >
                              <Play className="h-3 w-3 text-emerald-400" />
                              Test
                            </Button>

                            {canEdit && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                  title="Edit skill"
                                  onClick={() => openEditDialog(skill)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                  title="Duplicate skill"
                                  onClick={() => handleDuplicate(skill)}
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </Button>
                                <Switch
                                  checked={skill.isEnabled}
                                  onCheckedChange={(val) => handleToggleEnabled(skill, val)}
                                />
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                                  title="Delete skill"
                                  onClick={() => handleDelete(skill)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: EXECUTION HISTORY & ERROR LOGS */}
        <TabsContent value="history" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Activity className="h-4 w-4 text-primary" />
                    Skill Execution History, Performance &amp; Error Logs
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Every incoming WhatsApp message, Playground run, and individual skill test is
                    traced with detected intent, active skills executed, Knowledge Base documents
                    used, and suppressed loop/duplicate protections.
                  </CardDescription>
                </div>

                <select
                  value={outcomeFilter}
                  onChange={(e) => setOutcomeFilter(e.target.value)}
                  className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  <option value="all">All Outcomes</option>
                  <option value="replied">Replied</option>
                  <option value="suppressed_closing">Suppressed Closing Loop</option>
                  <option value="suppressed_duplicate">Suppressed Duplicate</option>
                  <option value="handoff_requested">Handoff Requested</option>
                  <option value="error">Errors</option>
                </select>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {loadingHistory ? (
                <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading execution
                  logs...
                </div>
              ) : filteredExecutions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center">
                  <History className="mx-auto h-8 w-8 text-muted-foreground/60" />
                  <p className="mt-2 text-sm font-medium">No execution records yet</p>
                  <p className="text-xs text-muted-foreground">
                    Test a skill or send a message in the Playground to view live execution traces.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredExecutions.map((exec) => (
                    <div
                      key={exec.id}
                      className="space-y-2 rounded-xl border border-border/80 bg-background/60 p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[10px] uppercase">
                            {exec.source}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              exec.outcome === 'replied'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                                : exec.outcome === 'error'
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                                  : exec.outcome === 'handoff_requested'
                                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                                    : 'border-sky-500/30 bg-sky-500/10 text-sky-400'
                            }`}
                          >
                            {exec.outcome}
                          </Badge>
                          <Badge variant="secondary" className="text-[10px]">
                            Intent: {exec.detectedIntent} ({exec.detectedLanguage})
                          </Badge>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {exec.latencyMs}ms
                          </span>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {new Date(exec.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-md bg-muted/40 p-2">
                          <div className="text-[10px] font-semibold uppercase text-muted-foreground">
                            Customer Message
                          </div>
                          <div className="mt-0.5 text-foreground">{exec.customerMessage}</div>
                        </div>
                        <div className="rounded-md bg-muted/40 p-2">
                          <div className="text-[10px] font-semibold uppercase text-muted-foreground">
                            AI Outcome / Reply
                          </div>
                          <div className="mt-0.5 line-clamp-3 whitespace-pre-wrap text-foreground">
                            {exec.responsePreview ||
                              (exec.outcome === 'suppressed_closing'
                                ? 'Silently closed (prevented repeated স্বাগতম loop).'
                                : exec.outcome === 'suppressed_duplicate'
                                  ? 'Suppressed duplicate response.'
                                  : '—')}
                          </div>
                        </div>
                      </div>

                      {exec.selectedSkills.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-medium text-muted-foreground">
                            Skills Used:
                          </span>
                          {exec.selectedSkills.map((sk) => (
                            <Badge
                              key={`${exec.id}-${sk.id}`}
                              variant="outline"
                              className="text-[10px]"
                            >
                              P{sk.priority} {sk.name}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {exec.knowledgeDocsUsed.length > 0 && (
                        <div className="text-[11px] text-muted-foreground">
                          KB Used: {exec.knowledgeDocsUsed.join(', ')}
                        </div>
                      )}

                      {exec.errorMessage && (
                        <div className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-destructive">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{exec.errorMessage}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* CREATE / EDIT SKILL DIALOG */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl border-border bg-popover text-popover-foreground">
          <DialogHeader>
            <DialogTitle>{editingSkill ? 'Edit AI Skill' : 'Create New AI Skill'}</DialogTitle>
            <DialogDescription>
              Configure skill priority, triggers, dynamic instructions, and conversation examples.
              Test it before activating on live WhatsApp chats.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Label className="text-xs">Skill Name *</Label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Bengali Scholarship Advisor"
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Category</Label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as SkillCategory)}
                  className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label className="text-xs">Description</Label>
              <Input
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Briefly describe what this skill teaches the AI..."
                className="mt-1 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <Label className="text-xs">Priority (1 = Highest)</Label>
                <Input
                  type="number"
                  min={1}
                  max={999}
                  value={formPriority}
                  onChange={(e) => setFormPriority(Number(e.target.value) || 50)}
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Execution Order</Label>
                <Input
                  type="number"
                  min={1}
                  max={999}
                  value={formOrder}
                  onChange={(e) => setFormOrder(Number(e.target.value) || 1)}
                  className="mt-1 text-xs"
                />
              </div>
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                <Label className="text-xs">Always Active</Label>
                <Switch checked={formAlwaysActive} onCheckedChange={setFormAlwaysActive} />
              </div>
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                <Label className="text-xs">Enabled</Label>
                <Switch checked={formEnabled} onCheckedChange={setFormEnabled} />
              </div>
            </div>

            {!formAlwaysActive && (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <Label className="text-xs font-semibold">
                  Trigger Intents (select when this skill should activate)
                </Label>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {INTENT_OPTIONS.map((opt) => (
                    <label
                      key={opt.value}
                      className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-muted/50"
                    >
                      <input
                        type="checkbox"
                        checked={formIntents.includes(opt.value)}
                        onChange={() => handleToggleIntent(opt.value)}
                        className="rounded border-input"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
                <div className="pt-1">
                  <Label className="text-xs">Extra Trigger Keywords (comma-separated)</Label>
                  <Input
                    value={formKeywords}
                    onChange={(e) => setFormKeywords(e.target.value)}
                    placeholder="e.g. scholarship, কন্যাশ্রী, মাধ্যমিক"
                    className="mt-1 text-xs"
                  />
                </div>
              </div>
            )}

            <div>
              <Label className="text-xs">Skill Instructions *</Label>
              <Textarea
                rows={7}
                value={formInstructions}
                onChange={(e) => setFormInstructions(e.target.value)}
                placeholder="Write clear step-by-step instructions for how the AI should reason and respond when this skill is selected..."
                className="mt-1 font-mono text-xs"
              />
            </div>

            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Example Conversations</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={() =>
                    setFormExamples((prev) => [...prev, { customer: '', assistant: '' }])
                  }
                >
                  <Plus className="h-3 w-3" /> Add Example
                </Button>
              </div>
              {formExamples.map((ex, idx) => (
                <div key={idx} className="space-y-2 rounded-md border border-border/60 bg-muted/20 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Example #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFormExamples((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-xs text-muted-foreground hover:text-destructive"
                    >
                      Remove
                    </button>
                  </div>
                  <Input
                    placeholder="Customer message (e.g. দশম শ্রেণী)"
                    value={ex.customer}
                    onChange={(e) =>
                      setFormExamples((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, customer: e.target.value } : row)),
                      )
                    }
                    className="text-xs"
                  />
                  <Textarea
                    rows={2}
                    placeholder="Ideal assistant response..."
                    value={ex.assistant}
                    onChange={(e) =>
                      setFormExamples((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, assistant: e.target.value } : row)),
                      )
                    }
                    className="text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => openSkillTester(editingSkill, true)}
            >
              <Play className="h-3.5 w-3.5 text-emerald-400" />
              Test in Playground Before Saving
            </Button>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditorOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveSkill}
                disabled={savingSkill}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {savingSkill && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Save Skill
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SKILL PLAYGROUND TESTER DIALOG */}
      <Dialog open={testerOpen} onOpenChange={setTesterOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl border-border bg-popover text-popover-foreground">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Play className="h-4 w-4 text-emerald-400" />
              Skill Playground Test: {testFromEditor ? formName || 'Draft Skill' : testingSkill?.name}
            </DialogTitle>
            <DialogDescription>
              Test this individual skill against your real Knowledge Base and Business Rules before
              activating it.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <Label className="text-[11px] text-muted-foreground">Quick Test Presets</Label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {QUICK_SCENARIOS.map((sc) => (
                  <button
                    key={sc.label}
                    type="button"
                    onClick={() => {
                      setTestPrevContext(sc.prev || '');
                      setTestMessage(sc.message);
                    }}
                    className="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[11px] hover:border-primary/40 hover:text-foreground"
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <Label className="text-xs">Optional Previous Customer Message (Context)</Label>
              <Input
                value={testPrevContext}
                onChange={(e) => setTestPrevContext(e.target.value)}
                placeholder="e.g. PAN Card করতে চাই"
                className="mt-1 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs">Customer Message to Test *</Label>
              <div className="mt-1 flex gap-2">
                <Input
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runSkillTest()}
                  placeholder="Type a message in Bengali, English, or Banglish..."
                  className="text-xs"
                />
                <Button size="sm" onClick={runSkillTest} disabled={runningTest} className="gap-1.5">
                  {runningTest ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Run Test
                </Button>
              </div>
            </div>

            {testResult && (
              <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-primary">
                    <CheckCircle2 className="h-4 w-4" />
                    AI Skill Output ({testResult.trace.latencyMs}ms)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary" className="text-[10px]">
                      Intent: {testResult.trace.intent}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      Lang: {testResult.trace.language}
                    </Badge>
                    {testResult.handoff && (
                      <Badge variant="outline" className="border-rose-500/40 text-rose-400 text-[10px]">
                        <ShieldAlert className="mr-1 h-3 w-3" /> Handoff
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm text-foreground">
                  {testResult.reply || '(No reply text emitted)'}
                </div>

                {testResult.trace.activeServiceContext && (
                  <div className="text-[11px] text-muted-foreground">
                    Context Resolved: <strong>{testResult.trace.activeServiceContext}</strong>
                  </div>
                )}

                {testResult.trace.knowledgeDocsUsed.length > 0 && (
                  <div className="text-[11px] text-muted-foreground">
                    KB Referenced: {testResult.trace.knowledgeDocsUsed.join(', ')}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setTesterOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
