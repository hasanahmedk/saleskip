-- ============================================================
-- 075_ai_lead_capture.sql — let AI agents fill in the CRM
--
-- `lead_capture` on each agent (and on the default `ai_configs` agent):
--   { "enabled": bool, "create_deal": bool,
--     "pipeline_id": "<uuid>"|null, "tag": bool }
-- When enabled, the agent reports details the customer shares (name,
-- email, company, custom fields, a one-line summary). WACRM writes them
-- to the contact, adds a note and an "AI lead" tag, and — if the agent
-- flags the lead as qualified — opens one deal in the chosen pipeline.
-- Idempotent.
-- ============================================================

ALTER TABLE ai_agents
  ADD COLUMN IF NOT EXISTS lead_capture jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE ai_configs
  ADD COLUMN IF NOT EXISTS lead_capture jsonb NOT NULL DEFAULT '{}'::jsonb;
