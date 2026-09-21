-- Versioned regulatory settings (lib/regulatory.ts): the loan classification bands, provision
-- rates and prudential limits the regulator prescribes, effective from a date — so a change in
-- the rules is a new version, the old figures stay reproducible, and the risk classification,
-- provisioning run and returns all read the version in force on the day.

CREATE TABLE "regulatory_config" (
    "id" SERIAL NOT NULL,
    "effective_from" TEXT NOT NULL,
    "description" TEXT,
    -- classification bands: the last day-in-arrears of each class (LOSS is everything beyond)
    "performing_max_days" INTEGER NOT NULL DEFAULT 30,
    "watch_max_days" INTEGER NOT NULL DEFAULT 180,
    "substandard_max_days" INTEGER NOT NULL DEFAULT 360,
    "doubtful_max_days" INTEGER NOT NULL DEFAULT 540,
    -- provision rates, percent of outstanding principal
    "performing_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "watch_rate" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "substandard_rate" DOUBLE PRECISION NOT NULL DEFAULT 25,
    "doubtful_rate" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "loss_rate" DOUBLE PRECISION NOT NULL DEFAULT 100,
    -- prudential limits, percent
    "core_capital_to_assets_min" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "institutional_capital_to_assets_min" DOUBLE PRECISION NOT NULL DEFAULT 8,
    "core_capital_to_deposits_min" DOUBLE PRECISION NOT NULL DEFAULT 8,
    "liquidity_min" DOUBLE PRECISION NOT NULL DEFAULT 15,
    "external_borrowing_to_assets_max" DOUBLE PRECISION NOT NULL DEFAULT 25,
    "single_borrower_to_core_capital_max" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "insider_lending_to_core_capital_max" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "created_at" TEXT NOT NULL,
    "created_by" TEXT,
    CONSTRAINT "regulatory_config_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "regulatory_config_effective_from_key" UNIQUE ("effective_from")
);

-- The rules the code has applied until now, as version 1 — so nothing changes on migration.
INSERT INTO "regulatory_config" ("effective_from", "description", "created_at", "created_by")
SELECT '2000-01-01', 'Deposit-Taking SACCO regulations — classification bands and provision rates as applied before versioning',
       to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'system'
WHERE EXISTS (SELECT 1 FROM "organisation") ON CONFLICT ("effective_from") DO NOTHING;

-- What each G/L account counts as in the prudential returns (lib/regulatory.ts PRUDENTIAL_CLASSES).
-- NULL = derived from the account's type and links (equity = core capital, bank/cash = liquid,
-- member deposit control accounts = deposits); set it where the derivation is wrong or silent
-- (external borrowings have no link to derive from).
ALTER TABLE "gl_account" ADD COLUMN IF NOT EXISTS "prudential_class" TEXT;

-- Permissions: the settings sit in Setup Pool → Credit beside the sectors; the returns under Credit reports.
INSERT INTO "permission_set_line"
  ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT r.id, g.object_type, g.object_name, g.r, g.i, g.m, g.d, g.e
FROM "role" r
JOIN (VALUES
  ('Branch Manager',  'PAGE',  'CREDIT_REPORTS',     0,0,0,0,1),
  ('Loans Officer',   'PAGE',  'CREDIT_REPORTS',     0,0,0,0,1),
  ('Credit Officer',  'PAGE',  'CREDIT_REPORTS',     0,0,0,0,1),
  ('Finance Officer', 'PAGE',  'CREDIT_REPORTS',     0,0,0,0,1),
  ('Finance Manager', 'PAGE',  'CREDIT_REPORTS',     0,0,0,0,1),
  ('Internal Auditor','PAGE',  'CREDIT_REPORTS',     0,0,0,0,1),
  ('Finance Manager', 'PAGE',  'ADMIN_POOL_REGULATORY', 0,0,0,0,1),
  ('Finance Manager', 'TABLE', 'regulatory_config',  1,1,0,1,0),
  ('Internal Auditor','TABLE', 'regulatory_config',  1,0,0,0,0)
) AS g(role_name, object_type, object_name, r, i, m, d, e) ON g.role_name = r.name
ON CONFLICT ("role_id", "object_type", "object_name") DO UPDATE SET
  "read_perm"    = GREATEST("permission_set_line"."read_perm",    EXCLUDED."read_perm"),
  "insert_perm"  = GREATEST("permission_set_line"."insert_perm",  EXCLUDED."insert_perm"),
  "modify_perm"  = GREATEST("permission_set_line"."modify_perm",  EXCLUDED."modify_perm"),
  "delete_perm"  = GREATEST("permission_set_line"."delete_perm",  EXCLUDED."delete_perm"),
  "execute_perm" = GREATEST("permission_set_line"."execute_perm", EXCLUDED."execute_perm");
-- Everyone who can read loans can read regulatory_config (the reports need it).
INSERT INTO "permission_set_line" ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT l."role_id", 'TABLE', 'regulatory_config', 1, 0, 0, 0, 0
FROM "permission_set_line" l WHERE l."object_type" = 'TABLE' AND l."object_name" = 'loan' AND l."read_perm" = 1
ON CONFLICT ("role_id", "object_type", "object_name") DO NOTHING;
