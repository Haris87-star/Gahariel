# Product Requirements Document (PRD) — Nirmaan Nexus

**Tagline:** _The Art of Building Better_  
**Product Category:** Multi-Tenant Construction Operating System (B2B SaaS + Customer & Workforce Ecosystem)  
**Initial Target Market:** Bengaluru, Karnataka, India (Pilot: founder's father's contracting business)  
**Target Private Demonstration Date:** December 25, 2026

---

## 1. Executive Summary & Core Problem

**Primary Product Standard — Literacy-Independent Operation:** The founder's father (first intended pilot) is an experienced construction contractor who cannot read or write. Kannada UI translation alone is insufficient. Nirmaan Nexus MUST progressively enable him to run essential daily construction operations independently—recording attendance, cash advances, expenses, customer payments, hearing outstanding balances, preparing voice-assisted quotations, protecting extra work with ScopeLock, and sending client progress updates—without depending on reading, writing, English literacy, external calculators, spreadsheets, or continuous founder assistance. Automated accessibility checks never substitute for human usability verification with a representative non-literate user.

Small and mid-sized residential and commercial building contractors in India manage projects worth ₹25 lakhs to ₹5+ crores using fragmented paper notebooks, verbal commitments, WhatsApp voice messages, and informal spreadsheets. This creates four severe operational failures:

1. **Uncontrolled Scope Creep:** Customers frequently change tiles, electrical points, dimensions, or cancel partially built work mid-project. Without structured change orders, contractors absorb unbilled material/labour losses or face disputes over final bills.
2. **Profit Blindness:** Contractors confuse cash received in the bank with profit earned, failing to separate customer advances, supplier liabilities, unpaid worker wages, and committed material costs.
3. **Literacy Barrier:** Skilled contractors, maistris, and workers often cannot read or write English—or even Kannada—comfortably. Existing ERP tools built around dense English tables fail on real construction sites.
4. **Zero Institutional Property Memory:** Once a building is handed over, concealed plumbing/electrical layouts, warranties, and structural inspection records are lost.

Nirmaan Nexus solves all four inside **one coherent multi-tenant platform** powered by **VoiceOS**, **ScopeLock**, **ProfitGuard**, and **BuildingLife**.

---

## 2. User Personas & Ecosystem Roles

| Role Code              | Primary Persona                                                          | Literacy & Device Profile                                            | Core Jobs-to-be-Done                                                                                                                                                                                |
| :--------------------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contractor_owner`     | Contracting business owner (Pilot: founder's father)                     | Limited literacy; low/mid-tier Android phone; Kannada speech primary | Speak daily expenses & attendance, approve quotes/changes, monitor project profit & cash due                                                                                                        |
| `contractor_manager`   | Office manager / estimator                                               | Literate (KN/EN); laptop or tablet                                   | Build quotations, manage contracts, reconcile bills, prepare invoices                                                                                                                               |
| `supervisor_engineer`  | Site supervisor / civil engineer                                         | Literate; mobile on noisy sites                                      | Verify concealed work, mark inspections, log task progress, enforce dependencies                                                                                                                    |
| `worker_subcontractor` | Mason, plumber, electrician, bar bender, painter, centring, daily labour | Varied/low literacy; entry-level Android                             | View/hear assigned tasks, check attendance & wages, submit voice/photo progress & material requests                                                                                                 |
| `customer`             | Homeowner / commercial client                                            | Literate (EN/KN); smartphone/desktop                                 | Track site photos, review/approve ScopeLock changes, view payments & building passport                                                                                                              |
| `supplier`             | Hardware, cement, steel, electrical vendor                               | Literate; smartphone/desktop                                         | Receive POs, submit delivery challans & invoices, track payment status                                                                                                                              |
| `accountant`           | External CA / internal bookkeeper                                        | Literate; desktop                                                    | Export GST-ready expense/receipt ledgers, reconcile cash/bank & audit trails                                                                                                                        |
| `platform_admin`       | Startup founder / operator (Founder Command Centre)                      | Technical; desktop/mobile                                            | Platform analytics, tenant/user lifecycle, subscriptions/trials, infra health & quotas, security events, audit logs, authorized support grants, feature flags, backups, announcements & maintenance |

---

## 3. Priority Classification (P0 / P1 / P2)

Given the **December 25, 2026** private demonstration target (23 days from Phase 0 completion on December 2, 2026), requirements are strictly tiered:

- **P0 (Launch-Critical — Private Demo & Pilot Core):**
  - **One Unified Installable PWA:** Single frontend application with role-specific lazy-loaded workspaces (including isolated Founder Command Centre routes gated by server-side authorization; never a separate admin frontend).
  - Multi-tenant auth, session security, tenant isolation, invite onboarding; extendable before public onboarding with dual-channel SMS OTP (`E.164`) + Email OTP over canonical identities (extending—never replacing—WebAuthn passkeys, allowing email-less phone onboarding without fake email identities, never auto-merging unverified matches, prioritizing fingerprint/screen-lock passkeys post-onboarding, and never auto-speaking OTP digits aloud in public). Public signup strictly blocked from creating `platform_admin`; OTP-only sessions strictly barred from privileged founder routes; phishing-resistant WebAuthn passkeys required for founder accounts; dev credentials, source code access, infra secrets, and deploy controls kept outside the public app.
  - Imperial Noir UI + High-Contrast mode + Kannada (`kn`) & English (`en`) UI strings.
  - Contractor Workspace: Projects/Sites, Quotations (basic line items), SmartContract v1 creation, Expenses, Customer Payments, Labour Attendance & Wage accrual.
  - **ScopeLock Core:** 11-state change request lifecycle, cost/credit breakdown in integer paise, append-only contract versioning on implementation, duplicate-charge prevention.
  - **ProfitGuard Core:** Original vs. revised contract value, actual expenses, committed vs. remaining estimates, cash received, outstanding customer balance, projected gross profit.
  - **Customer Portal:** Authorized project view, site photos, approved contract & ScopeLock review/approval, payment ledger (strictly redacted from contractor margins).
  - **VoiceOS P0:** Large microphone workflow for Kannada/English expense & attendance drafting with spoken/audio confirmation + explicit Confirm/Cancel + audio-note fallback when offline or unsupported.
  - **Offline Drafts P0:** IndexedDB outbox for expenses, attendance, and site photos with idempotency keys and clear sync indicators.
  - **Public Business Page (Minimal P0):** Branded contractor landing + enquiry submission (LeadConnect).

- **P1 (Important — Early Pilot Expansion, Post-Dec 25):**
  - Full Worker/Subcontractor portal (task view, measurement logs, trade bills).
  - Supervisor & Engineer inspection workflows + **Dependency Intelligence** (predecessor/successor DAG, concealed-work locks, documented overrides).
  - **HiddenWorks** dedicated photo/drawing tagging by room/wall/conduit.
  - **MaterialPulse** full inventory stock ledger & Supplier PO/delivery portal.
  - **Accountant** read-only reconciliation exports (CSV/PDF GST summary).
  - **Document Centre** branded PDF generation for quotations, contracts, and receipts.
  - Full **BuildingLife** digital building passport export & ownership transfer.

- **P2 (Post-Pilot — Scale & Commercial SaaS):**
  - **Worker Network** consent-based portable work profiles.
  - **Subscription & Tenant Billing (Server-Authoritative Entitlements & Anti-Piracy):** Automated billing/webhooks (`Razorpay`/`Stripe` with server-side signature, payment status, and idempotency verification) plus live SMS/Email OTP channels (replaceable provider adapter + Indian TRAI DLT compliance) remain feature-flagged off until explicit founder authorization under the `₹0` initial policy. Supports configurable commercial baseline policies (stored authoritatively server-side, never hardcoded immutable rates or prematurely enforced in pilot): **Individual Contractor** (`₹499/month`, `5` active projects), **Professional Contractor** (`₹999/month`, `20` active projects), **Multi-site Company** (`₹2,499/month`, `100` active projects), and **Custom Solutions** (starting from `₹9,999`, terms & capacity by agreement). One contractor business subscription covers multiple projects within its allowance without per-project fees, includes authorized access for homeowners and invited workforce participants, excludes completed projects from active-project counts (subject to storage policies), includes a **30-day card-free trial** (1 standard trial/business, `5` active projects, server dates + admin extensions), a **3-day renewal grace period**, manual/AutoPay renewal (AutoPay cancellation stops future collection without cutting paid access), read-only + export retention upon expiry, permanent security updates regardless of tier, and **lifetime complimentary premium access** for the founder's father's business while operational (within reasonable security/infra limits, no ordinary project caps, bound strictly by `tenant_id` without hardcoded personal identities or `platform_admin` privileges).
  - **Accessible Authentication Hardening:** After assisted onboarding, prioritize biometric/device screen-lock WebAuthn passkeys alongside Kannada spoken instructions, recognizable icons, accessible OTP inputs, and OS OTP autofill (never reading numeric OTP digits aloud automatically in public environments, and never claiming literacy-independent authentication prior to real-device + representative-user testing).
  - **Business Intelligence** multi-project cross-site trend analytics and material wastage anomaly detection.
  - Public contractor portfolio gallery builder & SEO multi-page CMS.
  - Native Android wrapper / on-device WASM ASR exploration if browser speech proves insufficient in field trials.

---

- **LabourTrack Workforce Scheduling & Multi-Employer Canonical Support (Phase 6 Extension):** Support daily-wage labourers and construction tradespeople with optional worker accounts, free authorized worker access (included in contractor subscriptions), and full operation for workers without smartphones or email addresses. Support one canonical worker account securely linked to multiple authorized contractor businesses (`tenant_memberships`) with strictly tenant-isolated attendance, wages, and payment histories; weekly availability & shift scheduling (`morning`, `evening`, `night`, `overnight` with cross-midnight calculations); multiple non-overlapping shifts & sites; concurrency-safe overlap prevention plus configurable rest-period & travel-buffer validation; full-day/half-day leave, paid/unpaid leave per applicable configured terms, weekly & contractor-declared holidays, emergency absence, leave requests/approvals/cancellations, site transfers, replacement workers, configurable overtime/night-shift allowances, weekly wage settlements, and attendance/wage correction requests. Strictly separate scheduled shifts from actual attendance and earned wages; reconcile same-day multi-shift logging without duplicate wage accrual; reveal only necessary cross-contractor busy/conflict status without disclosing another business's confidential details; and require regulatory review before commercial rollout rather than inventing statutory wage, overtime, or rest rules.
- **Voice-First Operational Capabilities (Staged Across Phases 5–7+):**
  - **Voice-First Contractor Operating Mode:** Prominent microphone control, recognizable operational icons, worker photos (with consent) or spoken name selection, spoken Kannada navigation/instructions/summaries, replay buttons, guided error recovery, minimal typing, consistent screens, and full-screen Confirm/Fix controls requiring zero toast reading.
  - **LabourTrack Saturday Settlement & Voice Scheduling (Phases 6–7):** Spoken worker selection, leave recording, shift assignment, site transfers, daily/half-day/multi-shift attendance, historical rate snapshots, cash advances, weekly settlements, partial payouts, carry-forward balances, spoken wage summaries, printable settlement records, spoken confirmation before financially consequential changes, duplicate-advance protection, and zero double-counting between advances/payouts and general expenses—using zero paid APIs for core scheduling.
- **Voice-to-Quotation & Billing:** Structured Kannada speech -> unconfirmed draft quotation/measurement/payment-request line items using deterministic domain calculators, clarification prompts for ambiguous rates/quantities, bilingual printouts—never inventing rates, legal terms, tax classifications, or client consent.
- **Voice-Originated ScopeLock & ClientConnect:** Spoken change requests preserving agreed-vs-requested work, client provenance, cost/schedule impact, recoverable material credits, explicit contractor confirmation + authenticated customer approval; optional voice-originated daily client updates shareable via manually initiated authenticated WhatsApp links (never unrestricted public financial links).
- **MaterialPulse & Supplier Ecosystem (Future P1/P2):** Voice material requests, receipt photo OCR (strictly as unconfirmed drafts post privacy/accuracy review), supplier quotes/deliveries, and disclosed distributor commissions only after commercial supplier agreements—never live payments, commissions, or private procurement data resale during pilot.

- **Commercial SaaS Revenue & Expansion Roadmap (Post-Demo Validation; ₹0 Expenditure Preserved Now):**
  1. **Contractor Subscriptions & Included Homeowner/Workforce Collaboration:** Core multi-site subscriptions (`Individual Contractor`, `Professional Contractor`, `Multi-site Company`, `Custom Solutions`) encompassing Kannada voice-assisted quotations & measurement sheets, stage-wise construction bills, weekly worker settlement & advances, voice-based daily construction updates, homeowner progress dashboards (included through contractor subscriptions), manually initiated WhatsApp sharing, and material delivery records.
  2. **Homeowner & Portfolio Extensions (Optional Future Tiers):** Enhanced property handover timelines, historical documentation reporting, and verified contractor portfolios.
  3. **MaterialPulse, Receipt Scanning, Supplier Network & Procurement (P1/P2 Commercial Expansion):** Secure, accurate, cost-appropriate receipt OCR (strictly as unconfirmed drafts), verified supplier network & material delivery tracking, future bulk procurement aggregation, and future disclosed distributor commissions backed by genuine commercial supplier agreements and explicit privacy consent.
     _(All feasible commercial ideas remain preserved in the roadmap across Phases 5–11; no paid subscriptions, billing cards, paid OTP providers, inventory purchases, or unsupported commercial guarantees are enabled prior to explicit founder authorization.)_

## 4. Integrated Module Map (20 Coherent Modules)

All 20 modules operate over shared canonical entities (`tenants`, `projects`, `contracts`, `change_requests`, `work_tasks`, `expenses`, `payment_transactions`, `media_assets`, `audit_logs`):

| #   | Module                         | Priority                             | Primary Entities                                                                                                                             |
| :-- | :----------------------------- | :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **LeadConnect**                | P0 (Basic) / P2 (CMS)                | `leads`, `projects`                                                                                                                          |
| 2   | **Quote Intelligence**         | P0                                   | `quotations`, `quotation_items`                                                                                                              |
| 3   | **SmartContract**              | P0                                   | `contracts`, `contract_versions`                                                                                                             |
| 4   | **ScopeLock**                  | P0                                   | `change_requests`, `change_request_items`, `change_request_events`                                                                           |
| 5   | **ProfitGuard**                | P0                                   | Derived deterministically from `contract_versions`, `change_requests`, `expenses`, `purchase_orders`, `wage_ledgers`, `payment_transactions` |
| 6   | **SiteVoice (VoiceOS)**        | P0 (Expense/Attend) / P1 (Tasks)     | `voice_drafts`, `media_assets`                                                                                                               |
| 7   | **MaterialPulse**              | P1                                   | `materials`, `material_movements`, `purchase_orders`, `purchase_order_items`                                                                 |
| 8   | **LabourTrack**                | P0 (Attend/Wage) / P1 (Subcon bills) | `attendance_logs`, `wage_ledgers`, `subcontractor_bills`                                                                                     |
| 9   | **SiteSync**                   | P0 (Photos/Sites) / P1 (Full tasks)  | `projects`, `work_tasks`, `media_assets`                                                                                                     |
| 10  | **HiddenWorks**                | P1                                   | `hidden_work_records`, `inspections`, `media_assets`                                                                                         |
| 11  | **ClientConnect**              | P0                                   | `projects`, `contracts`, `change_requests`, `invoices`, `media_assets`                                                                       |
| 12  | **PayTrack**                   | P0                                   | `invoices`, `payment_transactions`                                                                                                           |
| 13  | **TrustLedger**                | P0                                   | `audit_logs`, `change_request_events`                                                                                                        |
| 14  | **BuildingLife**               | P1                                   | `building_passports`, `passport_entries`, `passport_access_grants`                                                                           |
| 15  | **Dependency Intelligence**    | P1                                   | `work_tasks`, `task_dependencies`, `task_overrides`                                                                                          |
| 16  | **Business Intelligence**      | P2                                   | Aggregated read models over ProfitGuard & MaterialPulse                                                                                      |
| 17  | **Worker Network**             | P2                                   | Consent-gated opt-in worker credentials (future schema)                                                                                      |
| 18  | **Notification Centre**        | P0 (In-app) / P1 (Email)             | `notifications`                                                                                                                              |
| 19  | **Document Centre**            | P1                                   | `media_assets`, deterministic printable views / PDF exports                                                                                  |
| 20  | **Subscription & Tenant Mgmt** | P0 (Manual) / P2 (Billing)           | `tenants`, `subscription_entitlements`, `support_access_grants`                                                                              |

---

## 5. Non-Functional Requirements

- **Accessibility:** WCAG 2.2 AA target; minimum `48x48px` touch targets; keyboard navigation; visible focus rings; simplified High-Contrast mode; strict **Kannada (`kn`) and English (`en`) ONLY** initial language release (`ADR-033`, regional expansion deferred to 6–9 month post-launch review).
- **Performance Budgets (Low-end Android over 3G/4G):**
  - Initial route JS payload (gzipped): `<= 160 KB` (code-split routes per workspace).
  - Total initial load including bundled subset fonts: `<= 550 KB` cached via Service Worker after first visit.
  - Cold API p95 latency (Worker + D1 single-region/edge): `<= 250 ms` for standard reads.
- **Reliability & Data Integrity:** Optimistic concurrency (`version` column) on contracts, change requests, and invoices; idempotent offline mutation replay; 7-day automatic D1 Time Travel + scheduled logical SQL backups.
- **Commercial Compliance:** All dependencies and cloud tiers must legally allow commercial SaaS operation under ₹0 initial expenditure (documented in [`CLOUD_DEPLOYMENT.md`](CLOUD_DEPLOYMENT.md)).

---

## 6. Unified Founder Command Centre & Human-Centred Standards

### 6.1 Founder Command Centre Progressive Scope

Accessed through the same installable PWA via isolated, lazy-loaded routes (`/app/admin/*`) restricted strictly to server-verified privileged founder accounts (`is_platform_admin = 1` + strong MFA/passkey):

- **Phase 2 / P0 Foundation:** Tenant & user registry, suspension/recovery controls, security events, TrustLedger platform audit logs, authorized `support_access_grants` workflow (never unrestricted routine access to tenant financial tables or customer documents), and basic infra health.
- **Phase 9–10 / Pre-Public-Onboarding Security & Entitlements:** Server-authoritative `subscription_entitlements` enforcement (anti-piracy protection against tampered client state), replaceable OTP provider adapter (feature-flagged disabled during `₹0` pilot), hosting quota monitoring (`Workers`, `D1`, storage adapter), backup & D1 Time Travel recovery status, release metadata, feature flags, platform announcements, maintenance controls, and **Founder Impact Analytics** (privacy-preserving aggregate platform adoption/value metrics, labeled Competition Demo sample mode, and consent-approved exportable case studies with purpose/audience/retention/withdrawal controls — zero unrestricted access to tenant financials/wages and zero `support_access_grants` repurposing).
- **Post-Pilot / P2 SaaS & Founder Subscription Operations:** Founder Command Centre subscription administration supporting Individual Contractor, Professional Contractor, Multi-site Company, Custom Solutions, complimentary/lifetime grants (e.g., for the founder's father's business via tenant ID without `platform_admin` privilege or hardcoded personal fields), trials, promotional extensions, suspension/revocation (all gated by recent WebAuthn step-up + `audit_logs`), plus automated provider billing only after explicit founder authorization.

_(Any fictional administrative preview during pre-auth phases MUST be explicitly labelled and excluded from production builds.)_

### 6.2 Human-Centred Design & Zero AI Slop Policy

- Every role workspace MUST be crafted around its user's actual workflow—never cloning one generic card-grid template across Contractor, Homeowner, Worker, Supplier, and Founder screens.
- Strictly follow the Zero AI Slop and Quality Gate standards defined in [`AGENTS.md`](../AGENTS.md) and [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md).

---

## 8. Phase 5 Delivered Extensions: Simplicity-First UX, ClientConnect, LeadConnect & Founder Attribution

- **Simplicity-First Contractor Reorganization:** Preserves full backend functionality behind progressive disclosure drawers and secondary sub-navigation while simplifying the mobile-first workspace around **Projects**, **Workers**, **Money**, and **Customers**, beneath a Daily Summary strip and single Voice button (VoiceOS engine staged for Phase 7).
- **ClientConnect Customer Workspace:** Gives invited homeowners dedicated project dossiers, quotation review (`accept`/`reject`/`clarify`) -> idempotent `SmartContract v1` creation, ScopeLock change review, published daily progress updates (`internal_private_notes` excluded), stage-wise payment request tracking, pending UPI/bank payment reporting, clarifications, deduplicated bilingual notifications, and explicit contractor access revocation.
- **LeadConnect Public Profiles, Portfolio Showcase & Enquiries:** Optional contractor-published `/b/:slug` pages (`is_published = 0` draft by default; zero fake stats/ratings/stock images) with consent-gated multi-item Portfolio Showcase (`completed`/`ongoing`, `contractor_reported` vs `nirmaan_recorded`, QR SVG code, photo uploads cleanly deferred pending EXIF/R2 authorization), consented testimonials, consent-backed enquiries (`POST /api/v1/public/tenants/:slug/leads`), funnel metrics, and single-conversion workflows (`/app/contractor/leads`).
- **Document Studio, Standalone Competitive Bids & Remote Daily Monitoring (`Phase 5.1`):** Declarative snapshot-isolated letterhead templates (`/document-templates`), standalone quotations/tenders (`/competitive-quotes` with private ProfitGuard margin & below-cost alerts plus explicit atomic `won` conversion), and quantitative daily site monitoring summaries (`/contractor/monitoring/daily-summary`) cleanly organized inside `/app/contractor/quotes` & Operations drawers.
- **Founder & Vision Attribution (`/about`):** Introduces `Harish P.` (`Founder & Technopreneur`, `Computer Science & Engineering`) discreetly via public footer links while holding extended biography and photo unpublished by default until `platform_admin` step-up approval.

### Phase 9 Final Closure — MaterialPulse Bill Intelligence, Saturday Accounts & Gahariel Data Freedom (`0.9.0-phase9`)

- **MaterialPulse Bill Intelligence (`0016`–`0017`):** Supports 4 recording pathways (`contractor_voice`, `shopkeeper_assisted_voice` without requiring a shopkeeper account or app, `manual`, and deferred `future_bill_scan` returning `503 OCR_DISABLED_DEFERRED`), explicit total-only breakdown when line items are unavailable, duplicate purchase warnings without hard-blocking separate bills, and strictly compatible-unit historical price comparisons.
- **Extended Saturday Business Accounts & Real Offline Operation:** Combines site-wise, supplier-wise, and consolidated reports across daily/weekly/monthly/quarterly/yearly/custom ranges with clickable individual purchase details, document origin distinction (`original_supplier_bill_deferred_on_device` vs `gahariel_generated_purchase_summary`), Kannada spoken summaries, `auto_settled: false`, and visible separation of pending Dexie offline drafts (`OfflineOutboxPanel`) from authoritative synchronized totals.
- **Gahariel Data Freedom (`/app/exports`):** Zero-fee universal document export centre supporting Print/PDF HTML, formula-safe CSV, genuine OOXML `.xlsx`, `.zip` archives, and structured JSON with batch pagination metadata (`total_count`, `returned_count`, `has_more`, `next_offset`, `X-Export-*` headers) and preserved access after subscription expiry.
