'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  RotateCcw,
  RotateCw,
  Undo2,
  Redo2,
  Save,
  ScanText,
  Download,
  FilePlus2,
  Scissors,
  Layers,
  Loader2,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  History,
  Printer,
} from 'lucide-react';
import type {
  PrintJobFileRecord,
  PrintJobRecord,
  PrintJobVersionRecord,
  PrintSettingsRecord,
} from '@/types';
import type { DocumentEditOperations } from '@/lib/print-studio/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';

interface DocumentEditorPanelProps {
  job: PrintJobRecord | null;
  allJobs: PrintJobRecord[];
  onRefreshJob: (jobId: string) => Promise<void>;
  onOpenPrintDialog: (job: PrintJobRecord) => void;
}

const DEFAULT_OPS: DocumentEditOperations = {
  rotate: 0,
  straightenDeg: 0,
  crop: null,
  trimBorders: false,
  brightness: 1,
  contrast: 1,
  sharpness: 0,
  colorMode: 'color',
  bwThreshold: 145,
  denoise: false,
  targetPaperSize: 'A4',
  orientation: 'portrait',
  scaleMode: 'fit',
  marginMm: 5,
  outputFormat: 'pdf',
};

export function DocumentEditorPanel({
  job,
  allJobs,
  onRefreshJob,
  onOpenPrintDialog,
}: DocumentEditorPanelProps) {
  const [ops, setOps] = useState<DocumentEditOperations>(DEFAULT_OPS);
  const [undoStack, setUndoStack] = useState<DocumentEditOperations[]>([]);
  const [redoStack, setRedoStack] = useState<DocumentEditOperations[]>([]);
  const [viewMode, setViewMode] = useState<'side_by_side' | 'original' | 'enhanced'>('side_by_side');
  const [processing, setProcessing] = useState(false);

  // Versions & Detail fetched per active job
  const [files, setFiles] = useState<PrintJobFileRecord[]>(job?.files ?? []);
  const [versions, setVersions] = useState<PrintJobVersionRecord[]>([]);

  // OCR & Searchable PDF
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrText, setOcrText] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [ocrUncertain, setOcrUncertain] = useState<
    Array<{ area: string; text: string; reason: string }>
  >([]);
  const [includeSearchableOcr, setIncludeSearchableOcr] = useState(true);

  // PDF Page Manipulator
  const [pageOrder, setPageOrder] = useState<
    Array<{ id: string; type: 'page' | 'blank'; sourceIndex: number; rotateDeg: number }>
  >([]);
  const [combineSelection, setCombineSelection] = useState<string[]>([]);

  useEffect(() => {
    if (!job) return;
    setOps(DEFAULT_OPS);
    setUndoStack([]);
    setRedoStack([]);
    setCombineSelection([job.id]);

    const loadDetails = async () => {
      const res = await fetch(`/api/print-studio/jobs/${job.id}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        const loadedFiles = (data.files ?? []) as PrintJobFileRecord[];
        setFiles(loadedFiles);
        setVersions((data.versions ?? []) as PrintJobVersionRecord[]);
        const orig = loadedFiles.find((f) => f.file_role === 'original') ?? loadedFiles[0];
        if (orig) {
          setOcrText(orig.ocr_text ?? '');
          setOcrConfidence(orig.ocr_confidence ?? null);
          setOcrUncertain(orig.ocr_uncertain_areas ?? []);
          const count = Math.max(1, orig.page_count || 1);
          setPageOrder(
            Array.from({ length: count }, (_, idx) => ({
              id: `p-${idx}-${Date.now()}`,
              type: 'page',
              sourceIndex: idx,
              rotateDeg: 0,
            })),
          );
        }
      }
    };
    void loadDetails();
  }, [job]);

  if (!job) {
    return (
      <div className="rounded-xl border border-dashed border-border p-12 text-center text-xs text-muted-foreground">
        Select any job from Incoming Print Requests or upload a PDF/image from the Dashboard to open it in Document Editor.
      </div>
    );
  }

  const originalFile = files.find((f) => f.file_role === 'original') ?? files[0];
  const enhancedFile = files.find((f) => f.file_role === 'final_print_ready') ?? null;

  const updateOps = (patch: Partial<DocumentEditOperations>) => {
    setUndoStack((s) => [...s.slice(-19), ops]);
    setRedoStack([]);
    setOps((prev) => ({ ...prev, ...patch }));
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [ops, ...r]);
    setOps(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[0];
    setRedoStack((r) => r.slice(1));
    setUndoStack((s) => [...s, ops]);
    setOps(next);
  };

  const applyAndSaveVersion = async (label = 'Document Enhancement') => {
    setProcessing(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'edit_document',
          operations: ops,
          versionLabel: label,
          ocrOverlayText: includeSearchableOcr ? ocrText : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to process document');
        return;
      }
      toast.success('Processed document saved as a new print-ready version');
      await onRefreshJob(job.id);
      const reload = await fetch(`/api/print-studio/jobs/${job.id}`, { cache: 'no-store' });
      const rd = await reload.json();
      if (reload.ok) {
        setFiles(rd.files ?? []);
        setVersions(rd.versions ?? []);
      }
    } catch {
      toast.error('Network error processing document');
    } finally {
      setProcessing(false);
    }
  };

  const handleResetToOriginal = async () => {
    setProcessing(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_original' }),
      });
      if (!res.ok) {
        toast.error('Could not reset to original');
        return;
      }
      setOps(DEFAULT_OPS);
      toast.success('Reset active file to untouched original upload');
      await onRefreshJob(job.id);
      const reload = await fetch(`/api/print-studio/jobs/${job.id}`, { cache: 'no-store' });
      const rd = await reload.json();
      if (reload.ok) setFiles(rd.files ?? []);
    } finally {
      setProcessing(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    setProcessing(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore_version', versionId }),
      });
      if (res.ok) {
        toast.success('Version restored as active print-ready file');
        await onRefreshJob(job.id);
        const reload = await fetch(`/api/print-studio/jobs/${job.id}`, { cache: 'no-store' });
        const rd = await reload.json();
        if (reload.ok) setFiles(rd.files ?? []);
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleRunOcr = async () => {
    setOcrLoading(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run_ocr' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'OCR processing failed');
        return;
      }
      setOcrText(data.text ?? '');
      setOcrConfidence(typeof data.confidence === 'number' ? data.confidence : null);
      setOcrUncertain(Array.isArray(data.uncertainAreas) ? data.uncertainAreas : []);
      toast.success(
        data.cacheHit
          ? 'Loaded verified OCR from cache (0 tokens used)'
          : 'Bengali & English OCR complete',
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const handleApplyPdfPages = async () => {
    setProcessing(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'pdf_pages',
          instructions: pageOrder.map((p) =>
            p.type === 'blank'
              ? { type: 'blank' }
              : { type: 'page', sourceIndex: p.sourceIndex, rotateDeg: p.rotateDeg },
          ),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'PDF page update failed');
        return;
      }
      toast.success('Updated PDF page layout cleanly');
      await onRefreshJob(job.id);
      const reload = await fetch(`/api/print-studio/jobs/${job.id}`, { cache: 'no-store' });
      const rd = await reload.json();
      if (reload.ok) {
        setFiles(rd.files ?? []);
        setVersions(rd.versions ?? []);
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleSplitPdf = async () => {
    setProcessing(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'split_pdf' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not split PDF');
        return;
      }
      const parts = (data.splitPages ?? []) as Array<{ pageNumber: number; signedUrl: string | null }>;
      for (const p of parts) {
        if (p.signedUrl) window.open(p.signedUrl, '_blank');
      }
      toast.success(`Split PDF into ${parts.length} individual page file(s)`);
    } finally {
      setProcessing(false);
    }
  };

  const handleCombineJobs = async () => {
    if (combineSelection.length < 2) {
      toast.error('Select at least 2 jobs below to combine into one PDF');
      return;
    }
    setProcessing(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'combine_pdfs', jobIds: combineSelection }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to combine PDFs');
        return;
      }
      toast.success(`Combined ${combineSelection.length} files into a single PDF`);
      await onRefreshJob(job.id);
      const reload = await fetch(`/api/print-studio/jobs/${job.id}`, { cache: 'no-store' });
      const rd = await reload.json();
      if (reload.ok) {
        setFiles(rd.files ?? []);
        setVersions(rd.versions ?? []);
      }
    } finally {
      setProcessing(false);
    }
  };

  const activeDownloadUrl = enhancedFile?.signed_url || originalFile?.signed_url || null;

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs">
            {job.job_code}
          </Badge>
          <span className="text-sm font-semibold">{job.customer_name || 'Customer'}</span>
          {originalFile && (
            <Badge variant="outline" className="text-[11px]">
              {originalFile.file_name} • {originalFile.page_count} page(s)
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="h-7 gap-1 text-xs"
          >
            <Undo2 className="size-3" /> Undo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="h-7 gap-1 text-xs"
          >
            <Redo2 className="size-3" /> Redo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleResetToOriginal}
            disabled={processing}
            className="h-7 gap-1 text-xs"
          >
            Reset to Original
          </Button>
          {activeDownloadUrl && (
            <a
              href={activeDownloadUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs hover:bg-muted"
            >
              <Download className="size-3" /> Download
            </a>
          )}
          <Button
            type="button"
            size="sm"
            onClick={() => applyAndSaveVersion()}
            disabled={processing}
            className="h-7 gap-1 text-xs"
          >
            {processing ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
            Save as New Version
          </Button>
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={() => onOpenPrintDialog(job)}
            className="h-7 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Printer className="size-3" /> Print Settings
          </Button>
        </div>
      </div>

      {/* Split Screen Workspace */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.35fr_1fr]">
        {/* Left: Original vs Enhanced Comparison Preview */}
        <div className="rounded-xl border border-border bg-card p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-muted/40 p-1 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('side_by_side')}
                className={`rounded px-2.5 py-1 ${viewMode === 'side_by_side' ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground'}`}
              >
                Side-by-Side Comparison
              </button>
              <button
                type="button"
                onClick={() => setViewMode('original')}
                className={`rounded px-2.5 py-1 ${viewMode === 'original' ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground'}`}
              >
                Original Only
              </button>
              <button
                type="button"
                onClick={() => setViewMode('enhanced')}
                className={`rounded px-2.5 py-1 ${viewMode === 'enhanced' ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground'}`}
              >
                Print-Ready Only
              </button>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Original upload is always kept untouched
            </span>
          </div>

          <div
            className={`grid gap-3 ${viewMode === 'side_by_side' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}
          >
            {(viewMode === 'side_by_side' || viewMode === 'original') && (
              <div className="rounded-lg border border-border/70 bg-muted/20 p-2 space-y-1.5">
                <div className="text-[11px] font-semibold text-muted-foreground">
                  ORIGINAL FILE ({originalFile?.mime_type})
                </div>
                <div className="h-[460px] rounded bg-background/80 flex items-center justify-center overflow-hidden">
                  {originalFile?.signed_url ? (
                    originalFile.mime_type === 'application/pdf' ? (
                      <iframe
                        src={originalFile.signed_url}
                        title="Original PDF"
                        className="w-full h-full border-0"
                      />
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={originalFile.signed_url}
                        alt="Original Customer File"
                        className="max-h-full max-w-full object-contain"
                      />
                    )
                  ) : (
                    <span className="text-xs text-muted-foreground">Preview unavailable</span>
                  )}
                </div>
              </div>
            )}

            {(viewMode === 'side_by_side' || viewMode === 'enhanced') && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.03] p-2 space-y-1.5">
                <div className="text-[11px] font-semibold text-emerald-500">
                  PROCESSED / LIVE PREVIEW ({ops.targetPaperSize} • {ops.colorMode?.toUpperCase()})
                </div>
                <div className="h-[460px] rounded bg-background/80 flex items-center justify-center overflow-hidden">
                  {enhancedFile?.signed_url ? (
                    enhancedFile.mime_type === 'application/pdf' ? (
                      <iframe
                        src={enhancedFile.signed_url}
                        title="Processed PDF"
                        className="w-full h-full border-0"
                      />
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={enhancedFile.signed_url}
                        alt="Processed Output"
                        className="max-h-full max-w-full object-contain"
                      />
                    )
                  ) : originalFile?.signed_url && originalFile.mime_type !== 'application/pdf' ? (
                    /* Live CSS preview while dialing sliders before Save as New Version */
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={originalFile.signed_url}
                      alt="Live Adjustment Preview"
                      className="max-h-full max-w-full object-contain transition-all"
                      style={{
                        transform: `rotate(${(ops.rotate ?? 0) + (ops.straightenDeg ?? 0)}deg)`,
                        filter: `brightness(${ops.brightness ?? 1}) contrast(${ops.contrast ?? 1}) ${
                          ops.colorMode === 'grayscale'
                            ? 'grayscale(100%)'
                            : ops.colorMode === 'bw'
                              ? 'grayscale(100%) contrast(210%)'
                              : ''
                        }`,
                      }}
                    />
                  ) : (
                    <div className="p-4 text-center text-xs text-muted-foreground">
                      Adjust controls on the right and click <strong>Save as New Version</strong> to render the print-ready PDF.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Editing Controls + PDF Page Tools + OCR + Versions */}
        <div className="space-y-4">
          {/* Document Controls */}
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-3 text-xs">
            <h4 className="font-bold text-sm">Document Enhancement &amp; Sizing</h4>

            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  updateOps({
                    rotate: (((ops.rotate ?? 0) + 270) % 360) as 0 | 90 | 180 | 270,
                  })
                }
                className="h-7 gap-1 text-xs"
              >
                <RotateCcw className="size-3" /> Rotate Left
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  updateOps({
                    rotate: (((ops.rotate ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
                  })
                }
                className="h-7 gap-1 text-xs"
              >
                <RotateCw className="size-3" /> Rotate Right
              </Button>
              <Button
                type="button"
                size="sm"
                variant={ops.trimBorders ? 'default' : 'outline'}
                onClick={() => updateOps({ trimBorders: !ops.trimBorders })}
                className="h-7 text-xs"
              >
                Remove Borders
              </Button>
              <Button
                type="button"
                size="sm"
                variant={ops.denoise ? 'default' : 'outline'}
                onClick={() => updateOps({ denoise: !ops.denoise })}
                className="h-7 text-xs"
              >
                Denoise / Clean BG
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-[11px]">Straighten ({ops.straightenDeg ?? 0}°)</Label>
                <Input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={ops.straightenDeg ?? 0}
                  onChange={(e) => updateOps({ straightenDeg: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label className="text-[11px]">Brightness ({ops.brightness ?? 1})</Label>
                <Input
                  type="range"
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={ops.brightness ?? 1}
                  onChange={(e) => updateOps({ brightness: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label className="text-[11px]">Contrast ({ops.contrast ?? 1})</Label>
                <Input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={ops.contrast ?? 1}
                  onChange={(e) => updateOps({ contrast: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label className="text-[11px]">Sharpness ({ops.sharpness ?? 0})</Label>
                <Input
                  type="range"
                  min={0}
                  max={3}
                  step={0.25}
                  value={ops.sharpness ?? 0}
                  onChange={(e) => updateOps({ sharpness: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label className="text-[11px]">Color Mode</Label>
                <select
                  value={ops.colorMode ?? 'color'}
                  onChange={(e) =>
                    updateOps({
                      colorMode: e.target.value as 'color' | 'grayscale' | 'bw',
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="color">Colour</option>
                  <option value="grayscale">Grayscale</option>
                  <option value="bw">Black &amp; White</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Paper Size</Label>
                <select
                  value={ops.targetPaperSize ?? 'A4'}
                  onChange={(e) =>
                    updateOps({
                      targetPaperSize: e.target.value as PrintSettingsRecord['paper_size'],
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="A4">A4</option>
                  <option value="A5">A5</option>
                  <option value="A3">A3</option>
                  <option value="Legal">Legal</option>
                  <option value="Letter">Letter</option>
                  <option value="4x6">4×6 Photo</option>
                  <option value="custom">Custom (mm)</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Output Format</Label>
                <select
                  value={ops.outputFormat ?? 'pdf'}
                  onChange={(e) =>
                    updateOps({
                      outputFormat: e.target.value as 'pdf' | 'jpeg' | 'png',
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="pdf">PDF (Print-Ready)</option>
                  <option value="jpeg">JPEG Image</option>
                  <option value="png">PNG Image</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label className="text-[11px]">Scaling</Label>
                <select
                  value={ops.scaleMode ?? 'fit'}
                  onChange={(e) =>
                    updateOps({ scaleMode: e.target.value as 'fit' | 'actual' })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="fit">Fit to Page</option>
                  <option value="actual">Actual Size (300 DPI)</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Orientation</Label>
                <select
                  value={ops.orientation ?? 'portrait'}
                  onChange={(e) =>
                    updateOps({ orientation: e.target.value as 'portrait' | 'landscape' })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Margins (mm)</Label>
                <Input
                  type="number"
                  min={0}
                  max={40}
                  value={ops.marginMm ?? 5}
                  onChange={(e) => updateOps({ marginMm: Number(e.target.value) })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>
          </div>

          {/* OCR & Text Recovery */}
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold flex items-center gap-1.5">
                  <ScanText className="size-3.5 text-primary" />
                  OCR &amp; Text Recovery (Bengali + English)
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  Unclear IDs/names are flagged for manual review — never invented.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRunOcr}
                disabled={ocrLoading}
                className="h-7 gap-1 text-xs"
              >
                {ocrLoading && <Loader2 className="size-3 animate-spin" />}
                Run OCR
              </Button>
            </div>

            {ocrConfidence !== null && (
              <Badge variant="outline" className="text-[10px]">
                Confidence: {ocrConfidence}%
              </Badge>
            )}

            {ocrUncertain.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 space-y-1 text-[11px] text-amber-300">
                <div className="font-semibold flex items-center gap-1">
                  <AlertTriangle className="size-3.5" /> Uncertain / Manual Review Needed
                </div>
                {ocrUncertain.map((u, idx) => (
                  <div key={idx}>
                    • <strong>{u.area}</strong>: {u.reason}
                  </div>
                ))}
              </div>
            )}

            <Textarea
              rows={4}
              value={ocrText}
              onChange={(e) => setOcrText(e.target.value)}
              placeholder="Extracted Bengali / English text appears here for verification..."
              className="font-mono text-[11px]"
            />

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-muted-foreground">
                Embed verified text as Searchable PDF layer
              </span>
              <Switch
                checked={includeSearchableOcr}
                onCheckedChange={setIncludeSearchableOcr}
              />
            </div>
          </div>

          {/* PDF Multi-Page & Combine/Split */}
          {originalFile?.mime_type === 'application/pdf' && (
            <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h4 className="font-bold flex items-center gap-1.5">
                  <Layers className="size-3.5 text-primary" />
                  PDF Page Organizer ({pageOrder.length} pages)
                </h4>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setPageOrder((p) => [
                        ...p,
                        { id: `blank-${Date.now()}`, type: 'blank', sourceIndex: -1, rotateDeg: 0 },
                      ])
                    }
                    className="h-6 gap-1 text-[11px]"
                  >
                    <FilePlus2 className="size-3" /> Blank Page
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleSplitPdf}
                    disabled={processing}
                    className="h-6 gap-1 text-[11px]"
                  >
                    <Scissors className="size-3" /> Split Pages
                  </Button>
                </div>
              </div>

              <div className="max-h-40 overflow-y-auto space-y-1">
                {pageOrder.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded border border-border/60 px-2 py-1"
                  >
                    <span>
                      {p.type === 'blank'
                        ? `Blank Page (Pos ${idx + 1})`
                        : `Page ${p.sourceIndex + 1} (Rot ${p.rotateDeg}°)`}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-6"
                        disabled={idx === 0}
                        onClick={() =>
                          setPageOrder((arr) => {
                            const next = [...arr];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            return next;
                          })
                        }
                      >
                        <ArrowUp className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-6"
                        disabled={idx === pageOrder.length - 1}
                        onClick={() =>
                          setPageOrder((arr) => {
                            const next = [...arr];
                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                            return next;
                          })
                        }
                      >
                        <ArrowDown className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-6"
                        onClick={() =>
                          setPageOrder((arr) =>
                            arr.map((item, i) =>
                              i === idx
                                ? { ...item, rotateDeg: (item.rotateDeg + 90) % 360 }
                                : item,
                            ),
                          )
                        }
                      >
                        <RotateCw className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-6"
                        onClick={() =>
                          setPageOrder((arr) => [
                            ...arr.slice(0, idx + 1),
                            { ...p, id: `dup-${Date.now()}` },
                            ...arr.slice(idx + 1),
                          ])
                        }
                      >
                        <Copy className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-6 text-destructive"
                        disabled={pageOrder.length <= 1}
                        onClick={() =>
                          setPageOrder((arr) => arr.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleApplyPdfPages}
                disabled={processing}
                className="w-full h-7 text-xs"
              >
                Apply Page Arrangement
              </Button>
            </div>
          )}

          {/* Combine Multiple Jobs + Version History */}
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5 text-xs">
            <h4 className="font-bold flex items-center gap-1.5">
              <History className="size-3.5 text-primary" />
              Saved Versions ({versions.length}) &amp; Combine Files
            </h4>

            {versions.length > 0 && (
              <div className="max-h-28 overflow-y-auto space-y-1">
                {versions.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded border border-border/60 px-2 py-1"
                  >
                    <span>
                      v{v.version_number} — {v.version_label}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => handleRestoreVersion(v.id)}
                      className="h-6 px-2 text-[11px]"
                    >
                      Use Version
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-1 border-t border-border/60 space-y-1.5">
              <div className="text-[11px] font-medium text-muted-foreground">
                Combine multiple received jobs into one PDF:
              </div>
              <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1.5">
                {allJobs.slice(0, 10).map((j) => {
                  const checked = combineSelection.includes(j.id);
                  return (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() =>
                        setCombineSelection((s) =>
                          checked ? s.filter((x) => x !== j.id) : [...s, j.id],
                        )
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] ${
                        checked
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border text-muted-foreground'
                      }`}
                    >
                      {j.job_code} ({j.customer_name || 'Customer'})
                    </button>
                  );
                })}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleCombineJobs}
                disabled={processing || combineSelection.length < 2}
                className="w-full h-7 text-xs"
              >
                Combine Selected Into 1 PDF
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
