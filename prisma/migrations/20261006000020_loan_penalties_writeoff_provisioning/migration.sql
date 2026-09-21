-- Loan penalties (unattended accrual), loan write-off (maker-checker) with recovery after write-off,
-- and monthly provisioning (IFRS 9 / SASRA-style allowance movement).

-- ---------------------------------------------------------------- Sacco Setup G/L accounts
ALTER TABLE "organisation"
  ADD COLUMN IF NOT EXISTS "loan_impairment_expense_account_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "loan_loss_allowance_account_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "loan_write_off_account_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "bad_debt_recovery_account_id" INTEGER;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_loan_impairment_expense_account_id_fkey"
  FOREIGN KEY ("loan_impairment_expense_account_id") REFERENCES "gl_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_loan_loss_allowance_account_id_fkey"
  FOREIGN KEY ("loan_loss_allowance_account_id") REFERENCES "gl_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_loan_write_off_account_id_fkey"
  FOREIGN KEY ("loan_write_off_account_id") REFERENCES "gl_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_bad_debt_recovery_account_id_fkey"
  FOREIGN KEY ("bad_debt_recovery_account_id") REFERENCES "gl_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Loan: write-off figures
ALTER TABLE "loan"
  ADD COLUMN IF NOT EXISTS "written_off_date" TEXT,
  ADD COLUMN IF NOT EXISTS "written_off_amount" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "recovered_after_write_off" BIGINT NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------- Penalties (lib/loanPenalties.ts)
CREATE TABLE "loan_penalty" (
    "id" SERIAL NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "schedule_id" INTEGER NOT NULL,
    -- calendar month charged, 'YYYY-MM'
    "period" TEXT NOT NULL,
    "base_amount" BIGINT NOT NULL DEFAULT 0,
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "charged_at" TEXT NOT NULL,
    "charged_by" TEXT,
    "waived_at" TEXT,
    "waived_by" TEXT,
    "waive_reason" TEXT,
    "waived_amount" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "loan_penalty_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loan_penalty_schedule_id_period_key" UNIQUE ("schedule_id", "period")
);
CREATE INDEX "ix_loan_penalty_loan" ON "loan_penalty"("loan_id");
ALTER TABLE "loan_penalty" ADD CONSTRAINT "loan_penalty_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_penalty" ADD CONSTRAINT "loan_penalty_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "loan_schedule"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Write-off (lib/loanWriteOffs.ts)
CREATE TABLE "loan_write_off" (
    "no" TEXT NOT NULL,
    "member_id" INTEGER NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "posting_date" TEXT NOT NULL,
    "principal" BIGINT NOT NULL DEFAULT 0,
    "interest" BIGINT NOT NULL DEFAULT 0,
    "penalty" BIGINT NOT NULL DEFAULT 0,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "decision_reason" TEXT,
    "posted" BOOLEAN NOT NULL DEFAULT false,
    "posted_at" TEXT,
    "posted_by" TEXT,
    "journal_id" INTEGER,
    "created_at" TEXT,
    "created_by" TEXT,
    CONSTRAINT "loan_write_off_pkey" PRIMARY KEY ("no")
);
CREATE INDEX "ix_loan_write_off_loan" ON "loan_write_off"("loan_id");
CREATE INDEX "ix_loan_write_off_status" ON "loan_write_off"("status");
ALTER TABLE "loan_write_off" ADD CONSTRAINT "loan_write_off_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_write_off" ADD CONSTRAINT "loan_write_off_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_write_off" ADD CONSTRAINT "loan_write_off_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Provisioning runs (lib/loanProvisioning.ts)
CREATE TABLE "loan_provision_run" (
    "id" SERIAL NOT NULL,
    "period" TEXT NOT NULL,
    "as_of" TEXT NOT NULL,
    "required" BIGINT NOT NULL DEFAULT 0,
    "previous" BIGINT NOT NULL DEFAULT 0,
    "movement" BIGINT NOT NULL DEFAULT 0,
    "breakdown" TEXT,
    "journal_id" INTEGER,
    "run_at" TEXT NOT NULL,
    "run_by" TEXT,
    CONSTRAINT "loan_provision_run_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loan_provision_run_period_key" UNIQUE ("period")
);
ALTER TABLE "loan_provision_run" ADD CONSTRAINT "loan_provision_run_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- No. Series
INSERT INTO "sequence" ("name", "prefix", "next_no", "width")
SELECT 'LOAN_WRITE_OFF', 'LWO', 1, 6 WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("name") DO NOTHING;
INSERT INTO "no_series" ("code", "description", "default_nos", "manual_nos", "date_order")
SELECT 'LOAN_WRITE_OFF', 'Loan Write-off No.', 1, 0, 0 WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("code") DO NOTHING;
INSERT INTO "no_series_line" ("series_code", "line_no", "starting_date", "starting_no", "increment_by_no", "open", "allow_gaps")
SELECT s.name, 10000, NULL, s.prefix || LPAD(s.next_no::text, s.width, '0'), 1, 1, 0
FROM "sequence" s WHERE s.name = 'LOAN_WRITE_OFF' AND EXISTS (SELECT 1 FROM "organisation")
  AND NOT EXISTS (SELECT 1 FROM "no_series_line" l WHERE l.series_code = s.name);
INSERT INTO "no_series_setup" ("document_code", "label", "category", "sort", "series_code")
SELECT 'LOAN_WRITE_OFF', 'Loan Write-off No.', 'Credit', 65, 'LOAN_WRITE_OFF' WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("document_code") DO NOTHING;

-- ---------------------------------------------------------------- Jobs
INSERT INTO "job_queue_entry" ("code", "description", "job_type", "run_every_minutes", "status", "next_run_at", "created_at", "created_by")
SELECT v.code, v.description, v.job_type, v.every, 'ON HOLD',
       to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'system'
FROM (VALUES
  ('LOAN-PENALTY-ACCRUAL', 'Charges each loan product''s monthly penalty rate on every overdue instalment, once per month', 'LOAN_PENALTY_ACCRUAL', 1440),
  ('LOAN-PROVISIONING',    'Posts the month''s loan-loss allowance movement from the risk classification',                  'LOAN_PROVISIONING',    1440)
) AS v(code, description, job_type, every)
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("code") DO NOTHING;

-- ---------------------------------------------------------------- Permissions
INSERT INTO "permission_set_line"
  ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT r.id, g.object_type, g.object_name, g.r, g.i, g.m, g.d, g.e
FROM "role" r
JOIN (VALUES
  ('Branch Manager',  'PAGE',  'LOAN_WRITE_OFFS',      0,0,0,0,1),
  ('Branch Manager',  'TABLE', 'loan_write_off',       1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan_penalty',         1,1,1,0,0),
  ('Branch Manager',  'TABLE', 'loan_provision_run',   1,1,0,0,0),
  ('Loans Officer',   'PAGE',  'LOAN_WRITE_OFFS',      0,0,0,0,1),
  ('Loans Officer',   'TABLE', 'loan_write_off',       1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan_penalty',         1,1,1,0,0),
  ('Finance Officer', 'PAGE',  'LOAN_WRITE_OFFS',      0,0,0,0,1),
  ('Finance Officer', 'TABLE', 'loan_write_off',       1,0,1,0,0),
  ('Finance Officer', 'TABLE', 'loan_provision_run',   1,1,0,0,0),
  ('Internal Auditor','PAGE',  'LOAN_WRITE_OFFS',      0,0,0,0,1),
  ('Internal Auditor','TABLE', 'loan_write_off',       1,0,0,0,0),
  ('Internal Auditor','TABLE', 'loan_penalty',         1,0,0,0,0),
  ('Internal Auditor','TABLE', 'loan_provision_run',   1,0,0,0,0)
) AS g(role_name, object_type, object_name, r, i, m, d, e) ON g.role_name = r.name
ON CONFLICT ("role_id", "object_type", "object_name") DO UPDATE SET
  "read_perm"    = GREATEST("permission_set_line"."read_perm",    EXCLUDED."read_perm"),
  "insert_perm"  = GREATEST("permission_set_line"."insert_perm",  EXCLUDED."insert_perm"),
  "modify_perm"  = GREATEST("permission_set_line"."modify_perm",  EXCLUDED."modify_perm"),
  "delete_perm"  = GREATEST("permission_set_line"."delete_perm",  EXCLUDED."delete_perm"),
  "execute_perm" = GREATEST("permission_set_line"."execute_perm", EXCLUDED."execute_perm");
