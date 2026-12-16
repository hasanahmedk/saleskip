-- ============================================================
-- 082_profile_title.sql — a free-text role on the member's own profile
--
-- `account_role` cannot be the editable field. It is the source of truth
-- for every role-gated UI and API check (`is_account_member()`,
-- `canEditSettings`, …), and the BEFORE UPDATE trigger from migration 034
-- deliberately rejects any browser write to it — that guard exists because
-- letting a member edit their own permission level is a privilege
-- escalation. So the role a member types for their own card is a separate,
-- cosmetic column.
--
-- Nullable; the app writes NULL rather than an empty string, and the card
-- falls back to the translated `account_role` when it is empty so the card
-- is never blank.
-- ============================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS title TEXT;

-- The input caps at 80 characters; mirror that in the database.
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_title_length;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_title_length
  CHECK (title IS NULL OR char_length(title) <= 80);

COMMENT ON COLUMN public.profiles.title IS
  'Free-text role the member typed for their own profile card. Cosmetic only — permissions come from account_role.';
