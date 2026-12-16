-- Specialist agents: never answer customers directly; other agents ask
-- them for information (an order lookup, say) through a tool call.
ALTER TABLE ai_agents
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'responder'
    CHECK (role IN ('responder', 'specialist')),
  ADD COLUMN IF NOT EXISTS delegate_agent_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_configs
  ADD COLUMN IF NOT EXISTS delegate_agent_ids UUID[] NOT NULL DEFAULT '{}';
