# HANDOVER_REFERENCES (InvoiceFlow) — kept in the repo, filled in ONLY when the owner asks for a handover
Last filled: 18 Dec 2026, Response 56 (auto handover: the chat's context window was filling up). Refresh every field below when a handover is requested.

## Owner's standing rules for replies (do not drop)
1. Every reply STARTS with exactly 3 short lines: (a) "Response N" (the assistant's own count, continued across chats; the next chat continues from the last number below), (b) project completion percentage (estimate, rubric below), (c) one line on what happened (what was done, how, success or failure). No long footer at the end.
2. Keep replies short; label every code block with WHERE it runs ("Termux mein" or "Neon SQL Editor mein") — the owner once pasted a terminal command into the SQL editor.
3. Handover ONLY when the owner asks ("handover de do" or similar). Exception: the assistant may hand over by itself when the context window is filling fast (about 50%).
4. Other rules: Roman-script Hinglish replies, short and practical; free services only (no Supabase Pro, no paid plans); Termux-friendly commands with real paths (never placeholders like FOLDER or <number>); never edit an applied migration (add a new numbered one); label work IMPLEMENTED / VERIFIED / PENDING honestly; never claim FBR certification.

## How to hand over (when asked)
1. Refresh this file (commit hash, CI result, completion %, pending list). 2. Give the owner the references below as a short message plus the files. 3. Do not rebuild archives unless the owner wants them. 4. New chat: the owner pastes "handover"; the assistant reads memory, this file, NEON.md, supabase/migrations and continues.

## Completion estimate (rubric; update the "done" column)
| Part | Weight | Done | Note (18 Dec 2026) |
|---|---|---|---|
| Database: schema, RLS, posting logic, 20 migrations, 15 pgTAP tests | 20 | 20 | CI green on Supabase incl. 0020/015 (commit 7171da4) |
| Web app + offline core (screens, tests on fake backend) | 20 | 16 | verified on a FAKE backend; on Neon only sign-in, business, product seen |
| Real-backend verification (Neon): invoice, purchase, stock, payment, statement, offline sync, RLS negative test | 15 | 5 | first real bug found/fixed (schema auth) |
| Added features: customer statement, write-off, stock movements, purchase receiving | 10 | 6 | CI green; not yet seen on Neon |
| Real phones (PWA install) and printers | 10 | 0 | |
| Hardening: per-role read policies, MFA, rate limit, backups, production auth settings | 10 | 0 | |
| Hosting, onboarding, pilot with real distributors, commercial validation | 15 | 0 | |
**Total: 52% (rough estimate, not a measurement).**
Last response number used: 65 (Response 65 = UI polish + app icon). The next chat's first reply is Response 66.

## Where things are
- GitHub: private repo Orsabex/InvoiceFlow; working branch `neon` (latest pushed commit: 7171da4, "Fix pgTAP 015"; both CI workflows green on it); `main` = Supabase-only baseline. Termux repo: ~/invoiceflow (owner's phone).
- CI (GitHub Actions, runs on every push): "SQL tests (local Supabase)" and "Web build and browser tests". `gh run list --limit 3`. SQL job can fail with a transient "rate limit exceeded" at setup-cli: rerun with `gh run rerun <id> --failed`.
- Database: supabase/migrations/0001..0020, supabase/tests/001..015 (pgTAP), bundles supabase/all_migrations.sql (Supabase) and all_migrations_neon.sql (auth.uid() -> (auth.user_id())::uuid), Neon helpers in supabase/neon/ (neon_0018/0019/0020.sql, neon_verify.sql, neon_resume_from_0012.sql, neon_cleanup.sql = DESTRUCTIVE).
- Web: web/src (App.tsx, components/*, lib/*), tests: `npm test` (unit, 101) and `npm run test:e2e` (browser suites on a fake backend, 10 suites); the neon branch swaps supabase.ts for the Neon client (scripts/use_neon.sh); e2e harness stubs both clients.
- Neon (Free): project InvoiceFlow (id curly-sun-22209026), branch production, database neondb, aws ap-southeast-1; Neon Auth (Better Auth) is the Data API's JWKS provider; VITE_NEON_URL=https://ep-dry-truth-bi25iuu4.c-5.ap-southeast-1.aws.neon.tech/neondb (public, no secrets). Never share a connection string (contains a password).
- Docs in the repo: NEON.md (Neon setup + gotchas), PROJECT_REFERENCE.md, FINAL_HANDOVER.md, HANDOVER.md, PLANS.md, RESEARCH.md, STRATEGY.md. Older full package (15 Dec 2026): PROJECT_HANDOVER.zip + COMPLETE_PROJECT.zip (superseded by the repo).

## Known issues / pending (refresh at handover)
- OWNER WANTS A REAL ANDROID APP, not a browser web app (said so on 18 Dec 2026; the docs always said PWA, Session 1 chat is not visible). Response 57 added the Capacitor route: web/capacitor.config.json (appId com.orsabex.invoiceflow, can still be changed before any store release) and workflow .github/workflows/android-apk.yml (builds app-debug.apk in GitHub Actions; run `gh workflow run "Android APK" --ref neon`; download with `gh run download`). NOT VERIFIED yet. If sign-in fails inside the APK, add `https://localhost` under Neon Auth > Domains. A full native rewrite (Kotlin/React Native) was NOT chosen: the owner has not asked for it; it would discard the verified code.
- Neon: first real bug fixed by migration 0020 (API role must not touch schema auth; a GRANT on schema auth does nothing from the SQL editor); invoice issue, purchase, stock, payment, statement, offline sync, RLS negative tests still to be seen on Neon.
- On Neon the Invoice screen showed no product picker: the picker only renders when the product cache is non-empty, and `refreshCache` (web/src/lib/offline.ts) used to swallow query errors silently. Fix (Response 56, zip cache_error_visible.zip, may not be applied in Termux yet): the editor now shows "Could not load your products: <message>". Next step: read that message on Neon; suspect the nested select `stock_levels ... batches(batch_no,expiry_date)` or another of the 5 queries in refreshCache.
- Neon: migration 0020 was run in the Neon SQL editor (9 statements, no error seen); the final check tab (audit_is_definer, has_app_uid = true) and the invoice issue after it were NOT yet seen.
- Not started: real phones/printers, hardening, hosting, onboarding (needs approval), encrypted local cache (needs approval), payment gateway (needs company registration), FBR via a licensed integrator.
