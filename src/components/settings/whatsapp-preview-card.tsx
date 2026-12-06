'use client';

import {
  CheckCheck,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MapPin,
  Phone,
  Play,
  Reply,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { templateStatusConfig } from '@/lib/template-status';
import { extractTemplateVariables } from '@/lib/whatsapp/template-validators';
import type {
  MessageTemplate,
  MessageTemplateStatus,
  TemplateButton,
  TemplateHeaderLocation,
  TemplateSampleValues,
} from '@/types';

export interface WhatsAppPreviewProps {
  name?: string;
  category?: MessageTemplate['category'];
  language?: string;
  headerType?: MessageTemplate['header_type'] | 'none';
  headerContent?: string;
  headerMediaUrl?: string;
  headerLocation?: TemplateHeaderLocation | null;
  bodyText: string;
  footerText?: string;
  buttons?: TemplateButton[];
  sampleValues?: TemplateSampleValues;
  status?: MessageTemplateStatus;
  metaTemplateId?: string | null;
  isArchived?: boolean;
  version?: number;
}

function fillVariables(text: string, samples: string[] | undefined): string {
  const keys = extractTemplateVariables(text);
  return text.replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (match, key: string) => {
    const idx = keys.indexOf(key);
    const val = idx >= 0 ? samples?.[idx] : undefined;
    return val && val.trim() ? val : match;
  });
}

export function WhatsAppPreviewCard({
  name,
  category,
  language,
  headerType = 'none',
  headerContent,
  headerMediaUrl,
  headerLocation,
  bodyText,
  footerText,
  buttons = [],
  sampleValues,
  status = 'DRAFT',
  metaTemplateId,
  isArchived,
  version,
}: WhatsAppPreviewProps) {
  const statusDisplay = templateStatusConfig[status] ?? templateStatusConfig.DRAFT;
  const renderedHeader = headerContent
    ? fillVariables(headerContent, sampleValues?.header)
    : '';
  const renderedBody = fillVariables(
    bodyText || 'Start writing your WhatsApp message template body…',
    sampleValues?.body,
  );

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden shadow-sm">
      {/* Preview Chrome Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/60 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-foreground truncate">
              {name || 'untitled_template'}
            </span>
            {typeof version === 'number' && (
              <span className="text-[10px] rounded bg-background/80 px-1.5 py-0.5 text-muted-foreground border border-border">
                v{version}
              </span>
            )}
            {isArchived && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                Archived
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {category || 'Utility'} · {language || 'en_US'}
            {metaTemplateId ? ` · Meta #${metaTemplateId}` : ''}
          </p>
        </div>
        <Badge className={`text-[10px] border shrink-0 ${statusDisplay.classes}`}>
          {statusDisplay.label}
        </Badge>
      </div>

      {/* WhatsApp Chat Wallpaper Area */}
      <div className="bg-[#0b141a] p-4 space-y-2">
        <div className="mx-auto max-w-sm">
          {/* Bubble */}
          <div className="rounded-xl rounded-tl-sm bg-[#1f2c34] text-[#e9edef] shadow-md overflow-hidden border border-white/5">
            {/* Header Media / Location / Text */}
            {headerType === 'image' && (
              <div className="bg-black/30 aspect-video flex items-center justify-center overflow-hidden border-b border-white/5">
                {headerMediaUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={headerMediaUrl}
                    alt="Template header"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1 text-slate-400">
                    <ImageIcon className="size-7" />
                    <span className="text-[11px]">Image Header</span>
                  </div>
                )}
              </div>
            )}

            {headerType === 'video' && (
              <div className="bg-black/40 aspect-video flex items-center justify-center relative border-b border-white/5">
                <div className="flex flex-col items-center gap-1.5 text-slate-200">
                  <div className="size-10 rounded-full bg-white/15 flex items-center justify-center">
                    <Play className="size-5 fill-current ml-0.5" />
                  </div>
                  <span className="text-[11px] text-slate-300">
                    {headerMediaUrl ? 'Video Header Ready' : 'Video Header (MP4/3GPP)'}
                  </span>
                </div>
              </div>
            )}

            {headerType === 'document' && (
              <div className="bg-black/25 px-3 py-2.5 flex items-center gap-2.5 border-b border-white/5">
                <div className="size-9 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                  <FileText className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-100 truncate">
                    {headerMediaUrl ? headerMediaUrl.split('/').pop() || 'Document.pdf' : 'Document / PDF Attachment'}
                  </p>
                  <p className="text-[10px] text-slate-400">PDF / Office Header</p>
                </div>
              </div>
            )}

            {headerType === 'location' && (
              <div className="bg-gradient-to-br from-emerald-950/80 to-slate-900 px-3 py-3 border-b border-white/5 flex items-start gap-2.5">
                <div className="size-9 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <MapPin className="size-4" />
                </div>
                <div className="min-w-0 text-xs">
                  <p className="font-semibold text-slate-100 truncate">
                    {headerLocation?.name || 'Location Pin'}
                  </p>
                  <p className="text-[11px] text-slate-300 line-clamp-2">
                    {headerLocation?.address || 'Latitude / Longitude shared at send time'}
                  </p>
                  {typeof headerLocation?.latitude === 'number' &&
                    typeof headerLocation?.longitude === 'number' && (
                      <p className="text-[10px] text-emerald-300/80 mt-0.5">
                        {headerLocation.latitude.toFixed(4)}, {headerLocation.longitude.toFixed(4)}
                      </p>
                    )}
                </div>
              </div>
            )}

            <div className="px-3.5 py-2.5 space-y-1.5">
              {headerType === 'text' && renderedHeader && (
                <p className="text-[13px] font-semibold text-white leading-snug">
                  {renderedHeader}
                </p>
              )}

              <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words text-[#e9edef]">
                {renderedBody}
              </p>

              <div className="flex items-end justify-between gap-2 pt-0.5">
                <p className="text-[11px] text-[#8696a0] leading-tight">
                  {footerText || ''}
                </p>
                <span className="inline-flex items-center gap-1 text-[10px] text-[#8696a0] shrink-0">
                  10:42 AM
                  <CheckCheck className="size-3 text-[#53bdeb]" />
                </span>
              </div>
            </div>

            {/* Interactive Buttons attached inside WhatsApp Bubble */}
            {buttons.length > 0 && (
              <div className="border-t border-white/10 divide-y divide-white/10">
                {buttons.map((btn, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#53bdeb] bg-[#1b272f]"
                  >
                    {btn.type === 'URL' && <ExternalLink className="size-3.5" />}
                    {btn.type === 'PHONE_NUMBER' && <Phone className="size-3.5" />}
                    {btn.type === 'COPY_CODE' && <Copy className="size-3.5" />}
                    {btn.type === 'QUICK_REPLY' && <Reply className="size-3.5" />}
                    <span className="truncate">{btn.text || `Button ${idx + 1}`}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
