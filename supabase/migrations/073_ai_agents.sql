-- ============================================================
-- 073_ai_agents.sql — multiple AI agents per account + Anthropic-
-- compatible custom endpoints
--
--   1. `anthropic_compatible` provider (custom base URL speaking the
--      Anthropic Messages format: gateways, proxies, self-hosted).
--   2. `ai_agents` — extra agents, each with its own provider, model,
--      key, persona and routing rules. `ai_configs` stays as the
--      account's default agent and keeps the account-level settings
--      (handoff target, embeddings key). Auto-reply picks the first
--      matching agent by `priority`, else falls back to the default.
--   3. `ai_usage_log.agent_id` — which agent spent the tokens.
--
-- Idempotent.
-- ============================================================

ALTER TABLE ai_configs DROP CONSTRAINT IF EXISTS ai_configs_provider_check;
ALTER TABLE ai_configs ADD CONSTRAINT ai_configs_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'openai_compatible', 'anthropic_compatible'));

ALTER TABLE ai_configs DROP CONSTRAINT IF EXISTS ai_configs_openai_compatible_base_url_check;
ALTER TABLE ai_configs ADD CONSTRAINT ai_configs_openai_compatible_base_url_check
  CHECK (
    provider NOT IN ('openai_compatible', 'anthropic_compatible')
    OR (base_url IS NOT NULL AND btrim(base_url) <> '')
  );

ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_provider_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'openai_compatible', 'anthropic_compatible'));

CREATE TABLE IF NOT EXISTS ai_agents (
  id                              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id                      uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by                      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  name                            text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 80),
  description                     text CHECK (description IS NULL OR char_length(description) <= 300),
  provider                        text NOT NULL
                                    CHECK (provider IN ('openai', 'anthropic', 'openai_compatible', 'anthropic_compatible')),
  model                           text NOT NULL,
  base_url                        text,
  api_key                         text NOT NULL,            -- AES-256-GCM-encrypted
  system_prompt                   text,
  is_active                       boolean NOT NULL DEFAULT false,
  auto_reply_max_per_conversation integer NOT NULL DEFAULT 3
                                    CHECK (auto_reply_max_per_conversation BETWEEN 1 AND 20),
  -- Lower runs first. Ties break on created_at.
  priority                        integer NOT NULL DEFAULT 100,
  -- { "keywords": ["price","quote"], "tag_ids": ["<uuid>"] }. Empty
  -- rules make the agent a catch-all for its priority slot.
  rules                           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at                      timestamptz NOT NULL DEFAULT now(),
  updated_at                      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_agents_compatible_base_url_check CHECK (
    provider NOT IN ('openai_compatible', 'anthropic_compatible')
    OR (base_url IS NOT NULL AND btrim(base_url) <> '')
  )
);

CREATE INDEX IF NOT EXISTS idx_ai_agents_account_priority
  ON ai_agents(account_id, priority, created_at);

ALTER TABLE ai_agents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_agents_select ON ai_agents;
CREATE POLICY ai_agents_select ON ai_agents FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_agents_insert ON ai_agents;
CREATE POLICY ai_agents_insert ON ai_agents FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_agents_update ON ai_agents;
CREATE POLICY ai_agents_update ON ai_agents FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_agents_delete ON ai_agents;
CREATE POLICY ai_agents_delete ON ai_agents FOR DELETE
  USING (is_account_member(account_id, 'admin'));

CREATE OR REPLACE FUNCTION public.update_ai_agents_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_agents_updated_at ON ai_agents;
CREATE TRIGGER ai_agents_updated_at
  BEFORE UPDATE ON ai_agents
  FOR EACH ROW
  EXECUTE FUNCTION public.update_ai_agents_updated_at();

ALTER TABLE ai_usage_log
  ADD COLUMN IF NOT EXISTS agent_id uuid REFERENCES ai_agents(id) ON DELETE SET NULL;
