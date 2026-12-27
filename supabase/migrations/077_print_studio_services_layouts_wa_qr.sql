-- ============================================================
-- Migration 077: WhatsApp Display Phone + Print Studio Services, Layouts & QR Settings
-- ============================================================

-- 1. Persist live / manual display_phone_number on whatsapp_config so WhatsApp QR works reliably
ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS display_phone_number text NOT NULL DEFAULT '';

-- Backfill existing connected WhatsApp Business row if empty
UPDATE public.whatsapp_config
SET display_phone_number = '+918145586606'
WHERE (display_phone_number IS NULL OR display_phone_number = '')
  AND phone_number_id = '1045620428629128';

-- 2. Extend print_portal_settings for full Pricing Service Catalog, Document Layouts, & Separate Payment QR controls
ALTER TABLE public.print_portal_settings
  ADD COLUMN IF NOT EXISTS payment_qr_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payment_instructions text NOT NULL DEFAULT 'Scan the Payment QR code above using any UPI app and enter your 12-digit UTR / Reference number. Printing starts after verification.',
  ADD COLUMN IF NOT EXISTS service_catalog jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS document_layout_presets jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 3. Extend print_jobs with selected service, layout preset, front+back requirement & frozen pricing snapshot
ALTER TABLE public.print_jobs
  ADD COLUMN IF NOT EXISTS service_id text,
  ADD COLUMN IF NOT EXISTS service_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS document_layout text NOT NULL DEFAULT 'single_page',
  ADD COLUMN IF NOT EXISTS front_back_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pricing_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 4. Track Front Side / Back Side / Combined Print-Ready files cleanly inside print_job_files
ALTER TABLE public.print_job_files
  ADD COLUMN IF NOT EXISTS side text NOT NULL DEFAULT 'single';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'print_job_files_side_check'
  ) THEN
    ALTER TABLE public.print_job_files
      ADD CONSTRAINT print_job_files_side_check
      CHECK (side IN ('single', 'front', 'back', 'combined'));
  END IF;
END
$$;
