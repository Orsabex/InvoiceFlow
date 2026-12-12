# InvoiceFlow

Offline-first invoicing, inventory and billing for distributors, pharmacies, shops and service businesses (Pakistan first).
Stack: Supabase (PostgreSQL + RLS) backend, React + TypeScript + Vite PWA frontend. Read `FINAL_HANDOVER.md` first.

## Quick start (owner actions; nothing here has been run against a real database yet)
1. Create a Supabase project. In its SQL editor run `supabase/migrations/0001` ... `0015` IN ORDER. Fix any error before the next file (the SQL was written but never executed).
2. Make yourself the first platform admin (SQL editor): `insert into platform_admins (user_id) values ('<your auth user id>');`
3. Set payment instructions shown to customers: `update platform_settings set value = 'Bank/JazzCash/Easypaisa details...' where key = 'payment_instructions';`
4. `cd web && cp .env.example .env` and fill `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (anon key only).
5. `npm install && npm run dev`.
6. Tests: `npm test` (unit); `npx playwright install chromium && npm run test:e2e` (browser tests against an in-memory FAKE Supabase); database tests: `supabase test db` (pgTAP files in `supabase/tests/`).

## Requirements
Node 22 or newer (unit tests use Node's built-in TypeScript type-stripping), npm, a Supabase project, and for browser tests `npx playwright install chromium` (esbuild and playwright are dev dependencies). Everything under `web/e2e/` tests the real UI code against an in-memory FAKE of Supabase: it does not test SQL, RLS or real Supabase behaviour.

## Where to look
`FINAL_HANDOVER.md` (state, decisions, gaps, owner actions, next steps, full file list), `HANDOVER.md` (per-session log), `RESEARCH.md` (sourced findings, CONFIRMED vs UNVERIFIED), `STRATEGY.md`, `PLANS.md` (plans and pricing proposal).

## Honest status
Written and unit/browser-tested in a sandbox WITHOUT a database: the SQL migrations and pgTAP tests have never been executed. Treat the first run on a real Supabase project as the real test.
