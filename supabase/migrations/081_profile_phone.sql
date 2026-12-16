-- ============================================================
-- 081_profile_phone.sql — a phone number on the member's own profile
--
-- `profiles` has never carried a phone number: `contacts.phone` belongs
-- to CRM customers and `whatsapp_config.phone_number_id` is the business
-- number, so neither is a member's own number. This adds a nullable
-- self-service column so a member can record theirs.
--
-- No policy change is needed. The `profiles_update` policy from
-- migration 017 gates on `auth.uid() = user_id`, and the BEFORE UPDATE
-- trigger from migration 034 only rejects changes to `account_role` /
-- `account_id` — a plain text column passes both, exactly like
-- `full_name` and `avatar_url` already do.
--
-- Nullable, and the app writes NULL rather than an empty string, so
-- "no number" is one state instead of two.
-- ============================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone TEXT;

-- The app caps the input at 32 characters; mirror that in the database
-- so a direct API write cannot store something the UI could never show.
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_phone_length;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_phone_length
  CHECK (phone IS NULL OR char_length(phone) <= 32);

COMMENT ON COLUMN public.profiles.phone IS
  'The member own phone number, as typed, in international format with a leading +. Nullable: most rows have none.';
