-- ============================================================
-- 064_ai_skills_and_intelligence.sql
-- Dynamic AI Skills Builder, Execution Tracking, and Smart Conversation State
-- ============================================================

-- 1. Dynamic, DB-backed AI Skills per account
CREATE TABLE IF NOT EXISTS ai_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'custom',
  instructions text NOT NULL,
  examples jsonb NOT NULL DEFAULT '[]'::jsonb,
  trigger_intents text[] NOT NULL DEFAULT ARRAY['all']::text[],
  trigger_keywords text[] NOT NULL DEFAULT ARRAY[]::text[],
  is_enabled boolean NOT NULL DEFAULT true,
  is_builtin boolean NOT NULL DEFAULT false,
  always_active boolean NOT NULL DEFAULT false,
  priority integer NOT NULL DEFAULT 50,
  execution_order integer NOT NULL DEFAULT 50,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_ai_skills_account_order
  ON ai_skills (account_id, is_enabled, priority, execution_order, created_at);

ALTER TABLE ai_skills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_skills_select" ON ai_skills;
CREATE POLICY "ai_skills_select" ON ai_skills
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "ai_skills_modify" ON ai_skills;
CREATE POLICY "ai_skills_modify" ON ai_skills
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

CREATE OR REPLACE FUNCTION public.update_ai_skills_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_skills_updated_at ON ai_skills;
CREATE TRIGGER ai_skills_updated_at
  BEFORE UPDATE ON ai_skills
  FOR EACH ROW
  EXECUTE FUNCTION public.update_ai_skills_updated_at();

-- 2. AI Skill Execution History, Performance & Error Logs
CREATE TABLE IF NOT EXISTS ai_skill_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'auto_reply'
    CHECK (source IN ('auto_reply', 'playground', 'skill_test', 'draft')),
  inbound_message_id text,
  customer_message text NOT NULL,
  detected_intent text NOT NULL,
  detected_language text NOT NULL DEFAULT 'auto',
  confidence real NOT NULL DEFAULT 1.0,
  selected_skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  knowledge_docs_used jsonb NOT NULL DEFAULT '[]'::jsonb,
  conflict_resolutions jsonb NOT NULL DEFAULT '[]'::jsonb,
  outcome text NOT NULL DEFAULT 'replied'
    CHECK (outcome IN ('replied', 'suppressed_closing', 'suppressed_duplicate', 'suppressed_self', 'suppressed_unsupported', 'handoff_requested', 'error')),
  response_preview text,
  error_message text,
  latency_ms integer NOT NULL DEFAULT 0,
  prompt_tokens integer,
  completion_tokens integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_skill_executions_account_created
  ON ai_skill_executions (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_skill_executions_account_outcome
  ON ai_skill_executions (account_id, outcome, created_at DESC);

ALTER TABLE ai_skill_executions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_skill_executions_select" ON ai_skill_executions;
CREATE POLICY "ai_skill_executions_select" ON ai_skill_executions
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "ai_skill_executions_modify" ON ai_skill_executions;
CREATE POLICY "ai_skill_executions_modify" ON ai_skill_executions
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- 3. Conversation Memory & Duplicate/Closing Protection Columns
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ai_last_closing_at timestamptz,
  ADD COLUMN IF NOT EXISTS ai_last_inbound_message_id text,
  ADD COLUMN IF NOT EXISTS ai_conversation_state jsonb NOT NULL DEFAULT '{}'::jsonb;
