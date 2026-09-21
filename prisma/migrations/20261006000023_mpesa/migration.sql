-- M-Pesa (Daraja): STK push requests, paybill (C2B) receipts, their matching to member accounts
-- and loans, and the posting each one produced.

-- ---------------------------------------------------------------- Sacco Setup
-- The bank account that holds the paybill float — its G/L is debited by every M-Pesa receipt.
ALTER TABLE "organisation" ADD COLUMN IF NOT EXISTS "mpesa_bank_account_id" INTEGER;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_mpesa_bank_account_id_fkey"
  FOREIGN KEY ("mpesa_bank_account_id") REFERENCES "bank_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- M-Pesa transactions (lib/mpesa)
CREATE TABLE "mpesa_transaction" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "phone" TEXT,
    "payer_name" TEXT,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "account_reference" TEXT,
    "description" TEXT,
    "mpesa_receipt" TEXT,
    "transaction_time" TEXT,
    "merchant_request_id" TEXT,
    "checkout_request_id" TEXT,
    "result_code" TEXT,
    "result_desc" TEXT,
    "raw_payload" TEXT,
    "member_id" INTEGER,
    "savings_account_id" INTEGER,
    "loan_id" INTEGER,
    "match_note" TEXT,
    "journal_id" INTEGER,
    "posted_at" TEXT,
    "posted_by" TEXT,
    "created_at" TEXT NOT NULL,
    "created_by" TEXT,
    CONSTRAINT "mpesa_transaction_pkey" PRIMARY KEY ("id")
);
-- A receipt number is Safaricom's own idempotency key: a replayed confirmation must not post twice.
CREATE UNIQUE INDEX "ux_mpesa_receipt" ON "mpesa_transaction"("mpesa_receipt") WHERE "mpesa_receipt" IS NOT NULL;
CREATE UNIQUE INDEX "ux_mpesa_checkout" ON "mpesa_transaction"("checkout_request_id") WHERE "checkout_request_id" IS NOT NULL;
CREATE INDEX "ix_mpesa_status" ON "mpesa_transaction"("status", "created_at");
CREATE INDEX "ix_mpesa_member" ON "mpesa_transaction"("member_id");
ALTER TABLE "mpesa_transaction" ADD CONSTRAINT "mpesa_transaction_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "mpesa_transaction" ADD CONSTRAINT "mpesa_transaction_savings_account_id_fkey" FOREIGN KEY ("savings_account_id") REFERENCES "savings_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "mpesa_transaction" ADD CONSTRAINT "mpesa_transaction_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loan"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "mpesa_transaction" ADD CONSTRAINT "mpesa_transaction_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Job: chase STK pushes whose callback never came
INSERT INTO "job_queue_entry" ("code", "description", "job_type", "run_every_minutes", "status", "next_run_at", "created_at", "created_by")
SELECT 'MPESA-STK-QUERY', 'Asks M-Pesa for the outcome of payment requests whose callback has not arrived', 'MPESA_STK_QUERY', 5, 'READY',
       to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'system'
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("code") DO NOTHING;

-- ---------------------------------------------------------------- Permissions
INSERT INTO "permission_set_line"
  ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT r.id, g.object_type, g.object_name, g.r, g.i, g.m, g.d, g.e
FROM "role" r
JOIN (VALUES
  ('Branch Manager',  'PAGE',  'MPESA',              0,0,0,0,1),
  ('Branch Manager',  'TABLE', 'mpesa_transaction',  1,1,1,0,0),
  ('Teller',          'PAGE',  'MPESA',              0,0,0,0,1),
  ('Teller',          'TABLE', 'mpesa_transaction',  1,1,1,0,0),
  ('FOSA Officer',    'PAGE',  'MPESA',              0,0,0,0,1),
  ('FOSA Officer',    'TABLE', 'mpesa_transaction',  1,1,1,0,0),
  ('Finance Officer', 'PAGE',  'MPESA',              0,0,0,0,1),
  ('Finance Officer', 'TABLE', 'mpesa_transaction',  1,1,1,0,0),
  ('Finance Manager', 'PAGE',  'MPESA',              0,0,0,0,1),
  ('Finance Manager', 'TABLE', 'mpesa_transaction',  1,0,1,0,0),
  ('Internal Auditor','PAGE',  'MPESA',              0,0,0,0,1),
  ('Internal Auditor','TABLE', 'mpesa_transaction',  1,0,0,0,0)
) AS g(role_name, object_type, object_name, r, i, m, d, e) ON g.role_name = r.name
ON CONFLICT ("role_id", "object_type", "object_name") DO UPDATE SET
  "read_perm"    = GREATEST("permission_set_line"."read_perm",    EXCLUDED."read_perm"),
  "insert_perm"  = GREATEST("permission_set_line"."insert_perm",  EXCLUDED."insert_perm"),
  "modify_perm"  = GREATEST("permission_set_line"."modify_perm",  EXCLUDED."modify_perm"),
  "delete_perm"  = GREATEST("permission_set_line"."delete_perm",  EXCLUDED."delete_perm"),
  "execute_perm" = GREATEST("permission_set_line"."execute_perm", EXCLUDED."execute_perm");

-- ---------------------------------------------------------------- Loan Repayments (from FOSA) for the FOSA roles
-- The AL keeps Loan Repayments in the FOSA area: a member pays their loans out of their FOSA
-- savings at the counter. The FOSA Officer role gets the same rights the Teller already holds.
INSERT INTO "permission_set_line"
  ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT r.id, g.object_type, g.object_name, g.r, g.i, g.m, g.d, g.e
FROM "role" r
JOIN (VALUES
  ('FOSA Officer', 'PAGE',  'LOAN_REPAYMENTS',     0,0,0,0,1),
  ('FOSA Officer', 'TABLE', 'loan_repayment',      1,1,1,1,0),
  ('FOSA Officer', 'TABLE', 'loan_repayment_line', 1,1,1,1,0),
  ('FOSA Officer', 'TABLE', 'savings_account',     1,0,1,0,0),
  ('FOSA Officer', 'TABLE', 'loan',                1,0,1,0,0),
  ('FOSA Officer', 'TABLE', 'loan_schedule',       1,0,1,0,0),
  ('FOSA Officer', 'TABLE', 'journal',             1,1,0,0,0),
  ('FOSA Officer', 'TABLE', 'journal_line',        1,1,0,0,0),
  ('FOSA Officer', 'TABLE', 'txn',                 1,1,0,0,0)
) AS g(role_name, object_type, object_name, r, i, m, d, e) ON g.role_name = r.name
ON CONFLICT ("role_id", "object_type", "object_name") DO UPDATE SET
  "read_perm"    = GREATEST("permission_set_line"."read_perm",    EXCLUDED."read_perm"),
  "insert_perm"  = GREATEST("permission_set_line"."insert_perm",  EXCLUDED."insert_perm"),
  "modify_perm"  = GREATEST("permission_set_line"."modify_perm",  EXCLUDED."modify_perm"),
  "delete_perm"  = GREATEST("permission_set_line"."delete_perm",  EXCLUDED."delete_perm"),
  "execute_perm" = GREATEST("permission_set_line"."execute_perm", EXCLUDED."execute_perm");
