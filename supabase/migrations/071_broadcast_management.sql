-- ============================================================
-- Migration 071: Broadcast Management Columns & Indexes
-- Safely extends `broadcasts` with archive tracking, explicit
-- sent timestamp, and header media URL persistence for drafts/schedules.
-- ============================================================

ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS header_media_url text;

CREATE INDEX IF NOT EXISTS idx_broadcasts_account_archived_created
  ON public.broadcasts (account_id, is_archived, created_at DESC);

-- Backfill sent_at for existing historical broadcasts using real recipient timestamps
UPDATE public.broadcasts b
SET sent_at = COALESCE(
  (
    SELECT MAX(br.sent_at)
    FROM public.broadcast_recipients br
    WHERE br.broadcast_id = b.id
      AND br.sent_at IS NOT NULL
  ),
  b.updated_at,
  b.created_at
)
WHERE b.status = 'sent'
  AND b.sent_at IS NULL;

-- Automatically stamp sent_at the first time a broadcast enters sending or sent
CREATE OR REPLACE FUNCTION public.sync_broadcast_sent_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IN ('sending', 'sent') AND NEW.sent_at IS NULL THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.sent_at := COALESCE(OLD.sent_at, NOW());
    ELSE
      NEW.sent_at := NOW();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_broadcasts_sync_sent_at ON public.broadcasts;
CREATE TRIGGER trg_broadcasts_sync_sent_at
  BEFORE INSERT OR UPDATE ON public.broadcasts
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_broadcast_sent_at();
