-- Message outbox: every outbound e-mail and SMS is recorded first and delivered by the
-- OUTBOX_DISPATCH job (with retries), instead of being sent inline and forgotten on failure.

CREATE TABLE "message_outbox" (
    "id" SERIAL NOT NULL,
    "channel" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "sender" TEXT,
    "reference_type" TEXT,
    "reference_no" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "next_attempt_at" TEXT,
    "last_error" TEXT,
    "provider_ref" TEXT,
    "created_at" TEXT NOT NULL,
    "created_by" TEXT,
    "sent_at" TEXT,
    CONSTRAINT "message_outbox_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ix_outbox_due" ON "message_outbox" ("status", "next_attempt_at");
CREATE INDEX "ix_outbox_created" ON "message_outbox" ("created_at");
CREATE INDEX "ix_outbox_reference" ON "message_outbox" ("reference_type", "reference_no");

-- The dispatcher runs every minute and moves no money: starts READY.
INSERT INTO "job_queue_entry" ("code", "description", "job_type", "run_every_minutes", "status", "next_run_at", "created_at", "created_by")
SELECT 'OUTBOX-DISPATCH', 'Delivers queued e-mails and SMS from the message outbox, retrying failures with back-off', 'OUTBOX_DISPATCH', 1, 'READY',
       to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'system'
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("code") DO NOTHING;

-- Permissions: whoever manages Users sees and manages the outbox (System Administrators are
-- is_system and need no rows).
INSERT INTO "permission_set_line" ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT l."role_id", 'PAGE', 'ADMIN_OUTBOX', 0, 0, 0, 0, 1
FROM "permission_set_line" l WHERE l."object_type" = 'PAGE' AND l."object_name" = 'ADMIN_USERS' AND l."execute_perm" = 1
ON CONFLICT ("role_id", "object_type", "object_name") DO NOTHING;
INSERT INTO "permission_set_line" ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT l."role_id", 'TABLE', 'message_outbox', 1, 1, 1, 1, 0
FROM "permission_set_line" l WHERE l."object_type" = 'PAGE' AND l."object_name" = 'ADMIN_USERS' AND l."execute_perm" = 1
ON CONFLICT ("role_id", "object_type", "object_name") DO NOTHING;
