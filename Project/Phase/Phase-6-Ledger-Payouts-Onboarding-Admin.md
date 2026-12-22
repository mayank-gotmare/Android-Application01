# Phase 6 — Financial Ledger, Payouts, Onboarding & Admin

> **Parent Plan:** [Planner.md](../Planner.md)  
> **Prerequisites:** Phase 3 (Checkout & Multi-Gateway), Phase 4 (Order State Machine)  
> **Target SLOs:** `SUM(debit) == SUM(credit)` ledger invariant; `< 0.01%` 3-way reconciliation mismatch; `< 1s` admin kill-switch propagation.

---

## 1. Feature 6.1 — Double-Entry Ledger & Automated Settlement

### 1.1.1 Current State vs. Target
- **Current:** Financial breakdowns (`restaurant_commission`, `restaurant_transfer`, `earning_amount`) are stored as flat columns on `Order` and `DeliveryAssignment`; `payout.service.ts` triggers RazorpayX payouts per assignment.
- **Target:** Audit-grade **double-entry ledger** (`ledger_accounts`, `ledger_entries`), daily/weekly batch settlement engine (including TDS/TCS & GST invoices), and automated 3-way reconciliation.

### 1.1.2 Database Schema (`backend/prisma/schema.prisma`)
```prisma
model LedgerAccount {
  id           String   @id @default(uuid()) @db.Uuid
  account_code String   @unique @db.VarChar(100) // e.g. customer_escrow, rest_payable:<uuid>, rider_payable:<uuid>, platform_rev, tax_payable
  owner_type   String   @db.VarChar(32)
  owner_id     String?  @db.Uuid
  currency     String   @default("INR") @db.VarChar(8)
  created_at   DateTime @default(now()) @db.Timestamptz

  entries LedgerEntry[]

  @@map("ledger_accounts")
}

model LedgerEntry {
  id          String   @id @default(uuid()) @db.Uuid
  txn_id      String   @db.Uuid
  account_id  String   @db.Uuid
  order_id    String?  @db.Uuid
  debit       Decimal  @default(0) @db.Decimal(12, 2)
  credit      Decimal  @default(0) @db.Decimal(12, 2)
  entry_type  String   @db.VarChar(64) // payment_capture, commission, gst, coupon_split, refund, payout
  description String?
  created_at  DateTime @default(now()) @db.Timestamptz

  account LedgerAccount @relation(fields: [account_id], references: [id])

  @@index([txn_id])
  @@index([account_id, created_at])
  @@index([order_id])
  @@map("ledger_entries")
}
```

### 1.1.3 Backend Implementation (`backend/src/`)
1. **Ledger Service (`services/ledger.service.ts`):**
   - `postBalancedTransaction(tx, entries[])` asserts `SUM(debit) === SUM(credit)` before inserting inside the ACID transaction.
   - Hooks into: payment capture, order delivery (recognizing commission, TDS/TCS, restaurant payable, rider payable), and refund/reversal.
2. **Batch Settlement & Payouts (`jobs/settlementBatch.ts`):**
   - Aggregates settled `rest_payable:{id}` and `rider_payable:{id}` balances, generates GST invoice records, and executes idempotent Razorpay Route / RazorpayX payouts.
3. **3-Way Reconciliation (`jobs/financeReconciler.ts`):**
   - Daily job comparing Gateway Settlement Reports ↔ `ledger_entries` ↔ Bank Payout Webhooks, surfacing mismatches to Finance Ops.

### 1.1.4 Web & Mobile Implementation
- Update Restaurant `Transactions.tsx` / `transactions.tsx` and Delivery `Earnings.tsx` / `earnings.tsx` to display ledger-backed settlement statements and GST invoice downloads.

### 1.1.5 Verification & Exit Criteria
- [ ] Unit test: `postBalancedTransaction` rejects any unbalanced entry set.
- [ ] SQL invariant check `SELECT SUM(debit) - SUM(credit) FROM ledger_entries` equals `0.00`.

---

## 2. Feature 6.2 — Automated Partner Onboarding & KYC

### 2.1.1 Current State vs. Target
- **Current:** Partners upload FSSAI, PAN, DL, RC via Express multipart proxy to Supabase Storage; Admin manually reviews every document.
- **Target:** Direct-to-storage **pre-signed upload URLs** + automated third-party KYC API verification (PAN, FSSAI, DL, RC, bank penny-drop) + exception-only manual review.

### 2.1.2 Backend Implementation (`backend/src/`)
1. **Pre-Signed Uploads (`POST /api/onboarding/upload-url`):**
   - Returns short-lived signed upload URL for `restaurant-assets` so files upload directly from client without buffering in Express.
2. **Automated KYC Worker (`services/kyc.service.ts`):**
   - Verifies PAN format & holder name, FSSAI licence validity, and bank account via penny-drop API.
   - Auto-approves clean applications (or queues flagged mismatches for Admin review) and emits `restaurant.activated` / `rider.activated` to Outbox.

### 2.1.3 Verification & Exit Criteria
- [ ] Document upload bypasses Express memory/bandwidth; clean KYC auto-activates in `< 60s`.

---

## 3. Feature 6.3 — Admin Kill-Switches, Dynamic Config & RBAC

### 3.1.1 Current State vs. Target
- **Current:** Single `admin` role has full access to all 10 dashboard tabs; `AdminConfig` is read from PostgreSQL per request.
- **Target:** Redis Pub/Sub backed live **Kill-Switches**, granular ops RBAC (`support_agent`, `finance_ops`, `catalog_ops`, `super_admin`), and immutable audit log archival.

### 3.1.2 Backend & Frontend Implementation
1. **Live Config & Kill-Switches (`utils/configCache.ts`):**
   - Cache `AdminConfig` in memory + Redis; `PUT /api/admin/config` publishes invalidation over Redis Pub/Sub so all API nodes update within `< 1s`.
   - Add kill-switches: `SHED_RECOMMENDATIONS`, `DISABLE_COD`, `DISABLE_ONLINE_PAYMENTS`, `SURGE_OVERRIDE`.
2. **Granular Admin RBAC:**
   - Add `admin_permissions String[]` on `User` (or `AdminRole` mapping) enforced by `authorizePermission(...)` middleware and reflected in Admin Dashboard tab visibility.

### 3.1.3 Verification & Exit Criteria
- [ ] Toggling a kill-switch in Admin Console takes effect across all backend instances in `< 1s`.
- [ ] `support_agent` token receives `403 FORBIDDEN` on `/api/admin/payouts` and `/api/admin/config`.
