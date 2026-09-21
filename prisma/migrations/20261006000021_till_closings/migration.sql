-- Teller end-of-day: till closings (cash count vs system balance, variance posting, handover to
-- treasury) and the two Sacco Setup accounts a shortage / overage is booked to.

-- ---------------------------------------------------------------- Sacco Setup accounts
ALTER TABLE "organisation"
  ADD COLUMN IF NOT EXISTS "till_shortage_account_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "till_overage_account_id" INTEGER;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_till_shortage_account_id_fkey"
  FOREIGN KEY ("till_shortage_account_id") REFERENCES "gl_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_till_overage_account_id_fkey"
  FOREIGN KEY ("till_overage_account_id") REFERENCES "gl_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- Till closing (lib/tillClosings.ts)
CREATE TABLE "till_closing" (
    "no" TEXT NOT NULL,
    "closing_date" TEXT NOT NULL,
    "till_bank_account_id" INTEGER NOT NULL,
    "teller_username" TEXT NOT NULL,
    "treasury_bank_account_id" INTEGER,
    "opening_balance" BIGINT NOT NULL DEFAULT 0,
    "cash_in" BIGINT NOT NULL DEFAULT 0,
    "cash_out" BIGINT NOT NULL DEFAULT 0,
    "system_balance" BIGINT NOT NULL DEFAULT 0,
    "counted_amount" BIGINT NOT NULL DEFAULT 0,
    "variance" BIGINT NOT NULL DEFAULT 0,
    "variance_reason" TEXT,
    "return_to_treasury" BOOLEAN NOT NULL DEFAULT true,
    "returned_amount" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "decision_reason" TEXT,
    "posted" BOOLEAN NOT NULL DEFAULT false,
    "posted_at" TEXT,
    "posted_by" TEXT,
    "variance_journal_id" INTEGER,
    "handover_journal_id" INTEGER,
    "created_at" TEXT,
    "created_by" TEXT,
    CONSTRAINT "till_closing_pkey" PRIMARY KEY ("no")
);
CREATE INDEX "ix_till_closing_till_date" ON "till_closing"("till_bank_account_id", "closing_date");
CREATE INDEX "ix_till_closing_status" ON "till_closing"("status");
-- One posted closing per till per day.
CREATE UNIQUE INDEX "ux_till_closing_posted" ON "till_closing"("till_bank_account_id", "closing_date") WHERE "posted" = true;
ALTER TABLE "till_closing" ADD CONSTRAINT "till_closing_till_bank_account_id_fkey" FOREIGN KEY ("till_bank_account_id") REFERENCES "bank_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "till_closing" ADD CONSTRAINT "till_closing_treasury_bank_account_id_fkey" FOREIGN KEY ("treasury_bank_account_id") REFERENCES "bank_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "till_closing" ADD CONSTRAINT "till_closing_variance_journal_id_fkey" FOREIGN KEY ("variance_journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "till_closing" ADD CONSTRAINT "till_closing_handover_journal_id_fkey" FOREIGN KEY ("handover_journal_id") REFERENCES "journal"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------- No. Series
INSERT INTO "sequence" ("name", "prefix", "next_no", "width")
SELECT 'TILL_CLOSING', 'TCL', 1, 6 WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("name") DO NOTHING;
INSERT INTO "no_series" ("code", "description", "default_nos", "manual_nos", "date_order")
SELECT 'TILL_CLOSING', 'Till Closing No.', 1, 0, 0 WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("code") DO NOTHING;
INSERT INTO "no_series_line" ("series_code", "line_no", "starting_date", "starting_no", "increment_by_no", "open", "allow_gaps")
SELECT s.name, 10000, NULL, s.prefix || LPAD(s.next_no::text, s.width, '0'), 1, 1, 0
FROM "sequence" s WHERE s.name = 'TILL_CLOSING' AND EXISTS (SELECT 1 FROM "organisation")
  AND NOT EXISTS (SELECT 1 FROM "no_series_line" l WHERE l.series_code = s.name);
INSERT INTO "no_series_setup" ("document_code", "label", "category", "sort", "series_code")
SELECT 'TILL_CLOSING', 'Till Closing No.', 'FOSA', 30, 'TILL_CLOSING' WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("document_code") DO NOTHING;

-- ---------------------------------------------------------------- Permissions
INSERT INTO "permission_set_line"
  ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT r.id, g.object_type, g.object_name, g.r, g.i, g.m, g.d, g.e
FROM "role" r
JOIN (VALUES
  ('Branch Manager',  'PAGE',  'TILL_CLOSINGS',  0,0,0,0,1),
  ('Branch Manager',  'TABLE', 'till_closing',   1,1,1,1,0),
  ('Teller',          'PAGE',  'TILL_CLOSINGS',  0,0,0,0,1),
  ('Teller',          'TABLE', 'till_closing',   1,1,1,1,0),
  ('FOSA Officer',    'PAGE',  'TILL_CLOSINGS',  0,0,0,0,1),
  ('FOSA Officer',    'TABLE', 'till_closing',   1,1,1,1,0),
  ('Finance Officer', 'PAGE',  'TILL_CLOSINGS',  0,0,0,0,1),
  ('Finance Officer', 'TABLE', 'till_closing',   1,0,1,0,0),
  ('Finance Manager', 'PAGE',  'TILL_CLOSINGS',  0,0,0,0,1),
  ('Finance Manager', 'TABLE', 'till_closing',   1,0,1,0,0),
  ('Internal Auditor','PAGE',  'TILL_CLOSINGS',  0,0,0,0,1),
  ('Internal Auditor','TABLE', 'till_closing',   1,0,0,0,0)
) AS g(role_name, object_type, object_name, r, i, m, d, e) ON g.role_name = r.name
ON CONFLICT ("role_id", "object_type", "object_name") DO UPDATE SET
  "read_perm"    = GREATEST("permission_set_line"."read_perm",    EXCLUDED."read_perm"),
  "insert_perm"  = GREATEST("permission_set_line"."insert_perm",  EXCLUDED."insert_perm"),
  "modify_perm"  = GREATEST("permission_set_line"."modify_perm",  EXCLUDED."modify_perm"),
  "delete_perm"  = GREATEST("permission_set_line"."delete_perm",  EXCLUDED."delete_perm"),
  "execute_perm" = GREATEST("permission_set_line"."execute_perm", EXCLUDED."execute_perm");
