-- Two-factor sign-in (lib/totp.ts): an authenticator-app code after the password. A user enrols on
-- My Settings; a permission set can require it (approvers), which forces enrolment at the next sign-in.
ALTER TABLE "app_user"
  ADD COLUMN IF NOT EXISTS "totp_secret" TEXT,
  ADD COLUMN IF NOT EXISTS "totp_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "totp_enrolled_at" TEXT,
  ADD COLUMN IF NOT EXISTS "totp_recovery_codes" TEXT,
  ADD COLUMN IF NOT EXISTS "totp_last_step" BIGINT;
ALTER TABLE "role" ADD COLUMN IF NOT EXISTS "require_two_factor" BOOLEAN NOT NULL DEFAULT false;
