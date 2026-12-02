# API Specification — Nirmaan Nexus (`/api/v1`)

All API routes are served by Hono inside the Cloudflare Worker under `/api/v1`. Requests and responses use `application/json` (except `multipart/form-data` media uploads and binary downloads).

## 1. Cross-Cutting Contract Rules

- **Authentication:** `HttpOnly; Secure; SameSite=Lax` cookie (`__Host-nn_session`).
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

---

## 4. Quotations & SmartContract Endpoints

| Method | Path                                                         | Permitted Roles                           | Purpose                                                                             |
| :----- | :----------------------------------------------------------- | :---------------------------------------- | :---------------------------------------------------------------------------------- |
| `POST` | `/api/v1/projects/:projectId/quotations`                     | `contractor_owner`, `contractor_manager`  | Create quotation draft with integer-paise line items                                |
| `POST` | `/api/v1/quotations/:quoteId/send`                           | `contractor_owner`, `contractor_manager`  | Send quotation to assigned project customer                                         |
| `GET`  | `/api/v1/quotations/:quoteId`                                | Contractor, Accountant, Assigned Customer | **Redacts** `estimated_cost_rate_paise` for `customer` role                         |
| `POST` | `/api/v1/quotations/:quoteId/approve`                        | `customer` (assigned), `contractor_owner` | Customer approves quote -> generates `contracts` + immutable `contract_versions` v1 |
| `GET`  | `/api/v1/projects/:projectId/contracts/:contractId/versions` | Contractor, Accountant, Assigned Customer | List all append-only contract versions with SHA-256 checksums                       |

---

## 5. ScopeLock Change Order Endpoints

| Method  | Path                                          | Permitted Roles                                                             | Purpose                                                                                                                    |
| :------ | :-------------------------------------------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| `POST`  | `/api/v1/projects/:projectId/change-requests` | `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `customer` | Create CR in `draft` (supports `Idempotency-Key`)                                                                          |
| `GET`   | `/api/v1/projects/:projectId/change-requests` | Contractor, Supervisor, Accountant, Assigned Customer                       | List CRs (Customer DTO omits `contractor_profit_impact_paise`)                                                             |
| `PATCH` | `/api/v1/change-requests/:crId`               | Creator while in `draft` or `clarification_requested`                       | Edit items/settlement estimates; requires `expected_version`                                                               |
| `POST`  | `/api/v1/change-requests/:crId/transition`    | Role-gated per FSM table                                                    | Execute state transition (`to_state`, `expected_version`, `comment`); writes atomic `change_request_events` + `audit_logs` |

---

## 6. ProfitGuard, Expenses, PayTrack & Accounting Endpoints

| Method | Path                                          | Permitted Roles                                                    | Purpose                                                                                             |
| :----- | :-------------------------------------------- | :----------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/projects/:projectId/profitguard`     | `contractor_owner`, `contractor_manager`, `accountant`             | Returns full ProfitGuard breakdown (strictly `403` for `customer`, `worker`, `supplier`)            |
| `GET`  | `/api/v1/projects/:projectId/customer-ledger` | `contractor_owner`, `contractor_manager`, `accountant`, `customer` | Returns customer-safe contract value, approved ScopeLock deltas, payments, credits, and balance due |
| `POST` | `/api/v1/projects/:projectId/expenses`        | `contractor_owner`, `contractor_manager`, `supervisor_engineer`    | Record expense in paise (`Idempotency-Key` required)                                                |
| `POST` | `/api/v1/projects/:projectId/invoices`        | `contractor_owner`, `contractor_manager`, `accountant`             | Issue customer demand invoice                                                                       |
| `POST` | `/api/v1/projects/:projectId/payments`        | `contractor_owner`, `contractor_manager`, `accountant`             | Record append-only `customer_payment`, `customer_refund`, or `scopelock_credit`                     |

---

## 7. Labour, Materials, Operations, VoiceOS & Media Endpoints

| Method | Path                                            | Permitted Roles                                                                         | Purpose                                                                                        |
| :----- | :---------------------------------------------- | :-------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/projects/:projectId/attendance`        | `contractor_owner`, `contractor_manager`, `supervisor_engineer`                         | Record worker half/full/overtime attendance & wage accrual (`Idempotency-Key`)                 |
| `GET`  | `/api/v1/worker/my-summary`                     | `worker_subcontractor`                                                                  | Worker views/hears own assigned tasks, attendance, wage ledger, and payout status              |
| `POST` | `/api/v1/projects/:projectId/tasks`             | `contractor_owner`, `contractor_manager`, `supervisor_engineer`                         | Create work task + dependencies (`task_dependencies` checked for cycles)                       |
| `POST` | `/api/v1/tasks/:taskId/complete`                | `supervisor_engineer`, `contractor_owner`, `worker_subcontractor` (submit only)         | Enforces predecessor completion & `inspection_required`; requires override reason if bypassing |
| `POST` | `/api/v1/tasks/:taskId/inspections`             | `supervisor_engineer`                                                                   | Record inspection outcome (`passed`/`failed`/`conditional`)                                    |
| `POST` | `/api/v1/projects/:projectId/purchase-orders`   | `contractor_owner`, `contractor_manager`                                                | Issue PO to supplier                                                                           |
| `POST` | `/api/v1/purchase-orders/:poId/deliveries`      | `supplier` (submit), `supervisor_engineer` (verify)                                     | Log delivery & update `material_movements`                                                     |
| `POST` | `/api/v1/voice/drafts`                          | `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `worker_subcontractor` | Parse/store Kannada/English voice draft (`transcript` or `audio_note_fallback`)                |
| `POST` | `/api/v1/voice/drafts/:draftId/confirm`         | Draft creator                                                                           | Explicitly confirm draft -> creates authoritative `expense` or `attendance_log`                |
| `POST` | `/api/v1/media/upload`                          | Authenticated project member                                                            | Upload compressed image (`<= 5 MB`) or transient voice clip (`<= 2 MB`) to R2                  |
| `GET`  | `/api/v1/media/:assetId`                        | Authorized tenant/project member                                                        | Stream file from R2 after verifying `visibility` vs caller role                                |
| `GET`  | `/api/v1/projects/:projectId/passport`          | `contractor_owner`, `customer`, authorized grantee                                      | View BuildingLife digital passport                                                             |
| `POST` | `/api/v1/admin/tenants/:tenantId/support-grant` | `contractor_owner`                                                                      | Tenant owner explicitly grants time-boxed support access to `platform_admin`                   |
| `GET`  | `/api/v1/admin/health`                          | `platform_admin`                                                                        | Non-financial tenant health, quota telemetry, and suspension controls                          |
