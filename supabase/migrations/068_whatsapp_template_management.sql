-- ============================================================
-- Migration 068: Complete WhatsApp Template Management,
-- Versioning, Submission History, Archiving & Location Header
-- ============================================================

-- 1. Extend message_templates safely without breaking existing rows/constraints
DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  WHERE c.conrelid = 'public.message_templates'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%header_type%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.message_templates DROP CONSTRAINT %I', v_conname);
  END IF;
END
$$;

ALTER TABLE public.message_templates
  ADD CONSTRAINT message_templates_header_type_check
  CHECK (header_type IS NULL OR header_type IN ('text', 'image', 'video', 'document', 'location'));

ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS template_kind text NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS header_location jsonb,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS parent_template_id uuid REFERENCES public.message_templates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS components_json jsonb,
  ADD COLUMN IF NOT EXISTS variables_meta jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_message_templates_account_status_archived
  ON public.message_templates (account_id, status, is_archived);

-- 2. Immutable / queryable version snapshots per template
CREATE TABLE IF NOT EXISTS public.whatsapp_template_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.message_templates(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version_number integer NOT NULL,
  status text NOT NULL,
  meta_template_id text,
  snapshot jsonb NOT NULL,
  change_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_template_versions_template_ver_key UNIQUE (template_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_template_versions_template
  ON public.whatsapp_template_versions (template_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_template_versions_account
  ON public.whatsapp_template_versions (account_id, created_at DESC);

ALTER TABLE public.whatsapp_template_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_template_versions_select ON public.whatsapp_template_versions;
CREATE POLICY whatsapp_template_versions_select
  ON public.whatsapp_template_versions FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS whatsapp_template_versions_insert ON public.whatsapp_template_versions;
CREATE POLICY whatsapp_template_versions_insert
  ON public.whatsapp_template_versions FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS whatsapp_template_versions_update ON public.whatsapp_template_versions;
CREATE POLICY whatsapp_template_versions_update
  ON public.whatsapp_template_versions FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS whatsapp_template_versions_delete ON public.whatsapp_template_versions;
CREATE POLICY whatsapp_template_versions_delete
  ON public.whatsapp_template_versions FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- 3. Meta submission / approval / webhook lifecycle audit log
CREATE TABLE IF NOT EXISTS public.whatsapp_template_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.message_templates(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version_number integer NOT NULL DEFAULT 1,
  action text NOT NULL,
  meta_template_id text,
  status text NOT NULL,
  rejection_reason text,
  error_message text,
  request_payload jsonb,
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_template_submissions_template
  ON public.whatsapp_template_submissions (template_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_template_submissions_account
  ON public.whatsapp_template_submissions (account_id, created_at DESC);

ALTER TABLE public.whatsapp_template_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_template_submissions_select ON public.whatsapp_template_submissions;
CREATE POLICY whatsapp_template_submissions_select
  ON public.whatsapp_template_submissions FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS whatsapp_template_submissions_insert ON public.whatsapp_template_submissions;
CREATE POLICY whatsapp_template_submissions_insert
  ON public.whatsapp_template_submissions FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS whatsapp_template_submissions_update ON public.whatsapp_template_submissions;
CREATE POLICY whatsapp_template_submissions_update
  ON public.whatsapp_template_submissions FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS whatsapp_template_submissions_delete ON public.whatsapp_template_submissions;
CREATE POLICY whatsapp_template_submissions_delete
  ON public.whatsapp_template_submissions FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- 4. Keep redeem_invitation account-data check in sync with new tables
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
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
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
