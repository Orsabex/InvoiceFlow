# InvoiceFlow — Strategy status (26 Nov 2026)
Labels: CONFIRMED (seen in a source) · USER-REPORTED (owner's first-hand statement) · INFERENCE · HYPOTHESIS. Nothing below is a verified market-size or price claim unless labelled.

## 1. Rules adopted from the three prompts
Evidence labels on every claim; approval before major scope/UX/pricing/architecture changes; one question at a time; no fake urgency or hidden terms in any paywall; onboarding completion lives at ACCOUNT level (never a device flag); a feature counts as done only when verified.

## 2. Market definition
- Direct: pharma/FMCG distribution software in Pakistan — Quirky Tech, Softronix, HysabOne, Moneypex (see RESEARCH.md; all vendor claims).
- Adjacent: general POS/accounting (Zoho Books etc.).
- Substitutes (HYPOTHESIS, to verify by interview): paper/carbon invoice books, Excel, generator/UPS/inverter at the office, printing from a different shop.
- Status-quo alternative: desktop software on a mains-powered PC.

## 3. Job to be done (USER-REPORTED, one distributor)
Issue and hand over an invoice even when mains power is off, because (practice, not a verified rule) returns/claims need the invoice. Pain trigger: power cut while a delivery or counter sale is waiting. The vendor of their current software told the owner he knows of no mobile-only alternative (HEARSAY, not evidence of absence).

## 4. Candidate gap + quality test
Gap: **offline-capable mobile invoicing with batch/expiry (FEFO) and local printing, for pharma/FMCG distributors.**
| Test | Status |
|---|---|
| Real? | One first-hand report. Needs 5+ interviews (HYPOTHESIS). |
| Competitors miss it? | Others advertise OFFLINE ORDER BOOKING + payment capture (Softronix SyncBridge, SAMS). Offline INVOICE issue + print with batch/expiry: not evidenced either way. UNKNOWN. |
| Why not solved? | HYPOTHESES: desktop legacy architecture; stock consistency when issuing offline; tax-authority real-time numbering (RESEARCH.md s.1). |
| Will they pay / switch? | UNKNOWN. Local price anchor ~PKR 3,500/month (HysabOne, vendor page). |
| Copyable? | Months (offline sync + batch allocation is real engineering), not days. |
Verdict now: **PROMISING GAP — VALIDATE BEFORE MAJOR BUILD** (confidence: low-medium).

## 5. Replaceability / moat
- ChatGPT/Claude cannot issue a printed, batch-correct invoice offline or keep stock consistent. AI-substitute risk for the core: LOW. For any "AI chat" feature: HIGH, so do not market AI as the advantage.
- Real moat candidates: offline + conflict-safe sync, batch/expiry data model, printing that works on cheap Bluetooth printers, local workflow fit. Not AI by itself.

## 6. 20x–30x value engineering (HYPOTHESIS — no number is claimed)
Value = (hours of invoice downtime avoided x orders/hour x margin) + (claims/returns not lost for lack of invoice) + (office staff time saved) + (expiry losses avoided). Every term needs the owner's real distribution numbers. Price anchor: local competitors from ~PKR 3,500/month. A premium plan is only justified once the saved-value calculation for a real distributor is shown. Cost to serve (hosting, SMS/WhatsApp, support) not yet estimated.

## 7. Onboarding — what is built vs proposed
BUILT (code, unit-tested, SQL not executed): `onboarding_state` table keyed by user (0009) + `decideOnboarding()`: completed accounts never repeat the flow after reinstall/new device/update; new MAJOR version -> short contextual tips only; interrupted flow resumes with server answers winning; anonymous progress migrates once; backend down -> never forces the full flow.
PROPOSED (needs approval; not built): 5-step distributor journey — (1) role: distributor / pharmacy / general; (2) paper + printer; (3) add or import first products (no fake sample data); (4) **first value = issue a real invoice, shown once with Wi-Fi switched off**; (5) then, and only then, plan comparison. Paywall after first value; free plan stays usable; transparent price, trial, renewal, cancellation; no countdowns or fake discounts. Events: onboarding_started/step_viewed/skipped, product_added, first_invoice_issued (activation), offline_invoice_issued, paywall_viewed, plan_selected, free_continued.
Decisions needing approval: journey length, whether to lead with the offline demo, paywall timing, free-plan limits.

## 8. Cheap validation (before big build)
H1 distributors lose real money to invoice downtime -> 5 interviews about the LAST power cut (what happened, what it cost). Pass: >=3 describe a concrete loss. Fail: they just wait/use a generator.
H2 they would switch -> let the owner's own distribution run the offline invoice flow for 2 weeks. Pass: staff use it on real orders. Fail: they keep using the old system.
Kill criteria: no repeated pain, no switching trigger, price anchor too low for cost to serve, or the tax authority requires real-time numbering for their customers.

## 9. Research status vs the market-gap prompt
Done/partial: market definition, direct competitors (4 vendors), pricing for 3, regulation (FBR rules, Form 9/10 in Punjab), Quirky Tech identified. Missing: user reviews/complaints (none gathered), Reddit/community evidence, app-store data, switching costs, distribution channels, open-source alternatives, other provinces, FBR field spec, payment gateways, printing/Bluetooth limits. A full 30-section report would require these; it will be written after research round 2, not before.

## 10. Inputs the owner delegated (no further questions needed)
Owner decision (26 Nov 2026): design the subscription plans and estimate typical invoice volumes and phone counts myself, Claude-style, with 3-4 plans so every kind of user can engage. Done as a PROPOSAL in PLANS.md (4 public plans + 1 custom). These estimates are validated later by interviews/pilot (s.8), not by asking the owner again.
