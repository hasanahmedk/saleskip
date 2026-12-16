-- 076: remember which AI agent last auto-replied on a conversation, so
-- the inbox can say "Max is replying" instead of a generic "AI".
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ai_agent_id uuid REFERENCES ai_agents(id) ON DELETE SET NULL;
