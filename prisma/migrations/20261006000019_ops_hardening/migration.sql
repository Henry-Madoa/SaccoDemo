-- Operations hardening: sign-in lockout, hashed session tokens with an idle timeout, and a
-- database lease on job queue entries so a second application instance cannot double-run a job.

-- Sign-in: progressive lockout (lib/auth.ts).
ALTER TABLE "app_user"
  ADD COLUMN IF NOT EXISTS "failed_logins" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "locked_until" TEXT,
  ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "password_changed_at" TEXT;

-- Sessions: the cookie carries the raw token; the table holds only its SHA-256 — a read of the
-- table no longer yields a usable session. Existing rows are hashed in place so nobody is signed
-- out by the upgrade. last_seen_at drives the idle timeout; purged rows come off a job.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "last_seen_at" TEXT;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "ip" TEXT;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "user_agent" TEXT;
UPDATE "session" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex') WHERE length("token") <> 64 OR "token" !~ '^[0-9a-f]{64}$';
CREATE INDEX IF NOT EXISTS "ix_session_user" ON "session"("user_id");
CREATE INDEX IF NOT EXISTS "ix_session_expires" ON "session"("expires_at");

-- Job queue: a lease taken in the database before a run, so only one instance runs an entry.
ALTER TABLE "job_queue_entry"
  ADD COLUMN IF NOT EXISTS "locked_by" TEXT,
  ADD COLUMN IF NOT EXISTS "locked_until" TEXT;

-- The two new unattended jobs (lib/jobQueue.ts). Arrears ageing starts ON HOLD like every posting
-- job; the session purge moves no money and starts READY.
INSERT INTO "job_queue_entry" ("code", "description", "job_type", "run_every_minutes", "status", "next_run_at", "created_at", "created_by")
SELECT v.code, v.description, v.job_type, v.every, v.status,
       to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'system'
FROM (VALUES
  ('LOAN-ARREARS-AGING', 'Nightly arrears ageing and risk classification of every disbursed loan', 'LOAN_ARREARS_AGING', 1440, 'ON HOLD'),
  ('SESSION-PURGE',      'Removes expired and idle sign-in sessions',                              'SESSION_PURGE',      60,   'READY')
) AS v(code, description, job_type, every, status)
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("code") DO NOTHING;
