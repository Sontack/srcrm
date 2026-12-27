'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Layers,
  Plus,
  Trash2,
  Printer,
  RotateCw,
  RefreshCw,
  Loader2,
  Download,
  CheckCircle2,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  PrintBatchPlacementItem,
  PrintBatchRecord,
  PrintDeviceRecord,
  PrintJobRecord,
  PrintSheetLayoutSettings,
} from '@/types';
import {
  DEFAULT_A4_SHEET_SETTINGS,
  DEFAULT_4X6_SHEET_SETTINGS,
} from '@/lib/print-studio/portal-pricing';
import {
  calculatePhotoSheetLayout,
  DEFAULT_PASSPORT_PRESETS,
  resolvePaperDimensionsMm,
} from '@/lib/print-studio/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';

interface BatchPhotoSheetPanelProps {
  canEdit: boolean;
  devices: PrintDeviceRecord[];
  defaultPrinterName?: string;
  onRefreshParent: () => Promise<void>;
}

/**
 * Pure client-safe mirror of non-overlapping multi-customer layout planning
 * so drag-and-drop & live sheet counts stay instant at zero server roundtrip.
 */
function previewBatchPlacement(
  items: PrintBatchPlacementItem[],
  sheet: PrintSheetLayoutSettings,
) {
  const { widthMm: sheetW, heightMm: sheetH } = resolvePaperDimensionsMm(
    sheet.paperSize,
    sheet.orientation,
  );
  const margin = Math.max(1.5, Number(sheet.marginMm ?? 5));
  const spacing = Math.max(1, Number(sheet.spacingMm ?? 2.5));
  const headerGap = sheet.showCustomerLabelOutsidePhoto ? 4.5 : 0;
  const usableW = sheetW - margin * 2;
  const usableH = sheetH - margin * 2;

  const placed: Array<{
    slotId: string;
    printJobId: string;
    jobCode: string;
    customerName: string;
    pageIndex: number;
    xMm: number;
    yMm: number;
    widthMm: number;
    heightMm: number;
    rotateDeg: 0 | 90 | 180 | 270;
    isFirstInGroup: boolean;
  }> = [];

  let page = 0;
  let curX = margin;
  let curY = margin;
  let rowMaxH = 0;

  for (const item of items) {
    const rot = item.rotateDeg ?? 0;
    const rawW = rot === 90 || rot === 270 ? item.heightMm : item.widthMm;
    const rawH = rot === 90 || rot === 270 ? item.widthMm : item.heightMm;
    const wMm = Math.min(usableW, Math.max(10, rawW));
    const hMm = Math.min(usableH - headerGap, Math.max(10, rawH));

    if (sheet.showCustomerLabelOutsidePhoto && curX > margin) {
      curX = margin;
      curY += rowMaxH + spacing;
      rowMaxH = 0;
    }

    let firstOnPage = true;
    const copies = Math.max(1, Math.min(200, Math.round(item.copies || 1)));
    for (let c = 0; c < copies; c++) {
      const topPad = firstOnPage ? headerGap : 0;
      if (curX + wMm > sheetW - margin + 0.01) {
        curX = margin;
        curY += rowMaxH + spacing;
        rowMaxH = 0;
      }
      if (curY + topPad + hMm > sheetH - margin + 0.01) {
        page += 1;
        curX = margin;
        curY = margin;
        rowMaxH = 0;
        firstOnPage = true;
      }
      const boxY = curY + (firstOnPage ? headerGap : 0);
      placed.push({
        slotId: `${item.id}_${c}`,
        printJobId: item.printJobId,
        jobCode: item.jobCode,
        customerName: item.customerName,
        pageIndex: page,
        xMm: Number(curX.toFixed(2)),
        yMm: Number(boxY.toFixed(2)),
        widthMm: Number(wMm.toFixed(2)),
        heightMm: Number(hMm.toFixed(2)),
        rotateDeg: rot,
        isFirstInGroup: firstOnPage,
      });
      firstOnPage = false;
      curX += wMm + spacing;
      rowMaxH = Math.max(rowMaxH, (firstOnPage ? headerGap : 0) + hMm);
    }
  }

  const sheetsRequired = placed.length > 0 ? placed.reduce((m, s) => Math.max(m, s.pageIndex), 0) + 1 : 1;
  // Sanity reference to shared calculator helper
  void calculatePhotoSheetLayout;
  return { sheetWidthMm: sheetW, sheetHeightMm: sheetH, sheetsRequired, placed };
}

export function BatchPhotoSheetPanel({
  canEdit,
  devices,
  defaultPrinterName = '',
  onRefreshParent,
}: BatchPhotoSheetPanelProps) {
  const [eligibleOrders, setEligibleOrders] = useState<PrintJobRecord[]>([]);
  const [batches, setBatches] = useState<PrintBatchRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [sheetOptions, setSheetOptions] = useState<PrintSheetLayoutSettings>({
    ...DEFAULT_A4_SHEET_SETTINGS,
  });
  const [selectedItems, setSelectedItems] = useState<PrintBatchPlacementItem[]>([]);
  const [activeSheetPage, setActiveSheetPage] = useState(0);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const [building, setBuilding] = useState(false);
  const [lastBuiltBatch, setLastBuiltBatch] = useState<PrintBatchRecord | null>(null);
  const [selectedPrinter, setSelectedPrinter] = useState(defaultPrinterName);
  const [confirmBatchPrint, setConfirmBatchPrint] = useState(false);
  const [printingBatchId, setPrintingBatchId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/print-studio/batches', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        setEligibleOrders(data.eligibleOrders ?? []);
        setBatches(data.batches ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedPrinter && defaultPrinterName) {
      setSelectedPrinter(defaultPrinterName);
    }
  }, [defaultPrinterName, selectedPrinter]);

  const printerNames = useMemo(() => {
    const names = new Set<string>();
    for (const d of devices) {
      for (const p of d.printers ?? []) {
        if (p.name) names.add(p.name);
      }
      if (d.default_printer_name) names.add(d.default_printer_name);
    }
    if (defaultPrinterName) names.add(defaultPrinterName);
    return Array.from(names);
  }, [devices, defaultPrinterName]);

  const thumbByJob = useMemo(() => {
    const map = new Map<string, string>();
    for (const j of eligibleOrders) {
      const single =
        j.files?.find(
          (f) => (f.metadata as { singlePassportCrop?: boolean } | null)?.singlePassportCrop === true,
        ) ??
        j.files?.find((f) => f.file_role === 'original') ??
        j.files?.[0];
      if (single?.signed_url) map.set(j.id, single.signed_url);
    }
    return map;
  }, [eligibleOrders]);

  const addOrderToBatch = (job: PrintJobRecord) => {
    if (selectedItems.some((it) => it.printJobId === job.id)) {
      toast.info(`${job.job_code} is already in this batch sheet.`);
      return;
    }
    const presetMeta = DEFAULT_PASSPORT_PRESETS.find((p) => p.id === job.passport_preset_id) ??
      DEFAULT_PASSPORT_PRESETS[0];
    setSelectedItems((prev) => [
      ...prev,
      {
        id: `bitem_${job.id}`,
        printJobId: job.id,
        jobCode: job.job_code,
        customerName: job.customer_name || 'Customer',
        packageName: job.package_name || '',
        presetId: presetMeta.id,
        widthMm: presetMeta.width_mm,
        heightMm: presetMeta.height_mm,
        copies: Math.max(1, job.copies || 1),
        rotateDeg: 0,
      },
    ]);
    setLastBuiltBatch(null);
  };

  const reorderItem = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= selectedItems.length || fromIdx === toIdx) return;
    setSelectedItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
    setLastBuiltBatch(null);
  };

  const plan = useMemo(
    () => previewBatchPlacement(selectedItems, sheetOptions),
    [selectedItems, sheetOptions],
  );

  useEffect(() => {
    if (activeSheetPage >= plan.sheetsRequired) {
      setActiveSheetPage(Math.max(0, plan.sheetsRequired - 1));
    }
  }, [activeSheetPage, plan.sheetsRequired]);

  const handleGenerateBatch = async () => {
    if (selectedItems.length === 0) {
      toast.error('Select at least one customer passport order first.');
      return;
    }
    setBuilding(true);
    try {
      const res = await fetch('/api/print-studio/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'build_and_save',
          items: selectedItems,
          sheetOptions,
          printerName: selectedPrinter,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to build batch photo sheet');
        return;
      }
      setLastBuiltBatch(data.batch);
      setConfirmBatchPrint(false);
      toast.success(
        `Generated ${data.batch.batch_code} (${data.batch.sheets_required} sheet${data.batch.sheets_required === 1 ? '' : 's'})! Review preview before printing.`,
      );
      await loadData();
      await onRefreshParent();
    } finally {
      setBuilding(false);
    }
  };

  const handleApproveAndPrintBatch = async (batch: PrintBatchRecord) => {
    if (!canEdit) {
      toast.error('Only Admins/Owners can approve physical batch printing.');
      return;
    }
    if (!confirmBatchPrint) {
      toast.error('Tick Admin Confirmation before dispatching the batch to the printer.');
      return;
    }
    if (!selectedPrinter.trim()) {
      toast.error('Select a target Windows printer device first.');
      return;
    }
    setPrintingBatchId(batch.id);
    try {
      const res = await fetch('/api/print-studio/batches', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: batch.id,
          confirmedAdminPrint: true,
          printerName: selectedPrinter.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to queue batch print');
        return;
      }
      toast.success(`Approved & sent ${data.batchCode} cleanly to "${selectedPrinter}"!`);
      setConfirmBatchPrint(false);
      await loadData();
      await onRefreshParent();
    } finally {
      setPrintingBatchId(null);
    }
  };

  const pageSlots = plan.placed.filter((s) => s.pageIndex === activeSheetPage);
  const totalPhotosCount = selectedItems.reduce((acc, it) => acc + it.copies, 0);

  return (
    <div className="space-y-4 text-xs">
      {/* Header Banner */}
      <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Layers className="size-4 text-primary" />
            A4 &amp; 4×6 Multi-Customer Batch Photo Sheet Builder
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Combine multiple customers&apos; passport photos onto shared A4 or 4×6 sheets with non-overlapping placement and Order ID labels outside photos.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void loadData()}
          disabled={loading}
          className="h-8 gap-1.5 text-xs"
        >
          <RefreshCw className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
          Refresh Unprinted Orders
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_1fr]">
        {/* LEFT COLUMN: Eligible Customer Orders + Sheet Configuration */}
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="font-bold">1. Unprinted Passport Orders ({eligibleOrders.length})</h4>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const paidFirst = eligibleOrders.filter((j) => j.payment_status === 'paid');
                  const source = paidFirst.length > 0 ? paidFirst : eligibleOrders;
                  source.forEach((j) => addOrderToBatch(j));
                }}
                className="h-6 text-[10px]"
              >
                Add All Paid
              </Button>
            </div>

            {eligibleOrders.length === 0 ? (
              <div className="py-6 text-center text-muted-foreground">
                No unprinted passport photo orders right now. Upload a passport photo first.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {eligibleOrders.map((job) => {
                  const inBatch = selectedItems.some((it) => it.printJobId === job.id);
                  const thumb = thumbByJob.get(job.id);
                  return (
                    <div
                      key={job.id}
                      className={`rounded-lg border p-2 flex items-center justify-between gap-2 ${
                        inBatch ? 'border-primary/50 bg-primary/5' : 'border-border/70 bg-background/50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {thumb ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={thumb}
                            alt={job.customer_name}
                            className="size-10 rounded object-cover border shrink-0 bg-white"
                          />
                        ) : (
                          <div className="size-10 rounded border bg-muted shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold truncate">
                            {job.customer_name || 'Customer'} ({job.copies}×)
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate">
                            {job.job_code} • {job.package_name || 'Passport'} •{' '}
                            <span
                              className={
                                job.payment_status === 'paid' ? 'text-emerald-400' : 'text-amber-400'
                              }
                            >
                              {(job.payment_status || 'unpaid').replace(/_/g, ' ')}
                            </span>
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={inBatch ? 'secondary' : 'outline'}
                        onClick={() => addOrderToBatch(job)}
                        disabled={inBatch}
                        className="h-7 px-2 text-[10px] shrink-0"
                      >
                        {inBatch ? 'Added' : <><Plus className="size-3 mr-0.5" /> Add</>}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Customer Photo Controls (Drag reorder, copies, resize, rotate) */}
          {selectedItems.length > 0 && (
            <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="font-bold">2. Selected Batch Items (Drag to Reorder)</h4>
                <Badge variant="outline">{totalPhotosCount} photos total</Badge>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {selectedItems.map((it, idx) => (
                  <div
                    key={it.id}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx !== null) reorderItem(dragIdx, idx);
                      setDragIdx(null);
                    }}
                    className="rounded-lg border border-border/80 bg-muted/20 p-2.5 space-y-2 cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold truncate">
                        #{idx + 1} {it.customerName} ({it.jobCode})
                      </div>
                      <div className="flex items-center gap-0.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => reorderItem(idx, idx - 1)}
                          className="h-6 px-1"
                        >
                          <ArrowUp className="size-3" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => reorderItem(idx, idx + 1)}
                          className="h-6 px-1"
                        >
                          <ArrowDown className="size-3" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setSelectedItems((prev) =>
                              prev.map((x) =>
                                x.id === it.id
                                  ? { ...x, rotateDeg: (((x.rotateDeg ?? 0) + 90) % 360) as 0 | 90 | 180 | 270 }
                                  : x,
                              ),
                            )
                          }
                          className="h-6 px-1"
                          title="Rotate 90°"
                        >
                          <RotateCw className="size-3" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setSelectedItems((prev) => prev.filter((x) => x.id !== it.id))
                          }
                          className="h-6 px-1 text-destructive"
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <Label className="text-[10px]">Copies</Label>
                        <Input
                          type="number"
                          min={1}
                          max={200}
                          value={it.copies}
                          onChange={(e) =>
                            setSelectedItems((prev) =>
                              prev.map((x) =>
                                x.id === it.id
                                  ? { ...x, copies: Math.max(1, Number(e.target.value)) }
                                  : x,
                              ),
                            )
                          }
                          className="h-7 text-[11px]"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">W (mm)</Label>
                        <Input
                          type="number"
                          min={15}
                          max={120}
                          value={it.widthMm}
                          onChange={(e) =>
                            setSelectedItems((prev) =>
                              prev.map((x) =>
                                x.id === it.id
                                  ? { ...x, widthMm: Math.max(15, Number(e.target.value)) }
                                  : x,
                              ),
                            )
                          }
                          className="h-7 text-[11px]"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">H (mm)</Label>
                        <Input
                          type="number"
                          min={15}
                          max={150}
                          value={it.heightMm}
                          onChange={(e) =>
                            setSelectedItems((prev) =>
                              prev.map((x) =>
                                x.id === it.id
                                  ? { ...x, heightMm: Math.max(15, Number(e.target.value)) }
                                  : x,
                              ),
                            )
                          }
                          className="h-7 text-[11px]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sheet Options */}
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5">
            <h4 className="font-bold">3. Sheet Size &amp; Spacing</h4>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-[10px]">Paper Size</Label>
                <select
                  value={sheetOptions.paperSize}
                  onChange={(e) => {
                    const sz = e.target.value === '4x6' ? '4x6' : 'A4';
                    setSheetOptions(
                      sz === '4x6'
                        ? { ...DEFAULT_4X6_SHEET_SETTINGS }
                        : { ...DEFAULT_A4_SHEET_SETTINGS },
                    );
                  }}
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="4x6">4×6 inch Photo Paper</option>
                </select>
              </div>
              <div>
                <Label className="text-[10px]">Orientation</Label>
                <select
                  value={sheetOptions.orientation}
                  onChange={(e) =>
                    setSheetOptions((s) => ({
                      ...s,
                      orientation: e.target.value === 'landscape' ? 'landscape' : 'portrait',
                    }))
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div>
                <Label className="text-[10px]">Photo Gap (mm)</Label>
                <Input
                  type="number"
                  min={1}
                  max={15}
                  step="0.5"
                  value={sheetOptions.spacingMm}
                  onChange={(e) =>
                    setSheetOptions((s) => ({ ...s, spacingMm: Number(e.target.value) }))
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[10px]">Page Margin (mm)</Label>
                <Input
                  type="number"
                  min={1.5}
                  max={25}
                  step="0.5"
                  value={sheetOptions.marginMm}
                  onChange={(e) =>
                    setSheetOptions((s) => ({ ...s, marginMm: Number(e.target.value) }))
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span>Show Customer Order Label Outside Photos</span>
              <Switch
                checked={sheetOptions.showCustomerLabelOutsidePhoto}
                onCheckedChange={(v) =>
                  setSheetOptions((s) => ({ ...s, showCustomerLabelOutsidePhoto: v }))
                }
              />
            </div>

            <div className="flex items-center justify-between">
              <span>Thin Cut Guides</span>
              <Switch
                checked={sheetOptions.cutGuides}
                onCheckedChange={(v) => setSheetOptions((s) => ({ ...s, cutGuides: v }))}
              />
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Live Scaled A4 / 4×6 Multi-Customer Preview + One-Click Print */}
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
              <div>
                <h4 className="font-bold text-sm">
                  Live Multi-Customer Batch Sheet Preview ({plan.sheetsRequired} sheet
                  {plan.sheetsRequired === 1 ? '' : 's'} required)
                </h4>
                <div className="text-[11px] text-muted-foreground">
                  {plan.sheetWidthMm} × {plan.sheetHeightMm} mm • Non-overlapping automatic packing • Zero stretch
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {Array.from({ length: plan.sheetsRequired }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setActiveSheetPage(i)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      activeSheetPage === i
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    Sheet {i + 1}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive SVG-Proportion Printable Sheet Canvas */}
            <div className="flex justify-center rounded-xl bg-muted/30 p-4 overflow-x-auto">
              <div
                className="relative bg-white border-2 border-slate-300 shadow-lg shrink-0"
                style={{
                  width: `${Math.min(520, Math.round(plan.sheetWidthMm * 2.1))}px`,
                  height: `${Math.round(
                    Math.min(520, Math.round(plan.sheetWidthMm * 2.1)) *
                      (plan.sheetHeightMm / plan.sheetWidthMm),
                  )}px`,
                }}
              >
                {pageSlots.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-xs">
                    Add customer passport orders on the left to pack them onto this {sheetOptions.paperSize} sheet
                  </div>
                )}

                {pageSlots.map((slot) => {
                  const leftPct = (slot.xMm / plan.sheetWidthMm) * 100;
                  const topPct = (slot.yMm / plan.sheetHeightMm) * 100;
                  const widthPct = (slot.widthMm / plan.sheetWidthMm) * 100;
                  const heightPct = (slot.heightMm / plan.sheetHeightMm) * 100;
                  const thumb = thumbByJob.get(slot.printJobId);
                  return (
                    <div
                      key={slot.slotId}
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        width: `${widthPct}%`,
                        height: `${heightPct}%`,
                      }}
                      className={`absolute ${
                        sheetOptions.cutGuides ? 'border border-slate-400/70' : ''
                      }`}
                    >
                      {slot.isFirstInGroup && sheetOptions.showCustomerLabelOutsidePhoto && (
                        <div className="absolute -top-4 left-0 whitespace-nowrap text-[9px] font-bold text-slate-800 bg-white/90 px-1 rounded">
                          {slot.jobCode} • {slot.customerName.slice(0, 14)}
                        </div>
                      )}
                      {thumb ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={thumb}
                          alt={slot.customerName}
                          className="size-full object-cover"
                          style={{
                            transform: slot.rotateDeg ? `rotate(${slot.rotateDeg}deg)` : undefined,
                          }}
                        />
                      ) : (
                        <div className="size-full bg-slate-200 flex items-center justify-center text-[9px] text-slate-600">
                          {slot.jobCode}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-[11px] text-muted-foreground">
                Placing <strong>{plan.placed.length}</strong> photos from{' '}
                <strong>{selectedItems.length}</strong> customer orders across{' '}
                <strong>{plan.sheetsRequired}</strong> {sheetOptions.paperSize} sheet(s).
              </div>
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleGenerateBatch}
                  disabled={building || selectedItems.length === 0}
                  className="h-9 gap-1.5 text-xs bg-sky-600 hover:bg-sky-700 text-white"
                >
                  {building ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  Generate 300 DPI Batch PDF &amp; Save
                </Button>
              )}
            </div>
          </div>

          {/* Built Print-Ready Batch Preview & One-Click Admin Printer Dispatch */}
          {lastBuiltBatch && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="size-4" />
                    Batch Ready for Printing: {lastBuiltBatch.batch_code}
                  </h4>
                  <div className="text-[11px] text-muted-foreground">
                    Inspect server-rendered output below, choose target printer, confirm, and click Approve &amp; Print.
                  </div>
                </div>
                {lastBuiltBatch.final_signed_url && (
                  <a
                    href={lastBuiltBatch.final_signed_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-500/40 px-3 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10"
                  >
                    <Download className="size-3.5" /> Download Batch PDF
                  </a>
                )}
              </div>

              {Array.isArray(lastBuiltBatch.preview_signed_urls) &&
                lastBuiltBatch.preview_signed_urls.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {lastBuiltBatch.preview_signed_urls.map((url, idx) => (
                      <div key={url} className="rounded-lg border bg-white p-2 text-center">
                        <div className="text-[10px] font-bold text-slate-700 mb-1">
                          Print Sheet {idx + 1} (Final Server Output)
                        </div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={`Batch sheet ${idx + 1}`}
                          className="max-h-60 mx-auto object-contain"
                        />
                      </div>
                    ))}
                  </div>
                )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end pt-1">
                <div>
                  <Label className="text-[11px]">Target Shop Printer (Admin Only)</Label>
                  <Input
                    list="batch-printers-list"
                    value={selectedPrinter}
                    onChange={(e) => setSelectedPrinter(e.target.value)}
                    placeholder="Select Windows Printer Name"
                    className="mt-1 h-8 text-xs"
                  />
                  <datalist id="batch-printers-list">
                    {printerNames.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </div>

                <label className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-background/60 p-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmBatchPrint}
                    onChange={(e) => setConfirmBatchPrint(e.target.checked)}
                    className="size-4 accent-emerald-500"
                  />
                  <span>
                    <ShieldCheck className="size-3.5 inline mr-1 text-emerald-400" />
                    Verify sheet &amp; printer before dispatch
                  </span>
                </label>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={!confirmBatchPrint || !selectedPrinter.trim() || printingBatchId === lastBuiltBatch.id}
                  onClick={() => void handleApproveAndPrintBatch(lastBuiltBatch)}
                  className="h-9 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {printingBatchId === lastBuiltBatch.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Printer className="size-3.5" />
                  )}
                  Approve &amp; Print Batch Now
                </Button>
              </div>
            </div>
          )}

          {/* Previous Batches Audit Table */}
          {batches.length > 0 && (
            <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
              <h4 className="font-bold">Saved Batch Print Sheets</h4>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {batches.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-lg border border-border/70 p-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-bold mr-2">{b.batch_code}</span>
                      <Badge variant="outline">{b.paper_size}</Badge>
                      <Badge variant="outline" className="ml-1.5">
                        {b.sheets_required} sheet(s)
                      </Badge>
                      <Badge variant="outline" className="ml-1.5">
                        {b.status}
                      </Badge>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        Orders: {(b.items ?? []).map((it) => `${it.jobCode} (${it.copies}×)`).join(', ')}
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      {b.final_signed_url && (
                        <a
                          href={b.final_signed_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-input px-2 text-[11px] hover:bg-muted"
                        >
                          <Download className="size-3" /> PDF
                        </a>
                      )}
                      {b.status === 'draft' && canEdit && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setLastBuiltBatch(b);
                            setConfirmBatchPrint(false);
                          }}
                          className="h-7 text-[11px]"
                        >
                          Review &amp; Print
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
