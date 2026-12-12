# InvoiceFlow — Handover / Continuation Record

_Standing rule from owner: at 50+ messages, or when owner says "hand over", deliver this record AND submit the project files without being asked again._

## Project goal
One unified invoicing + billing + inventory platform for every business size (tiny grocery to large multi-branch). Modes: general/services, retail POS, wholesale/distribution, pharmacy (+ hospitality later). Backend: Supabase (Postgres). Frontend plan: React + Vite + TypeScript PWA. Owner language preference: Roman-script Hinglish.

## Original repo state
`InvoiceFlow-main.zip` contained only a default Google AI Studio README. No code existed. Project is effectively greenfield.

## Files so far
| File | Status |
|---|---|
| `supabase/migrations/0001_core.sql` | IMPLEMENTED, not executed |
| `supabase/migrations/0002_posting_and_permissions.sql` | IMPLEMENTED, not executed |
| `supabase/tests/001_core.test.sql` (pgTAP, 15 assertions) | IMPLEMENTED, not executed |

## Verification
Nothing has been run. No Postgres and no network in the authoring environment. **PENDING RUNTIME VALIDATION**: apply 0001 then 0002 in a Supabase project, then `supabase test db`.

## Known gaps
- No COGS posting; profit reports would be wrong until added.
- `purchase_return` must specify batch (FEFO skips expired stock).
- No cancel/reverse function yet; no FBR / pharmacy compliance layer; no offline sync RPC; no template/designer tables.
- Market, competitor, FBR and pharmacy-regulation research from the original brief is NOT done. Do not claim any competitor, price or legal fact until researched with sources.

## Decisions
Supabase/Postgres; row-level security per organization; append-only stock movements; issued documents immutable (correct via credit/debit notes); FEFO for batch products; idempotent payments via `client_uuid`.

## NEXT UNFINISHED ACTION
Apply the two migrations and run the pgTAP tests (needs a Supabase project; owner can paste any errors). In parallel: scaffold React + Vite + TS PWA and the invoice-create screen.

## Session 2 update
- `web/` scaffold (Vite + React + TS): `src/lib/calc.ts` (integer minor-unit money engine, BigInt intermediates, per-line half-away-from-zero rounding), `src/lib/fefo.ts` (client preview only; DB is authority), `src/App.tsx` (mobile-first invoice editor, live totals).
- VERIFIED: `node --test --experimental-strip-types web/src/lib/calc.test.ts` -> 9/9 pass (calc + FEFO preview).
- NOT verified: `npm install`, `tsc`, `vite build`, UI rendering (no network / no browser). PENDING.
- Known limit: results are returned as JS Number; amounts above ~9e15 minor units lose precision (fine for any realistic invoice; revisit for enterprise scale).
- NOT YET IMPLEMENTED: Supabase client wiring, save draft, issue_document call, customer/product pickers, template designer, printing.
- NEXT: wire Supabase (auth + save draft + call issue_document) OR run research phase (FBR + pharmacy rules) — owner has not chosen; default = wiring.

## Session 3 update
- Added `supabase/migrations/0003_onboarding.sql` (`create_organization()`; needed because clients cannot insert organizations). Not executed.
- Frontend wired (code only): `lib/supabase.ts`, `lib/api.ts` (saveDraft, issueDocument, createOrganization), `components/Auth.tsx`, `components/InvoiceEditor.tsx` (customer picker + quick-add, product picker, Save draft, Issue), `App.tsx` (auth -> org gate -> editor), `.env.example`.
- VERIFIED: calc tests still 9/9; `api.ts` parses without syntax error under node type-stripping.
- NOT verified: npm install, tsc type-check, vite build, any real Supabase call, UI rendering. PENDING RUNTIME.
- Known issues: a draft whose line insert fails is deleted best-effort (non-atomic; replace with a single RPC later). Products/warehouse pickers assume the first warehouse. No product management UI yet, so the product picker is empty until products are inserted via SQL/dashboard.
- NEXT: product + stock management screens (create product, opening stock/batches), then invoice list + print/PDF. Research phase (FBR, pharmacy, competitors) still not started.

## Session 4 update
- `0004_stock_receiving_and_tenant_guards.sql`: (a) triggers blocking cross-tenant references from lines/documents (product, warehouse, batch, party, branch) — closes a real isolation hole present in 0001-0003; (b) `receive_stock()` RPC (opening/adjustment, batch+expiry rules, cross-org checks). Not executed.
- `tests/002_stock.test.sql` (6 pgTAP assertions). Not executed.
- Frontend: `Products.tsx`, `Stock.tsx`, tab nav in `App.tsx`, `createProduct`/`receiveStock` in `api.ts`.
- VERIFIED: calc tests 9/9; api.ts syntax parse. NOT verified: everything else (SQL, tsc, build, UI).
- Gaps: stock screen assumes the first warehouse; no product edit/delete; no negative adjustments/damage/transfer yet.
- NEXT: invoice list + print/PDF view (A4 + 80mm), then research phase.

## Session 5 update
- Added `lib/render.ts` (pure HTML renderer: A4 invoice + 80mm thermal receipt; all dynamic text HTML-escaped; DRAFT/CANCELLED/REVERSED watermark; balance due), `lib/render.test.ts`, `components/Documents.tsx` (last 50 docs, Preview A4 / Print A4 / Print 80mm), Documents tab.
- BUG FOUND+FIXED by tests: `formatMinor` showed PKR without decimals (ICU default), hiding paisa. Now forces 2 decimals. Limitation: assumes 2-decimal currencies (JPY/KWD need exponents later).
- VERIFIED (node): 16/16 tests pass (`npm test` in web/): calc 10, render 6. Includes XSS-escape tests.
- NOT verified: browser printing (iframe print is unreliable on some mobile browsers; Preview-in-new-tab is the fallback), thermal printer output, UI render, tsc, build, ALL SQL.
- Printer support matrix, Bluetooth/ESC-POS, template designer: NOT YET IMPLEMENTED. Org address/tax no are read from the first branch row; there is no settings screen to edit them yet.
- NEXT: business settings screen (name/address/tax no, invoice prefix) + payments UI (record payment / outstanding), then research phase.

## Session 6 update
- `0005_settings_and_payment_guards.sql`: `rename_organization()` (owner/admin only); trigger blocking wrong-direction allocations (payment IN -> sales docs only, OUT -> purchase docs only) and cross-org allocation. `tests/003_settings_payments.test.sql` (4 assertions). Not executed.
- Frontend: `Payments.tsx` (receivable/payable totals, receive/pay with idempotency key kept across retries), `Settings.tsx` (name, address, tax no.), `lib/payments.ts` (+ tests), nav now 6 tabs (scrolls horizontally).
- VERIFIED (node): 19/19 tests pass (`npm test` in web/). api.ts syntax parse OK.
- NOT verified: all SQL (0001-0005 + pgTAP 001-003), tsc, vite build, UI, printing.
- Not done: invoice prefix setting (hardcoded in issue_document), tax-no format validation, credit-note settlement against invoices, overdue status job, cancel/reverse function, COGS.
- NEXT (recommended): cancel/reverse documents + credit-note flow with audit reason; OR run research phase (FBR, pharmacy, competitors, pricing). Research is still entirely undone and blocks any compliance claim.

## Session 7 update
- `0006_cancel_document.sql`: `cancel_document(doc, reason)` (owner/admin/accountant; reason >= 3 chars; only unpaid issued/sent/overdue; keeps number; compensating stock movements; mirrored journal entry; cancel_reason/at/by columns; audit trigger captures before/after). Also FIXES payments being allocatable to cancelled/non-open documents. `tests/004_cancel.test.sql` (9 assertions). Not executed.
- Frontend: Cancel… button with mandatory reason + confirm in Documents; `lib/documents.ts` (+ tests); `cancelDocument` in api.ts.
- VERIFIED (node): 21/21 tests pass. NOT verified: all SQL, tsc, build, UI.
- COMPLIANCE: cancel is a generic internal rule. FBR/electronic tax-invoice correction rules unresearched; do NOT use this for FBR-submitted invoices. Re-design before any tax integration.
- Not done: reversing/refunding payments, credit-note flow against invoices, partial returns, COGS, cancel of purchase docs with used stock (blocked with message).
- NEXT: research phase (FBR, pharmacy rules, competitors, pricing) — still entirely undone; or credit-note/return flow.

## Session 8 update — RESEARCH round 1 (web search)
- Wrote `RESEARCH.md` (sources, CONFIRMED vs UNVERIFIED). Key facts: STGO 01/2026 72-hour rule confirmed from FBR primary PDF; PRAL/Haball/EY/WebDNAworks were licensed integrators in April 2025 (current list unverified); drug retail = Form 9 pharmacy (pharmacist-supervised) vs Form 10 medical store (Punjab sources); "QuickyTech/QuarkyTech" NOT FOUND; no source for the registration-linked warranty idea.
- ACTION REQUIRED in code before any FBR work: `cancel_document` is internal only; block it for FBR-submitted invoices.
- Still unresearched: see RESEARCH.md section 7. No code changed this session. Tests/SQL status unchanged (SQL never executed).
- NEXT: owner to clarify QuickyTech/QuarkyTech identity; research round 2 (QuickBooks/Xero/Odoo/ERPNext, printing/Bluetooth limits, payment gateways, FBR field spec); then compliance schema (licences/qualified persons) + FBR integration design.

## Session 9 update
- Previous reply was cut off before summarising research; summary re-delivered in chat this session.
- `0007_tax_guard_and_compliance_records.sql`: `documents.tax_irn/tax_submitted_at` + trigger blocking cancel/reverse of tax-submitted documents and making the tax ref immutable; `premises_licences`, `qualified_persons` (free-text types, owner attestation only, RLS owner/admin write), `compliance_alerts` view (expired / expiring in 60 days; warnings only). `tests/005_tax_guard_compliance.test.sql` (5 assertions). NOT executed.
- No frontend for licences yet. No FBR integration exists; `tax_irn` is only a placeholder column.
- NEXT: owner clarifies QuickyTech/QuarkyTech; research round 2 (see RESEARCH.md s.7); licences UI + expiry alert on dashboard; FBR integration design via licensed integrator.

## Session 10 update — self-verification (owner has no copy of the project; sandbox is the only copy)
- Owner asked me to verify myself instead of asking them. Probed sandbox: no Postgres, no network, but TypeScript, esbuild, React 19 (global), Playwright + Chromium exist.
- VERIFIED IN SANDBOX:
  1. `tsc --noEmit` over `web/src` with LOOSE stub typings for react/supabase-js (real @types not installed): 0 errors. Weaker than a real type-check; redo after `npm install`.
  2. `node --test` unit tests: 21/21 (calc, render, payments, documents).
  3. Browser E2E in real Chromium at 390px against an in-memory FAKE supabase: 26/26 (`web/e2e/`, run with `npm run test:e2e`). Covers login, org setup, product add (+duplicate/invalid price), stock receive call, live totals 944.00, bad-qty disables Issue, issue payload (totals, product+warehouse link), quick-add customer, A4 preview HTML, 80mm print iframe, cancel reason rules, payments (default amount, overpay block, idempotency key, partially_paid), settings, sign out, zero console errors. React 19 used in sandbox; package.json targets 18.
  3b. Screenshot review found select dropdowns unstyled -> fixed in `styles.css`.
- STILL NOT VERIFIED: ALL SQL (0001-0007 + pgTAP 001-005, 34+ assertions) — no Postgres available here; real supabase-js behaviour/types; vite build; real printers; iOS/Android browsers.
- The fake backend mirrors my own assumptions, so it cannot catch wrong assumptions about real Supabase (e.g. embed syntax `parties(name)`, numeric return types, RLS).
- NEXT: (a) when any Postgres is reachable (owner's Supabase, or a sandbox with network), run migrations + pgTAP; (b) licences UI + dashboard expiry alert; (c) research round 2; (d) QuickyTech/QuarkyTech identity still needs owner input.

## Session 11 update — QuarkyTech identified
- Owner's screenshot showed "Powered By: Quirky Tech" / QuirkySoftTech.com. Company = **Quirky Tech** (Lahore; pharma+FMCG ERP, DMS, CRM, MSM; Android order-booking + DCR apps). Pricing, payment model, modules, reviews: NOT found/unverified (site fetch blocked). RESEARCH.md section 3 rewritten.
- Report layout learned from screenshot -> requirement for reporting module: Region > Customer > Product grouping with subtotals, "code / NAME PACK" labels, printed-by footer, mobile-usable wide reports.
- NEXT: ask owner for the price they were quoted / more screenshots of Quirky screens (single biggest unknown); then research round 2; licences UI; run SQL when a Postgres exists.

## Session 12 update — OFFLINE core + onboarding foundation + strategy docs
- Owner clarified the real use case: distributors lose invoicing during power cuts; phone+battery should keep issuing/printing. Offline is now priority #1.
- Fixed interrupted work: `offline.test.ts` failed because it imported supabase via offline.ts -> pure mapping moved to `lib/offlineRender.ts`.
- IMPLEMENTED: `lib/outbox.ts`, `lib/numbering.ts` (per-device INV-D1-00001 numbers, final at print time), `lib/offlineInvoice.ts` (FEFO split from cached stock, batch/expiry on print, local stock deduction), `lib/offline.ts` (cache, device registration, idempotent sync), `components/SyncBar.tsx`, offline path in `InvoiceEditor.tsx`; `0008_offline_sync.sql` (devices, sync_conflicts, register_device, sync_offline_document: idempotent, conflicts kept as numbered drafts); `0009_onboarding_state.sql`; `lib/onboarding.ts`; pgTAP `006_offline_sync.test.sql` (7 assertions).
- VERIFIED IN SANDBOX: 42/42 unit tests (`npm test`); real-Chromium E2E against fake backend: 26/26 (`e2e.cjs`) + 16/16 (`offline.cjs`: network cut, offline invoices with FEFO batches printed, no oversell locally, auto-sync on reconnect, exactly-once send, conflict kept as draft + visible); loose-stub tsc: 0 errors.
- NOT VERIFIED: ALL SQL (0001-0009; pgTAP 001-006); real supabase-js; vite build; Bluetooth/thermal printing; iOS Safari behaviour (localStorage eviction, no background sync); service worker/PWA offline app-shell (NOT IMPLEMENTED: the app itself must load offline; today only data is cached).
- KNOWN GAPS: cache is unencrypted localStorage (spec asks secure storage); offline only for sales_invoice, single (first) warehouse; no offline payments; offline invoices cannot carry a real-time tax-authority reference (RESEARCH.md s.1); conflict resolution has no UI for the owner beyond the bar notice; two tabs on one device could race the number counter (server rejects duplicates).
- Docs: `STRATEGY.md` (market/gap/value/onboarding/validation, evidence-labelled). Onboarding SCREENS and paywall NOT built, awaiting approval. 30-section market report deferred until research round 2.
- NEXT: (1) PWA service worker so the app shell loads offline (without it the offline feature cannot start from a cold, offline phone); (2) owner answers the invoices/power-cut question; (3) research round 2; (4) run SQL when a Postgres exists.

## Session 12b update — offline cold start + UX fix (supersedes the "NEXT" in Session 12)
- IMPLEMENTED: `public/sw.js` (network-first, cache-fallback, same-origin GET only; Supabase calls never cached), `lib/sw.ts`, registration in `main.tsx` (production only). `App.tsx` now falls back to the last known org (`if_last_org_<userId>`) when the memberships query fails, so an offline cold start opens the app instead of showing "Set up your business" (this was a real bug found while writing the test).
- UX fix found by screenshot: offline print buttons were hidden behind the sticky total bar -> now a top success card (number, total, Print 80mm / Print A4 / Preview-share PDF).
- Fake backend now persists across reloads (like a real server).
- VERIFIED IN SANDBOX: 42/42 unit tests; real-Chromium E2E 26/26 + 20/20 (adds: offline cold start from service worker, catalogue from local cache, numbering continues INV-D1-00004); loose-stub tsc 0 errors.
- STILL NOT VERIFIED: all SQL; real supabase-js (esp. session persistence + token refresh while offline); vite build with sw; iOS Safari (storage eviction, SW limits); thermal/Bluetooth printing (browser print dialog only; NO direct ESC/POS/Bluetooth yet).
- SW caveat: network-first can hang on a very slow "lie-fi" connection before falling back; consider a short timeout.
- NEXT: (1) owner answers the invoices/power-cut question (STRATEGY.md s.10); (2) research round 2; (3) direct Bluetooth/ESC-POS printing path (needs native wrapper or Web Bluetooth on Android Chrome; iOS limits) — research first; (4) run SQL when a Postgres exists; (5) onboarding screens after owner approval.


## Session 13 update — research round 2 (printing + storage) and storage protection
- RESEARCH.md s.8-9: printer compatibility matrix and phone storage findings with sources. Key facts: Web Bluetooth = Android Chrome/Samsung Internet only, BLE only (no Classic SPP), never iOS Safari; RawBT is the Android route for Classic-BT printers; iOS native apps are BLE-only; Safari may evict best-effort storage, Home-Screen apps are treated better.
- IMPLEMENTED: `lib/storage.ts` (persistence request, unsynced-invoice backup JSON, iOS hint), SyncBar "Save backup" + warnings; `lib/storage.test.ts`.
- VERIFIED IN SANDBOX: 44/44 unit tests; Chromium E2E 26/26 + 21/21 (adds: backup download contains the unsynced invoice); loose-stub tsc 0 errors.
- NOT VERIFIED: real printers (RawBT/AirPrint/BLE), real iOS/Android devices, whether Chrome/Safari actually grant persist() on the owner's phones, all SQL.
- DECISION PENDING (blocked on owner input): direct Bluetooth printing. Needs the owner's printer model/paper width (58 or 80 mm) and Android vs iPhone staff phones. Do NOT build blind.
- NEXT: owner answers (invoices/day, power-cut hours, printer model, phones); IndexedDB migration + encryption of local cache; 58mm layout once confirmed; run SQL when a Postgres exists.

## Session 14 update — any paper size (owner request) + wireless printing recommendation
- Owner request: paper must NOT be fixed; user or company can pick any mm. IMPLEMENTED: renderer supports A4, A5 and ANY roll width 30–210 mm (`roll:<mm>`; legacy `thermal80` still understood; invalid values fall back to A4, never a broken layout); `lib/printSettings.ts` (precedence: this DEVICE's choice > COMPANY default > A4; strict validation); `components/PaperPicker.tsx` (presets A4/A5/58/80 + custom mm); used in Documents (one picker, per-row Preview/Print), the offline success card, and Settings (company default + device override + "use company default on this device"); `0010_org_settings.sql` (`organizations.settings`, `update_org_settings()` owner/admin only, whitelist of keys, 30–210 range) + pgTAP `007_org_settings.test.sql` (6 assertions, NOT executed); company default is cached for offline.
- VERIFIED IN SANDBOX: 51/51 unit tests; Chromium E2E 32/32 + 21/21 (58 mm, 80 mm, custom 72 mm, A5, invalid width rejected, choice remembered on device, company default saved, offline print on chosen 58 mm roll); loose-stub tsc 0 errors. Screenshot reviewed.
- NOT VERIFIED: real printers (how a 58/72/80 mm roll actually prints on paper: the browser/print service must honour @page size); SQL.
- Print layout for narrow rolls is a single-column list (no per-column table); batch/expiry appear inside the item description. Urdu/Unicode text on ESC/POS printers is NOT handled (not applicable to the browser path, would matter for direct ESC/POS).
- WIRELESS RECOMMENDATION (evidence in RESEARCH.md s.8; judgement is mine, unverified on hardware): (1) NOW, most convenient and zero build: Bluetooth thermal printer + RawBT on Android; our Print button opens the Android print dialog and RawBT handles Classic or BLE printers. (2) NEXT, one-tap printing without dialogs: Web Bluetooth direct ESC/POS, only on Android Chrome and only for BLE printers; build once a BLE printer is available to test. (3) LATER if iPhone or Classic-only direct printing is required: native wrapper (e.g. Capacitor) with a Bluetooth plugin. Buy advice: prefer a printer that supports BLE (many are dual-mode Classic+BLE); no specific model is recommended because none was verified.
- NEXT: owner answers (invoices/day, power-cut hours, printer model, phones); IndexedDB migration + encryption of local cache; run SQL when a Postgres exists.


## Session 15 update — plans, entitlements and offline (owner: "work must never stop; any phone; plans Free/Plus/Premium/Franchise/Ultra")
- Principles recorded: (1) offline billing, printing and exporting available in EVERY plan; (2) an invoice already issued offline and handed to a customer is NEVER rejected for quota reasons: it is accepted, flagged `over_plan_limit`, and NEW issuing is blocked until upgrade/next period; (3) limits are data in `plans`, enforced in the DATABASE (not just hidden buttons); (4) any phone: no device-model assumptions (limits count devices per plan, configurable).
- IMPLEMENTED: `0011_plans_entitlements.sql` (plans free/plus/premium/franchise/ultra with PLACEHOLDER limits/features, subscriptions, usage_counters, triggers for monthly invoice quota, users/warehouses/devices limits, batch_tracking feature flag, `get_entitlements()`, `sync_offline_document` re-created with the offline-overage bypass) + pgTAP `008_plans_entitlements.test.sql` (7 assertions, NOT executed). Client: `lib/entitlements.ts` (parse, quota level, offline grace = max(3, 20% of limit), checkIssue), cache of the plan, banner in the editor, `PlanCard` in Settings (current plan, usage, plan list; "upgrading is not available yet").
- BUGS FOUND BY TESTS AND FIXED: editor kept a stale plan state so a blocked invoice left a stray draft -> fresh cache read before issuing, state refresh after issuing, and the just-created draft is deleted if the server still says "Plan limit".
- VERIFIED IN SANDBOX: 58/58 unit tests; Chromium E2E 32 + 21 + 12 = 65 checks (new `quota.cjs`: online blocked at limit with no draft left, offline grace of 3, 4th offline refused with a clear message, sync accepts and flags all 3 delivered invoices, banner 5 of 2, settings plan card); loose-stub tsc 0 errors.
- NOT VERIFIED: ALL SQL (0001-0011; pgTAP 001-008) — especially the quota trigger interplay with `issue_document`/`sync_offline_document` and `set_config('app.offline_sync')`; real supabase-js; real devices.
- NOT IMPLEMENTED: billing/payments/upgrade flow (no gateway), platform-owner admin panel to change a customer's plan (subscriptions have no client write path by design), real prices, per-plan feature gating in the UI beyond batch_tracking and counts, annual billing, grace/dunning for failed payments.
- KNOWN LIMITS: quota counts issued invoices per calendar month (cancelled still count); offline grace can be used once per sync cycle and the server counts everything, so bounded abuse is possible; if two phones are offline simultaneously each applies its own grace.
- NEXT: (1) owner answers (invoices/day, printer model, phones) to turn placeholder limits into real ones; (2) platform-owner admin (plan assignment, usage view); (3) payments research (JazzCash/Easypaisa/cards, recurring billing rules); (4) IndexedDB + encryption of the local cache; (5) run SQL when a Postgres exists.

## Session 16 update — platform-owner admin panel
- IMPLEMENTED: `0012_platform_admin.sql` (platform_admins, platform_audit, `am_i_platform_admin`, `admin_list_orgs` (account SUMMARY only: name/status/plan/counts), `admin_set_plan`, `admin_set_org_status`, `admin_audit`; every action needs a reason and is audited; suspension trigger blocks NEW issuing but still accepts offline invoices already delivered; no self-promotion path: first admin is inserted by SQL: `insert into platform_admins (user_id) values ('<auth user id>')`). pgTAP `009_platform_admin.test.sql` (8 assertions, NOT executed, includes "admin cannot read customer documents"). Client: `lib/admin.ts`, `AdminPanel.tsx`, admin tab only for platform admins (an admin with no business sees the panel directly), api functions.
- BUG FOUND BY TEST AND FIXED: admin row parser crashed on `null` rows.
- VERIFIED IN SANDBOX: 60/60 unit tests; Chromium E2E 32 + 21 + 12 + 12 = 77 checks (new `admin.cjs`: normal customer has no admin tab, reason required, plan assignment, audit log with reason, suspension blocks online issuing, offline invoice still accepted on sync while suspended, reactivation); loose-stub tsc 0 errors.
- NOT VERIFIED: ALL SQL (0001-0012; pgTAP 001-009), real supabase-js, RLS behaviour for admins, real devices.
- NOT IMPLEMENTED: admin analytics (revenue, churn, trial conversion), support-request queue, system-health view, platform announcements, per-admin roles/permissions, admin MFA (spec asks for access controls: add MFA before production), impersonation (deliberately NOT built).
- NEXT: payments research (JazzCash/Easypaisa/cards, recurring billing rules) so upgrades can be built; IndexedDB + encryption of local cache; owner's numbers (invoices/day, printer, phones); run SQL when a Postgres exists.


## Session 17 update — plan lineup finalised as a proposal (owner delegated the estimates; DO NOT ask the owner for invoice volumes/phones again)
- Owner instruction: stop asking; estimate invoices/day and phones yourself, design 3-4 plans like Claude's structure so every user type engages.
- IMPLEMENTED: `0013_plans_v2.sql` (Free 30 / Plus 600 / Premium 4,000 / Franchise 20,000 invoices per month + users/warehouses/devices/features; PKR monthly and annual prices in paisa; `is_public`, `tagline`; custom Ultra hidden; plans readable only if public or by platform admin), `lib/plans.ts` (+tests: price formatting, months free, per-working-day), `PlanCard` shows tagline, PKR prices, invoices per working day, only public plans; `PLANS.md` (reasoning, estimates, price logic, rules, honest value check); pgTAP `010_plans_v2.test.sql` (5 assertions, NOT executed). STRATEGY.md s.10 no longer asks the owner anything.
- VERIFIED IN SANDBOX: 63/63 unit tests; Chromium E2E 32 + 21 + 12 + 12 = 77 checks (quota scenario now asserts the 4 public plans with PKR prices and the hidden custom plan); loose-stub tsc 0 errors.
- NOT VERIFIED: all SQL (0001-0013; pgTAP 001-010).
- HONEST FLAGS: all limits and prices are estimates/proposals; the 20-30x value ambition is not demonstrated (PLANS.md); cost-to-serve, willingness to pay, gateway fees and subscription tax are unresearched; the upgrade/payment flow is NOT implemented.
- NEXT: payments research (JazzCash, Easypaisa, cards, recurring-billing rules in Pakistan) then an upgrade flow; IndexedDB + encryption of the local cache; interviews/pilot to validate plans; run SQL when a Postgres exists.

## Session 18 update — payments research + manual-payment upgrade flow
- RESEARCH.md s.11 (sources + status). Key: live gateway needs registered business/NTN/bank account + KYC; example fees ~0.95-3.5%; wallet-recurring exists via aggregators (dLocal docs); no gateway is assumed.
- IMPLEMENTED: `0014_upgrade_orders.sql` — `plan_orders`, `platform_settings` (payment instructions, set by SQL), `request_upgrade` (price computed on the SERVER; owner/admin only; one open order), `submit_payment_reference`, `admin_list_orders`, `admin_confirm_order` (reason + audit; renewal extends the period), `admin_reject_order`; FIX: `app.plan_of` now enforces `current_period_end` (+5 days grace, then Free limits, nothing deleted). pgTAP `011_upgrade_orders.test.sql` (9 assertions, NOT executed). Client: `lib/billing.ts` (+tests), upgrade/renew buttons, order card with instructions and reference entry in `PlanCard`, "Payments to confirm" in `AdminPanel`.
- VERIFIED IN SANDBOX: 67/67 unit tests; Chromium E2E 32 + 21 + 12 + 12 + 12 = 89 checks (new `upgrade.cjs`: only paid public plans offered, server-priced annual order, reference required, admin reason required, confirmation activates Plus and is audited, then renew/higher-plans offered); loose-stub tsc 0 errors.
- NOT VERIFIED: all SQL (0001-0014; pgTAP 001-011), real gateway, real money movement.
- NOT IMPLEMENTED: gateway adapter/webhooks, refunds, invoices/receipts for subscription payments (tax treatment unresearched), automatic expiry reminders, dunning, proration.
- DECISION NEEDING OWNER APPROVAL (not asked as a question; default stays as is): local-cache encryption needs a device PIN/biometric lock to be meaningful (a key stored next to the data is only obfuscation); until approved the cache is plain localStorage.
- Message-count note: ~38 owner messages so far; the owner's standing rule says hand over + submit at 50 without being asked.
- NEXT: Reports module (grouped Region/Customer/Product reports with subtotals, CSV, printed-by footer; the owner's screenshot of a competitor report is the model), then onboarding screens after approval, then run SQL when a Postgres exists.

## Session 19 update — Reports module (model: the owner's competitor-report screenshot)
- IMPLEMENTED: `lib/reports.ts` (pure: join documents+lines+products; drafts/cancelled/reversed and non-sales docs excluded; sales returns and credit notes count NEGATIVE; groupings Customer>Product, Product>Customer, Date>Customer, Customer, Product, Date; per-group subtotals + Report Total; exact quantity arithmetic; product label "code / NAME PACK"; CSV with formula-injection guard; printable HTML with "Printed by <email> · time"), `Reports.tsx` (date range, grouping, horizontally scrollable table, Print/PDF, Export CSV, empty-period and reversed-date messages, truncation warning at 5,000 documents), Reports tab hidden for cashier/salesman/warehouse roles (UI gating only), `downloadText` handles .csv.
- Test-side fix: PKR formatting uses a non-breaking space after "Rs"; the E2E now normalises whitespace (app was correct).
- VERIFIED IN SANDBOX: 75/75 unit tests (8 new for reports); Chromium E2E 32 + 21 + 12 + 12 + 12 + 12 = 101 checks (new `reports.cjs`: subtotals 350/100, cancelled invoice excluded, total 450 and 6 units, regrouping keeps the total, CSV download content, print view with "Printed by", empty period, reversed dates); loose-stub tsc 0 errors.
- NOT VERIFIED: real Supabase queries (embedded `parties(name)`, `gte/lte`, `in` with 200 ids), performance on thousands of documents, all SQL (0001-0014; pgTAP 001-011).
- KNOWN GAPS: (1) role gating is UI-only; RLS still lets any member SELECT documents (server-side per-role read policies NOT implemented; spec requires permission-controlled reports); (2) region/salesman/route grouping needs `region`/`salesman` fields on customers and a customer screen (none yet); (3) no gross margin/profit (COGS not posted, see 0002 limits); (4) fetches up to 5,000 documents client-side; a server aggregate RPC is needed at scale; (5) reports need a connection; (6) only sales report exists (no stock, expiry, ageing, receivables reports yet).
- Message count: about 40 owner messages so far (standing rule: hand over + submit at 50 without being asked).
- NEXT: receivables/customer-ageing report and expiry/stock reports (distribution + pharmacy essentials), customer screen with region/credit limit, server-side role read policies; then onboarding screens after approval; run SQL when a Postgres exists.

## Session 20 update — Receivables ageing + Stock & expiry reports
- IMPLEMENTED: Reports tab now has a selector: Sales / Receivables ageing / Stock & expiry. `lib/ageing.ts` (open sales documents only; balance = total - paid; buckets Current, 1-30, 31-60, 61-90, 90+ by DUE date, issue date if none; biggest debtor first; walk-ins grouped), `lib/stockExpiry.ts` (status expired / near (window 30/60/90/180) / ok / none; expiry day itself still valid; batches earliest-expiry first; expired/near totals; value at cost = qty x batch cost, falling back to the product's purchase price; zero-qty hidden; "only at risk" filter keeps TRUE totals), `lib/reportTable.ts` (generic CSV + print HTML; negatives stay numeric, text is formula-safe, HTML escaped), `AgeingReport.tsx`, `StockExpiryReport.tsx` (summary lines, Print/PDF with "Printed by", Export CSV), runner now accepts `SUITES="..."`.
- BUG FOUND BY TEST AND FIXED: stock value rounded the cost to 2 decimals before multiplying (cost can have 4); now exact BigInt arithmetic.
- VERIFIED IN SANDBOX: 83/83 unit tests (8 new); Chromium E2E 32 + 21 + 12 + 12 + 12 + 12 + 13 = 114 checks (new `reports2.cjs`: expired 10 units Rs 50, near expiry 5 units Rs 40, total Rs 290, FEFO order, at-risk filter, CSV/print; ageing 46 days -> 31-60, as-of issue date -> Current, 105 days -> 90+, partial payment reduces balance, total row, CSV/print); loose-stub tsc 0 errors.
- NOT VERIFIED: real Supabase queries (embeds on `stock_levels`, `documents`), large data volumes, all SQL (0001-0014; pgTAP 001-011).
- KNOWN GAPS: reports are UI-gated by role only (RLS read policies per role NOT implemented); ageing ignores credit notes/unallocated advances (balances are per invoice); stock report covers all warehouses combined (no warehouse filter) and uses batch cost, not landed cost; no expiry-loss forecast, no claims report, no profit/margin (COGS missing); no customer screen so no region/salesman/credit-limit grouping or limit warnings; reports need a connection.
- Message count: about 43 owner messages so far (standing rule: hand over + submit at 50 without being asked).
- NEXT: customer screen (region, credit limit, phone; credit-limit warning when issuing), then server-side per-role read policies, then onboarding screens after approval; run SQL when a Postgres exists.

## Session 21 update — Customers (region, phone, credit limit) + credit-limit warning + Region reporting
- Interrupted reply recovered: Session 20 (ageing + stock/expiry reports) was complete and zipped.
- IMPLEMENTED: `0015_customers_region_credit.sql` (`parties.region`; credit_limit >= 0; trigger so ONLY owner/admin/accountant can set/raise a credit limit, closing a gap where cashiers could) + pgTAP `012_customers_credit.test.sql` (5 assertions, NOT executed). Client: `lib/credit.ts` (creditCheck: none/ok/near/over, outstandingByParty), `lib/customers.ts` (validation), `Customers.tsx` (add/edit, region, phone, credit limit disabled for roles that cannot set it, shows what each customer owes and flags over-limit), invoice editor warning banner + "Issue anyway?" confirmation (advisory, never a silent block; works OFFLINE from the cached balance; an offline sale is added to the local balance until sync), cache now holds each customer's limit and balance (kept while offline invoices are unsynced), sales report grouping by Region > Customer and Region.
- VERIFIED IN SANDBOX: 87/87 unit tests; Chromium E2E 32 + 21 + 12 + 12 + 12 + 12 + 13 + 16 = 130 checks (new `customers.cjs`: validation, edit, no warning at 200/300, banner "over by Rs 50", confirm/cancel/issue anyway, no limit = no warning, offline warning + local balance 360, Customers tab "owes Rs 360.00 (over limit)", region report Lahore 360 / Karachi 40 / total 400); loose-stub tsc 0 errors.
- FAKE-BACKEND FIX: offline sync now stores `party_id` (the real function does).
- NOT VERIFIED: all SQL (0001-0015; pgTAP 001-012); real Supabase behaviour of the new queries; trigger interplay with RLS.
- KNOWN GAPS: credit check is a warning, not a manager-approval workflow or hard block; balance ignores unallocated advances/credit notes; Region>Customer>Product (3 levels, exactly like the owner's competitor screenshot) is NOT supported yet (the report engine has 2 levels); no salesman/route fields; role gating for Reports is UI-only; customers cannot be deleted/merged; no customer statement/ledger screen.
- Message count: about 46 owner messages so far. STANDING RULE: at 50 hand over + submit WITHOUT being asked. Everything needed is in this file + RESEARCH.md + STRATEGY.md + PLANS.md + the zip.
- NEXT: generalise the report engine to N levels (Region > Customer > Product with subtotals at each level), then server-side per-role read policies, customer statement, onboarding screens after approval; run SQL when a Postgres exists.


## Session 22 update — FINAL HANDOVER
- Report engine generalised to N levels (Region > Customer > Product with a subtotal after every group, like the owner's competitor screenshot); Reports table now fits a 390 px phone (no "Rs" prefix, "Amounts in PKR" note).
- Final regression on the final code: 88/88 unit; 132 browser checks (e2e 32, offline 21, quota 12, admin 12, upgrade 12, reports 12, reports2 13, customers 18); loose-stub tsc 0 errors.
- Owner asked for the message count + full handover + zip: see FINAL_HANDOVER.md (count reconstruction: 39) and README.md. Start there.
