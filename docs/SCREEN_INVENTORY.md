# Screen Inventory & Route Map — Nirmaan Nexus

All routes are lazy-loaded by workspace so low-end devices never download unused role modules.

## 1. Public Website & Onboarding (`apps/web/src/routes/public`)

| Route                    | Screen                              |           Priority            | Key Elements                                                                                                  |
| :----------------------- | :---------------------------------- | :---------------------------: | :------------------------------------------------------------------------------------------------------------ |
| `/`                      | Platform / Pilot Landing            |              P0               | Imperial Noir editorial showcase, NN monogram, Sign In / Start Business CTA                                   |
| `/b/:tenantSlug`         | Contractor Public Business Page     | P0 (Basic) / P2 (Gallery CMS) | Branded portfolio, services, genuine testimonials, Bengaluru contact info, SEO metadata                       |
| `/b/:tenantSlug/enquire` | LeadConnect Enquiry & Quote Request |              P0               | Customer enquiry form feeding `leads` table                                                                   |
| `/login`                 | Unified Sign In                     |              P0               | Language toggle (`ಕನ್ನಡ` / `English`), High-Contrast toggle, Passwordless WebAuthn passkey sign-in (`ADR-013`) |
| `/register`              | Self-Service Contractor Signup      |              P0               | Creates business tenant + `contractor_owner` account                                                          |
| `/invite/:token`         | Role Invitation Acceptance          |              P0               | Onboards customer, worker, supervisor, supplier, or accountant into tenant/project                            |

---

## 2. Contractor Workspace (`/app/contractor/*`)

| Route                                    | Screen                                   | Priority | Key Elements                                                                                  |
| :--------------------------------------- | :--------------------------------------- | :------: | :-------------------------------------------------------------------------------------------- |
| `/app/contractor`                        | Business Overview & Voice Home           |    P0    | Photo-card site selector, ProfitGuard rollups, oversized VoiceOS Mic FAB, Sync status pill    |
| `/app/contractor/voice`                  | VoiceOS Guided Flow                      |    P0    | Big icons (Expense / Attendance / Payment / Photo), spoken Kannada readback, Confirm/Fix      |
| `/app/contractor/projects`               | Sites List & Creation                    |    P0    | Site photos, status, budget vs actual summary                                                 |
| `/app/contractor/projects/:id`           | Site Command Center                      |    P0    | ProfitGuard summary, tabs for Quotes, Contract, ScopeLock, Expenses, Payments, Labour, Photos |
| `/app/contractor/projects/:id/quotes`    | Quote Intelligence Builder               |    P0    | Line-item builder (public rate vs private internal cost rate), GST bps, send to customer      |
| `/app/contractor/projects/:id/contracts` | SmartContract Version Vault              |    P0    | Read-only v1, v2... version history, SHA-256 verification, printable Pearl Ivory sheet        |
| `/app/contractor/projects/:id/scopelock` | ScopeLock Change Orders                  |    P0    | 11-state pipeline, itemized settlement & credit calculator, contractor approval/implement     |
| `/app/contractor/projects/:id/expenses`  | Expenses & Receipts                      |    P0    | Actual vs unpaid supplier liabilities, receipt upload, offline draft badges                   |
| `/app/contractor/projects/:id/labour`    | LabourTrack Attendance & Wages           |    P0    | Worker roster, half/full/OT tap grid, accrued vs paid wages                                   |
| `/app/contractor/projects/:id/materials` | MaterialPulse & POs                      |    P1    | Stock ledger, wastage variance, supplier PO creation                                          |
| `/app/contractor/projects/:id/tasks`     | Dependency Intelligence & Schedule       |    P1    | Task list, predecessor/successor links, inspection locks, documented overrides                |
| `/app/contractor/projects/:id/passport`  | BuildingLife Passport Builder            |    P1    | Concealed photos, warranties, inspections, controlled transfer grant                          |
| `/app/contractor/leads`                  | LeadConnect Inbox                        |    P0    | Public enquiries -> convert to project                                                        |
| `/app/contractor/settings`               | Business Branding, Team & Support Grants |    P0    | Invite team, configure trade rates, grant/revoke time-boxed admin support access              |

---

## 3. Customer Workspace (`/app/customer/*`)

_(Strictly isolated DTOs—zero contractor cost estimates, profit margins, or worker wages.)_

| Route                                  | Screen                      | Priority | Key Elements                                                                                   |
| :------------------------------------- | :-------------------------- | :------: | :--------------------------------------------------------------------------------------------- |
| `/app/customer`                        | My Construction Projects    |    P0    | Authorized projects, progress milestone bar, balance due                                       |
| `/app/customer/projects/:id`           | Project Hub                 |    P0    | Site photo feed (`customer_shared`), active contract summary, payment ledger                   |
| `/app/customer/projects/:id/quotes`    | Quotation Review & Approval |    P0    | Printable Pearl Ivory quote, approve to create SmartContract v1                                |
| `/app/customer/projects/:id/scopelock` | Change Requests & Approvals |    P0    | Request addition/modification/cancellation, review itemized deltas/credits, Approve or Dispute |
| `/app/customer/projects/:id/payments`  | PayTrack & Invoices         |    P0    | Invoices, payments made, ScopeLock credits, exact outstanding balance                          |
| `/app/customer/projects/:id/passport`  | Digital Building Passport   |    P1    | Concealed plumbing/electrical gallery, warranties, maintenance log, export                     |

---

## 4. Worker, Supervisor, Supplier, Accountant & Platform Admin Workspaces

| Workspace Base      | Screens                                                                                |       Priority        | Key Capabilities                                                                |
| :------------------ | :------------------------------------------------------------------------------------- | :-------------------: | :------------------------------------------------------------------------------ |
| `/app/worker/*`     | My Tasks (Audio+Icon), My Attendance & Wages, Material Request, Photo Upload           | P1 (My Summary P0/P1) | Kannada audio instructions, own attendance/payout verification only             |
| `/app/supervisor/*` | Site Task Queue, HiddenWorks Capture, Inspection Sign-off, Delivery Verify, Attendance |          P1           | Concealed-work tagging, inspection pass/fail, dependency override with reason   |
| `/app/supplier/*`   | Assigned POs, Submit Delivery Challan & Invoice, Payment Status                        |          P1           | Scoped strictly to supplier's own POs                                           |
| `/app/accountant/*` | Financial Reconciliation, GST & Expense Ledger, Audit Trail, CSV Export                |          P1           | Read-only verification & reconciliation reports                                 |
| `/app/admin/*`      | Tenant Registry, Quota & Health Monitor, Suspension Controls, Audited Support Entry    |    P0 (Basic) / P1    | No routine tenant financial visibility; requires active `support_access_grants` |

---

## 5. Phase 5 Screen & UX Updates (Implemented)

- **Simplicity-First Contractor Workspace (`/app/contractor/simple` & `/app/contractor`):**
  - Mobile-first simplified home organized around 4 primary category cards (**Projects**, **Workers**, **Money**, **Customers**) beneath a concise **Daily Summary** (`Received`, `Expenses`, `Wages Due`, `Listen to accounts`) and a single prominent **Voice** control reserved cleanly for Phase 7 Kannada VoiceOS.
  - Contractor primary mobile navigation trimmed to 4 destinations (`Operations`, `Clients & Leads`, `Money & Profit`, `Simple Mode`), while advanced tools (quotations, contracts, ScopeLock, ProfitGuard, invitations, team settings) expand progressively via accessible drawers and sub-navigation links.
- **ClientConnect Customer Workspace (`/app/customer`, `/app/customer/projects/:projectId`, `/app/customer/payments`, `/app/notifications`):**
  - Strictly customer-safe portal exposing only 4 mobile tabs (`My Home`, `My Projects`, `Payments`, `Alerts`), printable summary views, ScopeLock customer decisions, daily progress updates, stage-wise payment request allocations, pending payment reporting, clarifications, and manual WhatsApp link sharing.
- **LeadConnect & Public Attribution (`/app/contractor/leads`, `/b/:tenantSlug`, `/about`):**
  - Contractor Lead Inbox with genuine sample-size-guarded funnel metrics and idempotent Lead -> Customer + Site conversion; multi-item Portfolio Showcase (completed/ongoing/pre-Nirmaan, consent toggles, honest verification badges, QR code SVG sharing, photo upload deferral notice); discreet `/about` Founder & Vision attribution page with explicit admin publication gate for bio and portrait.
- **Document Studio, Competitive Bids & Daily Monitoring Extensions (`/app/contractor/quotes`, `/app/contractor`, `/app/contractor/projects/:id`):**
  - Declarative Document Studio Templates (`imperial_noir_paper` / `classic_ledger` / `minimal_bilingual`) and Standalone Competitive Quotes/Bids (`BID-YYYY-NNN` with private ProfitGuard below-cost warnings) placed cleanly inside `/app/contractor/quotes`; consolidated Multi-Site Remote Daily Monitoring summary drawer placed inside Operations (`/app/contractor`) with quantitative work logs inside `/app/contractor/projects/:id` and strictly zero homepage clutter.
