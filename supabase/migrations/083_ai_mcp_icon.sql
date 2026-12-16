-- Optional custom logo for an MCP server (small data URL or https URL).
-- When null the UI shows the site's own favicon.
alter table public.ai_mcp_servers
  add column if not exists icon text
  check (icon is null or char_length(icon) <= 60000);
