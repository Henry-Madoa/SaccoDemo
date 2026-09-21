-- G/L budgets (lib/glBudgets.ts): a named budget holds an amount per account per month;
-- Financial Reports' column layouts can read Budget Entries beside actual entries.

CREATE TABLE "gl_budget_name" (
    "name" TEXT NOT NULL,
    "description" TEXT,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TEXT NOT NULL,
    "created_by" TEXT,
    CONSTRAINT "gl_budget_name_pkey" PRIMARY KEY ("name")
);

CREATE TABLE "gl_budget_entry" (
    "id" SERIAL NOT NULL,
    "budget_name" TEXT NOT NULL,
    "gl_account_id" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "description" TEXT,
    "global_dimension_1_id" INTEGER,
    "global_dimension_2_id" INTEGER,
    "created_at" TEXT NOT NULL,
    "created_by" TEXT,
    CONSTRAINT "gl_budget_entry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ix_gl_budget_entry_lookup" ON "gl_budget_entry"("budget_name", "gl_account_id", "date");
ALTER TABLE "gl_budget_entry" ADD CONSTRAINT "gl_budget_entry_budget_name_fkey" FOREIGN KEY ("budget_name") REFERENCES "gl_budget_name"("name") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "gl_budget_entry" ADD CONSTRAINT "gl_budget_entry_gl_account_id_fkey" FOREIGN KEY ("gl_account_id") REFERENCES "gl_account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "gl_budget_entry" ADD CONSTRAINT "gl_budget_entry_gd1_fkey" FOREIGN KEY ("global_dimension_1_id") REFERENCES "global_dimension_1_value"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "gl_budget_entry" ADD CONSTRAINT "gl_budget_entry_gd2_fkey" FOREIGN KEY ("global_dimension_2_id") REFERENCES "global_dimension_2_value"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- A Financial Report column can read Budget Entries (BC's Ledger Entry Type) — name the budget on the column.
ALTER TABLE "column_layout" ADD COLUMN IF NOT EXISTS "budget_name" TEXT;

-- Permissions: whoever reads the G/L reads budgets; whoever manages Financial Reports manages them.
INSERT INTO "permission_set_line" ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT l."role_id", 'PAGE', 'GL_BUDGETS', 0, 0, 0, 0, 1
FROM "permission_set_line" l WHERE l."object_type" = 'PAGE' AND l."object_name" = 'GL' AND l."execute_perm" = 1
ON CONFLICT ("role_id", "object_type", "object_name") DO NOTHING;
INSERT INTO "permission_set_line" ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT l."role_id", 'TABLE', t.tbl, 1, 0, 0, 0, 0
FROM "permission_set_line" l CROSS JOIN (VALUES ('gl_budget_name'), ('gl_budget_entry')) AS t(tbl)
WHERE l."object_type" = 'PAGE' AND l."object_name" = 'GL' AND l."execute_perm" = 1
ON CONFLICT ("role_id", "object_type", "object_name") DO NOTHING;
INSERT INTO "permission_set_line" ("role_id", "object_type", "object_name", "read_perm", "insert_perm", "modify_perm", "delete_perm", "execute_perm")
SELECT l."role_id", 'TABLE', t.tbl, 1, 1, 1, 1, 0
FROM "permission_set_line" l CROSS JOIN (VALUES ('gl_budget_name'), ('gl_budget_entry')) AS t(tbl)
WHERE l."object_type" = 'PAGE' AND l."object_name" = 'FINANCIAL_REPORTS' AND l."execute_perm" = 1
ON CONFLICT ("role_id", "object_type", "object_name") DO UPDATE SET
  "insert_perm" = 1, "modify_perm" = 1, "delete_perm" = 1;
