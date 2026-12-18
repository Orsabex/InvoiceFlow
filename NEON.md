# NEON.md — running InvoiceFlow on Neon (opt-in; branch `neon`)
Status 15 Dec 2026. Owner decision: no Supabase Pro, no paid services yet, so Neon Free is the backend being tried.

## What was VERIFIED on a real Neon project (owner-reported screenshots/query output, 15 Dec 2026)
- `supabase/all_migrations_neon.sql` + `supabase/neon/neon_resume_from_0012.sql` applied: 31 tables, 47 distinct functions (schemas public+app), 0 tables without RLS, role `authenticated` exists and can select.
- Neon Auth (Managed Better Auth) enabled; Data API enabled with the Neon Auth JWKS provider.
- In the browser (Chrome, localhost:5173, `npm run dev -- --host`): sign in, business setup (`create_organization` rpc), product insert + list worked.
## NOT verified yet on Neon
Stock receive, issue invoice, offline issue + sync, payments, reports, platform admin, any phone/printer test, RLS negative tests (a user must not see another org).

## Setup (once)
1. Neon console: create project; Postgres > Data API: enable (check "Use Neon Auth"); Better Auth page: Sign-up/Sign-in with Email on, "Allow Localhost" on for development.
2. SQL Editor: run `supabase/all_migrations_neon.sql`. If it stops with an ERROR tab, fix and resume from that statement; do NOT re-run from the top (the file is not idempotent).
3. Run the check query in `supabase/neon/neon_verify.sql`: expect tables 31, functions 47, tables_without_rls 0.
3b. Migration 0020 (in the bundle; for an existing Neon database run `supabase/neon/neon_0020.sql`). It makes the API role never touch schema `auth` directly: on Neon that role has no USAGE on it and a GRANT from the SQL editor does nothing ("No privileges were granted", the schema belongs to Neon's own role), so saving the first invoice failed with "permission denied for schema auth".
3c. Migrations added later (0018 remove_stock, 0019 ensure_batch): run `supabase/neon/neon_0018.sql` and `neon_0019.sql` (or the combined paste file); the bundle `all_migrations_neon.sql` already contains them for a fresh database.
4. `bash scripts/use_neon.sh` (installs `@neon/neon-js`, swaps `web/src/lib/supabase.ts`), then `web/.env`:
   `VITE_NEON_URL=https://<host>/neondb` where host = the Data API host WITHOUT the `.apirest` label and WITHOUT `/rest/v1` (per Neon docs, reference/javascript-sdk).
5. `cd web && npm run build && npm run dev -- --host`, open `http://localhost:5173/` (localhost, not the LAN IP).
## Known Neon behaviour
- The first bundle run stopped at `app.is_platform_admin` (line 1117); the exact error text was never read. The resume file ran fully afterwards.
- Neon's Supabase adapter did not fire `onAuthStateChange` right after sign-in; `Auth.tsx` now calls `onAuthed` and `App.tsx` re-reads the session (fix IMPLEMENTED, unit+fake e2e pass, NOT yet tried on Neon).
- "permission denied for schema auth" on saving a document (found 16 Dec 2026 on a real Neon project, owner screenshot): role `authenticated` had no USAGE on schema `auth`; `app.audit_documents()` is not SECURITY DEFINER and calls `auth.uid()`. A GRANT cannot fix it (the SQL-editor role does not own schema auth). Fix: migration 0020 (step 3b). CI could not catch it because the Supabase role already has that access.
- Free plan: scale-to-zero after 5 min idle (first request after idle is slower), 6 h history window (screenshot), no backups configured by us.
