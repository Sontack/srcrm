-- ============================================================
-- Migration 070: Database-Driven Unread-First Notification Sorting
-- & 3-Minute Backend Human-to-AI Inactivity Handover
-- ============================================================

-- 1. Index for database-driven unread-first, newest-first sorting on notifications
CREATE INDEX IF NOT EXISTS idx_notifications_account_user_unread_first
  ON public.notifications (account_id, user_id, read_at ASC NULLS FIRST, created_at DESC);

-- 2. Track exact human operator last activity timestamp per conversation
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS last_human_activity_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_conversations_human_timeout
  ON public.conversations (last_human_activity_at)
  WHERE handling_mode = 'human' OR ai_autoreply_disabled = true;

-- Backfill existing paused conversations so existing threads have a baseline
UPDATE public.conversations
SET last_human_activity_at = COALESCE(last_human_activity_at, takeover_notified_at, updated_at, created_at, NOW())
WHERE (handling_mode = 'human' OR ai_autoreply_disabled = true)
  AND last_human_activity_at IS NULL;

-- 3. Extend conversation_events CHECK constraint for automatic inactivity timeout event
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
          'human_inactivity_returned_to_ai',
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

-- 4. Atomic row-locked handover function (prevents race conditions between
--    operator replies and timeout sweeps; emits internal CRM event only and
--    never sends customer-facing WhatsApp messages).
CREATE OR REPLACE FUNCTION public.expire_stale_human_takeovers(
  p_conversation_id UUID DEFAULT NULL,
  p_account_id UUID DEFAULT NULL,
  p_timeout_seconds INTEGER DEFAULT 180
)
RETURNS TABLE (
  conversation_id UUID,
  account_id UUID,
  last_human_activity_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cutoff TIMESTAMPTZ := NOW() - make_interval(secs => GREATEST(1, COALESCE(p_timeout_seconds, 180)));
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT
      c.id,
      c.account_id,
      COALESCE(c.last_human_activity_at, c.takeover_notified_at, c.updated_at, c.created_at, NOW()) AS prev_activity_at
    FROM public.conversations c
    WHERE (c.handling_mode = 'human' OR c.ai_autoreply_disabled = true)
      AND COALESCE(c.is_blocked, false) = false
      AND COALESCE(c.last_human_activity_at, c.takeover_notified_at, c.updated_at, c.created_at) <= v_cutoff
      AND (p_conversation_id IS NULL OR c.id = p_conversation_id)
      AND (p_account_id IS NULL OR c.account_id = p_account_id)
    FOR UPDATE OF c SKIP LOCKED
  ),
  transitioned AS (
    UPDATE public.conversations c
    SET handling_mode = 'ai',
        ai_autoreply_disabled = false,
        assigned_agent_id = NULL,
        ai_reply_count = 0,
        ai_handoff_summary = NULL,
        last_human_activity_at = NULL,
        updated_at = NOW()
    FROM due
    WHERE c.id = due.id
    RETURNING
      c.id,
      c.account_id,
      due.prev_activity_at
  ),
  logged AS (
    INSERT INTO public.conversation_events (
      account_id,
      conversation_id,
      event_type,
      idempotency_key,
      summary,
      customer_notified,
      metadata
    )
    SELECT
      t.account_id,
      t.id,
      'human_inactivity_returned_to_ai',
      'timeout-' || t.id::text || '-' || floor(extract(epoch FROM t.prev_activity_at))::bigint::text,
      'Human inactivity timeout — automatically returned to AI',
      false,
      jsonb_build_object('timeout_seconds', GREATEST(1, COALESCE(p_timeout_seconds, 180)))
    FROM transitioned t
    ON CONFLICT (conversation_id, idempotency_key) DO NOTHING
  )
  SELECT
    t.id AS conversation_id,
    t.account_id,
    t.prev_activity_at AS last_human_activity_at
  FROM transitioned t;
END;
$$;

ALTER FUNCTION public.expire_stale_human_takeovers(UUID, UUID, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.expire_stale_human_takeovers(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_human_takeovers(UUID, UUID, INTEGER) TO service_role;

-- 5. Optional pg_cron 1-minute backend sweep (when pg_cron extension is active)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('srcrm_human_takeover_timeout_sweep')
    WHERE EXISTS (
      SELECT 1 FROM cron.job WHERE jobname = 'srcrm_human_takeover_timeout_sweep'
    );
    PERFORM cron.schedule(
      'srcrm_human_takeover_timeout_sweep',
      '* * * * *',
      $cron$SELECT public.expire_stale_human_takeovers(NULL, NULL, 180);$cron$
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;
