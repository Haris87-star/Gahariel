# API Specification — Nirmaan Nexus (`/api/v1`)

All API routes are served by Hono inside the Cloudflare Worker under `/api/v1`. Requests and responses use `application/json` (except `multipart/form-data` media uploads and binary downloads).

## 1. Cross-Cutting Contract Rules

- **Authentication:** `HttpOnly; Secure; SameSite=Lax` cookie (`__Host-nn_session`).
- **CSRF Protection:** Cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) require header `X-CSRF-Token` matching the session's CSRF token AND matching `Origin` header.
- **Idempotency:** Offline-capable mutations require `Idempotency-Key: <uuid-v4>`. Duplicate replays with identical payload return the original cached status & body; replays with a *different* payload hash return `422 IDEMPOTENCY_KEY_REUSE_MISMATCH`.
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

## 2. Public & Authentication Endpoints

| Method | Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | Health probe (`{ status: "ok", db: "reachable" }`) — no secrets |
| `GET` | `/api/v1/public/tenants/:slug` | Public | Public contractor website metadata, services, approved portfolio summaries |
| `POST` | `/api/v1/public/tenants/:slug/leads` | Public (Rate-limited) | LeadConnect customer enquiry / quotation request |
| `POST` | `/api/v1/auth/register` | Public (Rate-limited) | Self-service contractor tenant creation + owner account |
| `POST` | `/api/v1/auth/login` | Public (Rate-limited) | Password login; sets session cookie + returns CSRF token + user/tenant memberships |
| `POST` | `/api/v1/auth/invitations/:token/accept` | Public | Accept tenant/project invite (customer, worker, engineer, supplier, accountant) |
| `POST` | `/api/v1/auth/logout` | Session | Revokes current session in D1 and clears cookie |
| `GET` | `/api/v1/auth/me` | Session | Current user profile, active tenant, role, and high-contrast/locale preferences |
| `POST` | `/api/v1/auth/switch-tenant` | Session | Switches `active_tenant_id` after verifying active membership |

---

## 3. Tenant, Team & Project Endpoints

*(All endpoints below require verified session + verified active `tenant_membership`; routes under `/projects/:projectId/*` also enforce `project_membership` for scoped roles.)*

| Method | Path | Permitted Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/tenants/invitations` | `contractor_owner`, `contractor_manager` | Create invite link for worker, customer, engineer, supplier, or accountant |
| `GET` | `/api/v1/tenants/members` | `contractor_owner`, `contractor_manager` | List tenant members and trades (redacted for customer/worker/supplier) |
| `POST` | `/api/v1/projects` | `contractor_owner`, `contractor_manager` | Create construction site/project |
| `GET` | `/api/v1/projects` | All tenant roles (filtered) | Contractors see all tenant projects; Customers/Workers/Supervisors/Suppliers see only assigned projects |
| `GET` | `/api/v1/projects/:projectId` | Assigned project members | Returns role-appropriate project DTO (Customer DTO omits `estimated_cost_paise` & margins) |
| `POST` | `/api/v1/projects/:projectId/members` | `contractor_owner`, `contractor_manager` | Assign user to project |

---

## 4. Quotations & SmartContract Endpoints

| Method | Path | Permitted Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects/:projectId/quotations` | `contractor_owner`, `contractor_manager` | Create quotation draft with integer-paise line items |
| `POST` | `/api/v1/quotations/:quoteId/send` | `contractor_owner`, `contractor_manager` | Send quotation to assigned project customer |
| `GET` | `/api/v1/quotations/:quoteId` | Contractor, Accountant, Assigned Customer | **Redacts** `estimated_cost_rate_paise` for `customer` role |
| `POST` | `/api/v1/quotations/:quoteId/approve` | `customer` (assigned), `contractor_owner` | Customer approves quote -> generates `contracts` + immutable `contract_versions` v1 |
| `GET` | `/api/v1/projects/:projectId/contracts/:contractId/versions` | Contractor, Accountant, Assigned Customer | List all append-only contract versions with SHA-256 checksums |

---

## 5. ScopeLock Change Order Endpoints

| Method | Path | Permitted Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects/:projectId/change-requests` | `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `customer` | Create CR in `draft` (supports `Idempotency-Key`) |
| `GET` | `/api/v1/projects/:projectId/change-requests` | Contractor, Supervisor, Accountant, Assigned Customer | List CRs (Customer DTO omits `contractor_profit_impact_paise`) |
| `PATCH` | `/api/v1/change-requests/:crId` | Creator while in `draft` or `clarification_requested` | Edit items/settlement estimates; requires `expected_version` |
| `POST` | `/api/v1/change-requests/:crId/transition` | Role-gated per FSM table | Execute state transition (`to_state`, `expected_version`, `comment`); writes atomic `change_request_events` + `audit_logs` |

---

## 6. ProfitGuard, Expenses, PayTrack & Accounting Endpoints

| Method | Path | Permitted Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/projects/:projectId/profitguard` | `contractor_owner`, `contractor_manager`, `accountant` | Returns full ProfitGuard breakdown (strictly `403` for `customer`, `worker`, `supplier`) |
| `GET` | `/api/v1/projects/:projectId/customer-ledger` | `contractor_owner`, `contractor_manager`, `accountant`, `customer` | Returns customer-safe contract value, approved ScopeLock deltas, payments, credits, and balance due |
| `POST` | `/api/v1/projects/:projectId/expenses` | `contractor_owner`, `contractor_manager`, `supervisor_engineer` | Record expense in paise (`Idempotency-Key` required) |
| `POST` | `/api/v1/projects/:projectId/invoices` | `contractor_owner`, `contractor_manager`, `accountant` | Issue customer demand invoice |
| `POST` | `/api/v1/projects/:projectId/payments` | `contractor_owner`, `contractor_manager`, `accountant` | Record append-only `customer_payment`, `customer_refund`, or `scopelock_credit` |

---

## 7. Labour, Materials, Operations, VoiceOS & Media Endpoints

| Method | Path | Permitted Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects/:projectId/attendance` | `contractor_owner`, `contractor_manager`, `supervisor_engineer` | Record worker half/full/overtime attendance & wage accrual (`Idempotency-Key`) |
| `GET` | `/api/v1/worker/my-summary` | `worker_subcontractor` | Worker views/hears own assigned tasks, attendance, wage ledger, and payout status |
| `POST` | `/api/v1/projects/:projectId/tasks` | `contractor_owner`, `contractor_manager`, `supervisor_engineer` | Create work task + dependencies (`task_dependencies` checked for cycles) |
| `POST` | `/api/v1/tasks/:taskId/complete` | `supervisor_engineer`, `contractor_owner`, `worker_subcontractor` (submit only) | Enforces predecessor completion & `inspection_required`; requires override reason if bypassing |
| `POST` | `/api/v1/tasks/:taskId/inspections` | `supervisor_engineer` | Record inspection outcome (`passed`/`failed`/`conditional`) |
| `POST` | `/api/v1/projects/:projectId/purchase-orders` | `contractor_owner`, `contractor_manager` | Issue PO to supplier |
| `POST` | `/api/v1/purchase-orders/:poId/deliveries` | `supplier` (submit), `supervisor_engineer` (verify) | Log delivery & update `material_movements` |
| `POST` | `/api/v1/voice/drafts` | `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `worker_subcontractor` | Parse/store Kannada/English voice draft (`transcript` or `audio_note_fallback`) |
| `POST` | `/api/v1/voice/drafts/:draftId/confirm` | Draft creator | Explicitly confirm draft -> creates authoritative `expense` or `attendance_log` |
| `POST` | `/api/v1/media/upload` | Authenticated project member | Upload compressed image (`<= 5 MB`) or transient voice clip (`<= 2 MB`) to R2 |
| `GET` | `/api/v1/media/:assetId` | Authorized tenant/project member | Stream file from R2 after verifying `visibility` vs caller role |
| `GET` | `/api/v1/projects/:projectId/passport` | `contractor_owner`, `customer`, authorized grantee | View BuildingLife digital passport |
| `POST` | `/api/v1/admin/tenants/:tenantId/support-grant` | `contractor_owner` | Tenant owner explicitly grants time-boxed support access to `platform_admin` |
| `GET` | `/api/v1/admin/health` | `platform_admin` | Non-financial tenant health, quota telemetry, and suspension controls |
