# FINAL HANDOVER — InvoiceFlow (29 Nov 2026)

Read this file first. Language rule from the owner: reply in natural Roman-script Hinglish. Do NOT ask the owner again for invoices/day, phones or plan numbers (delegated to the engineer). Standing rule: hand over + submit the project at 50 messages without being asked.

## 1. Message count
The owner asked how many messages were sent. My reconstruction from the conversation: **40 owner messages up to and including the request to submit the full zip** (39 up to the first handover request) (the "Continue" prompts count as messages). Earlier running estimates (about 46) were wrong: I double-counted turns whose replies were cut off. I have no counter, so the owner's app count is authoritative. Reconstruction by topic: 1 original brief + zip; 2-3 first requirements and Hinglish rule; 4-10 "Start next" (schema, tests, calc engine, Supabase wiring, products/stock, printing, payments/settings, cancel); 11-13 research; 14 self-verify instruction; 15 Quirky Tech screenshot; 16 offline use case; 17 three strategy/onboarding prompts; 18-21 printing/storage research, paper size, "plans yourself"; 22-27 plans, entitlements, admin, payments research/upgrade; 28-31 reports; 32-35 ageing/stock-expiry and customers/credit; 36-37 N-level reports + phone-fit table; 38 count/handover request; 39 a "Continue"; 40 request to submit the full project zip and confirm the handover is complete.

## 2. What the product is and the owner's non-negotiables
One platform for any business size (tiny grocery to large multi-branch). First market Pakistan; pharma/FMCG distributors are the sharpest wedge. The owner's real pain: when power is out, a distributor's desktop software cannot issue invoices, and without an invoice returns/claims are hard (a commercial practice, NOT verified as a legal rule). Therefore: **work must never stop**: mobile-first, offline billing and printing in EVERY plan, any phone, any paper width (user/company choice, 30-210 mm roll, A4, A5), batch/expiry FEFO, no ads, subscription plans (Free, Plus, Premium, Franchise + custom Ultra) enforced server-side.

## 3. Starting point and what exists
The uploaded `InvoiceFlow-main.zip` contained only a default AI Studio README (no code). Everything was built from scratch in this project:
- **Database (Supabase/Postgres)**, 15 migrations (never executed): 0001 core schema (tenancy, parties, products, batches, stock levels + append-only movements, universal documents/lines, audit log, payments, double-entry ledger, RLS); 0002 role-based RLS, FEFO allocation, `issue_document` (numbering + stock + ledger in one transaction), `record_payment` (idempotent); 0003 onboarding (`create_organization`); 0004 `receive_stock` + cross-tenant guards; 0005 org rename + payment direction guard; 0006 `cancel_document` (reason, compensating entries) + payment-status fix; 0007 tax-submission guard + licence/qualified-person records + expiry alerts; 0008 devices + idempotent `sync_offline_document` (conflicts kept as numbered drafts); 0009 account-level onboarding state; 0010 company default paper; 0011 plans/subscriptions/usage + quota/limit/feature triggers + `get_entitlements` (offline overage accepted and flagged); 0012 platform admin (summary-only access, reasons, audit, suspension); 0013 concrete plan lineup (PKR prices = proposal); 0014 manual-payment upgrade orders + subscription period enforcement; 0015 customer region + credit-limit control.
- **Frontend (web/)**: React/TS/Vite PWA. Screens: sign-in, business setup, Invoice (live totals, customer/product pickers, quick-add, credit-limit warning, plan banner, offline issue + print), Documents (preview/print/cancel), Payments (receive/pay, idempotent), Customers (region, phone, credit limit, balance), Products, Stock (receive batches/expiry), Reports (Sales with N-level grouping + subtotals, Receivables ageing, Stock & expiry; CSV + Print with "Printed by"), Settings (business, paper, plan + upgrade orders), Platform admin (plans, suspend, payment confirmation, audit), sync bar (offline status, backup export, conflicts).
- **Offline core**: local cache + outbox, per-device invoice numbers (INV-D1-00001, final at print time), FEFO from cached stock, idempotent sync, service-worker app shell, storage persistence request + "Save backup".
- **Pure logic with unit tests**: money engine (integer minor units, BigInt, half-away rounding), FEFO preview, render (A4/A5/any roll), outbox, numbering, offline invoice builder, entitlements, plans/billing helpers, credit, reports, ageing, stock/expiry, CSV/HTML escaping, onboarding decision logic.
- **Docs**: `RESEARCH.md` (sources with CONFIRMED/UNVERIFIED labels: FBR, pharmacy, competitors, Quirky Tech, printing, storage, plans, payments), `STRATEGY.md`, `PLANS.md`, `HANDOVER.md` (per-session log), this file.

## 4. Verification status (be strict)
VERIFIED IN THE AUTHORING SANDBOX (final code): 88/88 unit tests; 132 Chromium end-to-end checks (e2e 32, offline 21, quota 12, admin 12, upgrade 12, reports 12, reports2 13, customers 18) run in a real browser at 390 px width against an in-memory FAKE of supabase-js; type-check with LOOSE stub typings: 0 errors.
**NOT VERIFIED, and the biggest risk: ALL SQL (migrations 0001-0015 and pgTAP files 001-012) has never been executed**: no Postgres was available. Expect first-run errors; fix migration by migration, then run `supabase test db`. The fake backend mirrors my own assumptions, so it cannot catch wrong assumptions about real Supabase (embedded selects like `parties(name)`, numeric return types, RLS, trigger interplay, `set_config('app.offline_sync')`).
Also NOT verified: real supabase-js, `vite build`, real browsers on real phones (iOS Safari storage/service worker), real printers (browser print dialog only; no Bluetooth/ESC-POS code), real payment movement, performance at scale.

## 5. Key decisions (do not silently change)
Modular monolith on Supabase/Postgres; RLS tenant isolation; append-only stock movements and journal; issued documents immutable (corrections = cancel with reason/credit note); FEFO for batch products; money only in integer minor units; offline invoices get final per-device numbers and are NEVER rejected for quota/suspension (accepted + flagged), stock conflicts become numbered drafts + a visible conflict; limits are data in `plans`, enforced by DB triggers; platform admins see account summaries only (no business data), every admin action needs a reason and is audited; internal cancel is blocked for tax-submitted invoices (FBR rules: 72 h via FBR system then CIR approval; no FBR integration exists and the software must not claim FBR certification); manual-payment upgrades first, gateway later; all prices/limits are proposals.

## 6. Known gaps and risks
Security: reports/role gating is UI-only (RLS lets any member read documents; per-role read policies missing); local cache is plain localStorage (encryption needs a device PIN/biometric: needs owner approval); platform admin has no MFA; credit limit is advisory (no manager-approval flow); no rate limiting/monitoring/backups configured.
Product: no FBR/IRN integration, no pharmacy licence UI (tables exist), no customer statement/ledger screen, no COGS/profit (reports show sales, not margin), no purchase/GRN/transfer/damage UIs, no salesman/route/delivery modules, no barcode scanning, no direct Bluetooth printing (browser print + RawBT on Android is the researched route), no 58 mm specific layout tuning beyond width, no import/export wizard, no AI features, no onboarding screens (decisions pending approval), no payment gateway/webhooks/receipts for subscriptions (tax treatment unresearched), single (first) warehouse in several screens, reports need a connection and fetch up to 5,000 documents client-side.
Commercial: gap hypothesis "offline mobile invoicing with batch/expiry for distributors" is PROMISING BUT UNVALIDATED (one distributor testimony); competitors found (Quirky Tech, Softronix, HysabOne, Moneypex...) are vendor claims; the "20-30x value" ambition is not demonstrated by current numbers; cost-to-serve, willingness to pay, gateway fees and subscription tax are unresearched.
Name note: "QuarkyTech/QuickyTech" was identified as **Quirky Tech** (quirkysofttech.com) from the owner's screenshot; its price/modules are unverified.

## 7. Owner-only actions
1) Create the Supabase project and run the SQL (then send errors). 2) Insert the first platform admin and payment instructions (README). 3) Test on real phones (Android Chrome and iPhone Safari; install to Home Screen) and a real thermal printer (RawBT on Android). 4) Interview 5 distributors/shops and run a 2-4 week pilot to validate plans/prices. 5) Register the business (NTN, bank account) before applying for a payment gateway. 6) Decide pending approvals: onboarding screens/paywall timing, device PIN for local encryption, hard credit-limit/manager approval, FBR route (partner with a licensed integrator first).

## 8. Next steps (priority order)
1. Run migrations/pgTAP on a real Postgres; fix. 2. Server-side per-role read policies + admin MFA. 3. Purchase/GRN, stock adjustments/damage/transfers UIs (distribution core). 4. Customer statement/ledger + payment reversal/credit-note settlement. 5. COGS posting so profit reports are real. 6. Barcode scanning + direct BLE printing (needs the owner's printer model). 7. Onboarding screens after approval. 8. Gateway adapter after company registration. 9. IndexedDB + encryption of the local cache. 10. FBR integration design via a licensed integrator (field-level spec still to research).

## 9. How to resume
Run the checks in README, then read `HANDOVER.md` (session log) and `RESEARCH.md`. Verification commands: `cd web && npm test` (unit); `npm run test:e2e` (all browser suites; `SUITES="reports customers" npm run test:e2e` runs a subset). The E2E harness lives in `web/e2e/` (`fake-supabase.js` is the fake backend).

## 10. Continuation record
LAST CONFIRMED COMPLETED ACTION: N-level Region>Customer>Product report with phone-fit table; full regression (88 unit, 132 browser checks, loose tsc) passed; project zipped.
CHANGES MADE THIS SESSION: N-level report engine + tests; Reports table fits 390 px; final regression; this handover; README.
VERIFICATION PERFORMED: see section 4.
PENDING RUNTIME/EXTERNAL VALIDATION: all SQL; real Supabase; real phones/printers; gateways; FBR.
CURRENT BLOCKER: none for code; real-database validation needs the owner's Supabase project (or any reachable Postgres).
NEXT UNFINISHED ACTION: execute `0001`..`0015` on a real Postgres and fix the first error.

## 11. Complete file list in the zip
```
HANDOVER.md
PLANS.md
RESEARCH.md
STRATEGY.md
supabase/migrations/0001_core.sql
supabase/migrations/0002_posting_and_permissions.sql
supabase/migrations/0003_onboarding.sql
supabase/migrations/0004_stock_receiving_and_tenant_guards.sql
supabase/migrations/0005_settings_and_payment_guards.sql
supabase/migrations/0006_cancel_document.sql
supabase/migrations/0007_tax_guard_and_compliance_records.sql
supabase/migrations/0008_offline_sync.sql
supabase/migrations/0009_onboarding_state.sql
supabase/migrations/0010_org_settings.sql
supabase/migrations/0011_plans_entitlements.sql
supabase/migrations/0012_platform_admin.sql
supabase/migrations/0013_plans_v2.sql
supabase/migrations/0014_upgrade_orders.sql
supabase/migrations/0015_customers_region_credit.sql
supabase/tests/001_core.test.sql
supabase/tests/002_stock.test.sql
supabase/tests/003_settings_payments.test.sql
supabase/tests/004_cancel.test.sql
supabase/tests/005_tax_guard_compliance.test.sql
supabase/tests/006_offline_sync.test.sql
supabase/tests/007_org_settings.test.sql
supabase/tests/008_plans_entitlements.test.sql
supabase/tests/009_platform_admin.test.sql
supabase/tests/010_plans_v2.test.sql
supabase/tests/011_upgrade_orders.test.sql
supabase/tests/012_customers_credit.test.sql
web/.env.example
web/e2e/admin.cjs
web/e2e/customers.cjs
web/e2e/e2e.cjs
web/e2e/fake-supabase.js
web/e2e/offline.cjs
web/e2e/quota.cjs
web/e2e/reports.cjs
web/e2e/reports2.cjs
web/e2e/run.sh
web/e2e/upgrade.cjs
web/index.html
web/package.json
web/public/manifest.webmanifest
web/public/sw.js
web/src/App.tsx
web/src/components/AdminPanel.tsx
web/src/components/AgeingReport.tsx
web/src/components/Auth.tsx
web/src/components/Customers.tsx
web/src/components/Documents.tsx
web/src/components/InvoiceEditor.tsx
web/src/components/PaperPicker.tsx
web/src/components/Payments.tsx
web/src/components/PlanCard.tsx
web/src/components/Products.tsx
web/src/components/Reports.tsx
web/src/components/Settings.tsx
web/src/components/Stock.tsx
web/src/components/StockExpiryReport.tsx
web/src/components/SyncBar.tsx
web/src/lib/admin.test.ts
web/src/lib/admin.ts
web/src/lib/ageing.ts
web/src/lib/api.ts
web/src/lib/billing.test.ts
web/src/lib/billing.ts
web/src/lib/calc.test.ts
web/src/lib/calc.ts
web/src/lib/credit.test.ts
web/src/lib/credit.ts
web/src/lib/customers.ts
web/src/lib/documents.test.ts
web/src/lib/documents.ts
web/src/lib/entitlements.test.ts
web/src/lib/entitlements.ts
web/src/lib/fefo.ts
web/src/lib/numbering.ts
web/src/lib/offline.test.ts
web/src/lib/offline.ts
web/src/lib/offlineInvoice.ts
web/src/lib/offlineRender.ts
web/src/lib/onboarding.test.ts
web/src/lib/onboarding.ts
web/src/lib/outbox.ts
web/src/lib/payments.test.ts
web/src/lib/payments.ts
web/src/lib/plans.test.ts
web/src/lib/plans.ts
web/src/lib/printSettings.test.ts
web/src/lib/printSettings.ts
web/src/lib/render.test.ts
web/src/lib/render.ts
web/src/lib/reportTable.ts
web/src/lib/reports.test.ts
web/src/lib/reports.ts
web/src/lib/reports2.test.ts
web/src/lib/stockExpiry.ts
web/src/lib/storage.test.ts
web/src/lib/storage.ts
web/src/lib/supabase.ts
web/src/lib/sw.ts
web/src/main.tsx
web/src/styles.css
web/src/vite-env.d.ts
web/tsconfig.json
web/vite.config.ts
```
