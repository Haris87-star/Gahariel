# Measurable Acceptance Criteria — Nirmaan Nexus

Every requirement below must be verified empirically before marking its corresponding phase complete.

---

## 1. Multi-Tenancy & Security Acceptance Criteria

- **AC-SEC-01:** Requesting any `/api/v1/projects/:id/*` resource belonging to Tenant B while authenticated as Tenant A returns HTTP `403` or `404` with zero Tenant B data in headers or body.
- **AC-SEC-02:** `customer` API payloads for projects, quotations, change requests, and ledgers contain zero contractor internal fields (`estimated_cost_paise`, `estimated_cost_rate_paise`, `contractor_profit_impact_paise`, worker wages).
- **AC-SEC-03:** `platform_admin` attempting to read tenant financial routes without an active `support_access_grants` row receives HTTP `403`.
- **AC-SEC-04:** Primary authentication executes cleanly on Cloudflare Workers (`workerd`) using FIDO2/WebAuthn passkeys (`ES256`/`RS256`, `ADR-013`), single-use expiring challenges, `userVerification: 'required'` for privileged founder accounts, and salted SHA-256 single-use 128-bit recovery codes without PBKDF2 CPU exhaustion.
- **AC-SEC-05:** Uploading a `.html` or `.svg` file renamed to `.jpg` is rejected by magic-byte validation (`415`/`422`).

## 2. ScopeLock & SmartContract Acceptance Criteria

- **AC-SL-01:** Approving a quotation creates `contracts` + `contract_versions` (`v1`) with valid `content_sha256`. Subsequent edits to the quotation are blocked (`409`).
- **AC-SL-02:** Every illegal state transition outside the 11-state FSM table returns `422 SCOPELOCK_INVALID_TRANSITION`.
- **AC-SL-03:** Concurrent `implemented` transitions on two CRs sharing the same `base_contract_version_id` allow exactly one to succeed (`200`) and reject the second with `409 CONTRACT_VERSION_STALE`.
- **AC-SL-04:** Implementing a `customer_approved` CR appends `contract_versions` (`v+1`), leaves `v1` byte-for-byte unchanged, and posts a `scopelock_credit` transaction when `net_customer_delta_paise < 0`.
- **AC-SL-05:** `defect_rework` CRs enforce `net_customer_delta_paise = 0` by default unless explicit mixed-scope addition is itemized and approved.

## 3. ProfitGuard Financial Engine Acceptance Criteria

- **AC-PG-01:** Zero floating-point types or decimal rounding drift across `10,000` randomized paise/milli-unit/bps property tests.
- **AC-PG-02:** Accruing worker daily wages and later marking a payout never double-counts labour cost in `actual_expenses_paise`.
- **AC-PG-03:** `customer_outstanding_paise` strictly equals `revised_contract_paise - cash_received_paise` across positive, zero, and negative (credit) ScopeLock adjustments.
- **AC-PG-04 (Deterministic Worked Cashflow Reconciliation & Honest Labelling):** For `₹5,00,000` agreed contract, `₹1,00,000` confirmed customer payment, `₹25,000` paid non-wage expense, `5` full days @ `₹800/day` (`₹4,000` earned wages), and `₹2,000` wage payout: stored D1 records, `/projects/:id/summary`, `/wages/summary`, and `/contractor/dashboard` match identically (`₹4,00,000` customer balance, `₹4,000` earned wages, `₹2,000` wages due, `₹27,000` cash outflow, `₹73,000` net operating cash movement) and NEVER label net cash movement as `"profit"`.
- **AC-PG-05 (Worker Advances vs Incurred Labour Cost & Zero Cross-Worker Netting):** For a worker with `₹3,000` earned wages and `₹5,000` cash advance: ProfitGuard reports `₹3,000` incurred labour cost, `₹5,000` cash outflow, `₹2,000` unadjusted advance, and `₹0` earned wages outstanding; when the worker subsequently earns `₹2,000`, incurred labour cost becomes `₹5,000` and unadjusted advance becomes `₹0` with no extra cash outflow fabricated; and one worker's overpayment never offsets another worker's unpaid wages.
- **AC-PG-06 (Forecast Completeness, Confirmed Zero Estimate & Budget Variance Sign):** Absent budget/remaining estimates return `forecastCompleteness = 'incomplete'` and withhold projected profit/margin rather than fabricating `100%` margin (`UNLINKED_BUDGET_BASELINE`), while explicitly saved `0` baselines (`confirmed_budget`) compute complete forecasts, incomplete sites are excluded from complete portfolio profit/margin rollups, and `budgetVariancePaise = revisedEstimatedBudgetPaise - forecastTotalCostPaise` uses negative sign strictly for overruns.
- **AC-LT-01 (Saturday Weekly Settlement & Duplicate Advance Guard):** Wage advances, attendance accruals, and Saturday partial/full settlements preserve carry-forward unpaid balances and historical rate snapshots, block duplicate same-day attendance/advances, and support spoken/printable weekly settlement readouts (Phases 6–7).

## 4. VoiceOS & Literacy-Independent UX Acceptance Criteria

- **AC-VO-01:** A user can complete an expense entry (e.g., 10 bags cement @ ₹350 = ₹3,500) using site cover photo tap + VoiceOS flow + Confirm button without typing a single character.
- **AC-VO-02:** Turning off network connectivity disables online `SpeechRecognition` cleanly, plays the offline Kannada audio cue, saves a `MediaRecorder` / keypad draft locally, and displays **"Saved on phone — waiting for internet"**.
- **AC-VO-03:** Missing `kn-IN` OS TTS voice falls back to bundled/consented prerecorded Kannada audio clips without silent failure, silent English/Hindi audio substitution, or uncaught console errors.
- **AC-VO-04 (Spoken Read-Back & Clarification Guard for Quotes, ScopeLock & ClientConnect):** Voice-originated quotations, ScopeLock change orders, wage advances/settlements, and ClientConnect daily updates play spoken Kannada read-back and ask explicit clarification prompts for ambiguous quantities/rates before committing any state change; verbal input never claims verified customer consent.
- **AC-ACC-PILOT (Mandatory Representative Non-Literate Human Usability Gate — Pre-Pilot):** Automated `@axe-core/playwright` audits NEVER replace human testing. Before approving the private pilot, a representative consenting contractor user who cannot read or write must be assessed on an actual Android phone across all 12 tasks—(1) open app, (2) passkey sign-in, (3) select site, (4) identify worker, (5) record cash advance, (6) record attendance, (7) record expense, (8) record customer payment, (9) hear outstanding balances, (10) correct wrong amount, (11) cancel unfinished action, (12) recover from ASR failure—recording task completion, confusion points, errors, and human assistance needed.

## 5. Offline Sync, Design & Cloud Deployment Acceptance Criteria

- **AC-OFF-01:** Creating 5 offline drafts, closing and reopening the browser, and restoring internet syncs all 5 drafts once (exact idempotency; zero duplicates).
- **AC-OFF-02:** Clicking Logout deletes the user's Dexie IndexedDB database and private Service Worker API cache entries.
- **AC-UI-01:** All P0 screens pass `@axe-core/playwright` WCAG 2.2 AA rules in both Imperial Noir and High-Contrast (`data-contrast="high"`) modes at `360x800` viewport with touch targets `>= 48x48px`.
- **AC-UI-02:** Responsive layouts across `320px`, `360px`, `390px`, and `430px` mobile viewports render with zero horizontal overflow (`scrollWidth <= innerWidth`), single-row compact headers (secondary controls cleanly tucked in an accessible menu), `viewport-fit=cover` safe-area support, and non-overlapping bottom clearance above fixed mobile navigation at full scroll.
- **AC-UI-03:** User-facing copy displays zero raw database enums (`contractor_approved`, `implemented`) or internal engineering jargon (`DTO`, `P0/P1/P2`, phase tags) outside developer-only previews.
- **AC-OPS-01 (Laptop-Off Gate):** Deployed app passes full end-to-end smoke test (Contractor login -> Voice expense -> ScopeLock CR -> Customer approval -> ProfitGuard check) from an independent mobile phone on cellular 4G while the founder's laptop is completely switched off.

## 6. Founder Command Centre, Security & Craft Quality Gate Criteria

- **AC-FND-01:** Public registration (`/api/v1/auth/register`) rejects or ignores any attempt to set `is_platform_admin = 1` or elevate privileges; Founder Command Centre routes are lazy-loaded in isolated chunks and enforce server-side `platform_admin` + strong MFA/passkey verification once Phase 2+ auth is active.
- **AC-FND-02:** Every privileged Founder Command Centre operation (tenant suspension, feature flag toggle, maintenance mode, pricing change, support entry) validates inputs, checks authorization, writes an immutable `audit_logs` record, and never grants unrestricted reads of tenant financial ledgers or customer documents without an active `support_access_grants` row.
- **AC-FND-03:** Fictional administrative previews are explicitly badged as fictional samples and physically excluded from production builds (`ProductionBlockedPage` / zero dev role switcher).
- **AC-QA-01 (Mandatory Phase Quality Gate):** Every phase completion report includes empirical verification of rendered desktop & mobile screens, tested interactions, `@axe-core/playwright` WCAG 2.2 AA & responsive checks, natural EN/KN copy review, placeholder audit, backend integration check, zero critical console errors, and an explicit honest disclosure of any remaining generic or unfinished UI elements.

## 7. Anti-Piracy, Subscription Entitlements & Dual-Channel OTP Criteria (Phases 9–10)

- **AC-ENT-01 (Client Tamper Resistance):** Modified frontend subscription flags, `localStorage` overrides, altered bundle code, client-submitted roles/tiers, or spoofed headers cannot unlock protected backend premium features (`403 FEATURE_NOT_ENTITLED`).
- **AC-ENT-02 (Entitlement Write Protection):** Any unauthorized API request to change a tenant's plan, grant complimentary/lifetime access, extend a trial, or replay/forge a billing webhook is rejected (`401`/`403`/`400`), with zero entitlement state mutation.
- **AC-ENT-03 (Free Tier Enforcement):** A free/unentitled account is strictly blocked (`403`) from protected premium backend endpoints.
- **AC-ENT-04 (Tenant-Bound Complimentary Grants):** Complimentary premium or lifetime complimentary access granted by verified `platform_admin` + recent WebAuthn step-up unlocks authorized premium features strictly for the targeted `tenant_id`, writes to `audit_logs`, uses zero hardcoded identities, and never elevates the recipient to `platform_admin`.
- **AC-ENT-05 (Cross-Tenant Entitlement Isolation):** Entitlement status and quota checks on Tenant A never expose or authorize access to Tenant B resources (`403`/`404`).
- **AC-OTP-01 (OTP Lifecycle & Concurrency Integrity):** Expired (`> 5m`), replayed, concurrently redeemed, wrong-purpose, or incorrect OTP codes are atomically rejected (`RAISE(ABORT)` / `401`/`409`).
- **AC-OTP-02 (Abuse & Zero Disclosure Controls):** OTP brute-force verification attempts (max attempt cap) and resend bursts (cooldown + per-account/destination/IP/global thresholds) trigger rate limiting (`429`), while production API responses, server/browser logs, screenshots, and admin dashboards expose zero OTP digits; generic responses prevent account enumeration.
- **AC-OTP-03 (Contact Verification & No Unsafe Auto-Merge):** Unverified email or phone numbers cannot authenticate, and matching unverified identifiers never merge accounts.
- **AC-OTP-04 (Canonical Identity Resolution):** Linked verified phone (`E.164`) and verified email resolve to the same canonical `user_id`; email-less phone onboarding completes without synthesizing fake email strings.
- **AC-OTP-05 (Privileged Session Boundary):** An OTP-only login session (`auth_method = otp_sms | otp_email`) is blocked (`403`) from Founder Command Centre (`/app/admin/*`), admin recovery, subscription grants, account suspension, `requireRecentAuth` bypass, and silent privileged passkey enrollment.
- **AC-OTP-06 (Passkey Preservation & Audio Safety):** Enabling optional OTP channels preserves all existing WebAuthn passkeys, recovery codes, and founder bootstrap locks; Kannada spoken auth instructions never automatically read sensitive numeric OTP codes aloud in public environments.
- **AC-ENT-06 (Trial & Active-Project Allowance Lifecycle):** Standard 30-day card-free trial enforces 1 trial per business, `5` active project allowance, server-authoritative start/expiry dates, exclusion of completed projects from active-project consumption, zero per-project fees within allowance, and `platform_admin`+WebAuthn trial extension logging.
- **AC-ENT-07 (3-Day Grace, AutoPay Cancellation, Read-Only Expiry & Safe PWA Updates):** Cancelling optional AutoPay stops future collection while preserving already-paid periods; expired accounts retain read-only access and data export after the 3-day grace period; complimentary accounts never require recurring payment; security updates stay accessible across tiers; and PWA updates preserve unfinished local IndexedDB drafts.

## 8. Workforce Scheduling, Multi-Shift & Voice Scheduling Criteria (Phases 6–7)

- **AC-WF-01 (Multi-Business Canonical Worker & Cross-Employer Privacy):** One canonical worker account links securely to Tenant A and Tenant B (`worker_subcontractor`) with free authorized worker access; Tenant A attendance, wages, rates, and payments remain invisible to Tenant B, and cross-employer schedule conflict checks return only busy/overlap flags without disclosing the other contractor's name, client, site, or pay rate. Smartphone-less / email-less workers operate identically via tenant `worker_profiles`.
- **AC-WF-02 (Multi-Shift Reconciliation & Concurrency Conflict Locks):** Non-overlapping morning and evening shifts for the same worker on one calendar day succeed cleanly, while overlapping shifts, cross-midnight overlap conflicts, insufficient configured rest/travel buffers, duplicate shift logging, and concurrent assignment race requests abort atomically (`409 SCHEDULE_CONFLICT` / `409 ATTENDANCE_DUPLICATE`).
- **AC-WF-03 (Schedule vs Earned Wages Boundary):** Creating scheduled shift assignments, weekly holidays, or unpaid leave never auto-credits `wage_ledgers`; wages accrue strictly from logged `attendance_logs` or verified configured paid-leave/holiday ledger adjustments with zero duplicate wage accrual across multi-shift runs.
- **AC-WF-04 (Cross-Midnight Overnight & Allowance Math):** Overnight shifts crossing `00:00` compute exact integer minute/hour duration, configured overtime, and configured night-shift allowances without floating-point errors or fabricated statutory minimums.
- **AC-WF-05 (Leaves, Holidays, Transfers, Replacements & Correction Requests):** Full-day/half-day leave, emergency absence, weekly/contractor holidays, leave requests/approvals/cancellations, site transfers, replacement workers, and audited attendance/wage correction requests preserve rate snapshots and audit trails.
- **AC-VO-05 (Kannada Voice Scheduling & Consequential Confirmation):** Phase 7 Kannada VoiceOS supports worker selection, leave recording, shift assignment, site transfers, attendance, wage summaries, and weekly settlements with spoken read-back confirmation prior to financially consequential commits using zero paid external APIs.

---

## 9. Phase 5 Acceptance Criteria (`AC-P5-01` – `AC-P5-07`)

- **AC-P5-01 (Customer Privacy & Project Redaction):** Assigned homeowner sees only their active linked project(s), zero internal cost rates, zero internal ScopeLock cost deltas, zero contractor private site notes, and zero sibling-project data (`403` across projects and after membership revocation).
- **AC-P5-02 (Quote -> SmartContract v1 -> ScopeLock Integrity):** Homeowner quotation accept/reject/clarify records provenance + SHA-256 snapshot and idempotently generates `SmartContract v1` without duplicating contracts on retry (`idx_contracts_unique_accepted_quote`); ScopeLock CR changes update revised agreed balances transparently.
- **AC-P5-03 (Stage Payment Requests & Pending Reporting):** Stage payment requests stay within agreed contract limits (unless variance note logged) without inflating total contract value; homeowner-reported external payments stay in `pending` balance until contractor confirmation.
- **AC-P5-04 (LeadConnect Public Page & Single Conversion):** Unpublished `/b/:slug` returns `404`; published `/b/:slug` avoids fake ratings/testimonials/stock images and captures rate-limited consent-backed enquiries converted idempotently (`trg_lead_single_conversion`).
- **AC-P5-05 (Simplicity-First 4-Category Home):** Contractor Simplified Home centers Daily Summary + single Voice button above 4 clear category cards (`Projects`, `Workers`, `Money`, `Customers`) with <= 4 mobile bottom navigation items and clean progressive disclosure drawers.
- **AC-P5-06 (Gated Founder & Vision Attribution):** `/about` renders `Harish P.` (`Founder & Technopreneur`, `Computer Science & Engineering`) while hiding detailed bio/portrait until `platform_admin` step-up publish approval; contractor PDFs/sheets contain zero founder branding.
- **AC-P5-07 (WCAG 2.2 AA & Mobile Responsiveness):** All new public, customer, contractor LeadConnect, notifications, and vision screens pass `@axe-core/playwright` (`[]` violations), `scrollWidth <= innerWidth` across `320/360/390/430/768/1440px`, EN/KN parity, and zero console/page errors.
- **AC-P5-08 (Document Studio Snapshot & Security Boundary):** Templates validate declarative presets/`#RRGGBB` hex without HTML/JS execution; editing or deleting a template never changes submitted quotes/bids/contracts (`template_snapshot_json`), and printable footer labels disclose non-binding template status.
- **AC-P5-09 (Standalone Competitive Bids & ProfitGuard Privacy):** Standalone tenders save and lock on submit without an active project, warn immediately when quoted < internal cost (`isBelowCost`), allow immutable cloning (`revise`) and atomic single-use conversion when `won`, keep `unsuccessful`/`withdrawn` bids free of phantom projects/debt, and return `403` to customers/workers.
- **AC-P5-10 (Portfolio Consent, Provenance, Monitoring & EN/KN Scope):** Showcase hides unconsented/invisible items on `/b/:slug`, separates `contractor_reported` vs `nirmaan_recorded`, renders client QR SVGs cleanly, states photo uploads are deferred cleanly, exposes daily quantitative site monitoring (`planned`, `completed`, non-negative `remaining`, missing-report flags) inside Pro Operations without cluttering Simplified Home, maintains EN & KN ONLY UI/spec scope, and keeps Phases 9–11 Founder Impact Analytics privacy-safe.

---

## 10. Zero-Cost Distribution, Cross-Platform Entitlements & Legal/Privacy Criteria (Phases 9–11)

- **AC-DIST-01 (Zero-Cost PWA & Local Install QR):** Installable PWA remains the primary distribution channel with centralized cloud updates, an accessible EN/KN install guide, and a locally generated SVG install QR code; zero paid developer accounts, premature APKs, or public open registration are created.
- **AC-DIST-02 (TWA Feasibility & Store Review):** Phase 9 documents Android Trusted Web Activity (TWA) feasibility and current Android developer verification / app-store requirements before any post-pilot store packaging.
- **AC-DIST-03 (Channel-Independent Cross-Platform Entitlements):** Server-authoritative `subscription_entitlements` preserve one canonical identity and authorized memberships across devices without trusting APK integrity, `localStorage`, frontend flags, or store install status, and block role escalation, expired-subscription bypass, offline sync abuse, and active-project limit violations (verified in Phase 10 anti-abuse tests).
- **AC-DIST-04 (Extensible Disabled Billing Providers):** Billing interfaces support future web billing, Google Play billing, or compliant channels while remaining disabled during the `₹0` phases.
- **AC-LEG-01 (Bilingual Legal & Privacy Centre — 12 Policies):** Original Kannada and English public policy pages cover all 12 required areas (Privacy, Terms/EULA, Subscription/Trial/Renewal/Refund, Deletion/Retention, Acceptable Use, Voice/Mic Consent, Worker Photo Consent, Customer Property Media Consent, IP, Construction/Engineering Disclaimers, Support/Grievance, Private Beta) with versioned acceptance records and consent withdrawal controls.
- **AC-LEG-02 (Data Access, Export & Account Deletion):** Users can view/export authorized data and execute account-deletion workflows in alignment with retention policies and Phase 10 privacy verification.
- **AC-LEG-03 (Truthful Operator Identity & Zero Fabricated Claims):** Policies accurately describe implemented cloud processing, third-party services, retention, and security controls using the real legal operator identity, with zero invented company registration numbers, GSTINs, registered addresses, or unestablished trademark/compliance claims.

---

## 11. Anti-Cloning, Reverse Engineering & Application Integrity Criteria (Phases 9–10)

| ID            | Criterion                                                                                                                                                                                                                   |                                          Phase 9 Status                                          |                        Phase 10 / 11 Status                        |
| :------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------: | :----------------------------------------------------------------: |
| **AC-SEC-01** | Authoritative entitlement, quota, ScopeLock, ProfitGuard, wage, supplier, and identity logic enforced server-side (`403 FEATURE_NOT_ENTITLED` / `PROJECT_QUOTA_EXCEEDED`), ignoring client flags/`localStorage`/headers.    | **Implemented & Tested** (`phase9-domain.test.ts`, `phase9-commercial-offline-identity.test.ts`) |       Adversarial origin/bundle tampering suite in Phase 10        |
| **AC-SEC-02** | Production frontend build (`apps/web/dist`) has `sourcemap: false`, zero `.map`/`.ts`/`.env`/`.git` files, zero dev bypasses, and zero embedded secrets.                                                                    |                     **Implemented & Tested** (`pnpm build` + artifact audit)                     |         Release package checksum & SBOM audit in Phase 10          |
| **AC-SEC-03** | Proportionate rate limits (`auth_rate_limits`), `Cache-Control: no-store, private`, `Vary: Origin, Cookie`, HSTS/CSP/frame/MIME headers, and redacted `security_events` without breaking accessibility, F12, or copy/paste. |         **Implemented & Tested** (`phase9-sync.ts`, `phase9-identity-otp.ts`, `app.ts`)          |      Full OWASP ASVS/WSTG burst & scraping suite in Phase 10       |
| **AC-SEC-04** | Offline IndexedDB (`nirmaan_nexus_v1_*`) partitioned per user/tenant, revalidated server-side on sync, and wiped on logout without storing secrets or blocking logout.                                                      |                 **Implemented & Tested** (`offlineOutbox.ts`, `AuthContext.tsx`)                 |   Offline replay & session-switch adversarial checks in Phase 10   |
| **AC-SEC-05** | Future Android TWA / Play Integrity / R8 / Keystore feasibility documented without premature APK release, paid Play Console fees, or blocking PWA access.                                                                   |                              **Documented** (`CLOUD_DEPLOYMENT.md`)                              | Not Applicable to PWA; deferred until post-pilot Android packaging |

---

## 11. Anti-Cloning, Reverse Engineering & Application Integrity Criteria (Phases 9–10)

| ID | Criterion | Phase 9 Status | Phase 10 / 11 Status |
| :--- | :--- | :---: | :---: |
| **AC-SEC-01** | Authoritative entitlement, quota, ScopeLock, ProfitGuard, wage, supplier, and identity logic enforced server-side (`403 FEATURE_NOT_ENTITLED` / `PROJECT_QUOTA_EXCEEDED`), ignoring client flags/`localStorage`/headers. | **Implemented & Tested** (`phase9-domain.test.ts`, `phase9-commercial-offline-identity.test.ts`) | Adversarial origin/bundle tampering suite in Phase 10 |
| **AC-SEC-02** | Production frontend build (`apps/web/dist`) has `sourcemap: false`, zero `.map`/`.ts`/`.env`/`.git` files, zero dev bypasses, and zero embedded secrets. | **Implemented & Tested** (`pnpm build` + artifact audit) | Release package checksum & SBOM audit in Phase 10 |
| **AC-SEC-03** | Proportionate rate limits (`auth_rate_limits`), `Cache-Control: no-store, private`, `Vary: Origin, Cookie`, HSTS/CSP/frame/MIME headers, and redacted `security_events` without breaking accessibility, F12, or copy/paste. | **Implemented & Tested** (`phase9-sync.ts`, `phase9-identity-otp.ts`, `app.ts`) | Full OWASP ASVS/WSTG burst & scraping suite in Phase 10 |
| **AC-SEC-04** | Offline IndexedDB (`nirmaan_nexus_v1_*`) partitioned per user/tenant, revalidated server-side on sync, and wiped on logout without storing secrets or blocking logout. | **Implemented & Tested** (`offlineOutbox.ts`, `AuthContext.tsx`) | Offline replay & session-switch adversarial checks in Phase 10 |
| **AC-SEC-05** | Future Android TWA / Play Integrity / R8 / Keystore feasibility documented without premature APK release, paid Play Console fees, or blocking PWA access. | **Documented** (`CLOUD_DEPLOYMENT.md`) | Not Applicable to PWA; deferred until post-pilot Android packaging |
