-- ============================================================
-- Migration 072: Rich WhatsApp Message Types, Edit/Delete Tracking & Message Activity History
-- ============================================================

-- 1. Widen messages.content_type CHECK constraint safely to cover all
--    supported WhatsApp Cloud API message types + clean unsupported fallback.
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_content_type_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_content_type_check
  CHECK (content_type IN (
    'text',
    'image',
    'document',
    'audio',
    'voice',
    'video',
    'sticker',
    'location',
    'contacts',
    'order',
    'system',
    'template',
    'interactive',
    'unsupported'
  ));

-- 2. Structured message metadata, edit history, and verified deletion tracking
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS message_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_edited boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS edit_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by text;

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_deleted_by_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_deleted_by_check
  CHECK (deleted_by IS NULL OR deleted_by IN ('customer', 'business', 'system'));

CREATE INDEX IF NOT EXISTS idx_messages_message_id_conv
  ON public.messages (message_id, conversation_id)
  WHERE message_id IS NOT NULL;

-- Migrate existing raw "[Unsupported message type: ...]" rows to content_type = 'unsupported'
-- while preserving their message_id and original diagnostic type without inventing content.
UPDATE public.messages
SET
  content_type = 'unsupported',
  message_metadata = jsonb_strip_nulls(
    COALESCE(message_metadata, '{}'::jsonb) ||
    jsonb_build_object(
      'unsupportedType',
      NULLIF(regexp_replace(content_text, '^\[Unsupported message type:\s*(.*?)\]$', '\1'), content_text),
      'legacyMigrated', true
    )
  )
WHERE content_type = 'text'
  AND content_text LIKE '[Unsupported message type:%';

-- 3. Dedicated Message Activity History (`message_events`)
--    Kept cleanly separate from customer-facing `messages`.
CREATE TABLE IF NOT EXISTS public.message_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  provider_message_id text,
  event_type text NOT NULL CHECK (
    event_type IN (
      'message_received',
      'message_sent',
      'message_delivered',
      'message_read',
      'message_edited',
      'message_deleted',
      'reaction_added',
      'reaction_removed',
      'media_downloaded',
      'media_failed',
      'message_processing_failed',
      'unsupported_received'
    )
  ),
  actor_type text CHECK (actor_type IN ('customer', 'business', 'ai', 'system')),
  previous_content text,
  current_content text,
  processing_status text NOT NULL DEFAULT 'completed'
    CHECK (processing_status IN ('completed', 'failed', 'partial', 'unsupported')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_message_events_conv_occurred
  ON public.message_events (conversation_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_message_events_account_created
  ON public.message_events (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_message_events_provider_id
  ON public.message_events (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

ALTER TABLE public.message_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_events_select" ON public.message_events;
CREATE POLICY "message_events_select" ON public.message_events
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS "message_events_insert" ON public.message_events;
CREATE POLICY "message_events_insert" ON public.message_events
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'message_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.message_events;
  END IF;
END $$;
