# API Specification — Nirmaan Nexus (`/api/v1`)

All API routes are served by Hono inside the Cloudflare Worker under `/api/v1`. Requests and responses use `application/json` (except `multipart/form-data` media uploads and binary downloads).

## 1. Cross-Cutting Contract Rules

- **Authentication & Cache Isolation:** `HttpOnly; Secure; SameSite=Lax` cookie (`__Host-nn_session`), tracking `auth_method` (`passkey` | `recovery_code` | `otp_sms` | `otp_email`) and `recent_auth_at`. All authenticated API responses MUST emit `Cache-Control: no-store, private`. OTP-only sessions are strictly denied (`403`) on Founder Command Centre (`/api/v1/admin/*`), step-up operations, and privileged passkey enrollment.
- **Server-Authoritative Entitlements:** Protected endpoints verify tenant membership, role/project permissions, AND server-derived `subscription_entitlements` (ignoring client-submitted tier flags; returning `403 FEATURE_NOT_ENTITLED` when a feature exceeds the tenant's active entitlement).
- **CSRF Protection:** Cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) require header `X-CSRF-Token` matching the session's CSRF token AND matching `Origin` header.
- **Idempotency:** Offline-capable mutations require `Idempotency-Key: <uuid-v4>`. Duplicate replays with identical payload return the original cached status & body; replays with a _different_ payload hash return `422 IDEMPOTENCY_KEY_REUSE_MISMATCH`.
- **Optimistic Concurrency:** Stateful updates (`projects`, `quotations`, `change_requests`, `work_tasks`) require `expected_version` in the body; mismatch returns `409 VERSION_CONFLICT` with `{ current_version, current_state }`.
- **Integer Money & BigInt JSON Boundary:** Monetary amounts (`*_paise`) and quantities (`*_milli`) cross JSON as validated safe integers (`Number.isSafeInteger`). Internal `BigInt` calculations never cross `JSON.stringify` directly; inputs are bounded (`|amount_paise| <= 1_000_000_000_000`).
- **Media Storage Deferral:** `/api/v1/media/upload` and `/api/v1/media/:assetId` route through `MediaStorageAdapter`. While cloud object storage is deferred (`ADR-002`), uploads return `501 MEDIA_STORAGE_DEFERRED`.
- **Pagination:** Cursor or limit/offset capped at `limit <= 50` (default `25`).
- **Standard Error Envelope:**
  ```json
  {
    "error": {
      "code": "SCOPELOCK_INVALID_TRANSITION",
      "message": "Cannot transition change request from draft to customer_approved.",
      "message_kn": "ಕರಡು ಹಂತದಿಂದ ನೇರವಾಗಿ ಗ್ರಾಹಕರ ಅನುಮೋದನೆಗೆ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.",
      "correlation_id": "req_01J...",
      "details": {}
    }
  }
  ```

---

## 2. Public & Authentication Endpoints (Implemented in Phase 2)

| Method  | Path                                     | Auth                        | Purpose                                                                                 |
| :------ | :--------------------------------------- | :-------------------------- | :-------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/health`                         | Public                      | Health probe (`{ status, database, storage_mode }`) — no secrets                        |
| `GET`   | `/api/v1/version`                        | Public                      | Worker build version & phase metadata                                                   |
| `GET`   | `/api/v1/storage/status`                 | Public                      | Storage adapter deferral status (`deferred` in Phase 1–2)                               |
| `GET`   | `/api/v1/auth/me`                        | Optional Session            | Current profile, CSRF token, session timestamps, memberships, `registrationMode`        |
| `PATCH` | `/api/v1/auth/preferences`               | Session + CSRF              | Persist `preferredLocale` (`kn`/`en`) and `highContrastPref`                            |
| `GET`   | `/api/v1/auth/founder-bootstrap/status`  | Public                      | Check whether one-time founder provisioning is configured and still unlocked            |
| `POST`  | `/api/v1/auth/founder-bootstrap/options` | Bootstrap Token             | Generate WebAuthn registration options (`userVerification: 'required'`)                 |
| `POST`  | `/api/v1/auth/founder-bootstrap/verify`  | Challenge                   | Atomically provision founder account, primary passkey, 8 recovery codes, lock bootstrap |
| `POST`  | `/api/v1/auth/register/options`          | Public / Invite / Code      | Generate registration options for contractor/invited user                               |
| `POST`  | `/api/v1/auth/register/verify`           | Challenge                   | Enroll user + passkey + optional business or atomic invite redemption                   |
| `POST`  | `/api/v1/auth/login/options`             | Public (Rate-limited)       | Generate passkey authentication options (email optional)                                |
| `POST`  | `/api/v1/auth/login/verify`              | Challenge                   | Verify WebAuthn assertion, rotate sign count, create session                            |
| `POST`  | `/api/v1/auth/reauth/options`            | Session + CSRF              | Step-up passkey assertion challenge                                                     |
| `POST`  | `/api/v1/auth/reauth/verify`             | Session + CSRF              | Refresh `recent_auth_at` for sensitive operations                                       |
| `POST`  | `/api/v1/auth/recovery/redeem`           | Public (Rate-limited)       | Redeem single-use 128-bit recovery code -> `recovery_code` session                      |
| `GET`   | `/api/v1/auth/passkeys`                  | Session                     | List user passkeys and remaining recovery code count                                    |
| `POST`  | `/api/v1/auth/passkeys/add/options`      | Session + CSRF              | Begin enrollment of additional passkey                                                  |
| `POST`  | `/api/v1/auth/passkeys/add/verify`       | Session + CSRF              | Store secondary/replacement passkey                                                     |
| `POST`  | `/api/v1/auth/passkeys/:credId/revoke`   | Session + CSRF + RecentAuth | Revoke secondary passkey (cannot revoke last active passkey)                            |
| `POST`  | `/api/v1/auth/recovery-codes/regenerate` | Session + CSRF + RecentAuth | Rotate 8 fresh single-use recovery codes                                                |
| `POST`  | `/api/v1/auth/logout`                    | Session + CSRF              | Revoke current session and clear cookie                                                 |
| `POST`  | `/api/v1/auth/logout-all`                | Session + CSRF              | Revoke all active sessions for current user                                             |

_(Planned Phase 5+ public endpoints: `GET /api/v1/public/tenants/:slug`, `POST /api/v1/public/tenants/:slug/leads`.)_

### 2.1 Planned Dual-Channel OTP & Canonical Contact Endpoints (Pre-Public Onboarding — Feature-Flagged Disabled in Closed Pilot)

| Method | Path                                 | Auth / Gate                      | Purpose                                                                                                                                     |
| :----- | :----------------------------------- | :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST` | `/api/v1/auth/otp/request`           | Public (Cooldown + Multi-RL)     | Normalize `email` or `phone_e164`; bind challenge & `purpose`; issue 6-digit `5m` OTP via active adapter; generic anti-enumeration response |
| `POST` | `/api/v1/auth/otp/verify`            | Challenge + Attempt Cap (`<= 5`) | Atomic single-use HMAC check; prevent concurrent redemption; rotate session (`auth_method = otp_sms \| otp_email`); blocked for admin auth  |
| `POST` | `/api/v1/auth/contacts/link/request` | Session + CSRF + RecentAuth      | Request OTP challenge to verify an optional second contact (`email` or `phone_e164`) before attaching to canonical user                     |
| `POST` | `/api/v1/auth/contacts/link/verify`  | Session + CSRF + Challenge       | Verify ownership & atomically mark secondary contact verified (`email_verified_at` / `phone_verified_at`); rejects duplicate claims (`409`) |

---

## 3. Tenant, Team, Project & Founder Admin Endpoints (Implemented in Phase 2)

_(All workspace endpoints derive tenant context exclusively from verified server session `active_tenant_id` + `tenant_memberships`.)_

| Method  | Path                                              | Permitted Roles                          | Purpose                                                                                     |
| :------ | :------------------------------------------------ | :--------------------------------------- | :------------------------------------------------------------------------------------------ |
| `POST`  | `/api/v1/businesses`                              | Authenticated User + CSRF                | Idempotent business creation (`clientMutationId`)                                           |
| `GET`   | `/api/v1/businesses`                              | Authenticated User                       | List verified tenant memberships                                                            |
| `POST`  | `/api/v1/workspaces/switch`                       | Authenticated User + CSRF                | Switch active tenant and rotate session token                                               |
| `POST`  | `/api/v1/tenants/invitations`                     | `contractor_owner`, `contractor_manager` | Create single-use role/project-scoped invitation                                            |
| `GET`   | `/api/v1/tenants/invitations`                     | `contractor_owner`, `contractor_manager` | List issued invitations (hashes omitted)                                                    |
| `POST`  | `/api/v1/tenants/invitations/:id/revoke`          | `contractor_owner`, `contractor_manager` | Revoke pending invitation                                                                   |
| `GET`   | `/api/v1/invitations/:token`                      | Public                                   | Safe preview metadata for pending invite token                                              |
| `POST`  | `/api/v1/invitations/:token/accept`               | Authenticated User + CSRF                | Atomic single-use invite redemption + workspace switch                                      |
| `POST`  | `/api/v1/projects`                                | `contractor_owner`, `contractor_manager` | Create construction site/project (`estimatedCostPaise`)                                     |
| `GET`   | `/api/v1/projects`                                | All tenant roles (filtered)              | Role-filtered projects + explicit customer DTO redaction of `estimatedCostPaise`            |
| `GET`   | `/api/v1/projects/:projectId`                     | Assigned project members                 | Detail DTO omitting contractor estimates for restricted roles                               |
| `POST`  | `/api/v1/projects/:projectId/members`             | `contractor_owner`, `contractor_manager` | Assign tenant member to project (`trg_project_membership_tenant_guard`)                     |
| `POST`  | `/api/v1/tenants/support-grants`                  | `contractor_owner`                       | Create time-boxed (`<= 24h`) `support_access_grants` authorization                          |
| `POST`  | `/api/v1/tenants/support-grants/:grantId/revoke`  | `contractor_owner`                       | Immediately revoke founder support grant                                                    |
| `GET`   | `/api/v1/admin/overview`                          | `platform_admin`                         | Real D1 counts + DB/storage health                                                          |
| `GET`   | `/api/v1/admin/tenants`                           | `platform_admin`                         | Non-financial tenant registry metadata                                                      |
| `PATCH` | `/api/v1/admin/tenants/:tenantId/status`          | `platform_admin` + RecentAuth            | Suspend/reactivate tenant (`expectedVersion` optimistic lock)                               |
| `GET`   | `/api/v1/admin/users`                             | `platform_admin`                         | User registry metadata + passkey counts                                                     |
| `PATCH` | `/api/v1/admin/users/:userId/status`              | `platform_admin` + RecentAuth            | Suspend/reactivate user (`expectedVersion` optimistic lock)                                 |
| `GET`   | `/api/v1/admin/audit-logs`                        | `platform_admin`                         | Recent immutable audit events                                                               |
| `GET`   | `/api/v1/admin/tenants/:tenantId/support-summary` | `platform_admin` + Grant                 | Requires active `support_access_grants` row; returns `403 SUPPORT_GRANT_REQUIRED` otherwise |

### 3.1 Planned Server Entitlements, Founder Subscription Admin & Billing Boundaries (Phase 9–10)

| Method | Path                                           | Permitted Roles / Gate             | Purpose                                                                                                                                                                  |
| :----- | :--------------------------------------------- | :--------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/billing/entitlements`                 | Authenticated User                 | Read server-authoritative tenant plan (`individual_contractor`, `professional_contractor`, `multi_site_company`, `custom_solutions`, complimentary/trial) & feature caps |
| `GET`  | `/api/v1/admin/subscriptions`                  | `platform_admin` (Passkey Auth)    | Registry overview of tenant plans, trials, complimentary grants, and expiry timestamps                                                                                   |
| `PUT`  | `/api/v1/admin/tenants/:tenantId/entitlements` | `platform_admin` + RecentWebAuthn  | Assign plan, complimentary/lifetime access, temporary trial, promotional extension, or suspend/revoke with reason & `audit_logs` entry (never hardcoded by identity)     |
| `POST` | `/api/v1/billing/webhooks/:provider`           | Provider Signature (`disabled` ₹0) | Disabled until billing authorized; enforces provider signature check, authoritative payment status verification, and `event_id` idempotency against replay/forgery       |

---

## 4. Phase 3 — Contractor Business Management Core Endpoints

_(All routes enforce verified session membership, tenant suspension checks, server-derived `tenant_id`, and strict role-based DTO redaction. Mutating Phase 3 routes require valid `X-CSRF-Token` and matching `Origin`.)_

### 4.1 Contractor Summary Dashboard

| Method | Path                           | Permitted Roles                                                          | Purpose                                                                                                  |
| :----- | :----------------------------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/contractor/dashboard` | `contractor_owner`, `contractor_manager`, `accountant` (`403` otherwise) | Real D1 summary of active sites, agreed contract value, received cash, expenses, net cashflow, wages due |

### 4.2 Customer Directory & SiteSync Milestones (No Customer Login Required)

| Method   | Path                                                  | Permitted Roles                                                                               | Purpose                                                                                                                                 |
| :------- | :---------------------------------------------------- | :-------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/customers`                                   | `contractor_owner`, `contractor_manager`, `accountant`                                        | List/search active & archived customer directory records (`q`, `status`)                                                                |
| `POST`   | `/api/v1/customers`                                   | `contractor_owner`, `contractor_manager`                                                      | Create customer directory record (`Idempotency-Key` supported)                                                                          |
| `GET`    | `/api/v1/customers/:customerId`                       | `contractor_owner`, `contractor_manager`, `accountant`                                        | Customer detail, linked sites, quotes, contracts, and reconciled agreed/received/balance totals                                         |
| `PATCH`  | `/api/v1/customers/:customerId`                       | `contractor_owner`, `contractor_manager`                                                      | Update or archive/restore customer record (`expectedVersion` -> `409 VERSION_CONFLICT`)                                                 |
| `PATCH`  | `/api/v1/projects/:projectId`                         | `contractor_owner`, `contractor_manager`                                                      | Update site metadata/status with `expectedVersion`; blocks deletion/termination when active contracts/expenses/payments/wages exist     |
| `DELETE` | `/api/v1/projects/:projectId`                         | `contractor_owner`, `contractor_manager`                                                      | Safe delete when empty; returns `409 PROJECT_HAS_RECORDS` if linked financial/quote records exist                                       |
| `GET`    | `/api/v1/projects/:projectId/milestones`              | Tenant contractor roles + assigned `supervisor_engineer` / `customer`                         | Ordered site milestone breakdown & weighted progress percentage (`weightedBps`)                                                         |
| `POST`   | `/api/v1/projects/:projectId/milestones`              | `contractor_owner`, `contractor_manager`, assigned `supervisor_engineer`                      | Add verifiable milestone (`weightBps`, `Idempotency-Key`)                                                                               |
| `PATCH`  | `/api/v1/projects/:projectId/milestones/:milestoneId` | `contractor_owner`, `contractor_manager`, assigned `supervisor_engineer`                      | Update milestone status/completion (`expectedVersion`) & recompute weighted site progress                                               |
| `GET`    | `/api/v1/projects/:projectId/summary`                 | `contractor_owner`, `contractor_manager`, `accountant` (`403` for customer/supervisor/worker) | Project financial overview (`agreedTotalPaise`, `confirmedReceivedPaise`, `totalExpensesPaise`, `netCashflowPaise`, `unpaidWagesPaise`) |

### 4.3 Quote Intelligence & SmartContract v1

| Method  | Path                                                         | Permitted Roles                                                             | Purpose                                                                                                                                                                                                                                      |
| :------ | :----------------------------------------------------------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/quotations`                                         | `contractor_owner`, `contractor_manager`, `accountant`, assigned `customer` | List quotations with integer totals; customer DTO strips internal cost/margin fields                                                                                                                                                         |
| `POST`  | `/api/v1/projects/:projectId/quotations`                     | `contractor_owner`, `contractor_manager`                                    | Create draft itemized quotation (`quantityMilli`, `ratePaise`, `estimatedCostRatePaise`, `taxBps`, `discountPaise`, `taxMode`); totals computed authoritatively via BigInt `mulDivHalfUp`                                                    |
| `GET`   | `/api/v1/quotations/:quoteId`                                | `contractor_owner`, `contractor_manager`, `accountant`, assigned `customer` | Quotation detail + items + revision lineage; **physically omits** `estimatedCostRatePaise` & `estimatedInternalCostPaise` for `customer`                                                                                                     |
| `PATCH` | `/api/v1/quotations/:quoteId`                                | `contractor_owner`, `contractor_manager`                                    | Edit `draft` quotation with `expectedVersion`; non-draft edits return `409 QUOTATION_IMMUTABLE` (DB trigger + API check)                                                                                                                     |
| `POST`  | `/api/v1/quotations/:quoteId/send`                           | `contractor_owner`, `contractor_manager`                                    | Transition `draft` -> `issued`/`sent` (immutable from that point onward)                                                                                                                                                                     |
| `POST`  | `/api/v1/quotations/:quoteId/revise`                         | `contractor_owner`, `contractor_manager`                                    | Clone issued/accepted quotation into a new editable `draft` linked via `supersedesQuotationId`                                                                                                                                               |
| `GET`   | `/api/v1/contracts`                                          | `contractor_owner`, `contractor_manager`, `accountant`, assigned `customer` | List project agreements                                                                                                                                                                                                                      |
| `POST`  | `/api/v1/projects/:projectId/contracts`                      | `contractor_owner`, `contractor_manager`                                    | Create SmartContract v1 draft from source quotation or scope summary (`Idempotency-Key`)                                                                                                                                                     |
| `GET`   | `/api/v1/contracts/:contractId`                              | `contractor_owner`, `contractor_manager`, `accountant`, assigned `customer` | Contract detail + immutable `contract_versions` history + SHA-256 checksums                                                                                                                                                                  |
| `PATCH` | `/api/v1/contracts/:contractId`                              | `contractor_owner`, `contractor_manager`                                    | Edit `draft` contract with `expectedVersion`; finalized contracts return `409`                                                                                                                                                               |
| `POST`  | `/api/v1/contracts/:contractId/finalize`                     | `contractor_owner`, `contractor_manager`                                    | Issue (`issued_pending_external_agreement`) or record external acceptance provenance (`externally_agreed_signed_copy` / `externally_agreed_verbal_confirmation`); appends immutable `contract_versions` v1 (`RAISE(ABORT)` trigger-enforced) |
| `GET`   | `/api/v1/projects/:projectId/contracts/:contractId/versions` | `contractor_owner`, `contractor_manager`, `accountant`, assigned `customer` | List append-only `contract_versions` rows with SHA-256 verification hash (`403` for unassigned customers)                                                                                                                                    |

---

## 5. ScopeLock Change Order Endpoints (Implemented Phase 4)

_(All mutating ScopeLock routes enforce verified session membership, server-derived `tenant_id`, CSRF + Origin validation, `Cache-Control: no-store, private`, and `Idempotency-Key` support on creation/transitions/recoveries. Customer DTOs strip `contractor_internal_cost_delta_paise` and `contractor_profit_impact_paise`.)_

| Method  | Path                                                            | Permitted Roles                                                             | Purpose                                                                                                                                                                                                                                                                                  |
| :------ | :-------------------------------------------------------------- | :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/change-requests`                                       | `contractor_owner`, `contractor_manager`, `accountant`, assigned `customer` | List tenant/project CRs across active contracts with `isBaseVersionCurrent` staleness flag (customer DTO strips internal cost/profit fields)                                                                                                                                             |
| `GET`   | `/api/v1/projects/:projectId/change-requests`                   | Contractor, Supervisor (assigned), Accountant, Assigned Customer            | List project-scoped CRs (`customer` restricted to own site + redacted internal cost fields)                                                                                                                                                                                              |
| `POST`  | `/api/v1/projects/:projectId/change-requests`                   | `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `customer` | Create CR in `draft` bound to active contract's `current_version_id` (`Idempotency-Key`, itemized `quantityMilli`/`unitRatePaise`/`taxBps` or settlement fields)                                                                                                                         |
| `GET`   | `/api/v1/change-requests/:crId`                                 | Contractor, Supervisor (assigned), Accountant, Assigned Customer            | Full CR detail including itemized rows, `change_request_material_recoveries`, `change_request_events` SHA-256 history, and `baseContractVersion`                                                                                                                                         |
| `PATCH` | `/api/v1/change-requests/:crId`                                 | Creator / Authorized Contractor (`draft`..`customer_approved` editable)     | Edit items/settlement estimates (`expectedVersion`); editing in `clarification_requested`, `contractor_approved`, or `customer_approved` automatically resets state back to `draft` and clears approvals                                                                                 |
| `POST`  | `/api/v1/change-requests/:crId/rebase`                          | `contractor_owner`, `contractor_manager`                                    | Re-anchor stale CR onto active `contracts.current_version_id`; resets `contractor_approved`/`customer_approved` to `draft` for fresh customer review                                                                                                                                     |
| `POST`  | `/api/v1/change-requests/:crId/transition`                      | Role-gated per 11-state FSM table                                           | Execute transition (`targetState`, `expectedVersion`, `comment`); `customer_approved -> implemented` atomically appends `contract_versions` `v+1`, updates `contracts`, posts PayTrack credit if negative, and enforces `409 CONTRACT_VERSION_STALE` via `contract_implementation_locks` |
| `POST`  | `/api/v1/change-requests/:crId/material-recoveries`             | `contractor_owner`, `contractor_manager`, `supervisor_engineer`             | Add material return/reuse/transfer entry with unique `(project_id, change_request_id, material_reference_key)` deduplication guard (`409` on duplicate key)                                                                                                                              |
| `PATCH` | `/api/v1/change-requests/:crId/material-recoveries/:recoveryId` | `contractor_owner`, `contractor_manager`                                    | Verify or update material recovery value/status (`estimated`, `verified`, `credited`, `cancelled`) with optimistic versioning                                                                                                                                                            |
| `POST`  | `/api/v1/projects/:projectId/payments/scopelock-adjustment`     | `contractor_owner`, `contractor_manager`, `accountant`                      | Record explicit PayTrack refund (`customer_refund`) or verified credit adjustment tied to an implemented negative ScopeLock CR                                                                                                                                                           |

---

## 6. Daily Expense Ledger, PayTrack & Accounting Endpoints

| Method  | Path                                             | Permitted Roles                                                                                               | Purpose                                                                                                                    |
| :------ | :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/expense-categories`                     | `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `accountant`                                 | List 14 default operational categories + tenant custom categories                                                          |
| `POST`  | `/api/v1/expense-categories`                     | `contractor_owner`, `contractor_manager`                                                                      | Add custom expense category (`Idempotency-Key`)                                                                            |
| `GET`   | `/api/v1/expenses`                               | `contractor_owner`, `contractor_manager`, `accountant`, assigned `supervisor_engineer`                        | Filter expenses (`projectId`, `scope`, `category`, `month`, `q`) + category/month breakdown totals                         |
| `POST`  | `/api/v1/expenses`                               | `contractor_owner`, `contractor_manager`, assigned `supervisor_engineer` (project only; `403` for overhead)   | Record site expense (`project`) or business overhead (`business_overhead`), rejecting negative amounts (`Idempotency-Key`) |
| `POST`  | `/api/v1/projects/:projectId/expenses`           | `contractor_owner`, `contractor_manager`, assigned `supervisor_engineer`                                      | Record project-scoped expense (`Idempotency-Key`)                                                                          |
| `POST`  | `/api/v1/expenses/:expenseId/reverse`            | `contractor_owner`, `contractor_manager`, `accountant`                                                        | Audited reversal marking entry `reversed` (zero hard deletion)                                                             |
| `GET`   | `/api/v1/payments`                               | `contractor_owner`, `contractor_manager`, `accountant`, assigned `customer` (own site only)                   | List PayTrack customer payments + project agreed/received/outstanding/excess summary (`403` for supervisor/worker)         |
| `POST`  | `/api/v1/projects/:projectId/payments`           | `contractor_owner`, `contractor_manager`, `accountant`                                                        | Record `advance`, `progress`, or `final` payment (`pending`/`confirmed`, `Idempotency-Key`)                                |
| `POST`  | `/api/v1/payments/:paymentId/transition`         | `contractor_owner`, `contractor_manager`, `accountant`                                                        | Confirm `pending` payment or reverse payment cleanly with audit log & recomputed site/customer totals                      |
| `GET`   | `/api/v1/profitguard/portfolio`                  | `contractor_owner`, `contractor_manager`, `accountant` (`403` for customer/supervisor/worker/ungranted admin) | Multi-site ProfitGuard portfolio aggregation, weighted gross margin, and active warning counts                             |
| `GET`   | `/api/v1/projects/:projectId/profitguard`        | `contractor_owner`, `contractor_manager`, `accountant` (`403` otherwise)                                      | Full ProfitGuard site forecast (`14` warning checks, separated revenue/actual/committed/uncommitted, commitments)          |
| `PUT`   | `/api/v1/projects/:projectId/profitguard/budget` | `contractor_owner`, `contractor_manager`, `accountant`                                                        | Configure integer-paise cost baseline, optional manual remaining forecast, and margin/variance bps warnings                |
| `POST`  | `/api/v1/projects/:projectId/commitments`        | `contractor_owner`, `contractor_manager`, `accountant`                                                        | Record open unincurred vendor/subcontractor commitment (`Idempotency-Key`)                                                 |
| `PATCH` | `/api/v1/commitments/:commitmentId`              | `contractor_owner`, `contractor_manager`, `accountant`                                                        | Cancel open commitment (`expectedVersion`) or audit remaining open balance                                                 |

---

## 7. LabourTrack, Attendance & Wage Ledger Endpoints

_(Workers live inside tenant `worker_profiles` without requiring smartphone login accounts. Worker-date-project attendance uniqueness and immutable wage rate snapshots prevent duplicates and retroactive wage corruption. Wage advances/payouts track worker liabilities without double-counting against `expenses`.)_

| Method  | Path                                       | Permitted Roles                                                                               | Purpose                                                                                                                                                                                  |
| :------ | :----------------------------------------- | :-------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/workers`                          | `contractor_owner`, `contractor_manager`, `accountant`, assigned `supervisor_engineer`        | List tenant workers with 11 standard trades + custom role filter                                                                                                                         |
| `POST`  | `/api/v1/workers`                          | `contractor_owner`, `contractor_manager`                                                      | Create non-account worker profile + initial daily wage (`Idempotency-Key`)                                                                                                               |
| `PATCH` | `/api/v1/workers/:workerId`                | `contractor_owner`, `contractor_manager`                                                      | Update worker rate/assignment/status (`expectedVersion`); historical attendance snapshots stay unchanged                                                                                 |
| `GET`   | `/api/v1/attendance`                       | `contractor_owner`, `contractor_manager`, `accountant`, assigned `supervisor_engineer`        | List attendance logs (`projectId`, `workerId`, `workDate`)                                                                                                                               |
| `POST`  | `/api/v1/projects/:projectId/attendance`   | `contractor_owner`, `contractor_manager`, assigned `supervisor_engineer`                      | Record worker attendance (`present` `1000` milli, `half_day` `500` milli, `absent` `0`, `overtime_quarter`/`half`/`full`); duplicate same-day/project returns `409 ATTENDANCE_DUPLICATE` |
| `POST`  | `/api/v1/attendance/:attendanceId/correct` | `contractor_owner`, `contractor_manager`, assigned `supervisor_engineer`                      | Audited correction inserting net delta row in `wage_ledgers` using original `daily_rate_snapshot_paise`                                                                                  |
| `GET`   | `/api/v1/wages/summary`                    | `contractor_owner`, `contractor_manager`, `accountant` (`403` for supervisor/customer/worker) | Reconciled accrued/advance/paid/outstanding wage balances per worker + tenant totals                                                                                                     |
| `POST`  | `/api/v1/wages/entries`                    | `contractor_owner`, `contractor_manager`, `accountant`                                        | Record worker `advance` or `payout` atomically (`Idempotency-Key`); does NOT double-count into `expenses`                                                                                |
| `POST`  | `/api/v1/media/upload`                     | Deferred (`501 MEDIA_STORAGE_DEFERRED`)                                                       | Reserved R2/object-storage media boundary (`ADR-002`)                                                                                                                                    |
| `GET`   | `/api/v1/media/:assetId`                   | Deferred (`501 MEDIA_STORAGE_DEFERRED`)                                                       | Reserved R2/object-storage streaming endpoint                                                                                                                                            |
