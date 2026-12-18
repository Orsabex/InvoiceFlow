# HANDOVER_REFERENCES (InvoiceFlow) — kept in the repo, filled in ONLY when the owner asks for a handover
Last filled: 18 Dec 2026 (structure + current values). Refresh every field below when a handover is requested.

## Owner's standing rules for replies (do not drop)
1. Every reply starts with the reply number ("Response N"; the assistant's own count, continued across chats; the owner's app count is authoritative if they differ).
2. Every reply ends with the project completion percentage (an estimate, rubric below).
3. Handover ONLY when the owner asks ("handover de do" or similar). Exception: the assistant may hand over by itself when the context window is filling fast (about 50%).
4. Other rules: Roman-script Hinglish replies, short and practical; free services only (no Supabase Pro, no paid plans); Termux-friendly commands with real paths (never placeholders like FOLDER or <number>); never edit an applied migration (add a new numbered one); label work IMPLEMENTED / VERIFIED / PENDING honestly; never claim FBR certification.

## How to hand over (when asked)
1. Refresh this file (commit hash, CI result, completion %, pending list). 2. Give the owner the references below as a short message plus the files. 3. Do not rebuild archives unless the owner wants them. 4. New chat: the owner pastes "handover"; the assistant reads memory, this file, NEON.md, supabase/migrations and continues.

## Completion estimate (rubric; update the "done" column)
| Part | Weight | Done | Note (18 Dec 2026) |
|---|---|---|---|
| Database: schema, RLS, posting logic, 20 migrations, 15 pgTAP tests | 20 | 20 | CI green on Supabase (0020/015 pending CI) |
| Web app + offline core (screens, tests on fake backend) | 20 | 16 | verified on a FAKE backend; on Neon only sign-in, business, product seen |
| Real-backend verification (Neon): invoice, purchase, stock, payment, statement, offline sync, RLS negative test | 15 | 5 | first real bug found/fixed (schema auth) |
| Added features: customer statement, write-off, stock movements, purchase receiving | 10 | 6 | CI green; not yet seen on Neon |
| Real phones (PWA install) and printers | 10 | 0 | |
| Hardening: per-role read policies, MFA, rate limit, backups, production auth settings | 10 | 0 | |
| Hosting, onboarding, pilot with real distributors, commercial validation | 15 | 0 | |
**Total: 47% (rough estimate, not a measurement).**

## Where things are
- GitHub: private repo Orsabex/InvoiceFlow; working branch `neon` (latest pushed commit when this was written: 9787c26, "0020"); `main` = Supabase-only baseline. Termux repo: ~/invoiceflow (owner's phone).
- CI (GitHub Actions, runs on every push): "SQL tests (local Supabase)" and "Web build and browser tests". `gh run list --limit 3`. SQL job can fail with a transient "rate limit exceeded" at setup-cli: rerun with `gh run rerun <id> --failed`.
- Database: supabase/migrations/0001..0020, supabase/tests/001..015 (pgTAP), bundles supabase/all_migrations.sql (Supabase) and all_migrations_neon.sql (auth.uid() -> (auth.user_id())::uuid), Neon helpers in supabase/neon/ (neon_0018/0019/0020.sql, neon_verify.sql, neon_resume_from_0012.sql, neon_cleanup.sql = DESTRUCTIVE).
- Web: web/src (App.tsx, components/*, lib/*), tests: `npm test` (unit, 101) and `npm run test:e2e` (browser suites on a fake backend, 10 suites); the neon branch swaps supabase.ts for the Neon client (scripts/use_neon.sh); e2e harness stubs both clients.
- Neon (Free): project InvoiceFlow (id curly-sun-22209026), branch production, database neondb, aws ap-southeast-1; Neon Auth (Better Auth) is the Data API's JWKS provider; VITE_NEON_URL=https://ep-dry-truth-bi25iuu4.c-5.ap-southeast-1.aws.neon.tech/neondb (public, no secrets). Never share a connection string (contains a password).
- Docs in the repo: NEON.md (Neon setup + gotchas), PROJECT_REFERENCE.md, FINAL_HANDOVER.md, HANDOVER.md, PLANS.md, RESEARCH.md, STRATEGY.md. Older full package (15 Dec 2026): PROJECT_HANDOVER.zip + COMPLETE_PROJECT.zip (superseded by the repo).

## Known issues / pending (refresh at handover)
- Neon: first real bug fixed by migration 0020 (API role must not touch schema auth); invoice issue, purchase, stock, payment, statement, offline sync, RLS negative tests still to be seen on Neon.
- InvoiceEditor shows no product picker in the owner's screenshot (invoice lines are free text); audit it before testing stock-out/FEFO from invoices.
- Not started: real phones/printers, hardening, hosting, onboarding (needs approval), encrypted local cache (needs approval), payment gateway (needs company registration), FBR via a licensed integrator.
