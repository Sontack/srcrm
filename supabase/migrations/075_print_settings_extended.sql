-- ============================================================
-- Migration 075: Extended Print Studio Settings (Paper Presets, Image Defaults & Privacy)
-- ============================================================

ALTER TABLE public.print_settings
  ADD COLUMN IF NOT EXISTS custom_paper_presets jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS image_defaults jsonb NOT NULL DEFAULT '{"brightness":1,"contrast":1,"sharpness":0.5,"backgroundCorrection":false,"targetDpi":300}'::jsonb,
  ADD COLUMN IF NOT EXISTS privacy_settings jsonb NOT NULL DEFAULT '{"autoDeleteEnabled":true,"originalRetentionDays":7,"processedRetentionDays":3,"allowedDownloadRoles":["owner","admin","agent"],"requireAdminApproval":true}'::jsonb;
