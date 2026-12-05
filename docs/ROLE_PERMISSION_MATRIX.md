# Role & Permission Matrix — Nirmaan Nexus

## 1. Role Definitions

1. **`contractor_owner`**: Full authority within their tenant (owner transfer, billing/plan, support grants, approvals, financials, team management).
2. **`contractor_manager`**: Operational estimator/manager within their tenant; cannot delete tenant, transfer ownership, or grant platform admin support access.
3. **`supervisor_engineer`**: Assigned projects only. Manages site tasks, inspections, hidden-work verification, dependency overrides (with mandatory reason), attendance logging, and material receipt verification. Cannot edit contract pricing or view tenant-wide profit across unassigned sites.
4. **`worker_subcontractor`**: Assigned projects only. Views/hears assigned tasks, submits task progress/photos/material requests, views **only their own** attendance, wage ledger, and subcontractor bills. Zero access to other workers' wages, customer details, or contractor profits.
5. **`customer`**: Assigned projects only. Views construction progress, `customer_shared` photos, approved quotations, contract versions, customer payment ledger, and Building Passport. Requests ScopeLock changes/cancellations and submits customer approval/dispute actions. **Strictly blocked** from contractor internal cost estimates, `ProfitGuard` margins, supplier PO rates, worker wages, and other projects.
6. **`supplier`**: Assigned projects/POs only. Views POs addressed to them, logs delivery challans/invoices, and views payout status on their own POs.
7. **`accountant`**: Authorized tenant/project financial records, expenses, invoices, payments, GST/audit exports. Read-only on engineering/tasks; cannot alter contracts or approve ScopeLock commercial changes.
8. **`platform_admin`**: SaaS operator. Manages tenant lifecycle (suspend/reactivate), quotas, platform health, and abuse alerts. **Zero routine access to private tenant financial data, contracts, or customer records** unless an active, time-boxed `support_access_grants` record created by `contractor_owner` exists (all access logged in `audit_logs`).

---

## 2. Capability & Data Redaction Matrix

Legend: `FULL` = Create/Read/Update (per workflow rules) | `READ` = View | `OWN` = Own records only | `SUBMIT` = Propose/Draft only | `REDACTED` = Returned without private contractor cost/margin fields | `DENY` = `403 Forbidden`

| Resource / Action                | `contractor_owner`  |  `contractor_manager`  | `supervisor_engineer` | `worker_subcontractor` |     `customer`     |     `supplier`      | `accountant` |  `platform_admin`  |
| :------------------------------- | :-----------------: | :--------------------: | :-------------------: | :--------------------: | :----------------: | :-----------------: | :----------: | :----------------: |
| **Tenant Settings & Ownership**  |        FULL         |          READ          |         DENY          |          DENY          |        DENY        |        DENY         |     DENY     |   Metadata Only*   |
| **Grant Support Access**         |        FULL         |          DENY          |         DENY          |          DENY          |        DENY        |        DENY         |     DENY     |        DENY        |
| **Projects (Create / Assign)**   |        FULL         |          FULL          |    READ (Assigned)    |    READ (Assigned)     |  READ (Assigned)   | READ (Assigned POs) |     READ     |        DENY        |
| **Customer Directory Records**   |        FULL         |          FULL          |         DENY          |          DENY          |        DENY        |        DENY         |     READ     |        DENY        |
| **SiteSync Milestones**          |        FULL         |          FULL          | FULL (Assigned Site)  |          DENY          |  READ (Assigned)   |        DENY         |     READ     |        DENY        |
| **Quotations (Create / Send)**   |        FULL         |          FULL          |         DENY          |          DENY          |  READ (REDACTED)   |        DENY         |     READ     |        DENY        |
| **Contract Versions (Append)**   |        FULL         |          FULL          |         DENY          |          DENY          |  READ (REDACTED)   |        DENY         |     READ     |        DENY        |
| **ScopeLock CR (Phase 4)**       |        FULL         |          FULL          |        SUBMIT         |          DENY          |       SUBMIT       |        DENY         |     DENY     |        DENY        |
| **ScopeLock Contractor Approve** |       APPROVE       | APPROVE (if delegated) |         DENY          |          DENY          |        DENY        |        DENY         |     DENY     |        DENY        |
| **ScopeLock Customer Approve**   |        DENY         |          DENY          |         DENY          |          DENY          |      APPROVE       |        DENY         |     DENY     |        DENY        |
| **ScopeLock Implement (v2)**     |       EXECUTE       |        EXECUTE         |         DENY          |          DENY          |        DENY        |        DENY         |     DENY     |        DENY        |
| **Project Financial Summary**    |        FULL         |          FULL          |         DENY          |          DENY          |        DENY        |        DENY         |     READ     |        DENY        |
| **Customer Payment Ledger**      |        FULL         |          FULL          |         DENY          |          DENY          |  READ (Assigned)   |        DENY         |     FULL     |        DENY        |
| **Expenses (Project / Reverse)** |        FULL         |          FULL          |  CREATE/READ (Site)   |          DENY          |        DENY        |        DENY         | READ/REVERSE |        DENY        |
| **Expenses (Business Overhead)** |        FULL         |          FULL          |         DENY          |          DENY          |        DENY        |        DENY         | READ/REVERSE |        DENY        |
| **Worker Profiles Directory**    |        FULL         |          FULL          |   READ (Site Scope)   |          DENY          |        DENY        |        DENY         |     READ     |        DENY        |
| **Attendance & Corrections**     |        FULL         |          FULL          |      LOG (Site)       |          OWN           |        DENY        |        DENY         |     READ     |        DENY        |
| **Wage Advances & Payouts**      |        FULL         |          FULL          |         DENY          |          OWN           |        DENY        |        DENY         |     FULL     |        DENY        |
| **Work Tasks & Dependencies**    |        FULL         |          FULL          |      FULL (Site)      |     OWN (Progress)     | READ (Milestones)  |        DENY         |     DENY     |        DENY        |
| **Inspections & HiddenWorks**    |        READ         |          READ          |   FULL (Qualified)    |      SUBMIT Photo      |  READ (Approved)   |        DENY         |     DENY     |        DENY        |
| **Dependency Override**          | APPROVE (w/ reason) |          DENY          |  APPROVE (w/ reason)  |          DENY          |        DENY        |        DENY         |     DENY     |        DENY        |
| **Purchase Orders & Deliveries** |        FULL         |          FULL          |    VERIFY Delivery    |    REQUEST Material    |        DENY        |       OWN POs       |     READ     |        DENY        |
| **Media Assets**                 |        FULL         |          FULL          |     Site Uploads      |      Task Uploads      | `customer_shared`  |  Delivery Challans  |   Receipts   |        DENY        |
| **VoiceOS Drafts**               |         OWN         |          OWN           |          OWN          |          OWN           |     DENY (P0)      |        DENY         |     DENY     |        DENY        |
| **Building Passport**            |        FULL         |          FULL          |    SUBMIT Records     |          DENY          |  READ / TRANSFER   |        DENY         |     DENY     |        DENY        |
| **TrustLedger Audit Logs**       |        READ         |          READ          |         DENY          |          DENY          | Own Project Events |        DENY         |     READ     |  Platform Events   |
| **Tenant Entitlements View**     |        READ         |          READ          |         DENY          |          DENY          |        DENY        |        DENY         |     READ     |        FULL        |
| **Complimentary / Trial Grants** |        DENY         |          DENY          |         DENY          |          DENY          |        DENY        |        DENY         |     DENY     | FULL (Passkey\*\*) |
| **Shift Schedules & Transfers**  |        FULL         |          FULL          |   FULL / PROPOSE\*    |  OWN (Read/Ack\*\*\*)  |        DENY        |        DENY         |     READ     |        DENY        |
| **Leaves, Holidays & Avail.**    |        FULL         |          FULL          |     READ / SUBMIT     |   OWN (Leave/Avail.)   |        DENY        |        DENY         |     READ     |        DENY        |
| **Attend. & Wage Corrections**   |       APPROVE       |        APPROVE         |     SUBMIT (Site)     |   OWN (Request/Read)   |        DENY        |        DENY         |   APPROVE    |        DENY        |

_\*Platform Admin sees tenant status, member count, storage bytes, and API error metrics—never financial figures unless a time-boxed `support_access_grants` token is active._  
_\*\*`platform_admin` actions, complimentary/lifetime/trial subscription modifications, and high-risk security operations require phishing-resistant WebAuthn passkey authentication + recent step-up (`<= 15m`); OTP-only sessions are strictly denied (`403`)._  
_\*\*\*Cross-business worker scheduling exposes ONLY minimal busy/conflict availability between linked contractor businesses—zero other-employer identities, rates, projects, or attendance/wage records are revealed._

---

## 3. Mandatory Enforcement Rules

1. **Deny by Default:** Unlisted routes or missing role entries evaluate to `403 Forbidden`.
2. **Project Membership Check:** For `supervisor_engineer`, `worker_subcontractor`, `customer`, and `supplier`, having a `tenant_membership` alone is **insufficient**; the user must also have a matching `project_memberships` row for `:projectId`.
3. **DTO Separation:** Customer endpoints must construct responses from explicit allow-listed fields (`CustomerProjectDto`, `CustomerChangeRequestDto`)—never `SELECT *` minus excluded keys—so newly added internal columns cannot accidentally leak.
4. **Cross-Role Same-User Support:** A single user account may hold multiple roles across different projects or tenants (e.g., an independent plumber or worker linked across two contractor businesses). Active tenant switching updates `sessions.active_tenant_id`, and attendance, wage ledgers, pay rates, and payments remain strictly tenant-isolated `(tenant_id, project_id, user_id)`; cross-business scheduling checks expose ONLY conflict/busy availability flags without revealing another contractor's name, project, client, or rate.
5. **Authentication Strength & Server Entitlement Enforcement:** Protected routes verify BOTH role/project permissions AND server-authoritative `subscription_entitlements` (ignoring client-supplied tier hints). Privileged `platform_admin` routes, step-up checks (`requireRecentAuth`), and passkey management strictly require WebAuthn passkey or strong authentication; **OTP-only sessions (`otp_sms` / `otp_email`) are rejected (`403`)** for Founder Command Centre access, complimentary grants, account suspension, or silent privileged passkey enrollment.

---

## 6. Phase 5 ClientConnect, LeadConnect & Founder Profile Permission Summary

- **`customer` (Assigned Project Scope Only):** Permitted on `/api/v1/customer/*`, `/quotations/:quoteId/customer-decision`, `/quotations/:quoteId/convert-to-contract`, `/contracts/:contractId/approve-v1`, `/customer/projects/:projectId/payment-reports`, `/projects/:projectId/clarifications`, and `/notifications`. Rejected (`403`) on all contractor financials, ProfitGuard, LabourTrack wages, other homeowner projects within the same tenant, and member revocation routes.
- **Contractor (`contractor_owner` / `contractor_manager`):** Exclusive control over `/contractor/public-profile/*`, `/leads/:leadId/convert`, `/projects/:projectId/members/:memberId/revoke`, and final quotation/contract activation (`approve-v1` countersign).
- **Anonymous Visitor:** Restricted strictly to `GET /api/v1/public/founder-vision`, `GET /api/v1/public/tenants/:slug` (only when `PUBLIC_PROFILES_ENABLED = true` and `is_published = 1`), and rate-limited `POST /api/v1/public/tenants/:slug/leads`.
- **Platform Admin (`platform_admin`):** Requires active WebAuthn passkey step-up (`requireRecentAuth`) for `PUT /api/v1/admin/founder-profile`, generating immutable `audit_logs` records without gaining routine tenant financial visibility.
- **Document Studio, Competitive Bids, Monitoring & Future Impact Analytics (`0006` + Phases 9–11):** `contractor_owner` and `contractor_manager` have FULL control over `/document-templates` and `/competitive-quotes` (incl. `won` conversion); `accountant` is strictly read-only on templates/bids/monitoring; `supervisor_engineer` submits assigned site daily monitoring quantities (`supervisor_verified`) and views `/contractor/monitoring/daily-summary` scoped strictly to assigned active sites; `customer` and `worker_subcontractor` receive `403` across templates, competitive bids, and contractor monitoring summaries; and planned Founder Impact Analytics grants `platform_admin` strictly aggregated platform counts/values and explicitly consented case studies — never private tenant financial ledgers or worker wages, and never via `support_access_grants`.

### Phase 9 Final Closure — Entitlement & Offline Sync Role Matrix

- **Operational Mutations (`requireEntitledTenantRole`):** All Phase 3–8 operational mutating routes require both the route's permitted `TenantRole[]` AND active server-authoritative write entitlement (`trial`, `active`, `grace`, or `complimentary`).
- **`POST /api/v1/sync/batch` Per-Operation Roles (`SYNC_OPERATION_ROLES`):**
  - `expense_create`: `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `accountant`
  - `worker_advance_create`, `customer_receipt_create`, `supplier_purchase_create`, `supplier_payment_create`: `contractor_owner`, `contractor_manager`, `accountant` (excludes `supervisor_engineer`)
  - `attendance_record`, `site_progress_create`: `contractor_owner`, `contractor_manager`, `supervisor_engineer` (excludes `accountant`)
- **Exemptions (Preserved on Expiry):** Read-only `GET` queries, `/api/v1/exports/generate`, `/api/v1/privacy/*`, `/api/v1/billing/*`, `/api/v1/admin/*`, `/api/v1/auth/*`, `/api/v1/identity/*`, `/api/v1/notifications/*/read`, and `/api/v1/purchases/bill-intelligence/check-duplicate`.
