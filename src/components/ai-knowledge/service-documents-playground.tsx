'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Send,
  Sparkles,
  GraduationCap,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RotateCcw,
  Lock,
  BookOpen,
  FileText,
  Check,
  X,
} from 'lucide-react';
import type { AiServiceRecord, ServiceDocumentItem } from '@/types';
import type { TeachingProposal } from '@/lib/ai/service-documents-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';

interface PlaygroundChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface PlaygroundInspection {
  service: AiServiceRecord | null;
  mandatoryDocuments: ServiceDocumentItem[];
  additionalDocuments: ServiceDocumentItem[];
  activeTemplateDesign: {
    name: string;
    formattedPreview: string;
  } | null;
  warnings: string[];
  knowledgeDocsUsed: string[];
}

interface ServiceDocumentsPlaygroundProps {
  canEdit: boolean;
  services: AiServiceRecord[];
  preselectedServiceId?: string | null;
  onKnowledgeUpdated: () => Promise<void>;
}

const CUSTOMER_TEST_PROMPTS = [
  'New Voter Card-এর জন্য কী কী ডকুমেন্ট লাগবে?',
  'আধার কার্ড না থাকলে হবে?',
  'ব্যাংকের পাসবই কি লাগবে?',
  'সব ডকুমেন্ট কি বাধ্যতামূলক?',
  'আমার আবেদনের স্ট্যাটাস চেক করতে চাই',
];

const ADMIN_TEACH_EXAMPLES = [
  'নতুন ভোটার কার্ড করার জন্য এবার থেকে শিক্ষাগত যোগ্যতার প্রমাণপত্রও অতিরিক্ত ডকুমেন্ট হিসেবে যোগ হয়েছে। তুমি Service Documents-এ এটি যোগ করে নাও।',
  'ভোটার কার্ড নতুন করার জন্য প্যান কার্ড এখন থেকে অবশ্যই লাগবে।',
  'For New PAN Card, add Bank Passbook under Additional Documents.',
];

export function ServiceDocumentsPlayground({
  canEdit,
  services,
  preselectedServiceId,
  onKnowledgeUpdated,
}: ServiceDocumentsPlaygroundProps) {
  const [mode, setMode] = useState<'test' | 'teach'>('test');
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    preselectedServiceId ?? services[0]?.id ?? '',
  );

  // Sync preselected service when user clicks "Test in Playground" from Service Documents
  useEffect(() => {
    if (preselectedServiceId) {
      setSelectedServiceId(preselectedServiceId);
      setMode('test');
    }
  }, [preselectedServiceId]);

  // Customer Playground State
  const [messages, setMessages] = useState<PlaygroundChatTurn[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [testing, setTesting] = useState(false);
  const [inspection, setInspection] = useState<PlaygroundInspection | null>(null);

  // Admin Teaching Mode State
  const [teachInput, setTeachInput] = useState('');
  const [proposing, setProposing] = useState(false);
  const [approving, setApproving] = useState(false);
  const [proposal, setProposal] = useState<TeachingProposal | null>(null);
  const [lastTeachInstruction, setLastTeachInstruction] = useState('');
  const [teachConfirmMsg, setTeachConfirmMsg] = useState<string | null>(null);

  const runPlaygroundMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || testing) return;

    const nextHistory: PlaygroundChatTurn[] = [
      ...messages,
      { role: 'user', content: trimmed },
    ];
    setMessages(nextHistory);
    setChatInput('');
    setTesting(true);

    try {
      const res = await fetch('/api/ai/service-documents/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: selectedServiceId || null,
          messages: nextHistory,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Playground test failed');
        return;
      }

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply ?? '' },
      ]);
      setInspection({
        service: data.service ?? null,
        mandatoryDocuments: data.mandatoryDocuments ?? [],
        additionalDocuments: data.additionalDocuments ?? [],
        activeTemplateDesign: data.activeTemplateDesign ?? null,
        warnings: data.warnings ?? [],
        knowledgeDocsUsed: data.knowledgeDocsUsed ?? [],
      });
    } catch {
      toast.error('Failed to connect to Service Documents Playground');
    } finally {
      setTesting(false);
    }
  };

  const handleAnalyzeTeaching = async (rawText?: string) => {
    const instruction = (rawText ?? teachInput).trim();
    if (!instruction || proposing) return;

    setProposing(true);
    setTeachConfirmMsg(null);
    setLastTeachInstruction(instruction);
    try {
      const res = await fetch('/api/ai/service-documents/teach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'propose',
          instruction,
          selectedServiceId: selectedServiceId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not analyze instruction');
        return;
      }
      setProposal(data.proposal as TeachingProposal);
    } catch {
      toast.error('Network error while analyzing teaching instruction');
    } finally {
      setProposing(false);
    }
  };

  const handleApproveTeaching = async () => {
    if (!proposal || approving) return;
    setApproving(true);
    try {
      const res = await fetch('/api/ai/service-documents/teach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'approve',
          instruction: lastTeachInstruction,
          proposal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to apply approved update');
        return;
      }
      toast.success(data.message ?? 'Knowledge Base updated successfully');
      setTeachConfirmMsg(data.message);
      setProposal(null);
      setTeachInput('');
      await onKnowledgeUpdated();
    } catch {
      toast.error('Failed to save Knowledge Base update');
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Mode Switcher + Safety Notice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={mode === 'test' ? 'default' : 'outline'}
            onClick={() => setMode('test')}
            className="gap-1.5 text-xs"
          >
            <Sparkles className="size-3.5" />
            Test Service Documents (Priya Simulator)
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === 'teach' ? 'default' : 'outline'}
            onClick={() => setMode('teach')}
            className="gap-1.5 text-xs"
          >
            <GraduationCap className="size-3.5" />
            Teach AI (Admin Conversation Mode)
            {!canEdit && <Lock className="size-3 ml-0.5 text-amber-400" />}
          </Button>
        </div>

        <Badge variant="outline" className="text-[11px] border-emerald-500/40 text-emerald-400">
          Sandbox Only — Never sends real WhatsApp messages
        </Badge>
      </div>

      {mode === 'test' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_1fr]">
          {/* Left: Interactive WhatsApp-style Test Chat */}
          <div className="rounded-xl border border-border/80 bg-background/50 flex flex-col overflow-hidden">
            <div className="border-b border-border/60 bg-muted/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <span className="text-xs font-semibold text-foreground whitespace-nowrap">
                  Test Service:
                </span>
                <select
                  value={selectedServiceId}
                  onChange={(e) => setSelectedServiceId(e.target.value)}
                  className="h-7 flex-1 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">Auto-detect from message</option>
                  {services
                    .filter((s) => !s.is_archived)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.service_number ? `${String(s.service_number).padStart(2, '0')}. ` : ''}
                        {s.name_bn} ({s.name_en})
                      </option>
                    ))}
                </select>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setMessages([]);
                  setInspection(null);
                }}
                className="h-7 gap-1 text-[11px]"
              >
                <RotateCcw className="size-3" />
                Reset Chat
              </Button>
            </div>

            {/* Quick Customer Prompts */}
            <div className="px-3.5 py-2 border-b border-border/40 flex flex-wrap gap-1.5 bg-muted/10">
              {CUSTOMER_TEST_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => runPlaygroundMessage(prompt)}
                  className="rounded-full border border-border/70 bg-background px-2.5 py-1 text-[11px] hover:border-primary/50 hover:bg-primary/5 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Chat Canvas */}
            <div className="p-4 space-y-3 min-h-[340px] max-h-[460px] overflow-y-auto bg-[#efeae2] dark:bg-[#0b141a]">
              {messages.length === 0 ? (
                <div className="rounded-xl bg-background/80 p-5 text-center text-xs text-muted-foreground max-w-md mx-auto my-8">
                  Select a service above or click any sample question to preview Priya&apos;s exact reply and verify Mandatory vs Additional documents.
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs shadow-sm whitespace-pre-wrap leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-white dark:bg-[#202c33] text-slate-900 dark:text-slate-100 rounded-tl-none'
                          : 'bg-[#d9fdd3] dark:bg-[#005c4b] text-slate-900 dark:text-slate-50 rounded-tr-none'
                      }`}
                    >
                      <div className="text-[10px] font-semibold opacity-70 mb-1">
                        {m.role === 'user' ? 'Simulated Customer' : 'Priya (Sandhya Enterprise AI)'}
                      </div>
                      {m.content}
                    </div>
                  </div>
                ))
              )}
              {testing && (
                <div className="flex justify-end">
                  <div className="rounded-xl bg-[#d9fdd3] dark:bg-[#005c4b] px-3 py-2 text-xs flex items-center gap-1.5">
                    <Loader2 className="size-3 animate-spin" />
                    Generating Priya reply...
                  </div>
                </div>
              )}
            </div>

            {/* Chat Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runPlaygroundMessage(chatInput);
              }}
              className="border-t border-border/60 p-2.5 flex items-center gap-2 bg-background"
            >
              <Input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask as a customer in Bengali or English (e.g. আধার কার্ড না থাকলে হবে?)"
                className="text-xs"
              />
              <Button type="submit" size="sm" disabled={testing || !chatInput.trim()} className="gap-1.5">
                <Send className="size-3.5" />
                Send
              </Button>
            </form>
          </div>

          {/* Right: Knowledge Base Breakdown & Diagnostics */}
          <div className="rounded-xl border border-border/80 bg-background/50 p-4 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <BookOpen className="size-3.5 text-primary" />
              Live Knowledge Inspection
            </h4>

            {!inspection ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                Send a test question to inspect mandatory documents, additional documents, conflicts, and KB records used.
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                {inspection.service && (
                  <div className="rounded-lg border border-border/60 bg-muted/20 p-2.5">
                    <div className="text-[11px] text-muted-foreground">Matched Service</div>
                    <div className="font-semibold">
                      {inspection.service.name_bn} ({inspection.service.name_en})
                    </div>
                  </div>
                )}

                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.04] p-2.5 space-y-1">
                  <div className="font-semibold text-emerald-500 flex items-center gap-1">
                    <CheckCircle2 className="size-3.5" />
                    Mandatory Documents ({inspection.mandatoryDocuments.length})
                  </div>
                  {inspection.mandatoryDocuments.map((d, i) => (
                    <div key={i} className="text-[11px]">
                      ✅ {d.name_bn} ({d.name_en})
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-sky-500/30 bg-sky-500/[0.04] p-2.5 space-y-1">
                  <div className="font-semibold text-sky-400 flex items-center gap-1">
                    <FileText className="size-3.5" />
                    Additional / Conditional ({inspection.additionalDocuments.length})
                  </div>
                  {inspection.additionalDocuments.length === 0 ? (
                    <div className="text-[11px] text-muted-foreground">None listed</div>
                  ) : (
                    inspection.additionalDocuments.map((d, i) => (
                      <div key={i} className="text-[11px]">
                        - {d.name_bn} ({d.name_en})
                      </div>
                    ))
                  )}
                </div>

                {inspection.warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-1">
                    <div className="font-semibold text-amber-400 flex items-center gap-1">
                      <AlertTriangle className="size-3.5" />
                      Warnings / Notices
                    </div>
                    {inspection.warnings.map((w, i) => (
                      <div key={i} className="text-[11px] text-amber-200/90">
                        • {w}
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-muted-foreground">
                    Knowledge Base Records Used
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {inspection.knowledgeDocsUsed.map((title) => (
                      <Badge key={title} variant="outline" className="text-[10px]">
                        {title}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ADMIN KNOWLEDGE TEACHING MODE */
        <div className="rounded-xl border border-border/80 bg-background/50 p-4 space-y-4">
          {!canEdit ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-6 text-center text-xs space-y-2">
              <Lock className="size-6 mx-auto text-amber-400" />
              <div className="font-semibold text-foreground">Admin Authorization Required</div>
              <p className="text-muted-foreground max-w-md mx-auto">
                Only authenticated Admins can teach or modify permanent Business Knowledge Base records. Ordinary customers or agents cannot alter Knowledge Base data.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <GraduationCap className="size-4 text-primary" />
                  Teach Priya Through Normal Conversation (Bengali / English / Banglish)
                </h4>
                <p className="text-xs text-muted-foreground">
                  Tell Priya what changed in plain Bengali or English. Priya will inspect existing records, check conflicts, show a preview proposal, and wait for your explicit approval before saving.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ADMIN_TEACH_EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setTeachInput(ex)}
                    className="rounded-lg border border-border/70 bg-muted/20 px-2.5 py-1.5 text-left text-[11px] hover:border-primary/50 transition-colors"
                  >
                    {ex}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <Textarea
                  rows={3}
                  value={teachInput}
                  onChange={(e) => setTeachInput(e.target.value)}
                  placeholder='যেমন: "নতুন ভোটার কার্ড করার জন্য এবার থেকে শিক্ষাগত যোগ্যতার প্রমাণপত্রও অতিরিক্ত ডকুমেন্ট হিসেবে যোগ হয়েছে। তুমি Service Documents-এ এটি যোগ করে নাও।"'
                  className="text-xs"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Optional Service Hint:</span>
                    <select
                      value={selectedServiceId}
                      onChange={(e) => setSelectedServiceId(e.target.value)}
                      className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="">Detect automatically</option>
                      {services
                        .filter((s) => !s.is_archived)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name_bn} ({s.name_en})
                          </option>
                        ))}
                    </select>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleAnalyzeTeaching()}
                    disabled={proposing || !teachInput.trim()}
                    className="gap-1.5 text-xs"
                  >
                    {proposing && <Loader2 className="size-3.5 animate-spin" />}
                    Preview Proposed KB Update
                  </Button>
                </div>
              </div>

              {teachConfirmMsg && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-400 flex items-center gap-2">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>{teachConfirmMsg}</span>
                </div>
              )}

              {proposal && (
                <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-primary flex items-center gap-1.5">
                      <Sparkles className="size-4" />
                      Proposed Knowledge Base Update (Requires Admin Approval)
                    </div>
                    <Badge variant="outline" className="text-[10px]">
                      Action: {proposal.action}
                    </Badge>
                  </div>

                  {proposal.needsClarification && proposal.clarificationQuestion && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-300 flex items-start gap-2">
                      <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Clarification Needed:</div>
                        <div>{proposal.clarificationQuestion}</div>
                      </div>
                    </div>
                  )}

                  {proposal.conflicts.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-300 space-y-1">
                      <div className="font-semibold">Conflict / Existing Entry Notice:</div>
                      {proposal.conflicts.map((c, i) => (
                        <div key={i}>• {c}</div>
                      ))}
                    </div>
                  )}

                  {/* Editable confirmation fields before final save */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Target Service *
                      </span>
                      <select
                        value={proposal.targetServiceId ?? ''}
                        onChange={(e) => {
                          const svc = services.find((s) => s.id === e.target.value);
                          setProposal((p) =>
                            p
                              ? {
                                  ...p,
                                  targetServiceId: svc?.id ?? null,
                                  targetServiceName: svc
                                    ? `${svc.name_bn} (${svc.name_en})`
                                    : null,
                                }
                              : null,
                          );
                        }}
                        className="mt-1 w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="">Select service...</option>
                        {services
                          .filter((s) => !s.is_archived)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name_bn} ({s.name_en})
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Document Category *
                      </span>
                      <select
                        value={proposal.docCategory ?? ''}
                        onChange={(e) =>
                          setProposal((p) =>
                            p
                              ? {
                                  ...p,
                                  docCategory:
                                    e.target.value === 'mandatory' ||
                                    e.target.value === 'additional'
                                      ? e.target.value
                                      : null,
                                }
                              : null,
                          )
                        }
                        className="mt-1 w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="">Choose category...</option>
                        <option value="mandatory">Mandatory (✅ অবশ্যই প্রয়োজনীয়)</option>
                        <option value="additional">Additional (- প্রয়োজন হলে লাগবে)</option>
                      </select>
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Document Name (Bengali) *
                      </span>
                      <Input
                        value={proposal.documentNameBn}
                        onChange={(e) =>
                          setProposal((p) => (p ? { ...p, documentNameBn: e.target.value } : null))
                        }
                        className="mt-1 h-8 text-xs"
                      />
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Document Name (English)
                      </span>
                      <Input
                        value={proposal.documentNameEn}
                        onChange={(e) =>
                          setProposal((p) => (p ? { ...p, documentNameEn: e.target.value } : null))
                        }
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setProposal(null)}
                      className="gap-1 text-xs"
                    >
                      <X className="size-3.5" />
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleApproveTeaching}
                      disabled={
                        approving ||
                        !proposal.targetServiceId ||
                        (proposal.action !== 'remove_doc' && !proposal.docCategory)
                      }
                      className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      {approving ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Check className="size-3.5" />
                      )}
                      Approve & Save to Service Documents
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
