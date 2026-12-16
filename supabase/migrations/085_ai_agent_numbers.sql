-- Which WhatsApp numbers an AI agent answers on. Empty = every number.
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS number_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_agents  ADD COLUMN IF NOT EXISTS number_ids uuid[] NOT NULL DEFAULT '{}';
