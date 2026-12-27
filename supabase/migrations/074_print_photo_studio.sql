-- ============================================================
-- Migration 074: AI Print & Photo Studio + Local Print Agent + Privacy Retention
-- ============================================================

-- 1. Private storage bucket for customer print files (never public)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'print-studio-files',
  'print-studio-files',
  FALSE,
  26214400, -- 25 MB
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/tiff'
  ]
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Print studio members read own files" ON storage.objects;
CREATE POLICY "Print studio members read own files"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'print-studio-files'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Print studio members upload own files" ON storage.objects;
CREATE POLICY "Print studio members upload own files"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'print-studio-files'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Print studio members update own files" ON storage.objects;
CREATE POLICY "Print studio members update own files"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'print-studio-files'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Print studio members delete own files" ON storage.objects;
CREATE POLICY "Print studio members delete own files"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'print-studio-files'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

-- 2. Local Windows Print Devices & Agent Registration
CREATE TABLE IF NOT EXISTS public.print_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  device_name text NOT NULL,
  hostname text NOT NULL DEFAULT '',
  os_platform text NOT NULL DEFAULT 'windows',
  agent_version text NOT NULL DEFAULT '1.0.0',
  device_token_hash text NOT NULL UNIQUE,
  device_token_hint text NOT NULL DEFAULT '',
  printers jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_printer_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline', 'error')),
  last_heartbeat_at timestamptz,
  last_error text,
  is_enabled boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_devices_account
  ON public.print_devices (account_id, status, updated_at DESC);

ALTER TABLE public.print_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_devices_select" ON public.print_devices;
CREATE POLICY "print_devices_select" ON public.print_devices
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_devices_manage" ON public.print_devices;
CREATE POLICY "print_devices_manage" ON public.print_devices
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 3. Print Jobs (WhatsApp intake or manual studio upload)
CREATE TABLE IF NOT EXISTS public.print_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  job_code text NOT NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  inbound_message_id text,
  customer_name text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  original_message_text text NOT NULL DEFAULT '',
  job_type text NOT NULL DEFAULT 'document'
    CHECK (job_type IN ('document', 'passport_photo', 'photo', 'unsupported')),
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN (
      'received',
      'waiting_customer_confirmation',
      'confirmed',
      'downloading',
      'processing',
      'needs_manual_review',
      'ready_to_print',
      'waiting_admin_approval',
      'printing',
      'printed',
      'failed',
      'cancelled'
    )),
  customer_confirmed_at timestamptz,
  confirmation_prompt_sent_at timestamptz,
  admin_approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_approved_at timestamptz,
  selected_device_id uuid REFERENCES public.print_devices(id) ON DELETE SET NULL,
  selected_printer_name text NOT NULL DEFAULT '',
  copies integer NOT NULL DEFAULT 1 CHECK (copies >= 1 AND copies <= 500),
  quality_status text NOT NULL DEFAULT 'pending'
    CHECK (quality_status IN ('pending', 'good', 'needs_review', 'poor_rejected')),
  quality_issues jsonb NOT NULL DEFAULT '[]'::jsonb,
  failure_reason text,
  idempotency_key text UNIQUE,
  retention_expires_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_jobs_account_status
  ON public.print_jobs (account_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_print_jobs_conversation
  ON public.print_jobs (account_id, conversation_id, created_at DESC);

ALTER TABLE public.print_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_jobs_select" ON public.print_jobs;
CREATE POLICY "print_jobs_select" ON public.print_jobs
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_jobs_manage" ON public.print_jobs;
CREATE POLICY "print_jobs_manage" ON public.print_jobs
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 4. Print Job Files (strict separation of original, working, and print-ready files)
CREATE TABLE IF NOT EXISTS public.print_job_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid NOT NULL REFERENCES public.print_jobs(id) ON DELETE CASCADE,
  whatsapp_media_id text,
  file_role text NOT NULL DEFAULT 'original'
    CHECK (file_role IN ('original', 'working', 'final_print_ready')),
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL DEFAULT 0,
  storage_bucket text NOT NULL DEFAULT 'print-studio-files',
  storage_path text NOT NULL,
  sha256 text,
  page_count integer NOT NULL DEFAULT 1,
  image_width integer,
  image_height integer,
  detected_kind text NOT NULL DEFAULT 'document'
    CHECK (detected_kind IN ('document', 'photo', 'pdf', 'unsupported')),
  ocr_text text,
  ocr_confidence numeric(5,2),
  ocr_uncertain_areas jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_job_files_job
  ON public.print_job_files (print_job_id, file_role, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_print_job_files_media_idemp
  ON public.print_job_files (account_id, whatsapp_media_id, file_role)
  WHERE whatsapp_media_id IS NOT NULL;

ALTER TABLE public.print_job_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_job_files_select" ON public.print_job_files;
CREATE POLICY "print_job_files_select" ON public.print_job_files
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_job_files_manage" ON public.print_job_files;
CREATE POLICY "print_job_files_manage" ON public.print_job_files
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 5. Edit Version History (Undo/Redo, Reset to Original, Save as New Version)
CREATE TABLE IF NOT EXISTS public.print_job_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid NOT NULL REFERENCES public.print_jobs(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  version_label text NOT NULL DEFAULT 'Edited Version',
  storage_path text NOT NULL,
  mime_type text NOT NULL,
  page_count integer NOT NULL DEFAULT 1,
  operations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ocr_text text,
  ocr_confidence numeric(5,2),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_job_versions_job
  ON public.print_job_versions (print_job_id, version_number DESC);

ALTER TABLE public.print_job_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_job_versions_select" ON public.print_job_versions;
CREATE POLICY "print_job_versions_select" ON public.print_job_versions
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_job_versions_manage" ON public.print_job_versions;
CREATE POLICY "print_job_versions_manage" ON public.print_job_versions
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 6. Print Settings (Account defaults + per-job settings + configurable Photo Presets)
CREATE TABLE IF NOT EXISTS public.print_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid REFERENCES public.print_jobs(id) ON DELETE CASCADE,
  printer_device_id uuid REFERENCES public.print_devices(id) ON DELETE SET NULL,
  printer_name text NOT NULL DEFAULT '',
  paper_size text NOT NULL DEFAULT 'A4',
  custom_width_mm numeric(8,2),
  custom_height_mm numeric(8,2),
  paper_type text NOT NULL DEFAULT 'plain',
  orientation text NOT NULL DEFAULT 'portrait' CHECK (orientation IN ('portrait', 'landscape')),
  color_mode text NOT NULL DEFAULT 'color' CHECK (color_mode IN ('color', 'grayscale', 'bw')),
  copies integer NOT NULL DEFAULT 1 CHECK (copies >= 1 AND copies <= 500),
  page_range text NOT NULL DEFAULT 'all',
  duplex_mode text NOT NULL DEFAULT 'single' CHECK (duplex_mode IN ('single', 'long_edge', 'short_edge')),
  print_quality text NOT NULL DEFAULT 'high' CHECK (print_quality IN ('draft', 'normal', 'high', 'photo')),
  paper_tray text NOT NULL DEFAULT 'auto',
  scale_mode text NOT NULL DEFAULT 'fit' CHECK (scale_mode IN ('fit', 'actual', 'custom')),
  scale_percent integer NOT NULL DEFAULT 100 CHECK (scale_percent >= 10 AND scale_percent <= 400),
  margin_top_mm numeric(6,2) NOT NULL DEFAULT 5,
  margin_right_mm numeric(6,2) NOT NULL DEFAULT 5,
  margin_bottom_mm numeric(6,2) NOT NULL DEFAULT 5,
  margin_left_mm numeric(6,2) NOT NULL DEFAULT 5,
  collate_copies boolean NOT NULL DEFAULT true,
  retention_days integer NOT NULL DEFAULT 7 CHECK (retention_days >= 1 AND retention_days <= 365),
  passport_presets jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_print_settings_account_default
  ON public.print_settings (account_id)
  WHERE print_job_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_print_settings_per_job
  ON public.print_settings (print_job_id)
  WHERE print_job_id IS NOT NULL;

ALTER TABLE public.print_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_settings_select" ON public.print_settings;
CREATE POLICY "print_settings_select" ON public.print_settings
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_settings_manage" ON public.print_settings;
CREATE POLICY "print_settings_manage" ON public.print_settings
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 7. Print Queue (Dispatched to Local Windows Print Agent with idempotency)
CREATE TABLE IF NOT EXISTS public.print_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid NOT NULL REFERENCES public.print_jobs(id) ON DELETE CASCADE,
  print_device_id uuid REFERENCES public.print_devices(id) ON DELETE SET NULL,
  target_printer_name text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'paused', 'dispatched', 'spooling', 'printing', 'printed', 'failed', 'cancelled')),
  idempotency_key text NOT NULL UNIQUE,
  copies integer NOT NULL DEFAULT 1,
  settings_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  file_storage_path text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  last_error text,
  dispatched_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_queue_device_status
  ON public.print_queue (print_device_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_print_queue_account_status
  ON public.print_queue (account_id, status, created_at DESC);

ALTER TABLE public.print_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_queue_select" ON public.print_queue;
CREATE POLICY "print_queue_select" ON public.print_queue
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_queue_manage" ON public.print_queue;
CREATE POLICY "print_queue_manage" ON public.print_queue
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 8. Print History (Verified spooler completions & failures)
CREATE TABLE IF NOT EXISTS public.print_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid REFERENCES public.print_jobs(id) ON DELETE SET NULL,
  print_queue_id uuid REFERENCES public.print_queue(id) ON DELETE SET NULL,
  print_device_id uuid REFERENCES public.print_devices(id) ON DELETE SET NULL,
  printer_name text NOT NULL,
  customer_name text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  job_type text NOT NULL DEFAULT 'document',
  paper_size text NOT NULL DEFAULT 'A4',
  color_mode text NOT NULL DEFAULT 'color',
  copies integer NOT NULL DEFAULT 1,
  pages_printed integer NOT NULL DEFAULT 1,
  outcome text NOT NULL CHECK (outcome IN ('printed', 'failed', 'cancelled')),
  failure_reason text,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  printed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_history_account_created
  ON public.print_history (account_id, created_at DESC);

ALTER TABLE public.print_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_history_select" ON public.print_history;
CREATE POLICY "print_history_select" ON public.print_history
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_history_manage" ON public.print_history;
CREATE POLICY "print_history_manage" ON public.print_history
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 9. Dedicated AI Agents Configuration (Encrypted API Keys separated from Chat AI)
CREATE TABLE IF NOT EXISTS public.print_agent_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  agent_role text NOT NULL CHECK (
    agent_role IN (
      'document_processing',
      'ocr_recognition',
      'image_enhancement',
      'passport_photo',
      'quality_check'
    )
  ),
  provider text NOT NULL DEFAULT 'openai',
  model text NOT NULL DEFAULT 'gpt-4o-mini',
  base_url text,
  api_key_encrypted text,
  key_hint text,
  is_enabled boolean NOT NULL DEFAULT false,
  fallback_provider text,
  fallback_model text,
  fallback_base_url text,
  last_tested_at timestamptz,
  last_test_status text,
  last_error text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, agent_role)
);

ALTER TABLE public.print_agent_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_agent_configs_select" ON public.print_agent_configs;
CREATE POLICY "print_agent_configs_select" ON public.print_agent_configs
  FOR SELECT USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS "print_agent_configs_manage" ON public.print_agent_configs;
CREATE POLICY "print_agent_configs_manage" ON public.print_agent_configs
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 10. Dedicated AI Agent Usage & Cache Logs
CREATE TABLE IF NOT EXISTS public.print_agent_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid REFERENCES public.print_jobs(id) ON DELETE SET NULL,
  agent_role text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  file_sha256 text,
  estimated_tokens integer NOT NULL DEFAULT 0,
  actual_tokens integer NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  actual_cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  cache_hit boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'failed', 'cached')),
  result_summary jsonb,
  error_message text,
  latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_agent_usage_account
  ON public.print_agent_usage (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_print_agent_usage_cache
  ON public.print_agent_usage (account_id, agent_role, file_sha256)
  WHERE file_sha256 IS NOT NULL;

ALTER TABLE public.print_agent_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_agent_usage_select" ON public.print_agent_usage;
CREATE POLICY "print_agent_usage_select" ON public.print_agent_usage
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_agent_usage_manage" ON public.print_agent_usage;
CREATE POLICY "print_agent_usage_manage" ON public.print_agent_usage
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 11. Print Job Events (Audit Trail + Agent-to-Agent Handoffs)
CREATE TABLE IF NOT EXISTS public.print_job_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid NOT NULL REFERENCES public.print_jobs(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor_type text NOT NULL DEFAULT 'system'
    CHECK (actor_type IN ('customer', 'chat_agent', 'document_agent', 'photo_agent', 'ocr_agent', 'quality_agent', 'admin', 'print_agent', 'system')),
  actor_name text NOT NULL DEFAULT '',
  from_status text,
  to_status text,
  message text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_job_events_job
  ON public.print_job_events (print_job_id, created_at DESC);

ALTER TABLE public.print_job_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_job_events_select" ON public.print_job_events;
CREATE POLICY "print_job_events_select" ON public.print_job_events
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_job_events_manage" ON public.print_job_events;
CREATE POLICY "print_job_events_manage" ON public.print_job_events
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 12. Keep redeem_invitation(TEXT) aware of every account-scoped table
CREATE OR REPLACE FUNCTION public.redeem_invitation(p_token_hash TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_template_versions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_template_submissions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_service_catalog WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_reply_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_audit_history WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_devices WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_jobs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_job_files WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_job_versions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_settings WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_queue WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_history WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_agent_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_agent_usage WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_job_events WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;
