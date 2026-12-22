-- Phase 6: Double-Entry Financial Ledger & Granular Admin RBAC
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "admin_permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "ledger_accounts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "account_code" VARCHAR(100) NOT NULL,
  "owner_type" VARCHAR(32) NOT NULL,
  "owner_id" UUID,
  "currency" VARCHAR(8) NOT NULL DEFAULT 'INR',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_accounts_account_code_key" UNIQUE ("account_code")
);

CREATE TABLE IF NOT EXISTS "ledger_entries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "txn_id" UUID NOT NULL,
  "account_id" UUID NOT NULL,
  "order_id" UUID,
  "debit" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "credit" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "entry_type" VARCHAR(64) NOT NULL,
  "description" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_entries_account_id_fkey"
    FOREIGN KEY ("account_id") REFERENCES "ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ledger_entries_txn_id_idx" ON "ledger_entries"("txn_id");
CREATE INDEX IF NOT EXISTS "ledger_entries_account_id_created_at_idx" ON "ledger_entries"("account_id", "created_at");
CREATE INDEX IF NOT EXISTS "ledger_entries_order_id_idx" ON "ledger_entries"("order_id");
