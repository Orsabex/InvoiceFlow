# InvoiceFlow — Research Notes (round 1, 25 Nov 2026)

Rule: only what was seen in a source this session is marked CONFIRMED. Vendor marketing claims are marked VENDOR CLAIM. Everything else is UNVERIFIED / NOT RESEARCHED. Not legal or tax advice.

## 1. FBR e-invoicing (Pakistan)
| Finding | Status | Source |
|---|---|---|
| STGO 01 of 2026 (30 Mar 2026): an integrated person may cancel/delete/edit a valid e-invoice made by bona fide mistake only through FBR's system within 72 hours of generation; after that, prior approval of the concerned Commissioner Inland Revenue is required | CONFIRMED (primary) | https://download1.fbr.gov.pk/Docs/2026331133557466STGO01of2026.pdf |
| IRIS facility (reported 6 Nov 2026) for post-72h amendment/cancellation requests; CIR approval mandatory; an invoice cannot be in an amendment and a cancellation in the same application | CONFIRMED (news report, not primary) | https://pkrevenue.com/fbr-iris-sales-tax-invoice-amendment-after-72-hours/ |
| A registered person may engage more than one licensed integrator | CONFIRMED (news) | https://profit.pakistantoday.com.pk/2026/04/01/fbr-allows-multiple-integrators-for-e-invoicing-integration/ |
| Persons required to issue digital invoices must integrate via a licensed integrator. Sales Tax Circular 1/2025 listed PRAL (free), Haball, EY, WebDNAworks. FBR's own "list of licensed integrators" page said "will be updated soon" when fetched, so the current list is UNVERIFIED | CONFIRMED (April 2025) / list currency UNVERIFIED | https://www.dawn.com/news/1903690 ; https://www.brecorder.com/news/amp/40357172 |
| Draft (18 Feb 2026) Income Tax Rules chapter for specified sectors proposes: offline-mode invoices marked as such and uploaded within 24h of restoration; an integrator licensing regime. DRAFT only, not confirmed as final | DRAFT | https://europe.thomsonreuters.com/es/compliance/regulatory-updates/pakistan |

Design consequences
- Our `cancel_document()` (0006) is an INTERNAL cancel. It must never be offered for an invoice that has been submitted to FBR; those corrections go through FBR's system (72h) or IRIS (after 72h). Block it once FBR integration exists.
- Do not claim FBR certification/integration. Route: partner with a licensed integrator first (PRAL is free for taxpayers). Becoming a licensed integrator = separate legal/commercial decision, NOT researched (fees, capital, obligations unknown).
- Offline billing and FBR submission are different things: offline mode for FBR is only a draft proposal.
- Still to research: required invoice fields/IRN/QR, scenario codes, HS-code mandate by sector, rates, record retention, which of our users are actually "notified" categories.

## 2. Pharmacy regulation (Pakistan)
| Finding | Status | Source |
|---|---|---|
| Drugs Act 1976 regulates import, export, manufacture, storage, distribution and sale of drugs; DRAP Act 2012 provides coordination/enforcement | CONFIRMED | https://www.dra.gov.pk/?p=1348 |
| Two retail outlet types: Pharmacy (licence Form 9, run under supervision of a qualified pharmacist) and Medical store (Form 10, non-pharmacist). Punjab Drug Sale Rules/Punjab Drugs Rules 2007 cited | CONFIRMED (Punjab rules + academic paper) | https://sialkot.punjab.gov.pk/system/files/Procedure-Rules-for-Drug-Sale-License.pdf ; https://joppp.biomedcentral.com/articles/10.1186/s40545-019-0199-5 |
| Form 9 supervision is by a person registered as pharmacist under s.24 of Pharmacy Act 1967; Pharmacy Council of Pakistan + provincial councils created under that Act | CONFIRMED | same Punjab doc; Pharmacy Act text (scribd copy, secondary) |
| Licence renewal: late renewal beyond 60 days cancels licence (Punjab Drugs Rules 2007, secondary copy) | SECONDARY, verify on official text | scribd copy |
| PMDC vs pharmacist registration: PMDC is the medical (doctor) regulator; pharmacists register with Pharmacy Council of Pakistan/provincial councils. The first half is background knowledge, NOT verified in a source this session | PARTLY UNVERIFIED | — |
| Rules differ by province (Punjab sources only seen). Sindh, KP, Balochistan, ICT: NOT researched | NOT RESEARCHED | — |

Design consequences
- Model: `premises_licences` (type Form 9 / Form 10 / wholesale form, number, authority, expiry, province) and `qualified_persons` (name, council, registration no., category, validity, verification_status). Warnings are configurable per province; no hard-coded universal rule.
- Controlled-drug records, prescription-only restrictions, wholesale/distributor forms: NOT researched yet.
- The "warranty/guarantee tied to registration" idea: NOTHING found in any source. Treat as unverified commercial claim; never a mandatory software block.

## 3. "QuickyTech / QuarkyTech" -> IDENTIFIED: **Quirky Tech** (www.quirkysofttech.com)
Identity evidence: owner's screenshot of a printed report footer reads "Powered By: Quirky Tech" with an @QuirkySoftTech.com email address (phone numbers deliberately not used). My earlier searches failed only because the spelling was wrong.
| Item | Finding | Status | Source |
|---|---|---|---|
| Company | Quirky Tech, software house, says it has operated since 2013; Lahore, Pakistan; unfunded | VENDOR CLAIM + directory (Tracxn/ZoomInfo) | https://quirkysofttech.com/ ; https://tracxn.com/d/companies/quirky-tech/__hRocnyzbn_DTvkqxvdZ9HE4g4jmgHsCkG7jbp7jjGkw ; https://www.zoominfo.com/c/quirky-tech/541612333 |
| Products | ERP for pharmaceuticals & FMCG; DMS (distribution management) for pharma & consumer trading; CRM; MSM (marketing & salesforce management); directory also lists POS | VENDOR CLAIM | same |
| Field-force | Android app for sales order booking with Google-Maps tracking; Android app for daily activity reports (DCR: client visits, physician visits, samples/brochures) | VENDOR CLAIM | https://quirkysofttech.com/ |
| Pricing / payment model | NOT FOUND anywhere. The owner's belief ("large initial payment + yearly subscription") is UNVERIFIED. Site calls its pricing "very competitive" with no numbers. | UNVERIFIED | — |
| Modules, stock method, returns, accounting, reviews, weaknesses | NOT FOUND; official site could not be fetched (robots.txt unreachable) | NOT RESEARCHED | — |
What the owner's screenshot shows (real product output, partial): a grouped report Region -> Customer -> Product, dotted row separators, subtotal lines "Total For Customer", "Total for Region", "Report Total", product shown as "code / NAME PACK" (e.g. "128004 / SIDOCAM 20MG TAB 20,S"), footer with "Printed By:<user id>" and vendor branding. Right-hand columns are cut off and headers not visible, so column meanings are UNKNOWN.
Design takeaways (hypotheses): (1) reports need multi-level grouping with subtotals and a report total; (2) "code / name pack" is the normal product label in this market; (3) every printed report should carry "printed by" + timestamp; (4) wide reports must be usable on a phone without cutting columns (this screenshot shows the cut-off problem on mobile).
Competitive note: offline field order booking is already offered by other local vendors (Softronix "SyncBridge", SAMS Online), so it is table stakes, not a differentiator.

## 4. Pakistani competitors seen (all VENDOR CLAIM unless noted)
| Vendor | Product / claim | Price seen |
|---|---|---|
| HysabOne | Pharma distribution: batch tracking, schemes, bonus, reps, claims/returns, unlimited users, no setup fee | from PKR 3,499/month billed yearly, 14-day trial (https://hysabone.com/industries/pharma-distribution/). Retail POS from PKR 6,563/month (https://hysabone.com/pos-software-pakistan/) |
| Softronix | Pharma Suite (400+ businesses claimed), MARS pharmacy (600+ stores, 40+ cities claimed) | not seen |
| Moneypex | Distribution ERP with SFA app, GPS, "FBR PRAL integration"; pharmacy POS with 25,000+ preloaded medicines | not seen |
| Ezitech | Cloud POS for retail/restaurants/pharmacies | one-time package from Rs 35,000, custom work extra (G2 seller page) |
| Softvirtue | Custom distribution software build (not SaaS) | PKR 150,000–500,000 per project |
Not found in any search: Barkat OS, EZ Pharma, XSoft, SoftBiller, AIM Accounting, PharmaSoft, Datalink DFS (NOT RESEARCHED further).

## 5. International pricing seen
Zoho Books (USD list, global page via Capterra, 2026): Standard $20/mo ($15 annual), Professional $50 ($40), Premium $70 ($60), Elite $150 ($120), Ultimate $275 ($240); warehouses/serial/batch tracking appear at Elite. Pakistan-specific pricing NOT confirmed. QuickBooks, Xero, Odoo, ERPNext, FreshBooks, Sage, Wave, Square: NOT RESEARCHED.

## 6. What this means for strategy (hypotheses, not conclusions)
- Local SaaS price anchor for pharma distribution is already ~PKR 3,500/month. A premium plan must justify itself through reliability, offline, mobile UX and traceability, not through feature count.
- Several local vendors already claim batch/expiry, schemes and "FBR ready". "Has batches" is a commodity. Differentiators must be provable: correctness (tests), offline sync, audit-safe corrections, printing that works.
- Verify competitor claims by trial (HysabOne offers a 14-day trial) before positioning against them.

## 7. Not yet researched (blocks related decisions)
Complaints/reviews; QuickBooks/Xero/Odoo/ERPNext; payment gateways (JazzCash, Easypaisa, cards, SBP rules); (printer/browser limits now researched: see s.8-9); WhatsApp Business Platform terms; data-protection law; FBR field-level spec and sector notification list; provinces other than Punjab for drug rules.


## 8. Printing from a phone browser (researched 26 Nov 2026)
| Finding | Status | Source |
|---|---|---|
| Web Bluetooth works in Chrome for Android and Samsung Internet; NOT in Safari on iOS (all listed versions), Firefox (desktop/Android) or Android Browser/WebView | CONFIRMED | https://caniuse.com/mdn-api_bluetooth_requestdevice ; https://raw.githubusercontent.com/whatwg/bluetooth/main/implementation-status.md |
| Safari: "no plan to support"; a third-party Safari extension (iOSWebBLE) can polyfill it on iOS (quality/trust UNVERIFIED) | CONFIRMED (status doc) | implementation-status.md above |
| Web Bluetooth reaches **BLE only**. Bluetooth Classic / RFCOMM (SPP) is not exposed to web pages. Page needs HTTPS, a user tap, and the browser's own device chooser (no silent scan). Raw TCP port 9100 is impossible from a browser (needs a bridge) | CONFIRMED (Flutter plugin docs, secondary) | https://pub.dev/documentation/thermal_printer_flutter/2.0.0+3/index.html |
| RawBT (free Android print service) prints to Bluetooth, network (port 9100) and USB-OTG ESC/POS printers and can be driven from websites/apps; PDF printing on Android 5+ | CONFIRMED (vendor/store pages) | https://sourceforge.net/app/rawbt-print-service/android/ ; https://www.apkmirror.com/apk/402d/rawbt-print-service/rawbt-inkless-print-service-7-1-2-release/ |
| Native apps: Android can use Classic SPP + BLE; iOS has no public Classic Bluetooth API (BLE only) | CONFIRMED (plugin docs, secondary) | https://pub.dev/packages/printly ; https://pub.dev/packages/srag_printer |
| Which Bluetooth type (Classic vs BLE) the cheap thermal printers sold in Pakistan use; which paper width (58 vs 80 mm) is most common | NOT RESEARCHED / OWNER'S PRINTER MODEL UNKNOWN | — |

Printer compatibility matrix (what is sound to promise TODAY)
| Path | Android Chrome | iPhone/iPad | Windows PC | Status in our code |
|---|---|---|---|---|
| Browser print dialog / PDF share to any installed print service (e.g. RawBT, vendor app) | Yes (depends on installed service) | Yes via AirPrint-capable printers or PDF share (printer support not researched) | Yes | IMPLEMENTED (A4 + 80mm layouts); real-device print NOT tested |
| Direct Web Bluetooth ESC/POS to a **BLE** printer | Yes (user tap + chooser) | No | Chrome/Edge yes | NOT IMPLEMENTED; wait for the owner's printer model |
| Direct to **Classic-only** Bluetooth printer from the web | No | No | No | Not possible in a browser; needs RawBT-style service or a native app |
| Raw LAN/Wi-Fi printing (port 9100) from the browser | No | No | No | Needs a local bridge or native app |
| USB (WebUSB) | Chrome yes (OTG) | No | Chrome/Edge yes | NOT IMPLEMENTED |
Rule: the UI must never claim "printed" unless the OS/print service accepted the job; unsupported hardware must be named plainly.

## 9. Offline storage on phones (researched 26 Nov 2026)
| Finding | Status | Source |
|---|---|---|
| localStorage is capped at ~10 MiB per origin on all browsers; IndexedDB/Cache API are managed per browser and default to "best effort" (can be evicted under storage pressure) | CONFIRMED | https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria |
| Safari 17+/iOS 17+: ~20% of disk per origin, ~60% for a Home-Screen web app; origins in persistent mode or with an active page are excluded from eviction; `navigator.storage.persist()` is granted by heuristics such as being a Home-Screen web app | CONFIRMED | https://webkit.org/updates ; MDN page above |
| Safari's older 7-day cap on script-writable storage (ITP) applies to normal Safari browsing; developers report Home-Screen apps are exempt (Apple forum; official ITP doc not directly confirmed here) | PARTLY CONFIRMED / FORUM | https://developer.apple.com/forums/thread/710157 |
Consequences implemented: persistence is requested at startup; unsynced invoices (which exist only on the device) get a visible warning when storage is not protected, an iPhone hint to install to the Home Screen, and a "Save backup" JSON export. Consequence NOT yet implemented: moving cache/outbox from localStorage to IndexedDB (size/robustness) and encrypting it.


## 10. Plan structure benchmarks (researched 26 Nov 2026; patterns only, prices change)
| Finding | Status | Source |
|---|---|---|
| Claude (Anthropic) sells Free, Pro, Max (higher-usage tiers: roughly 5x and 20x Pro usage), Team (per-seat, with different seat types) and Enterprise (self-serve and sales-assisted); an extra top individual tier is listed on the pricing page; monthly vs discounted annual billing | CONFIRMED (official pricing pages, structure only; exact prices NOT copied) | https://claude.com/pricing ; https://claude.com/pricing/max ; https://claude.com/pricing/team |
| Pattern: lower tiers are limited by USAGE, upper tiers add team/admin/security controls (audit, SSO-type features), top tiers are sales-assisted | SUPPORTED PATTERN (this one vendor) | same |
| Local anchor (from s.4): HysabOne pharma distribution from PKR 3,499/month billed yearly | VENDOR CLAIM | https://hysabone.com/industries/pharma-distribution/ |
Translation used for InvoiceFlow (a design choice, not a price decision): value metric = invoices per month, with users, warehouses and devices as secondary limits; admin/audit/API/accounting features at upper plans; free plan small but able to show the real value; offline billing on EVERY plan (product principle from the owner).
All numbers in the `plans` seed (0011) are PLACEHOLDERS. Not researched: willingness to pay, cost to serve, Pakistani payment-gateway rules for recurring billing, tax treatment of subscriptions.

## 11. Payments in Pakistan for subscriptions (researched 26 Nov 2026)
| Finding | Status | Source |
|---|---|---|
| dLocal (cross-border payments provider) documents Pakistan: Visa and Visa Debit cards; wallets Alfa, Easypaisa, JazzCash, HBL Konnect; online bank transfer; plus "Easypaisa Wallet recurring" and "JazzCash Wallet recurring" (customer authorises once, then automatic deductions at daily/weekly/monthly intervals; Easypaisa minimum PKR 3). Wallets are growing and bank transfers are popular. dLocal's fees, eligibility for a small Pakistani SaaS and settlement terms are UNKNOWN | CONFIRMED (official docs); suitability UNKNOWN | https://docs.dlocal.com/docs/pakistan |
| PayFast (APPS) was reported as the first Pakistani payment gateway with an SBP commercial licence (2021) and accepts scheme cards, mobile wallets and bank accounts | CONFIRMED (news report) | https://propakistani.pk/2021/05/25/payfast-becomes-first-pakistani-payment-gateway-to-get-commercial-license-from-sbp/ |
| A PayFast partner guide copy lists channels (VISA, MasterCard, Amex, UnionPay, PayPak, Raast, bank accounts, wallets), example merchant discount rates (Raast request-to-pay 0.95%, account/wallet 2.20%, local card 2.95%, international card 3.50%) and onboarding needs (registered business, NTN-type registration proof, business address proof, business bank account) | SECONDARY (document copy on Scribd; rates may have changed) | https://www.scribd.com/document/830160195/Partner-Guide99 |
| Safepay got SBP pilot approval as a payment operator/provider (Aug 2022) and requires merchant KYC/onboarding documents before live payments, usually reviewed within about 48 hours; a regional-gateways blog says it supports recurring payments. Its CURRENT licence status is UNVERIFIED | CONFIRMED (2022 news + vendor help pages); current status UNVERIFIED | https://www.dawn.com/news/1705214 ; https://safepay.helpscoutdocs.com/article/50-starting-with-safepay-step-by-step-guide |
| SBP "Rules for Digital On-boarding of Merchants" (2019): merchants accept digital payments for legitimate goods/services; one CNIC holder may have only one merchant account at an acquiring institution | CONFIRMED (SBP document) | https://www.sbp.org.pk/psd/2019/C3-Annex.pdf |
| `raqm-core` is an unofficial community SDK (work in progress) for EasyPaisa/JazzCash; NOT a basis for production billing | CONFIRMED (package page) | https://pypi.org/project/raqm-core/ |
Consequences: (1) live gateway billing needs a registered business, NTN-type proof and a business bank account, and a KYC wait, so it cannot be assumed to exist yet; (2) fees of roughly 2-3.5% per card/wallet payment must be priced in (example rates only); (3) recurring charging is clearest via wallet-recurring through an aggregator; recurring CARD rules in Pakistan are NOT researched; (4) never store card data, use the provider's hosted checkout.
Decision implemented (0014): Phase A = manual payment (bank transfer / JazzCash / Easypaisa to the owner's account, customer submits the reference, platform admin confirms with a reason, audited). Phase B (later, after company registration) = gateway adapter that calls the same confirm step from an idempotent webhook.
NOT researched: official JazzCash and Easypaisa merchant API docs/fees, tax on subscription services, refunds/chargebacks, whether foreign processors accept Pakistani businesses.
