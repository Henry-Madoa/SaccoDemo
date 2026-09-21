-- Loan Repayment, Loan Moratorium / Restructure, Defaulter (Demand) Notices and Loan Recovery —
-- ported from the CBS AL:
--   Loan Repayment    Tab52204116/117, Pag52204195-197, Cod52204008.PostLoanRepayment
--   Loan Moratorium   Tab52204142, Enum52204031, Pag52204227-228, Cod52204008.PostLoanMoratorium /
--                     PostLoanRestructure
--   Defaulter Notice  Tab52204032/033, Pag52204052-054, Rep52204055-057, Cod52204008.PopulateDefaulters /
--                     SendNotice
--   Loan Recovery     Tab52204057/086/105, Pag52204151-153/184, Cod52204008.PopulateGuarantorRatios /
--                     PostLoanRecovery

-- ---------------------------------------------------------------- Sacco Setup (General Ledger Setup)
ALTER TABLE "organisation"
  ADD COLUMN IF NOT EXISTS "loan_repayment_charge_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "defaulter_loan_product_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "credit_department_email" TEXT,
  -- Company Information "Signature" (AL CompanyInformation.Signature): the CEO's signature every
  -- demand notice is signed with, and the name printed under it.
  ADD COLUMN IF NOT EXISTS "ceo_signature" TEXT,
  ADD COLUMN IF NOT EXISTS "ceo_name" TEXT;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_loan_repayment_charge_id_fkey"
  FOREIGN KEY ("loan_repayment_charge_id") REFERENCES "transaction_charge"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_defaulter_loan_product_id_fkey"
  FOREIGN KEY ("defaulter_loan_product_id") REFERENCES "loan_product"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Loans (Tab52204014 moratorium fields)
ALTER TABLE "loan"
  ADD COLUMN IF NOT EXISTS "moratorium_start_date" TEXT,
  ADD COLUMN IF NOT EXISTS "moratorium_end_date" TEXT,
  ADD COLUMN IF NOT EXISTS "new_installment" BIGINT,
  ADD COLUMN IF NOT EXISTS "restructured" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "recovered_from_loan_id" INTEGER;
ALTER TABLE "loan" ADD CONSTRAINT "loan_recovered_from_loan_id_fkey"
  FOREIGN KEY ("recovered_from_loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- The schedule a moratorium/restructure replaced — AL renames the old rows to "<Loan No>_V<n>";
-- here they move to their own table, keyed by the document that superseded them.
CREATE TABLE "loan_schedule_archive" (
    "id" SERIAL NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "moratorium_no" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "installment_no" INTEGER NOT NULL,
    "due_date" TEXT NOT NULL,
    "opening_balance" BIGINT NOT NULL DEFAULT 0,
    "principal_due" BIGINT NOT NULL DEFAULT 0,
    "interest_due" BIGINT NOT NULL DEFAULT 0,
    "principal_paid" BIGINT NOT NULL DEFAULT 0,
    "interest_paid" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DUE',
    "archived_at" TEXT NOT NULL,
    CONSTRAINT "loan_schedule_archive_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ix_lsa_loan" ON "loan_schedule_archive"("loan_id", "version", "installment_no");
ALTER TABLE "loan_schedule_archive" ADD CONSTRAINT "loan_schedule_archive_loan_id_fkey"
  FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Loan Repayment (Tab52204116 / 117)
CREATE TABLE "loan_repayment" (
    "no" TEXT NOT NULL,
    "member_id" INTEGER NOT NULL,
    "savings_account_id" INTEGER NOT NULL,
    "posting_date" TEXT NOT NULL,
    "available_balance" BIGINT NOT NULL DEFAULT 0,
    "description" TEXT,
    "posted" BOOLEAN NOT NULL DEFAULT false,
    "posted_at" TEXT,
    "posted_by" TEXT,
    "created_at" TEXT,
    "created_by" TEXT,
    CONSTRAINT "loan_repayment_pkey" PRIMARY KEY ("no")
);
CREATE INDEX "ix_loan_repayment_member" ON "loan_repayment"("member_id");
CREATE INDEX "ix_loan_repayment_posted" ON "loan_repayment"("posted");
ALTER TABLE "loan_repayment" ADD CONSTRAINT "loan_repayment_member_id_fkey"
  FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_repayment" ADD CONSTRAINT "loan_repayment_savings_account_id_fkey"
  FOREIGN KEY ("savings_account_id") REFERENCES "savings_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE "loan_repayment_line" (
    "id" SERIAL NOT NULL,
    "repayment_no" TEXT NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "penalty_balance" BIGINT NOT NULL DEFAULT 0,
    "interest_balance" BIGINT NOT NULL DEFAULT 0,
    "principal_balance" BIGINT NOT NULL DEFAULT 0,
    "loan_balance" BIGINT NOT NULL DEFAULT 0,
    "payment_amount" BIGINT NOT NULL DEFAULT 0,
    "charge_id" INTEGER,
    "charge_amount" BIGINT NOT NULL DEFAULT 0,
    "journal_id" INTEGER,
    "charge_journal_id" INTEGER,
    CONSTRAINT "loan_repayment_line_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loan_repayment_line_repayment_no_loan_id_key" UNIQUE ("repayment_no", "loan_id")
);
CREATE INDEX "ix_loan_repayment_line_loan" ON "loan_repayment_line"("loan_id");
ALTER TABLE "loan_repayment_line" ADD CONSTRAINT "loan_repayment_line_repayment_no_fkey"
  FOREIGN KEY ("repayment_no") REFERENCES "loan_repayment"("no") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "loan_repayment_line" ADD CONSTRAINT "loan_repayment_line_loan_id_fkey"
  FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_repayment_line" ADD CONSTRAINT "loan_repayment_line_charge_id_fkey"
  FOREIGN KEY ("charge_id") REFERENCES "transaction_charge"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_repayment_line" ADD CONSTRAINT "loan_repayment_line_journal_id_fkey"
  FOREIGN KEY ("journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_repayment_line" ADD CONSTRAINT "loan_repayment_line_charge_journal_id_fkey"
  FOREIGN KEY ("charge_journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Loan Moratorium (Tab52204142)
CREATE TABLE "loan_moratorium" (
    "no" TEXT NOT NULL,
    "member_id" INTEGER NOT NULL,
    "loan_id" INTEGER NOT NULL,
    -- 'RESTRUCTURE' | 'PRINCIPAL' | 'INTEREST' | 'FULL'  (Enum52204031 Moratorium Types)
    "type" TEXT NOT NULL DEFAULT 'RESTRUCTURE',
    "current_principal_balance" BIGINT NOT NULL DEFAULT 0,
    "monthly_installment" BIGINT NOT NULL DEFAULT 0,
    "repayment_period" INTEGER NOT NULL DEFAULT 0,
    "loan_repayment_end_date" TEXT,
    "moratorium_date" TEXT,
    "moratorium_period" INTEGER NOT NULL DEFAULT 0,
    "moratorium_start_date" TEXT,
    "moratorium_end_date" TEXT,
    "remaining_installments" INTEGER NOT NULL DEFAULT 0,
    "restructure_date" TEXT,
    "repayment_start_date" TEXT,
    "installments" INTEGER NOT NULL DEFAULT 0,
    "repayment_end_date" TEXT,
    "new_monthly_installment" BIGINT NOT NULL DEFAULT 0,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "decision_reason" TEXT,
    "posted" BOOLEAN NOT NULL DEFAULT false,
    "posted_at" TEXT,
    "posted_by" TEXT,
    "created_at" TEXT,
    "created_by" TEXT,
    CONSTRAINT "loan_moratorium_pkey" PRIMARY KEY ("no")
);
CREATE INDEX "ix_loan_moratorium_member_loan" ON "loan_moratorium"("member_id", "loan_id");
CREATE INDEX "ix_loan_moratorium_status" ON "loan_moratorium"("status");
ALTER TABLE "loan_moratorium" ADD CONSTRAINT "loan_moratorium_member_id_fkey"
  FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_moratorium" ADD CONSTRAINT "loan_moratorium_loan_id_fkey"
  FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Defaulter Notice (Tab52204032 / 033)
CREATE TABLE "defaulter_notice" (
    "no" TEXT NOT NULL,
    "notice_date" TEXT NOT NULL,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "first_notice_sent_at" TEXT,
    "second_notice_sent_at" TEXT,
    "third_notice_sent_at" TEXT,
    "created_at" TEXT,
    "created_by" TEXT,
    CONSTRAINT "defaulter_notice_pkey" PRIMARY KEY ("no")
);

CREATE TABLE "defaulter_notice_line" (
    "id" SERIAL NOT NULL,
    "notice_no" TEXT NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "member_id" INTEGER NOT NULL,
    "total_arrears" BIGINT NOT NULL DEFAULT 0,
    "loan_balance" BIGINT NOT NULL DEFAULT 0,
    "defaulted_days" INTEGER NOT NULL DEFAULT 0,
    "defaulted_installments" INTEGER NOT NULL DEFAULT 0,
    -- '1ST' | '2ND' | '3RD'
    "notice_type" TEXT NOT NULL,
    "email" TEXT,
    "self_guarantee" BOOLEAN NOT NULL DEFAULT false,
    "skip" BOOLEAN NOT NULL DEFAULT false,
    "skip_reason" TEXT,
    "notified" BOOLEAN NOT NULL DEFAULT false,
    "notified_at" TEXT,
    "notified_to" TEXT,
    CONSTRAINT "defaulter_notice_line_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "defaulter_notice_line_notice_no_loan_id_key" UNIQUE ("notice_no", "loan_id")
);
CREATE INDEX "ix_dnl_loan" ON "defaulter_notice_line"("loan_id");
CREATE INDEX "ix_dnl_member" ON "defaulter_notice_line"("member_id");
ALTER TABLE "defaulter_notice_line" ADD CONSTRAINT "defaulter_notice_line_notice_no_fkey"
  FOREIGN KEY ("notice_no") REFERENCES "defaulter_notice"("no") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "defaulter_notice_line" ADD CONSTRAINT "defaulter_notice_line_loan_id_fkey"
  FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "defaulter_notice_line" ADD CONSTRAINT "defaulter_notice_line_member_id_fkey"
  FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Loan Recovery (Tab52204057 / 105 / 086)
CREATE TABLE "loan_recovery" (
    "no" TEXT NOT NULL,
    "member_id" INTEGER NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "posting_date" TEXT NOT NULL,
    "loan_balance" BIGINT NOT NULL DEFAULT 0,
    "accrued_interest" BIGINT NOT NULL DEFAULT 0,
    "total_recoverable" BIGINT NOT NULL DEFAULT 0,
    "member_deposits" BIGINT NOT NULL DEFAULT 0,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "decision_reason" TEXT,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "processed_at" TEXT,
    "processed_by" TEXT,
    "journal_id" INTEGER,
    "recovered_amount" BIGINT NOT NULL DEFAULT 0,
    "created_at" TEXT,
    "created_by" TEXT,
    CONSTRAINT "loan_recovery_pkey" PRIMARY KEY ("no")
);
CREATE INDEX "ix_loan_recovery_member_loan" ON "loan_recovery"("member_id", "loan_id");
CREATE INDEX "ix_loan_recovery_status" ON "loan_recovery"("status");
ALTER TABLE "loan_recovery" ADD CONSTRAINT "loan_recovery_member_id_fkey"
  FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_recovery" ADD CONSTRAINT "loan_recovery_loan_id_fkey"
  FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_recovery" ADD CONSTRAINT "loan_recovery_journal_id_fkey"
  FOREIGN KEY ("journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- The defaulter's own deposit accounts the recovery draws on (Tab52204105 "Loan Recovey Accounts").
CREATE TABLE "loan_recovery_account" (
    "id" SERIAL NOT NULL,
    "recovery_no" TEXT NOT NULL,
    "savings_account_id" INTEGER NOT NULL,
    "current_balance" BIGINT NOT NULL DEFAULT 0,
    "recovery_amount" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "loan_recovery_account_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loan_recovery_account_recovery_no_savings_account_id_key" UNIQUE ("recovery_no", "savings_account_id")
);
ALTER TABLE "loan_recovery_account" ADD CONSTRAINT "loan_recovery_account_recovery_no_fkey"
  FOREIGN KEY ("recovery_no") REFERENCES "loan_recovery"("no") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "loan_recovery_account" ADD CONSTRAINT "loan_recovery_account_savings_account_id_fkey"
  FOREIGN KEY ("savings_account_id") REFERENCES "savings_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- The guarantors it falls on (Tab52204086 "Loan Recovery Lines"): from their deposits, or as a
-- Guarantor Liability Loan raised on them.
CREATE TABLE "loan_recovery_line" (
    "id" SERIAL NOT NULL,
    "recovery_no" TEXT NOT NULL,
    "member_id" INTEGER NOT NULL,
    "member_deposits" BIGINT NOT NULL DEFAULT 0,
    "outstanding_guarantee" BIGINT NOT NULL DEFAULT 0,
    -- 'DEPOSITS' | 'GUARANTOR_LIABILITY_LOAN'
    "recovery_type" TEXT NOT NULL DEFAULT 'GUARANTOR_LIABILITY_LOAN',
    "recovery_amount" BIGINT NOT NULL DEFAULT 0,
    "product_id" INTEGER,
    "savings_account_id" INTEGER,
    "created_loan_id" INTEGER,
    CONSTRAINT "loan_recovery_line_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loan_recovery_line_recovery_no_member_id_key" UNIQUE ("recovery_no", "member_id")
);
ALTER TABLE "loan_recovery_line" ADD CONSTRAINT "loan_recovery_line_recovery_no_fkey"
  FOREIGN KEY ("recovery_no") REFERENCES "loan_recovery"("no") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "loan_recovery_line" ADD CONSTRAINT "loan_recovery_line_member_id_fkey"
  FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_recovery_line" ADD CONSTRAINT "loan_recovery_line_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "loan_product"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_recovery_line" ADD CONSTRAINT "loan_recovery_line_created_loan_id_fkey"
  FOREIGN KEY ("created_loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Document number sequences (No. Series)
INSERT INTO "sequence" ("name", "prefix", "next_no", "width")
SELECT v.name, v.prefix, 1, 6 FROM (VALUES
  ('LOAN_REPAYMENT', 'LRP'), ('LOAN_MORATORIUM', 'LMR'), ('DEFAULTER_NOTICE', 'DFN'), ('LOAN_RECOVERY', 'LRC')) AS v(name, prefix)
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("name") DO NOTHING;
INSERT INTO "no_series" ("code", "description", "default_nos", "manual_nos", "date_order")
SELECT v.code, v.label, 1, 0, 0 FROM (VALUES
  ('LOAN_REPAYMENT', 'Loan Repayment No.'), ('LOAN_MORATORIUM', 'Loan Moratorium No.'),
  ('DEFAULTER_NOTICE', 'Demand Notice No.'), ('LOAN_RECOVERY', 'Loan Recovery No.')) AS v(code, label)
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("code") DO NOTHING;
INSERT INTO "no_series_line" ("series_code", "line_no", "starting_date", "starting_no", "increment_by_no", "open", "allow_gaps")
SELECT s.name, 10000, NULL, s.prefix || LPAD(s.next_no::text, s.width, '0'), 1, 1, 0
FROM "sequence" s WHERE s.name IN ('LOAN_REPAYMENT', 'LOAN_MORATORIUM', 'DEFAULTER_NOTICE', 'LOAN_RECOVERY') AND EXISTS (SELECT 1 FROM "organisation")
  AND NOT EXISTS (SELECT 1 FROM "no_series_line" l WHERE l.series_code = s.name);
INSERT INTO "no_series_setup" ("document_code", "label", "category", "sort", "series_code")
SELECT v.code, v.label, 'Credit', v.sort, v.code
FROM (VALUES ('LOAN_REPAYMENT', 'Loan Repayment No.', 61), ('LOAN_MORATORIUM', 'Loan Moratorium No.', 62),
             ('DEFAULTER_NOTICE', 'Demand Notice No.', 63), ('LOAN_RECOVERY', 'Loan Recovery No.', 64)) AS v(code, label, sort)
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("document_code") DO NOTHING;

-- ---------------------------------------------------------------- Permission backfill (see lib/seed.ts ROLES)
INSERT INTO "permission_set_line"
  ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT r.id, g.object_type, g.object_name, g.r, g.i, g.m, g.d, g.e
FROM "role" r
JOIN (VALUES
  ('Branch Manager',  'PAGE',  'LOAN_REPAYMENTS',        0,0,0,0,1),
  ('Branch Manager',  'PAGE',  'LOAN_MORATORIUMS',       0,0,0,0,1),
  ('Branch Manager',  'PAGE',  'DEFAULTER_NOTICES',      0,0,0,0,1),
  ('Branch Manager',  'PAGE',  'LOAN_RECOVERIES',        0,0,0,0,1),
  ('Branch Manager',  'TABLE', 'loan_repayment',         1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan_repayment_line',    1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan_moratorium',        1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan_schedule',          1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'defaulter_notice',       1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'defaulter_notice_line',  1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan_recovery',          1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan_recovery_account',  1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan_recovery_line',     1,1,1,1,0),
  ('Branch Manager',  'TABLE', 'loan',                   1,1,1,0,0),
  ('Branch Manager',  'TABLE', 'savings_account',        0,0,1,0,0),
  ('Branch Manager',  'TABLE', 'loan_schedule_archive',  0,1,0,0,0),
  ('Branch Manager',  'TABLE', 'journal',                0,1,0,0,0),
  ('Branch Manager',  'TABLE', 'journal_line',           0,1,0,0,0),
  ('Branch Manager',  'TABLE', 'txn',                    0,1,0,0,0),
  ('Branch Manager',  'TABLE', 'workflow_task',          0,1,1,0,0),
  ('Loans Officer',   'PAGE',  'LOAN_REPAYMENTS',        0,0,0,0,1),
  ('Loans Officer',   'PAGE',  'LOAN_MORATORIUMS',       0,0,0,0,1),
  ('Loans Officer',   'PAGE',  'DEFAULTER_NOTICES',      0,0,0,0,1),
  ('Loans Officer',   'PAGE',  'LOAN_RECOVERIES',        0,0,0,0,1),
  ('Loans Officer',   'TABLE', 'loan_repayment',         1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan_repayment_line',    1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan_moratorium',        1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'defaulter_notice',       1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'defaulter_notice_line',  1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan_recovery',          1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan_recovery_account',  1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan_recovery_line',     1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan',                   1,1,1,0,0),
  ('Loans Officer',   'TABLE', 'loan_schedule',          1,1,1,1,0),
  ('Loans Officer',   'TABLE', 'loan_schedule_archive',  0,1,0,0,0),
  ('Loans Officer',   'TABLE', 'savings_account',        0,0,1,0,0),
  ('Loans Officer',   'TABLE', 'journal',                0,1,0,0,0),
  ('Loans Officer',   'TABLE', 'journal_line',           0,1,0,0,0),
  ('Loans Officer',   'TABLE', 'txn',                    0,1,0,0,0),
  ('Loans Officer',   'TABLE', 'workflow_task',          0,1,1,0,0),
  ('Teller',          'PAGE',  'LOAN_REPAYMENTS',        0,0,0,0,1),
  ('Teller',          'TABLE', 'loan_repayment',         1,1,1,1,0),
  ('Teller',          'TABLE', 'loan_repayment_line',    1,1,1,1,0),
  ('Teller',          'TABLE', 'savings_account',        0,0,1,0,0),
  ('Finance Officer', 'PAGE',  'LOAN_REPAYMENTS',        0,0,0,0,1),
  ('Finance Officer', 'PAGE',  'LOAN_RECOVERIES',        0,0,0,0,1),
  ('Finance Officer', 'TABLE', 'loan_repayment',         1,1,1,1,0),
  ('Finance Officer', 'TABLE', 'loan_repayment_line',    1,1,1,1,0),
  ('Finance Officer', 'TABLE', 'loan_recovery',          1,0,1,0,0),
  ('Finance Officer', 'TABLE', 'loan_recovery_account',  1,0,0,0,0),
  ('Finance Officer', 'TABLE', 'loan_recovery_line',     1,0,0,0,0),
  ('Internal Auditor','PAGE',  'LOAN_REPAYMENTS',        0,0,0,0,1),
  ('Internal Auditor','PAGE',  'LOAN_MORATORIUMS',       0,0,0,0,1),
  ('Internal Auditor','PAGE',  'DEFAULTER_NOTICES',      0,0,0,0,1),
  ('Internal Auditor','PAGE',  'LOAN_RECOVERIES',        0,0,0,0,1),
  ('Internal Auditor','TABLE', 'loan_repayment',         1,0,0,0,0),
  ('Internal Auditor','TABLE', 'loan_repayment_line',    1,0,0,0,0),
  ('Internal Auditor','TABLE', 'loan_moratorium',        1,0,0,0,0),
  ('Internal Auditor','TABLE', 'defaulter_notice',       1,0,0,0,0),
  ('Internal Auditor','TABLE', 'defaulter_notice_line',  1,0,0,0,0),
  ('Internal Auditor','TABLE', 'loan_recovery',          1,0,0,0,0),
  ('Internal Auditor','TABLE', 'loan_recovery_account',  1,0,0,0,0),
  ('Internal Auditor','TABLE', 'loan_recovery_line',     1,0,0,0,0)
) AS g(role_name, object_type, object_name, r, i, m, d, e) ON g.role_name = r.name
ON CONFLICT ("role_id", "object_type", "object_name") DO UPDATE SET
  "read_perm"    = GREATEST("permission_set_line"."read_perm",    EXCLUDED."read_perm"),
  "insert_perm"  = GREATEST("permission_set_line"."insert_perm",  EXCLUDED."insert_perm"),
  "modify_perm"  = GREATEST("permission_set_line"."modify_perm",  EXCLUDED."modify_perm"),
  "delete_perm"  = GREATEST("permission_set_line"."delete_perm",  EXCLUDED."delete_perm"),
  "execute_perm" = GREATEST("permission_set_line"."execute_perm", EXCLUDED."execute_perm");
