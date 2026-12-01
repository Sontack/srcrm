-- ============================================================
-- 066_inbox_smart_conversation_management.sql
-- Smart Conversation Management System:
--   1. Conversation hiding (manual & 7-day automatic inactivity)
--   2. Contact & number blocking + broadcast/AI exclusion
--   3. Inbound auto-restore & activity timestamp tracking
--   4. Message forwarding metadata & audit history
-- ============================================================

-- 1. Conversations columns for Hide, Block & Activity tracking
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hidden_type text CHECK (hidden_type IS NULL OR hidden_type IN ('manual', 'auto')),
  ADD COLUMN IF NOT EXISTS hidden_at timestamptz,
  ADD COLUMN IF NOT EXISTS hidden_reason text,
  ADD COLUMN IF NOT EXISTS pre_hide_status text CHECK (pre_hide_status IS NULL OR pre_hide_status IN ('open', 'pending', 'closed')),
  ADD COLUMN IF NOT EXISTS is_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz,
  ADD COLUMN IF NOT EXISTS blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS block_reason text,
  ADD COLUMN IF NOT EXISTS last_activity_at timestamptz;

UPDATE conversations
SET last_activity_at = COALESCE(last_message_at, updated_at, created_at)
WHERE last_activity_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_inbox_visibility
  ON conversations (account_id, is_blocked, is_hidden, status, last_activity_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_auto_hide_sweep
  ON conversations (is_hidden, is_blocked, last_activity_at)
  WHERE is_hidden = false AND is_blocked = false;

-- 2. Contacts block state
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS is_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz,
  ADD COLUMN IF NOT EXISTS blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS block_reason text;

CREATE INDEX IF NOT EXISTS idx_contacts_account_blocked
  ON contacts (account_id, is_blocked)
  WHERE is_blocked = true;

-- 3. Blocked numbers directory (protects even manually added or deleted contacts)
CREATE TABLE IF NOT EXISTS blocked_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  phone text NOT NULL,
  phone_normalized text NOT NULL,
  wa_user_id text,
  reason text,
  blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  blocked_at timestamptz NOT NULL DEFAULT now(),
  meta_block_synced boolean NOT NULL DEFAULT false,
  meta_block_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, phone_normalized)
);

CREATE INDEX IF NOT EXISTS idx_blocked_numbers_account_phone
  ON blocked_numbers (account_id, phone_normalized);

CREATE INDEX IF NOT EXISTS idx_blocked_numbers_account_wa_user
  ON blocked_numbers (account_id, wa_user_id)
  WHERE wa_user_id IS NOT NULL;

ALTER TABLE blocked_numbers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "blocked_numbers_select" ON blocked_numbers;
CREATE POLICY "blocked_numbers_select" ON blocked_numbers
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "blocked_numbers_insert" ON blocked_numbers;
CREATE POLICY "blocked_numbers_insert" ON blocked_numbers
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS "blocked_numbers_update" ON blocked_numbers;
CREATE POLICY "blocked_numbers_update" ON blocked_numbers
  FOR UPDATE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS "blocked_numbers_delete" ON blocked_numbers;
CREATE POLICY "blocked_numbers_delete" ON blocked_numbers
  FOR DELETE USING (is_account_member(account_id, 'agent'));

-- 4. Forwarding columns on messages + message_forwards audit table
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS is_forwarded boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS forwarded_from_message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS forwarded_from_conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS forwarded_from_sender text;

CREATE TABLE IF NOT EXISTS message_forwards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  source_message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  source_conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  target_conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  target_message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
  target_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  target_phone text NOT NULL,
  forwarded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  content_type text NOT NULL,
  content_preview text,
  media_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_message_forwards_source_msg
  ON message_forwards (source_message_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_message_forwards_account_created
  ON message_forwards (account_id, created_at DESC);

ALTER TABLE message_forwards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_forwards_select" ON message_forwards;
CREATE POLICY "message_forwards_select" ON message_forwards
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "message_forwards_insert" ON message_forwards;
CREATE POLICY "message_forwards_insert" ON message_forwards
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));

-- 5. Expand conversation_events.event_type CHECK for hide/block lifecycle events
DO $$
DECLARE
  v_constraint_name text;
BEGIN
  SELECT con.conname INTO v_constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
  WHERE nsp.nspname = 'public'
    AND rel.relname = 'conversation_events'
    AND con.contype = 'c'
    AND pg_get_constraintdef(con.oid) LIKE '%event_type%'
  LIMIT 1;

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.conversation_events DROP CONSTRAINT %I', v_constraint_name);
    ALTER TABLE public.conversation_events
      ADD CONSTRAINT conversation_events_event_type_check CHECK (
        event_type IN (
          'human_takeover_activated',
          'returned_to_ai',
          'takeover_request_dismissed',
          'customer_requested_takeover',
          'conversation_hidden',
          'conversation_unhidden',
          'conversation_auto_hidden',
          'conversation_restored',
          'contact_blocked',
          'contact_unblocked'
        )
      );
  END IF;
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

-- 6. Upgrade bump_conversation_on_inbound:
--    - Increments unread_count & updates last_message_text / timestamps
--    - Updates last_activity_at = NOW() (resets 7-day inactivity timer)
--    - Restores hidden/pending/closed -> open UNLESS the conversation is blocked
CREATE OR REPLACE FUNCTION public.bump_conversation_on_inbound(
  p_conversation_id UUID,
  p_last_message_text TEXT
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE conversations
  SET unread_count      = COALESCE(unread_count, 0) + 1,
      last_message_text = p_last_message_text,
      last_message_at   = NOW(),
      last_activity_at  = NOW(),
      updated_at        = NOW(),
      is_hidden         = CASE WHEN is_blocked THEN is_hidden ELSE false END,
      hidden_type       = CASE WHEN is_blocked THEN hidden_type ELSE NULL END,
      hidden_at         = CASE WHEN is_blocked THEN hidden_at ELSE NULL END,
      hidden_reason     = CASE WHEN is_blocked THEN hidden_reason ELSE NULL END,
      pre_hide_status   = CASE WHEN is_blocked THEN pre_hide_status ELSE NULL END,
      status            = CASE
                            WHEN is_blocked THEN status
                            WHEN is_hidden OR status IN ('pending', 'closed') THEN 'open'
                            ELSE status
                          END,
      closed_at         = CASE
                            WHEN NOT is_blocked AND (is_hidden OR status IN ('pending', 'closed')) THEN NULL
                            ELSE closed_at
                          END
  WHERE id = p_conversation_id;
$$;

REVOKE ALL ON FUNCTION public.bump_conversation_on_inbound(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bump_conversation_on_inbound(UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.bump_conversation_on_inbound(UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.bump_conversation_on_inbound(UUID, TEXT) TO service_role;

-- 7. Backend RPC for 7-day inactivity Auto-Hide sweep
CREATE OR REPLACE FUNCTION public.auto_hide_inactive_conversations(
  p_account_id UUID DEFAULT NULL,
  p_inactive_days INTEGER DEFAULT 7
)
RETURNS TABLE(conversation_id UUID, account_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days INTEGER := GREATEST(COALESCE(p_inactive_days, 7), 1);
BEGIN
  RETURN QUERY
  WITH hidden_rows AS (
    UPDATE conversations c
    SET is_hidden       = true,
        hidden_type     = 'auto',
        hidden_at       = NOW(),
        hidden_reason   = 'inactive_' || v_days || '_days',
        pre_hide_status = COALESCE(c.pre_hide_status, c.status),
        updated_at      = NOW()
    WHERE c.is_hidden = false
      AND c.is_blocked = false
      AND (p_account_id IS NULL OR c.account_id = p_account_id)
      AND COALESCE(c.last_message_at, c.last_activity_at, c.created_at)
          < NOW() - make_interval(days => v_days)
    RETURNING c.id, c.account_id
  )
  SELECT hr.id, hr.account_id FROM hidden_rows hr;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_hide_inactive_conversations(UUID, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auto_hide_inactive_conversations(UUID, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.auto_hide_inactive_conversations(UUID, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.auto_hide_inactive_conversations(UUID, INTEGER) TO service_role;

-- 8. Optional pg_cron schedule when extension exists (runs hourly)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('auto-hide-inactive-conversations-hourly');
    PERFORM cron.schedule(
      'auto-hide-inactive-conversations-hourly',
      '0 * * * *',
      $cron$SELECT public.auto_hide_inactive_conversations(NULL, 7);$cron$
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;
