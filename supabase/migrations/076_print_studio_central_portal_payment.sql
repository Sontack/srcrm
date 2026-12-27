-- ============================================================
-- Migration 076: Central Print AI Key Pool, Public Upload Portal QR & Payment Verification
-- ============================================================

-- 1. Dedicated Central AI API Key Pool for Print & Photo Studio
CREATE TABLE IF NOT EXISTS public.print_ai_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  label text NOT NULL,
  provider text NOT NULL DEFAULT 'openai',
  provider_name text NOT NULL DEFAULT 'OpenAI',
  model text NOT NULL DEFAULT 'gpt-4o-mini',
  base_url text,
  api_key_encrypted text NOT NULL,
  key_hint text NOT NULL DEFAULT '',
  is_primary boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  priority integer NOT NULL DEFAULT 10,
  daily_limit integer,
  requests_today integer NOT NULL DEFAULT 0,
  quota_reset_at timestamptz NOT NULL DEFAULT (now() + interval '1 day'),
  total_requests integer NOT NULL DEFAULT 0,
  successful_requests integer NOT NULL DEFAULT 0,
  failed_requests integer NOT NULL DEFAULT 0,
  rate_limit_errors integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'backup', 'rate_limited', 'exhausted', 'invalid', 'disabled')),
  rate_limited_until timestamptz,
  last_used_at timestamptz,
  last_tested_at timestamptz,
  last_error text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_ai_keys_account
  ON public.print_ai_keys (account_id, is_active, is_primary DESC, priority ASC);

ALTER TABLE public.print_ai_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_ai_keys_select" ON public.print_ai_keys;
CREATE POLICY "print_ai_keys_select" ON public.print_ai_keys
  FOR SELECT USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS "print_ai_keys_manage" ON public.print_ai_keys;
CREATE POLICY "print_ai_keys_manage" ON public.print_ai_keys
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 2. Migrate any existing keys saved in print_agent_configs into central print_ai_keys safely
INSERT INTO public.print_ai_keys (
  account_id,
  label,
  provider,
  provider_name,
  model,
  base_url,
  api_key_encrypted,
  key_hint,
  is_primary,
  is_active,
  priority,
  status,
  last_tested_at,
  last_error
)
SELECT DISTINCT ON (account_id, key_hint)
  account_id,
  initcap(replace(agent_role, '_', ' ')) || ' Migrated Key',
  provider,
  initcap(provider),
  model,
  base_url,
  api_key_encrypted,
  COALESCE(key_hint, ''),
  true,
  is_enabled,
  1,
  CASE WHEN last_test_status = 'error' THEN 'invalid' ELSE 'active' END,
  last_tested_at,
  last_error
FROM public.print_agent_configs
WHERE api_key_encrypted IS NOT NULL
  AND api_key_encrypted <> ''
ON CONFLICT DO NOTHING;

-- 3. Customer Portal QR & Payment Configuration per Account
CREATE TABLE IF NOT EXISTS public.print_portal_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL UNIQUE REFERENCES public.accounts(id) ON DELETE CASCADE,
  portal_slug text NOT NULL UNIQUE,
  portal_enabled boolean NOT NULL DEFAULT true,
  portal_title text NOT NULL DEFAULT 'Sandhya Enterprise Print & Photo Studio',
  portal_welcome_text text NOT NULL DEFAULT 'Upload PDFs, documents, or photos directly for quick shop printing.',
  max_file_size_mb integer NOT NULL DEFAULT 20 CHECK (max_file_size_mb >= 1 AND max_file_size_mb <= 50),
  allowed_formats jsonb NOT NULL DEFAULT '["application/pdf","image/jpeg","image/png","image/webp"]'::jsonb,
  online_payment_enabled boolean NOT NULL DEFAULT true,
  cash_payment_enabled boolean NOT NULL DEFAULT true,
  payment_qr_storage_path text,
  payment_qr_mime_type text,
  upi_id text NOT NULL DEFAULT '',
  upi_payee_name text NOT NULL DEFAULT '',
  payment_gateway_provider text NOT NULL DEFAULT 'static_qr'
    CHECK (payment_gateway_provider IN ('none', 'static_qr', 'razorpay')),
  payment_gateway_key_id text NOT NULL DEFAULT '',
  payment_gateway_secret_encrypted text,
  payment_webhook_secret_encrypted text,
  auto_print_verified_paid boolean NOT NULL DEFAULT false,
  pricing_rules jsonb NOT NULL DEFAULT '{"bwPerPageInr":2,"colorPerPageInr":10,"passportSheetInr":50,"photoPrint4x6Inr":20,"photoPrintA4Inr":40}'::jsonb,
  notify_customer_whatsapp boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.print_portal_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_portal_settings_select" ON public.print_portal_settings;
CREATE POLICY "print_portal_settings_select" ON public.print_portal_settings
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_portal_settings_manage" ON public.print_portal_settings;
CREATE POLICY "print_portal_settings_manage" ON public.print_portal_settings
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 4. Extend print_jobs for Portal Intake, Workflow Stage, Price & Verified Payment Status
ALTER TABLE public.print_jobs
  ADD COLUMN IF NOT EXISTS order_source text NOT NULL DEFAULT 'whatsapp'
    CHECK (order_source IN ('whatsapp', 'portal', 'manual')),
  ADD COLUMN IF NOT EXISTS workflow_stage text NOT NULL DEFAULT 'uploaded'
    CHECK (workflow_stage IN (
      'uploaded',
      'processing',
      'preview_ready',
      'payment_pending',
      'approval_pending',
      'approved',
      'print_queue',
      'printing',
      'completed',
      'failed',
      'rejected',
      'cancelled'
    )),
  ADD COLUMN IF NOT EXISTS payment_mode text NOT NULL DEFAULT 'none'
    CHECK (payment_mode IN ('none', 'online', 'cash')),
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'verification_pending', 'paid', 'cash_pending', 'failed', 'refunded')),
  ADD COLUMN IF NOT EXISTS estimated_amount_inr numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paid_amount_inr numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_status_token text UNIQUE,
  ADD COLUMN IF NOT EXISTS print_options jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_print_jobs_workflow_stage
  ON public.print_jobs (account_id, workflow_stage, payment_status, created_at DESC);

-- 5. Verified Payment Audit Events
CREATE TABLE IF NOT EXISTS public.print_payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  print_job_id uuid NOT NULL REFERENCES public.print_jobs(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payment_mode text NOT NULL DEFAULT 'online',
  provider text NOT NULL DEFAULT 'static_qr',
  amount_inr numeric(10,2) NOT NULL DEFAULT 0,
  provider_payment_id text,
  provider_order_id text,
  signature_verified boolean NOT NULL DEFAULT false,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  raw_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_payment_events_job
  ON public.print_payment_events (print_job_id, created_at DESC);

ALTER TABLE public.print_payment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "print_payment_events_select" ON public.print_payment_events;
CREATE POLICY "print_payment_events_select" ON public.print_payment_events
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "print_payment_events_manage" ON public.print_payment_events;
CREATE POLICY "print_payment_events_manage" ON public.print_payment_events
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 6. Keep redeem_invitation(TEXT) aware of every account-scoped table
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
    UNION ALL SELECT 1 FROM print_ai_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_portal_settings WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM print_payment_events WHERE account_id = v_old_account_id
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
