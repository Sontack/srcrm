-- ============================================================
-- Migration 078: Passport Packages, Service Printer Routing, Batch Photo Sheets & History Audit
-- ============================================================

-- 1. Extend print_portal_settings with Photo Packages, Per-Service Printer/Paper Routing, Batch Sheet Rules & Notification Settings
ALTER TABLE public.print_portal_settings
  ADD COLUMN IF NOT EXISTS passport_packages jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS default_passport_preset_id text NOT NULL DEFAULT 'indian_passport_35x45',
  ADD COLUMN IF NOT EXISTS service_printer_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS a4_sheet_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS sheet_4x6_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS batch_printing_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS approval_notification_settings jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. Create Batch Photo Sheets table for combining multiple customers' passport photos onto A4 or 4x6 sheets
CREATE TABLE IF NOT EXISTS public.print_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  batch_code text NOT NULL,
  paper_size text NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4', '4x6')),
  orientation text NOT NULL DEFAULT 'portrait' CHECK (orientation IN ('portrait', 'landscape')),
  sheets_required integer NOT NULL DEFAULT 1,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  sheet_options jsonb NOT NULL DEFAULT '{}'::jsonb,
  final_storage_path text,
  preview_storage_paths jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'queued', 'printing', 'printed', 'failed', 'cancelled')),
  target_device_id uuid REFERENCES public.print_devices(id) ON DELETE SET NULL,
  target_printer_name text NOT NULL DEFAULT '',
  print_queue_id uuid REFERENCES public.print_queue(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_batches_account_created
  ON public.print_batches (account_id, created_at DESC);

ALTER TABLE public.print_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_batches_select" ON public.print_batches;
CREATE POLICY "print_batches_select" ON public.print_batches
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_batches_manage" ON public.print_batches;
CREATE POLICY "print_batches_manage" ON public.print_batches
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 3. Track selected package, passport preset & batch reference on print_jobs
ALTER TABLE public.print_jobs
  ADD COLUMN IF NOT EXISTS package_id text,
  ADD COLUMN IF NOT EXISTS package_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS passport_preset_id text,
  ADD COLUMN IF NOT EXISTS batch_id uuid REFERENCES public.print_batches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_print_jobs_batch
  ON public.print_jobs (batch_id)
  WHERE batch_id IS NOT NULL;

-- 4. Track order code, ordered copies, paper type, and payment status inside print_history
ALTER TABLE public.print_history
  ADD COLUMN IF NOT EXISTS order_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS copies_ordered integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS paper_type text NOT NULL DEFAULT 'plain',
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
