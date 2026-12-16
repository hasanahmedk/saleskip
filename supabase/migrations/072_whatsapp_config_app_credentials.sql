-- Per-account Meta App credentials (additive).
--
-- app_id     Meta App id the account's WABA is subscribed to. Plain text:
--            it is a public identifier. Used for the resumable-upload
--            handle behind image/video/document template headers and for
--            the "is this WABA subscribed to our app" diagnostic.
-- app_secret Meta App Secret, encrypted at rest with the same AES-GCM
--            helper as access_token / verify_token. Used ONLY to verify
--            the x-hub-signature-256 of webhook changes that belong to
--            this account (its phone_number_id / waba_id). NULL means
--            "fall back to the deployment's META_APP_SECRET list".
--
-- No RLS change: whatsapp_config keeps the policies it already has (the
-- existing admin-only access to access_token covers these columns too).
-- The API never returns app_secret or its ciphertext.

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS app_id text,
  ADD COLUMN IF NOT EXISTS app_secret text;

-- waba_id is looked up on every WABA-level webhook entry.
CREATE INDEX IF NOT EXISTS idx_whatsapp_config_waba_id
  ON whatsapp_config(waba_id)
  WHERE waba_id IS NOT NULL;
