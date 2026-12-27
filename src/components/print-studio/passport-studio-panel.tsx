'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Camera,
  Download,
  Loader2,
  Printer,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  PrintJobFileRecord,
  PrintJobRecord,
  PrintPassportPreset,
  PrintSettingsRecord,
} from '@/types';
import {
  calculatePhotoSheetLayout,
  DEFAULT_PASSPORT_PRESETS,
  unitToMm,
} from '@/lib/print-studio/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';

interface PassportStudioPanelProps {
  job: PrintJobRecord | null;
  defaultSettings: PrintSettingsRecord;
  onRefreshJob: (jobId: string) => Promise<void>;
  onOpenPrintDialog: (job: PrintJobRecord) => void;
}

export function PassportStudioPanel({
  job,
  defaultSettings,
  onRefreshJob,
  onOpenPrintDialog,
}: PassportStudioPanelProps) {
  const presets: PrintPassportPreset[] = useMemo(
    () =>
      defaultSettings.passport_presets?.length
        ? defaultSettings.passport_presets
        : DEFAULT_PASSPORT_PRESETS,
    [defaultSettings.passport_presets],
  );

  const [selectedPresetId, setSelectedPresetId] = useState<string>(presets[0]?.id ?? 'indian_passport_35x45');
  const [customW, setCustomW] = useState(35);
  const [customH, setCustomH] = useState(45);
  const [customUnit, setCustomUnit] = useState<'mm' | 'cm' | 'in'>('mm');

  // Identity-preserving crop & color adjustments
  const [cropLeft, setCropLeft] = useState(12);
  const [cropTop, setCropTop] = useState(8);
  const [cropWidth, setCropWidth] = useState(76);
  const [cropHeight, setCropHeight] = useState(84);
  const [rotate, setRotate] = useState(0);
  const [brightness, setBrightness] = useState(1);
  const [contrast, setContrast] = useState(1);
  const [saturation, setSaturation] = useState(1);
  const [warmth, setWarmth] = useState(0);
  const [sharpness, setSharpness] = useState(0.5);
  const [bgColor, setBgColor] = useState('#ffffff');
  const [bgTolerance, setBgTolerance] = useState(32);

  // Sheet Layout
  const [paperSize, setPaperSize] = useState<'A4' | '4x6' | '5x7' | 'custom'>('4x6');
  const [sheetCustomW, setSheetCustomW] = useState(101.6);
  const [sheetCustomH, setSheetCustomH] = useState(152.4);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [copies, setCopies] = useState(8);
  const [rowsOverride, setRowsOverride] = useState<string>('');
  const [colsOverride, setColsOverride] = useState<string>('');
  const [spacingMm, setSpacingMm] = useState(2.5);
  const [marginMm, setMarginMm] = useState(4);
  const [cutGuides, setCutGuides] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [singlePreviewUrl, setSinglePreviewUrl] = useState<string | null>(null);
  const [sheetJpgUrl, setSheetJpgUrl] = useState<string | null>(null);
  const [sheetPdfUrl, setSheetPdfUrl] = useState<string | null>(null);
  const [origFile, setOrigFile] = useState<PrintJobFileRecord | null>(null);

  useEffect(() => {
    if (!job) return;
    setSinglePreviewUrl(null);
    setSheetJpgUrl(null);
    setSheetPdfUrl(null);
    const load = async () => {
      const res = await fetch(`/api/print-studio/jobs/${job.id}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        const files = (data.files ?? []) as PrintJobFileRecord[];
        setOrigFile(files.find((f) => f.file_role === 'original') ?? files[0] ?? null);
        const ready = files.find((f) => f.file_role === 'final_print_ready');
        if (ready?.signed_url) setSheetPdfUrl(ready.signed_url);
      }
    };
    void load();
  }, [job]);

  const activePreset = useMemo(() => {
    if (selectedPresetId === 'custom') {
      return {
        id: 'custom',
        name: `Custom (${customW}×${customH} ${customUnit})`,
        width_mm: unitToMm(customW, customUnit),
        height_mm: unitToMm(customH, customUnit),
        unit: customUnit,
      };
    }
    return presets.find((p) => p.id === selectedPresetId) ?? presets[0];
  }, [selectedPresetId, customW, customH, customUnit, presets]);

  const sheetCalc = useMemo(
    () =>
      calculatePhotoSheetLayout(activePreset, {
        paperSize,
        customWidthMm: sheetCustomW,
        customHeightMm: sheetCustomH,
        orientation,
        copies,
        rows: rowsOverride ? Number(rowsOverride) : null,
        cols: colsOverride ? Number(colsOverride) : null,
        spacingMm,
        marginMm,
        cutGuides,
      }),
    [
      activePreset,
      paperSize,
      sheetCustomW,
      sheetCustomH,
      orientation,
      copies,
      rowsOverride,
      colsOverride,
      spacingMm,
      marginMm,
      cutGuides,
    ],
  );

  if (!job) {
    return (
      <div className="rounded-xl border border-dashed border-border p-12 text-center text-xs text-muted-foreground">
        Select a customer photo from Incoming Print Requests or upload a portrait on the Dashboard to open Passport Photo AI Studio.
      </div>
    );
  }

  const handleGenerateSheet = async () => {
    setGenerating(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${job.id}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'passport_edit',
          passportOps: {
            crop: {
              leftPct: cropLeft,
              topPct: cropTop,
              widthPct: cropWidth,
              heightPct: cropHeight,
            },
            rotate,
            brightness,
            contrast,
            saturation,
            warmth,
            sharpness,
            backgroundColor: bgColor,
            backgroundTolerance: bgTolerance,
            preset: activePreset,
          },
          sheetOps: {
            paperSize,
            customWidthMm: sheetCustomW,
            customHeightMm: sheetCustomH,
            orientation,
            copies,
            rows: rowsOverride ? Number(rowsOverride) : null,
            cols: colsOverride ? Number(colsOverride) : null,
            spacingMm,
            marginMm,
            cutGuides,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to render passport photo sheet');
        return;
      }
      setSinglePreviewUrl(data.singlePhotoUrl ?? null);
      setSheetJpgUrl(data.sheetJpgUrl ?? null);
      setSheetPdfUrl(data.signedUrl ?? null);
      toast.success(
        `Rendered ${data.layout?.placedCount ?? copies} passport photos (${data.layout?.cols}×${data.layout?.rows}) without distortion`,
      );
      await onRefreshJob(job.id);
    } catch {
      toast.error('Network error rendering passport sheet');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compliance & Identity Protection Banner */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-emerald-500 shrink-0" />
          <span>
            <strong>Strict Facial Identity Preservation:</strong> Never alters facial features or generates artificial faces. Always verify applicant photo size against current country/portal specs.
          </span>
        </div>
        <div className="flex gap-1.5">
          <Button
            type="button"
            size="sm"
            onClick={handleGenerateSheet}
            disabled={generating}
            className="h-7 gap-1 text-xs"
          >
            {generating ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
            Generate Print Sheet (PDF + JPG)
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => onOpenPrintDialog(job)}
            className="h-7 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Printer className="size-3" /> Print Settings
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.2fr_1fr]">
        {/* Left: Live Portrait Crop & Sheet Preview */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {/* Original Portrait */}
            <div className="rounded-xl border border-border bg-card p-3 space-y-2">
              <div className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
                <span>ORIGINAL CUSTOMER PHOTO</span>
                {origFile?.image_width && (
                  <span>
                    {origFile.image_width}×{origFile.image_height}px
                  </span>
                )}
              </div>
              <div className="relative h-72 rounded bg-muted/30 flex items-center justify-center overflow-hidden">
                {origFile?.signed_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={origFile.signed_url}
                    alt="Original Portrait"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">No photo preview</span>
                )}
              </div>
            </div>

            {/* Processed Single Passport Preview */}
            <div className="rounded-xl border border-primary/40 bg-card p-3 space-y-2">
              <div className="text-xs font-semibold text-primary flex items-center justify-between">
                <span>SINGLE PASSPORT PHOTO ({activePreset.width_mm}×{activePreset.height_mm} mm)</span>
              </div>
              <div className="h-72 rounded bg-muted/30 flex items-center justify-center overflow-hidden p-3">
                {singlePreviewUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={singlePreviewUrl}
                    alt="Processed Passport Photo"
                    className="max-h-full max-w-full object-contain shadow-md border border-border"
                  />
                ) : origFile?.signed_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={origFile.signed_url}
                    alt="Crop Preview"
                    className="max-h-56 object-contain shadow"
                    style={{
                      transform: `rotate(${rotate}deg)`,
                      filter: `brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`,
                      backgroundColor: bgColor !== 'original' ? bgColor : undefined,
                    }}
                  />
                ) : null}
              </div>
            </div>
          </div>

          {/* Print Sheet Live Grid & Generated Export */}
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <h4 className="font-bold flex items-center gap-1.5">
                  <Camera className="size-3.5 text-primary" />
                  Print Sheet Preview ({paperSize} • {sheetCalc.cols} cols × {sheetCalc.rows} rows = {sheetCalc.placedCount} photos)
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  Sheet: {sheetCalc.sheetWidthMm}×{sheetCalc.sheetHeightMm} mm • Photo: {sheetCalc.photoWidthMm}×{sheetCalc.photoHeightMm} mm • Zero stretching/distortion
                  {sheetCalc.overflowCount > 0 && ` • (${sheetCalc.overflowCount} exceeded sheet capacity)`}
                </p>
              </div>
              <div className="flex gap-1.5">
                {sheetPdfUrl && (
                  <a
                    href={sheetPdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-input px-2.5 text-xs hover:bg-muted"
                  >
                    <Download className="size-3" /> PDF
                  </a>
                )}
                {sheetJpgUrl && (
                  <a
                    href={sheetJpgUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-input px-2.5 text-xs hover:bg-muted"
                  >
                    <Download className="size-3" /> JPG (300 DPI)
                  </a>
                )}
              </div>
            </div>

            {sheetJpgUrl ? (
              <div className="rounded-lg bg-muted/30 p-3 flex justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={sheetJpgUrl}
                  alt="Generated Passport Print Sheet"
                  className="max-h-80 object-contain border border-border shadow-sm bg-white"
                />
              </div>
            ) : (
              <div className="rounded-lg bg-white p-4 border border-border overflow-auto">
                <div
                  className="mx-auto grid bg-slate-50 border border-dashed border-slate-300 p-2"
                  style={{
                    gridTemplateColumns: `repeat(${sheetCalc.cols}, minmax(0, 1fr))`,
                    gap: `${Math.max(2, sheetCalc.spacingMm * 2)}px`,
                    maxWidth: orientation === 'landscape' ? '420px' : '280px',
                  }}
                >
                  {Array.from({ length: sheetCalc.placedCount }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`aspect-[${Math.round(activePreset.width_mm)}/${Math.round(activePreset.height_mm)}] flex items-center justify-center text-[9px] text-slate-500 ${
                        cutGuides ? 'border border-slate-400' : ''
                      }`}
                      style={{
                        backgroundColor: bgColor !== 'original' ? bgColor : '#e2e8f0',
                        minHeight: '52px',
                      }}
                    >
                      {origFile?.signed_url ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={origFile.signed_url}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        idx + 1
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Passport Presets, Crop, Lighting, Backdrop & Sheet Controls */}
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
            <h4 className="font-bold text-sm">1. Photo Size Preset</h4>
            <select
              value={selectedPresetId}
              onChange={(e) => setSelectedPresetId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.width_mm}×{p.height_mm} mm)
                </option>
              ))}
              <option value="custom">Custom Dimensions (mm / cm / inches)</option>
            </select>

            {selectedPresetId === 'custom' && (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-[11px]">Width</Label>
                  <Input
                    type="number"
                    step={0.5}
                    value={customW}
                    onChange={(e) => setCustomW(Number(e.target.value))}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Height</Label>
                  <Input
                    type="number"
                    step={0.5}
                    value={customH}
                    onChange={(e) => setCustomH(Number(e.target.value))}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Unit</Label>
                  <select
                    value={customUnit}
                    onChange={(e) => setCustomUnit(e.target.value as 'mm' | 'cm' | 'in')}
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="mm">mm</option>
                    <option value="cm">cm</option>
                    <option value="in">inches</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
            <h4 className="font-bold text-sm">2. Manual Crop, Lighting &amp; Background</h4>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label className="text-[11px]">Crop Left ({cropLeft}%)</Label>
                <Input type="range" min={0} max={50} value={cropLeft} onChange={(e) => setCropLeft(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Crop Top ({cropTop}%)</Label>
                <Input type="range" min={0} max={50} value={cropTop} onChange={(e) => setCropTop(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Crop Width ({cropWidth}%)</Label>
                <Input type="range" min={25} max={100} value={cropWidth} onChange={(e) => setCropWidth(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Crop Height ({cropHeight}%)</Label>
                <Input type="range" min={25} max={100} value={cropHeight} onChange={(e) => setCropHeight(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Brightness ({brightness})</Label>
                <Input type="range" min={0.6} max={1.6} step={0.05} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Contrast ({contrast})</Label>
                <Input type="range" min={0.6} max={1.6} step={0.05} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Saturation ({saturation})</Label>
                <Input type="range" min={0.6} max={1.4} step={0.05} value={saturation} onChange={(e) => setSaturation(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">White Balance ({warmth})</Label>
                <Input type="range" min={-20} max={20} value={warmth} onChange={(e) => setWarmth(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Rotate ({rotate}°)</Label>
                <Input type="range" min={-180} max={180} step={1} value={rotate} onChange={(e) => setRotate(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Sharpness ({sharpness})</Label>
                <Input type="range" min={0} max={2.5} step={0.25} value={sharpness} onChange={(e) => setSharpness(Number(e.target.value))} />
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <Label className="text-[11px]">Background Colour (Preserves inner face untouched)</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: 'Original', val: 'original' },
                  { label: 'White', val: '#ffffff' },
                  { label: 'Light Blue', val: '#d8ecff' },
                  { label: 'Blue', val: '#1e66c8' },
                ].map((c) => (
                  <button
                    key={c.val}
                    type="button"
                    onClick={() => setBgColor(c.val)}
                    className={`rounded border px-2 py-1 text-[11px] flex items-center gap-1 ${
                      bgColor === c.val ? 'border-primary bg-primary/15 font-semibold' : 'border-border'
                    }`}
                  >
                    {c.val !== 'original' && (
                      <span
                        className="size-3 rounded-full border border-slate-300 inline-block"
                        style={{ backgroundColor: c.val }}
                      />
                    )}
                    {c.label}
                  </button>
                ))}
                <Input
                  type="color"
                  value={bgColor === 'original' ? '#ffffff' : bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="h-7 w-10 p-0.5 cursor-pointer"
                  title="Custom background colour"
                />
              </div>
              {bgColor !== 'original' && (
                <div>
                  <Label className="text-[10px] text-muted-foreground">
                    Backdrop Edge Sensitivity ({bgTolerance})
                  </Label>
                  <Input
                    type="range"
                    min={12}
                    max={65}
                    value={bgTolerance}
                    onChange={(e) => setBgTolerance(Number(e.target.value))}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
            <h4 className="font-bold text-sm">3. Passport Print Sheet Builder</h4>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label className="text-[11px]">Sheet Paper</Label>
                <select
                  value={paperSize}
                  onChange={(e) =>
                    setPaperSize(e.target.value as 'A4' | '4x6' | '5x7' | 'custom')
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="4x6">4×6 inch (10×15 cm)</option>
                  <option value="5x7">5×7 inch</option>
                  <option value="A4">A4 Sheet</option>
                  <option value="custom">Custom Size (mm)</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Orientation</Label>
                <select
                  value={orientation}
                  onChange={(e) =>
                    setOrientation(e.target.value as 'portrait' | 'landscape')
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="landscape">Landscape</option>
                  <option value="portrait">Portrait</option>
                </select>
              </div>
              {paperSize === 'custom' && (
                <>
                  <div>
                    <Label className="text-[11px]">Sheet Width (mm)</Label>
                    <Input type="number" value={sheetCustomW} onChange={(e) => setSheetCustomW(Number(e.target.value))} className="mt-1 h-8 text-xs" />
                  </div>
                  <div>
                    <Label className="text-[11px]">Sheet Height (mm)</Label>
                    <Input type="number" value={sheetCustomH} onChange={(e) => setSheetCustomH(Number(e.target.value))} className="mt-1 h-8 text-xs" />
                  </div>
                </>
              )}
              <div>
                <Label className="text-[11px]">Copies (Max {sheetCalc.maxCapacity} fit)</Label>
                <Input
                  type="number"
                  min={1}
                  max={60}
                  value={copies}
                  onChange={(e) => setCopies(Number(e.target.value))}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <Label className="text-[11px]">Cols</Label>
                  <Input
                    type="number"
                    placeholder={String(sheetCalc.cols)}
                    value={colsOverride}
                    onChange={(e) => setColsOverride(e.target.value)}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Rows</Label>
                  <Input
                    type="number"
                    placeholder={String(sheetCalc.rows)}
                    value={rowsOverride}
                    onChange={(e) => setRowsOverride(e.target.value)}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>
              <div>
                <Label className="text-[11px]">Spacing (mm)</Label>
                <Input
                  type="number"
                  step={0.5}
                  value={spacingMm}
                  onChange={(e) => setSpacingMm(Number(e.target.value))}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Margins (mm)</Label>
                <Input
                  type="number"
                  step={0.5}
                  value={marginMm}
                  onChange={(e) => setMarginMm(Number(e.target.value))}
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-medium">Print Cutting Guides &amp; Borders</span>
              <Switch checked={cutGuides} onCheckedChange={setCutGuides} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
