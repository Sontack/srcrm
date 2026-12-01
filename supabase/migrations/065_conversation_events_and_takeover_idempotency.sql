-- ============================================================
-- 065_conversation_events_and_takeover_idempotency.sql
-- Separates internal CRM system events (takeover, return to AI,
-- dismiss, handoff alerts) from customer-facing WhatsApp messages,
-- and provides database-level idempotency against duplicate events.
-- ============================================================

CREATE TABLE IF NOT EXISTS conversation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name text,
  event_type text NOT NULL CHECK (
    event_type IN (
      'human_takeover_activated',
      'returned_to_ai',
      'takeover_request_dismissed',
      'customer_requested_takeover'
    )
  ),
  idempotency_key text,
  summary text NOT NULL,
  customer_notified boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_conversation_events_conv_created
  ON conversation_events (conversation_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_conversation_events_account
  ON conversation_events (account_id, created_at DESC);

ALTER TABLE conversation_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversation_events_select" ON conversation_events;
CREATE POLICY "conversation_events_select" ON conversation_events
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "conversation_events_insert" ON conversation_events;
CREATE POLICY "conversation_events_insert" ON conversation_events
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));

-- Idempotency tracking columns on conversations
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS last_takeover_event_id text,
  ADD COLUMN IF NOT EXISTS takeover_notified_at timestamptz;
