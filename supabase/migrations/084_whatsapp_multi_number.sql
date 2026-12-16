-- Several WhatsApp numbers per workspace.
--
-- Before: whatsapp_config held exactly one row per account. Now each row
-- is one number. Exactly one per account is the default: it answers
-- everything that is not tied to a conversation (broadcasts, templates,
-- API sends to new contacts). A conversation remembers the number the
-- customer last wrote to, and replies go out from that number.

ALTER TABLE whatsapp_config
  DROP CONSTRAINT IF EXISTS whatsapp_config_account_id_key;

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS label TEXT
    CHECK (label IS NULL OR char_length(label) <= 60),
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT false;

-- Every existing row was the account's only number.
UPDATE whatsapp_config SET is_default = true;

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_config_one_default
  ON whatsapp_config (account_id) WHERE is_default;

-- The first number an account connects becomes its default.
CREATE OR REPLACE FUNCTION whatsapp_config_first_is_default()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM whatsapp_config WHERE account_id = NEW.account_id
  ) THEN
    NEW.is_default := true;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS whatsapp_config_first_default ON whatsapp_config;
CREATE TRIGGER whatsapp_config_first_default
  BEFORE INSERT ON whatsapp_config
  FOR EACH ROW EXECUTE FUNCTION whatsapp_config_first_is_default();

-- Removing the default promotes the oldest remaining number.
CREATE OR REPLACE FUNCTION whatsapp_config_promote_default()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_default THEN
    UPDATE whatsapp_config SET is_default = true
    WHERE id = (
      SELECT id FROM whatsapp_config
      WHERE account_id = OLD.account_id AND id <> OLD.id
      ORDER BY created_at LIMIT 1
    );
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS whatsapp_config_promote ON whatsapp_config;
CREATE TRIGGER whatsapp_config_promote
  AFTER DELETE ON whatsapp_config
  FOR EACH ROW EXECUTE FUNCTION whatsapp_config_promote_default();

-- Which number a conversation lives on.
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS whatsapp_config_id UUID
    REFERENCES whatsapp_config(id) ON DELETE SET NULL;

UPDATE conversations c
SET whatsapp_config_id = w.id
FROM whatsapp_config w
WHERE w.account_id = c.account_id AND c.whatsapp_config_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_whatsapp_config
  ON conversations (whatsapp_config_id);
