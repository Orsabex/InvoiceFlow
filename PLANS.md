# InvoiceFlow — Plans (proposal, 26 Nov 2026)
Status: PROPOSAL built from the owner's instruction to design 3–4 plans (Claude-style structure) with my own size estimates. Every number is an ESTIMATE/HYPOTHESIS, not measured customer data and not a verified market price. Plans are DATA (`plans` table, migration 0013): change with an UPDATE, no app release.

## Structure (borrowed pattern, not prices)
Claude's plans: Free → Pro → higher-usage Max tiers → Team (seats) → Enterprise; lower tiers are limited by USAGE, upper tiers add admin/security controls, annual billing is cheaper than monthly (RESEARCH.md s.10).
InvoiceFlow translation: value metric = **invoices per month**; secondary limits = users, warehouses, devices (phones); upper plans add accounting, audit export, API.

## Lineup
| Plan | For | Invoices/month (≈ per working day) | Users | Warehouses | Devices (any phone) | Key features | Price (PKR) |
|---|---|---|---|---|---|---|---|
| Free | try it on real work | 30 (≈1) | 1 | 1 | 2 | offline billing, batch/expiry, print | 0 |
| Plus | shop or small team billing daily | 600 (≈23) | 3 | 2 | 5 | + multi-warehouse | 1,499/mo · 14,990/yr (2 months free) |
| Premium | distributor with salesmen and several godowns | 4,000 (≈154) | 10 | 5 | 15 | + accounting, audit export | 3,999/mo · 39,990/yr |
| Franchise | multi-branch / franchise | 20,000 (≈770) | 50 | 25 | 100 | + API | 12,999/mo · 129,990/yr |
| Ultra (not public) | very large organisations | custom | custom | custom | custom | everything, custom terms | custom |
**Offline billing, printing, exporting and viewing are on in EVERY plan.** An invoice already issued offline is never rejected for a quota or suspension; it is accepted and flagged, and only NEW issuing waits for an upgrade / next month (0011, 0012).

## Why these sizes (ESTIMATES by business type, working month = 26 days)
- Freelancer / very small shop: ~5–20 invoices/day -> Plus covers most.
- Medical store / small retailer: ~20–60/day (≈500–1,500/month) -> Plus to Premium.
- Small distributor (a few salesmen): ~50–150/day (≈1,300–4,000/month) -> Premium.
- Multi-branch distributor / franchise: ~300–800+/day -> Franchise.
- Free is deliberately small (≈1/day): enough to see offline billing, FEFO batches and printing work on real invoices, not enough to run a business.
- Devices matter because salesmen and counters each use a phone: Premium 15, Franchise 100.

## Price logic (hypotheses)
- Effective price per invoice at full use: Plus ≈ PKR 2.5, Premium ≈ PKR 1.0, Franchise ≈ PKR 0.65: falls with volume, so bigger customers are not punished.
- Anchors seen (VENDOR CLAIMS, RESEARCH.md): HysabOne pharma distribution from PKR 3,499/month billed yearly; Ezitech one-time from PKR 35,000; Zoho Books global list USD 15–240/month. Premium sits near the local distribution anchor on purpose; Plus is below it for small shops; Franchise reflects many users/devices.
- Annual = 10 x monthly (2 months free), mirroring the common monthly-vs-annual pattern.
- NOT done: cost-to-serve (hosting, messaging, support), willingness-to-pay research, payment-gateway fees, taxes on subscriptions. Prices must not be published before these are checked.

## Rules (proposal)
- Upgrade: immediate, prorated. Downgrade: at period end. Over a limit after downgrade: nothing is deleted; new issuing waits.
- Failed payment: `past_due` keeps the plan for a grace period (length TBD), then `expired` -> Free limits. Data is never deleted for non-payment; viewing/printing/exporting stay available.
- Offline allowance when a limit is reached: max(3, 20% of the limit) invoices per sync cycle; the server counts all of them.
- Admin changes to plans/suspension need a reason and are audited (0012).

## Value check (honest)
The "20–30x the price" ambition is NOT demonstrated by these numbers. Illustrative arithmetic with ASSUMED inputs (replace with pilot data): Premium, 4,000 invoices/month; if 1% would otherwise be lost or disputed for lack of an invoice and the average margin is PKR 500, that is PKR 20,000/month ≈ 5x the PKR 3,999 price. Reaching 20–30x would need more value from expiry-loss reduction, claim recovery and staff time, all unmeasured. Measure in a pilot before claiming any multiple.

## Validate before launch
5 distributor/shop interviews on plan fit and price reaction; pilot on one real distribution for 2–4 weeks (invoices/day, phones, outage impact); watch which limit users hit first and adjust the DATA. Kill/adjust criteria: most pilots stay on Free, or hit users/devices limits before invoices, or Premium price meets strong resistance.
