# Gahariel — Phase 11 Verification, Pilot Readiness & Closure Report (`0.11.0-phase11`)

**Product:** Gahariel (**ಗಹಾರಿಯೆಲ್**) — _Intelligence. Integrity. Infinity._ / _The Art of Building Better._  
**Branch:** `develop`  
**Target Version:** `0.11.0-phase11`  
**Expenditure Limit:** `₹0` additional expenditure (billing, paid OTP/SMS/email providers, R2 media storage, external OCR, and custom domains remain disabled/deferred)  
**Supported Languages:** Kannada (`kn`) and English (`en`) ONLY (`ADR-033`)

---

## 1. Honest Readiness Classification

| Category                                                                      | Status                                  | Evidence / Boundary                                                                                                                                                                                                                                                                                                                            |
| :---------------------------------------------------------------------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Engineering & Automated Verification (`0.11.0-phase11`)**                   | **Implemented & Automated-Verified**    | Additive migration `0018_phase11_building_lifecycle.sql`, BuildingLife & lifecycle API/domain/schema suite (`tests/integration/phase11-lifecycle.test.ts`), Phase 10 security/restore drill (`tests/integration/phase10-hardening.test.ts`), full 7 quality gates (`format:check`, `audit`, `typecheck`, `lint`, `build`, `test`, `test:e2e`). |
| **Private-Pilot Readiness (Controlled Staging Pilot)**                        | **Ready for Founder-Led Private Pilot** | Staging `nirmaan-nexus-staging` updated with additive `0018`, preserving existing `2` users, `2` tenants, `platform_bootstrap_lock`, WebAuthn passkeys, `REGISTRATION_MODE = "restricted"`, and `₹0` billing/OTP/R2 guardrails.                                                                                                                |
| **Physical Android & Non-Literate Human Gates (`AC-ACC-PILOT`, `AC-OPS-01`)** | **PENDING FOUNDER EXECUTION**           | Automated tests cannot substitute for human or physical cellular testing. Must be executed on an independent Android device before broader pilot sign-off (checklists in Section 6).                                                                                                                                                           |
| **Public Commercial Launch & Legal/CA Sign-Off**                              | **BLOCKED / DEFERRED (Post-Pilot)**     | Requires qualified Indian legal counsel & CA sign-off, business entity incorporation, trademark clearance, TRAI DLT registration, and explicit founder authorization for billing/domain/R2.                                                                                                                                                    |

---

## 2. Phase 11 Core Implementation & Verification

### 2.1 Additive Migration `0018_phase11_building_lifecycle.sql`

- **`buildings` table:** Permanent building identity (`id`, `tenant_id`, `customer_id`, `building_code`, `name`, `site_address`, `city`, `status`, `notes`, `created_at`, `updated_at`) with composite `(tenant_id, id)` FK protection.
- **`warranty_defect_records` table:** Isolated defect-rectification tracking (`id`, `tenant_id`, `project_id`, `building_id`, `reported_by_role`, `title`, `description`, `severity`, `status`, `contractor_cost_paise`, `customer_charge_paise`, `expense_id`, `reported_at`, `resolved_at`, `created_at`, `updated_at`).
- **`projects` lifecycle columns:** `building_id`, `engagement_category` (`new_construction`, `renovation`, `extension`, `interior`, `repair`, `maintenance`, `warranty_defect`), `parent_project_id`, `construction_completed_at`, `construction_completed_by_user_id`, `handover_status` (`not_started`, `reported`, `acknowledged`), `handover_reported_at`, `handover_acknowledged_at`, `financial_closure_status` (`open`, `outstanding_payments`, `settled`), `financial_closed_at`, `completion_notes`.

### 2.2 Real Miniflare D1 Lifecycle, BuildingLife & Financial Isolation (`tests/integration/phase11-lifecycle.test.ts`)

1. **Completed Construction with Outstanding Payments:**
   - Project `₹25,00,000` (`250_000_000` paise) with `₹24,30,000` (`243_000_000` paise) paid -> `POST /api/v1/projects/:projectId/complete` sets `construction_completed_at`, `status = 'completed'`, and `financial_closure_status = 'outstanding_payments'` (`outstandingCustomerPaise = 7_000_000` = `₹70,000`).
   - Completed projects remain excluded from active-project subscription quota consumption (`active_project_count`), while remaining visible and collectible for outstanding payments.
   - `GET /api/v1/projects/:projectId/handover-package` enforces server-side tenant/project authorization and omits contractor profit/wages from customer responses (`403` cross-tenant).
2. **Returning Customer & BuildingLife Aggregation (`GET /api/v1/buildings/:buildingId/summary`):**
   - Original construction (`₹25,00,000` agreed, `₹24,30,000` paid, `₹70,000` due) + Renovation engagement (`₹8,00,000` agreed, `₹2,00,000` paid, `₹6,00,000` due) linked to permanent `building_id`:
     - Original contract remains untouched (`250_000_000` paise).
     - Combined building totals verified exact in integer paise: `totalAgreedPaise = 330_000_000` (`₹33,00,000`), `totalPaidPaise = 263_000_000` (`₹26,30,000`), `totalOutstandingPaise = 67_000_000` (`₹6,70,000`).
3. **Warranty / Defect Correction (`POST /api/v1/projects/:projectId/warranty-defects`):**
   - Defect rectification with `contractorCostPaise = 1_200_000` (`₹12,000`) and `customerChargePaise = 0` (`₹0`) updates contractor ProfitGuard cost/net profit (`profitPaise` reduced by `₹12,000`) while preserving customer `agreedAmountPaise` and `balanceDuePaise` unchanged.
4. **Unsynced Offline Draft Logout Guard (`apps/web/src/routes/app/AppShellGuards.tsx`):**
   - Signing out checks `listPendingOutboxMutations(user.id, activeMembership.tenantId)` and warns the user in EN/KN before clearing local IndexedDB drafts on confirmed logout.

---

## 3. Complete 20-Module & 8-Role Audit Matrix

| Scope                                                                                                                                                                                                                                                                                                                                      | Status                               | Primary Verification                                                                                                                      |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| **Modules 1–20** (Auth/WebAuthn, Command Centre, Quotations, SmartContract, ScopeLock, ProfitGuard, PayTrack, LabourTrack, MaterialPulse, Saturday Accounts, ClientConnect, LeadConnect, Document Studio, Competitive Bids, Daily Monitoring, VoiceOS EN/KN, Dependency Graph, HiddenWorks, BuildingLife & Warranty, Data Freedom Exports) | **Implemented & Automated-Verified** | `tests/unit/*.test.ts`, `tests/integration/phase*.test.ts`, `tests/e2e/*.spec.ts`, real Miniflare D1 `0001`–`0018`.                       |
| **8 Roles** (`platform_admin`, `contractor_owner`, `project_manager`, `site_supervisor`, `accountant`, `customer`, `worker`, `supplier`)                                                                                                                                                                                                   | **Enforced & Cross-Tenant Tested**   | Server-derived `tenant_memberships`, `requireEntitledTenantRole`, customer/worker/supplier DTO redaction, `403` negative isolation tests. |
| **Deferred / Disabled at ₹0** (Live Razorpay/Play Billing, Live SMS/Email OTP, Cloud R2 Binary Media, External Bill OCR)                                                                                                                                                                                                                   | **Explicitly Disabled / Deferred**   | `STORAGE_MODE = 'deferred'`, OCR `503`, OTP/Billing adapters disabled until explicit founder authorization.                               |

---

## 4. Slow-3G vs Warm Performance Summary

- **Slow-3G Mobile Lab (`tests/e2e/phase10.spec.ts` `390x844`, `400ms` RTT, `500 kbps`):**
  - `coldLoadMs`: `6645 ms`
  - `warmNavMs`: `69 ms`
  - `interactionMs`: `121 ms`
  - `lcpMs`: `6416 ms`
  - `cls`: `0.0184` (`<= 0.1` target)
  - `longTaskCount`: `1` (`maxLongTaskMs: 56 ms`)
- **Warm Local Miniflare API p95 (`tests/integration/phase10-hardening.test.ts`):**
  - `/api/v1/health`, `/api/v1/version`, `/api/v1/auth/me`, `/api/v1/billing/entitlements`: all `< 55 ms` p95 (well below `300 ms` target).

---

## 5. Private-Pilot Legal, Operational & Backup Checklists

### 5.1 Legal & CA Pre-Commercial Review Checklist (Pending Qualified Counsel)

- [ ] Review ScopeLock clickwrap approvals under Information Technology Act, 2000 & Indian Contract Act, 1872.
- [ ] Review GST demand-note vs tax-invoice wording and future GSTIN fields with Chartered Accountant.
- [ ] Review 12 bilingual privacy/consent policies under Digital Personal Data Protection (DPDP) Act, 2023.
- [ ] Complete business entity registration, trademark search/filing for **Gahariel** (**ಗಹಾರಿಯೆಲ್**), and TRAI DLT Entity/Header/Template registration before enabling SMS OTP.

### 5.2 Founder Private-Pilot Operations & Backup Runbook

- **Pre-Change Checkpoint:** `npx wrangler d1 time-travel info nirmaan-nexus-staging --env staging --remote`
- **Off-Repo Logical Export:** `npx wrangler d1 export nirmaan-nexus-staging --env staging --remote --output <private-off-repo-backup.sql>` (never commit to Git)
- **Worker Rollback:** `npx wrangler rollback --env staging`
- **D1 Time Travel Restore:** `npx wrangler d1 time-travel restore nirmaan-nexus-staging --env staging --remote --bookmark=<bookmark_id>`

---

## 6. Pending Founder-Dependent Physical Gates (Not Automated)

### 6.1 `AC-ACC-PILOT` — 12-Task Non-Literate Physical Android Assessment (**PENDING FOUNDER EXECUTION**)

Conduct with a consenting representative contractor user on a real Android phone (`360x800` / `390x844`), logging completion, confusion points, and assistance required:

1. Open installed Gahariel PWA from home screen.
2. Sign in using device fingerprint / screen-lock WebAuthn passkey.
3. Select active construction site.
4. Identify worker by photo/name/nickname without reading dense text.
5. Record worker cash advance.
6. Record daily worker attendance.
7. Record material/site expense.
8. Record customer payment receipt.
9. Hear spoken Kannada outstanding balance summary.
10. Correct a wrong entered amount before confirmation.
11. Cancel an unfinished voice/guided action safely.
12. Recover cleanly from a simulated ASR / network failure using numeric keypad / offline queue.

### 6.2 `AC-OPS-01` — Laptop-Off Cellular 4G Cloud Smoke Test (**PENDING FOUNDER EXECUTION**)

With the founder's laptop completely switched off, verify on an independent mobile phone over cellular 4G against `https://nirmaan-nexus-staging.nirmaan-api.workers.dev`:

1. Contractor passkey login -> VoiceOS / guided expense draft & confirm.
2. ScopeLock CR creation & customer approval from independent customer session.
3. ProfitGuard margin & BuildingLife summary check + offline-to-online sync verification.
