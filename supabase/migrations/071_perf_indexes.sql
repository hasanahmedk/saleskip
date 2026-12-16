-- Additive performance indexes (no data or behaviour change).
-- NOTE: dashboard-analytics may also claim 070; renumber to 071 if so.

-- Inbox list: ORDER BY last_message_at DESC for the whole account.
CREATE INDEX IF NOT EXISTS idx_conversations_account_last_message
  ON conversations(account_id, last_message_at DESC);

-- Sidebar unread badge: WHERE unread_count > 0 (paged every page load).
CREATE INDEX IF NOT EXISTS idx_conversations_unread
  ON conversations(account_id)
  WHERE unread_count > 0;

-- Dashboard team card / assignee filters.
CREATE INDEX IF NOT EXISTS idx_conversations_assigned_agent
  ON conversations(assigned_agent_id)
  WHERE assigned_agent_id IS NOT NULL;

-- dashboard_overview scans messages by created_at window (messages has no
-- account_id, so it is joined to conversations for tenancy).
CREATE INDEX IF NOT EXISTS idx_messages_created_at
  ON messages(created_at);

-- Broadcasts list ordered by created_at per account.
CREATE INDEX IF NOT EXISTS idx_broadcasts_account_created
  ON broadcasts(account_id, created_at DESC);
