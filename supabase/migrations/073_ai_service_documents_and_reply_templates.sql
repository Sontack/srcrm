-- ============================================================
-- Migration 073: Service Documents Manager, WhatsApp Reply Templates & KB Audit History
-- ============================================================

-- 1. Dynamic per-service Knowledge Base & Document Requirements table
CREATE TABLE IF NOT EXISTS public.ai_service_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  service_number integer,
  name_bn text NOT NULL,
  name_en text NOT NULL,
  slug text NOT NULL,
  category text NOT NULL DEFAULT 'General Services',
  short_description text NOT NULL DEFAULT '',
  mandatory_documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  additional_documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  special_instructions text NOT NULL DEFAULT '',
  eligibility text NOT NULL DEFAULT '',
  application_process text NOT NULL DEFAULT '',
  official_url text NOT NULL DEFAULT '',
  estimated_time text NOT NULL DEFAULT '',
  service_price text NOT NULL DEFAULT '',
  info_source text NOT NULL DEFAULT '',
  last_verified_at timestamptz,
  needs_review boolean NOT NULL DEFAULT false,
  is_enabled boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_ai_service_catalog_account_sort
  ON public.ai_service_catalog (account_id, is_archived, sort_order ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_ai_service_catalog_account_enabled
  ON public.ai_service_catalog (account_id, is_enabled, is_archived);

ALTER TABLE public.ai_service_catalog ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_service_catalog_select" ON public.ai_service_catalog;
CREATE POLICY "ai_service_catalog_select" ON public.ai_service_catalog
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "ai_service_catalog_manage" ON public.ai_service_catalog;
CREATE POLICY "ai_service_catalog_manage" ON public.ai_service_catalog
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 2. Editable Customer-Facing WhatsApp Reply Design Templates
CREATE TABLE IF NOT EXISTS public.ai_reply_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  template_key text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'general',
  language text NOT NULL DEFAULT 'bn' CHECK (language IN ('bn', 'en', 'bilingual')),
  body_bn text NOT NULL,
  body_en text NOT NULL DEFAULT '',
  formatting_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_enabled boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  previous_body_bn text,
  previous_body_en text,
  previous_formatting_config jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, template_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_reply_templates_account
  ON public.ai_reply_templates (account_id, sort_order ASC, created_at ASC);

ALTER TABLE public.ai_reply_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_reply_templates_select" ON public.ai_reply_templates;
CREATE POLICY "ai_reply_templates_select" ON public.ai_reply_templates
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "ai_reply_templates_manage" ON public.ai_reply_templates;
CREATE POLICY "ai_reply_templates_manage" ON public.ai_reply_templates
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 3. Complete Knowledge Base Version Control & Admin Audit History
CREATE TABLE IF NOT EXISTS public.ai_knowledge_audit_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('service_document', 'reply_template', 'knowledge_doc')),
  entity_id uuid NOT NULL,
  entity_name text NOT NULL,
  changed_field text NOT NULL,
  previous_value jsonb,
  new_value jsonb,
  previous_snapshot jsonb,
  new_snapshot jsonb,
  change_source text NOT NULL DEFAULT 'manual_edit'
    CHECK (change_source IN ('manual_edit', 'ai_teaching', 'rollback', 'seed')),
  approval_status text NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'rolled_back')),
  teaching_instruction text,
  admin_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_kb_audit_account_created
  ON public.ai_knowledge_audit_history (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_kb_audit_entity
  ON public.ai_knowledge_audit_history (entity_id, created_at DESC);

ALTER TABLE public.ai_knowledge_audit_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_kb_audit_select" ON public.ai_knowledge_audit_history;
CREATE POLICY "ai_kb_audit_select" ON public.ai_knowledge_audit_history
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "ai_kb_audit_insert" ON public.ai_knowledge_audit_history;
CREATE POLICY "ai_kb_audit_insert" ON public.ai_knowledge_audit_history
  FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS "ai_kb_audit_update" ON public.ai_knowledge_audit_history;
CREATE POLICY "ai_kb_audit_update" ON public.ai_knowledge_audit_history
  FOR UPDATE USING (is_account_member(account_id, 'admin'));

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
    UNION ALL SELECT 1 FROM ai_service_catalog WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_reply_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_audit_history WHERE account_id = v_old_account_id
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
