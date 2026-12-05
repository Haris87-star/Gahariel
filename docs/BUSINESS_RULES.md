# Core Business Rules & Domain Invariants — Nirmaan Nexus

This document codifies the non-negotiable operational rules spanning construction management, dependency intelligence, voice input, and tenant administration.

---

## 1. Quotations, Contracts & Versioning Rules

- **BR-01 (No Silent Scope Edits):** Once a quotation is approved by the customer and converted to `contracts` + `contract_versions` (v1), neither the contractor nor the customer can edit v1 directly. Every post-approval scope, material, dimension, or cancellation change MUST flow through a ScopeLock `change_requests` record.
- **BR-02 (Dual-Party Authorization):** A contract version (`v1` or `v2+`) is valid only when both an authorized contractor signatory (`contractor_owner` or delegated `contractor_manager`) and the assigned `customer` have recorded explicit approval timestamps and user IDs.
- **BR-03 (No Invented Rates):** The system MUST NOT pre-populate or suggest synthetic Bengaluru market prices for cement, steel, tiles, or labour. Every tenant defines and maintains its own rate catalog or enters project-specific rates explicitly.

---

## 2. Dependency Intelligence & HiddenWorks Rules

- **BR-04 (Configurable DAG, No Hardcoded Sequence):** Each project builds its own task dependency graph (`task_dependencies` with `FS` Finish-to-Start, `SS` Start-to-Start, `FF` Finish-to-Finish). Templates may be imported by a contractor, but no single construction sequence is hardcoded globally.
- **BR-05 (Cycle Prevention):** Adding a dependency edge MUST run a server-side cycle check (`packages/domain`); cyclic graphs (`A -> B -> A`) are rejected with `422 DEPENDENCY_CYCLE_DETECTED`.
- **BR-06 (Concealed Work Lock):** If a predecessor task has `is_concealed_work = 1` or `requires_inspection_pass = 1` (e.g., concealed electrical conduit or plumbing pressure test before plastering), the successor task MUST remain `blocked` until:
  1. All predecessor tasks are `completed`, AND
  2. An `inspections` record with `outcome = 'passed'` is signed by a `supervisor_engineer`, OR
  3. An authorized `task_overrides` record is created by `contractor_owner` or `supervisor_engineer` with a mandatory written reason (`>= 15` chars), logged to `audit_logs`.
- **BR-07 (No Structural Certification Claim):** Dependency and inspection checklists are workflow documentation aids. The UI and exported documents MUST include a clear disclaimer that software readiness checks do NOT constitute licensed structural engineering certification.

---

## 3. LabourTrack & MaterialPulse Rules

- **BR-08 (Rate Snapshot Immutability & Separation of Schedule vs Ledger):** `attendance_logs` MUST snapshot `daily_rate_snapshot_paise` at the time of logging so future wage revisions never retroactively alter historical payroll calculations. Scheduled shift assignments (`shift_assignments`) represent planned work only and NEVER directly accrue earned wages without verified attendance or authorized paid-leave/holiday ledger posting.
- **BR-09 (Multi-Shift Reconciled Attendance & Overlap Prevention):** Legitimate non-overlapping multi-shift assignments on the same date (morning, evening, night, overnight) are supported by binding attendance logs to `shift_assignment_id` (or unique shift slot on `(tenant_id, project_id, worker_id, work_date, shift_slot)`), while duplicate attendance or duplicate wage accrual for the same shift or overlapping interval remains strictly rejected (`409`). Half-day (`500` milli), full-day (`1000` milli), and overtime (`1500`/`2000` milli) are discrete explicit options.
- **BR-10 (Stock Integrity & Wastage Visibility):** Material stock (`current_stock_milli`) changes solely via `material_movements` (`receipt`, `issue`, `return`, `wastage_adjustment`). Material wastage variance compares actual issued/wasted quantities against estimated project quantities (`estimated_qty_milli`) without fabricating industry averages.

---

## 4. VoiceOS & AI Boundary Rules

- **BR-11 (Draft-Only Parsing):** Voice transcripts and parser extractions ALWAYS produce a `voice_drafts` record in `pending_confirmation` status. No expense, attendance record, or payment is posted until the human user triggers explicit confirmation (`POST /voice/drafts/:id/confirm` or tapping the large green Confirm button).
- **BR-12 (Voice Audio Minimization):** Raw voice clips uploaded under `audio_note_fallback` MUST carry `retention_expires_at` (default 30 days after confirmation or 7 days if discarded) and be purged by scheduled cleanup unless explicitly pinned as a disputed-change audio note.

---

## 5. BuildingLife Digital Passport Rules

- **BR-13 (Private Access Only):** Building Passport URLs and QR codes (if generated for physical handover binders) MUST NOT allow unauthenticated public viewing of property plans, concealed wiring/plumbing photos, or warranties. Viewing requires authenticated user access or a revocable, scoped `passport_access_grants` token.
- **BR-14 (Controlled Ownership Transfer):** Transferring a Building Passport to a property owner requires contractor handover completion (`handover_status = 'ready'`) and logs the transfer event in `audit_logs`.

---

## 6. Tenant Lifecycle & Startup Administration Rules

- **BR-15 (Tenant Suspension Behavior):** Suspending a tenant disables mutating APIs and member logins except read-only export/recovery requests by `contractor_owner`, preserving data integrity for dispute/export compliance.
- **BR-16 (Audited Support Access):** `platform_admin` cannot inspect tenant project financials unless `contractor_owner` creates a `support_access_grants` record with explicit `reason` and `expires_at` (`<= 24 hours`).

---

## 7. Literacy-Independent Integrity, Cost Separation & Commercial Rules

- **BR-17 (Zero Expense Double-Counting Across Wages & Advances):** Worker cash advances, Saturday weekly wage settlements, and partial payouts live exclusively in `wage_ledgers` and `cashOutflowPaise` (`expensesPaidPaise + wagesPaidTotalPaise`). They MUST NEVER be duplicated into non-wage material/overhead `expenses`.
- **BR-18 (Spoken Read-Back & Duplicate Advance Guard):** Every voice-originated financial entry (advance, wage settlement, expense, payment, quotation line, ScopeLock delta) requires spoken/visual read-back of worker/party, transaction type, and rupee amount + explicit human confirmation before commit, and warns against duplicate same-worker same-day advances.
- **BR-19 (Honest Audit Trail Terminology):** UI, legal printouts, and docs MUST describe cryptographic SHA-256 snapshots and `audit_logs` as **auditable, tamper-evident records** rather than claiming absolute tamper-proof impossibility.
- **BR-20 (Draft-Only OCR & Commercial Boundaries):** Future material receipt OCR extracts MUST enter as unconfirmed drafts subject to security, accuracy, and cost validation; supplier network workflows, future bulk procurement aggregation, and future disclosed distributor commission models require executed commercial supplier agreements and explicit privacy/pricing disclosure—never secret markups, inventory purchases without authorization, or contractor data resale.

---

## 8. Configurable Commercial Pricing, Trial & Renewal Lifecycle Rules (`ADR-023`)

- **BR-21 (Multi-Project Subscription & Active-Project Allowance):** Proposed commercial plans (`Individual Contractor` ₹499/month / 5 active projects; `Professional Contractor` ₹999/month / 20 active projects; `Multi-site Company` ₹2,499/month / 100 active projects; `Custom Solutions` starting from ₹9,999 with contractual terms/capacity; and Founder Complimentary lifetime premium grant for the founder's father's business without ordinary commercial project caps, bound strictly by `tenant_id` and subject to reasonable infra/security limits) represent configurable server-authoritative commercial policies rather than hardcoded immutable prices. One contractor business subscription supports multiple projects within its active allowance, MUST NOT levy per-project surcharges within allowance, includes authorized access for homeowners and invited workforce participants, and excludes completed projects from consuming active-project allowances (subject to documented storage policies).
- **BR-22 (Standard 30-Day Trial Governance):** Eligible contractor businesses receive one proposed **30-day card-free premium trial** (up to **5 active projects**; zero mandatory payment details on registration). Trial start/end dates MUST be server-authoritative; any trial extensions require explicit `platform_admin` + recent WebAuthn passkey authorization and `audit_logs`.
- **BR-23 (Renewal, 3-Day Grace Period & AutoPay Rules):** Subscriptions include a proposed **3-day renewal grace period** and support manual renewal or optional AutoPay. Cancelling AutoPay MUST stop future automatic collection immediately without prematurely revoking already-paid access. Only server-verified billing/payment confirmation events (signature + payment status + idempotent `event_id`) extend paid entitlement periods.
- **BR-24 (Post-Expiry Read-Only Access, Complimentary & Security Updates):** Upon subscription expiry beyond any grace window, businesses retain appropriate **read-only access and data export capabilities** for their records. Complimentary accounts never incur recurring charges, and critical security updates apply regardless of subscription status. Automated payment collection remains disabled during the ₹0 pilot until explicit founder authorization.

---

## 9. Workforce Scheduling, Multi-Shift & Cross-Employer Privacy Rules (Phase 6 Extension)

- **BR-25 (Shift Windows, Cross-Midnight Math & Concurrency Locks):** Worker scheduling supports `morning`, `evening`, `night`, and `overnight` shifts across multiple sites, computing exact duration across midnight boundaries without floating-point errors. Overlapping shift assignments (within a business or across linked businesses) and violations of configured rest-period / travel buffers are blocked via atomic `D1` `schedule_conflict_locks` (`RAISE(ABORT)`) so concurrent requests cannot double-book a worker.
- **BR-26 (Leaves, Holidays, Transfers, Replacements & Configurable Allowances):** Supports worker availability windows, full-day and half-day leave, paid and unpaid leave per configured terms, weekly holidays, contractor-declared holidays, emergency absence, leave request/approval/cancellation workflows, site transfers, and replacement worker assignments. Paid leave, overtime, and night-shift allowances MUST follow explicitly configured tenant/contract terms rather than fabricated statutory defaults, and applicable statutory rules require formal Indian/Karnataka labour regulatory review prior to commercial rollout.
- **BR-27 (Optional Free Worker Accounts & Multi-Business Isolation):** Workers receive free authorized access (covered by contractor subscriptions) and never require smartphones or email addresses to be scheduled or settled (`worker_profiles` with optional canonical account linking). When one canonical worker account links securely to multiple contractor businesses (`tenant_memberships`), all attendance, rates, projects, and wage histories stay strictly tenant-isolated; cross-employer scheduling reveals only necessary busy/conflict availability without exposing any other contractor's identity, client, site, or pay rate.
- **BR-28 (Correction Requests & Zero-Cost Voice Scheduling):** Audited attendance and wage correction requests post reversible ledger adjustments against historical rate snapshots. Phase 7 Kannada VoiceOS scheduling, leave, transfer, attendance, wage summary, and weekly settlement flows require spoken confirmation before financially consequential actions and run without paid external APIs.

---

## 9. Phase 5 ClientConnect, LeadConnect & Attribution Business Rules (`BR-29` – `BR-34`)

- **BR-29 (Strict Customer Redaction Boundary):** Homeowner endpoints use explicit column selection and dedicated customer-safe projections; contractor unit cost estimates (`estimatedCostRatePaise`), `contractor_internal_cost_delta_paise`, worker wages, worker personal phone numbers, `internal_private_notes`, and draft/withdrawn updates are physically omitted.
- **BR-30 (Stage Request Allocation vs Contract Ceiling):** Stage payment requests (`invoices`) represent scheduled subsets of the agreed contract—never additive revenue—and reject issuing totals exceeding the current agreed contract unless an explicit contractor `varianceOverrideNote` documents the variance.
- **BR-31 (Pending Customer Payment Honesty):** Homeowner-reported external payments (UPI/bank/cheque UTR references) enter `payment_transactions` in `pending` status (`reported_by_role = 'customer'`) and do NOT credit paid balances or reduce outstanding due until an authorized contractor owner/manager/accountant confirms receipt.
- **BR-32 (Explicit Customer Access Revocation):** Revoking a customer `project_memberships` row (`status = 'revoked'`) blocks further customer dossier, ScopeLock, payment reporting, and clarification requests immediately (`403`) while preserving immutable audit and contract history.
- **BR-33 (Consent-Gated LeadConnect & Reserved Slugs):** Public contractor business pages default to unpublished (`is_published = 0` -> `404`), disallow reserved platform paths (`about`, `admin`, `api`, `app`, `b`, `login`, etc.), reject consentless enquiries, exclude spam/archived leads and small samples (`N < 3`) from conversion rates, and prohibit duplicate lead conversions via `trg_lead_single_conversion`.
- **BR-34 (Founder Brand Publication Gate & Contractor Separation):** `/about` highlights `Harish P.` (`Founder & Technopreneur`, `Computer Science & Engineering`) while holding extended biography and photo unpublished (`is_bio_published = 0`, `is_photo_published = 0`) until explicit Founder Command Centre approval with step-up auth (`ADR-032`). Contractor quotations, contracts, and customer documents never inject founder personal branding.

---

## 10. Phase 5.1 Studio, Bidding, Showcase, Monitoring & Impact Analytics Rules (`BR-35` – `BR-40`)

- **BR-35 (Initial Release Language Scope — EN & KN Only):** Per `ADR-033`, Nirmaan Nexus initial release supports strictly **Kannada (`kn`) and English (`en`)** across all product screens, outputs, and planned Phase 7 speech features; other regional languages remain excluded until reevaluation 6–9 months post-launch.
- **BR-36 (Snapshot-Isolated Declarative Templates & Non-Binding Stamp Labels):** `document_templates` allow only sanitized declarative styling (`#RRGGBB` hex, presets, text fields — zero HTML/JS). Issued/submitted quotations, competitive bids, and contracts freeze `template_snapshot_json` so editing a template never alters historical documents. Printable footer signature/seal labels are explicitly non-binding commercial labels and never certify legal execution.
- **BR-37 (Standalone Competitive Bids & Private Economics Boundary):** Standalone `competitive_quotes` drafts/submissions never auto-create projects or accounting liabilities for `unsuccessful`, `withdrawn`, or `expired` bids. Internal cost baselines, contingency reserves, projected net margin, and below-cost warnings remain strictly hidden from client printouts and `403` to non-contractor roles. `won` conversion requires explicit authorized confirmation and enforces atomic single conversion (`trg_comp_bid_single_conversion`).
- **BR-38 (Consent-Gated Portfolio Showcase & Honest Provenance):** Public showcase items distinguish `contractor_reported` (`pre_nirmaan_contractor_reported`) vs `nirmaan_recorded` (`nirmaan_project`), exclude any item lacking explicit `customerPublishConsent` or visibility opt-in, permit only explicitly consented testimonials, generate scannable QR SVGs cleanly without stock filler, and disable photo uploads cleanly under `STORAGE_MODE = 'deferred'` until secure storage + EXIF removal are authorized.
- **BR-39 (Honest Quantitative Monitoring Claims):** Daily `project_updates` monitoring distinguishes `contractor_reported` vs `supervisor_verified` claims, calculates non-negative remaining quantity strictly from explicit inputs (`planned - completed`), displays missing-report indicators honestly across active sites without fabricated % estimates or false GPS attendance guarantees, and excludes private notes/internal shortage notes where unauthorized.
- **BR-40 (Founder Impact Analytics Privacy & Competition Demo Boundary):** Planned Phases 9–11 Founder Impact Analytics expose strictly privacy-preserving platform aggregates (active builders/projects, aggregate construction value, workforce participation, subscription counts), separate real traction cleanly from labeled **Competition Demo** fictional datasets and **Consent-Approved Case Studies** (each carrying approved info scope, purpose, audience, retention expiry, and one-click withdrawal), and NEVER expose private tenant cost ledgers, customer agreements, worker wages, or repurpose `support_access_grants` for demos/marketing.

- **BR-46 (Server-Authoritative Entitlement Matrix & Sync Unification):** Every operational Phase 3–8 mutating route enforces `requireEntitledTenantRole` (independent role check + `assertTenantWriteEntitled`), while preserving read-only, privacy, recovery, auth, and Data Freedom export exceptions. `/api/v1/sync/batch` enforces per-operation roles (`SYNC_OPERATION_ROLES`), canonical domain math, version locks, supplier payment allocations, and bidirectional cross-channel idempotency.
- **BR-47 (MaterialPulse Bill Intelligence, Saturday Accounts & Data Freedom):** Purchases enforce exact integer-paise arithmetic or explicit `isTotalOnlyBreakdown`, never fabricate market prices, distinguish supplier-issued bills from Gahariel-generated summaries, never auto-settle Saturday accounts during review, and never silently truncate Data Freedom exports.
