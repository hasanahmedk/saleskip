-- MCP servers can sign in with OAuth instead of a static header.
-- oauth_data is an encrypted JSON blob (client registration, pending
-- authorization, access/refresh tokens); never returned to the browser.
ALTER TABLE ai_mcp_servers
  ADD COLUMN IF NOT EXISTS auth_type TEXT NOT NULL DEFAULT 'header'
    CHECK (auth_type IN ('header', 'oauth')),
  ADD COLUMN IF NOT EXISTS oauth_data TEXT;
