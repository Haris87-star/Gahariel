# Implementation Roadmap & December 25, 2026 Feasibility Assessment

**Current Date:** December 2, 2026  
**Private Demonstration Target:** December 25, 2026 (**23 calendar days remaining**)  
**Team:** Single independent founder + AI engineering assistance

---

## 1. Realistic December 25, 2026 Feasibility Assessment

Building **all 20 modules across 8 user roles** with production-grade security, offline sync, Kannada VoiceOS, and cloud deployment in 23 days is **NOT feasible** without cutting quality or faking features. Under `AGENTS.md` (zero fake features, empirical verification required), we adopt a **strict P0 Critical Path** for the December 25 private demonstration while cleanly staging P1 and P2 for post-demo pilot rollout.

### Honest Verdict

- **Feasible by December 25, 2026 (High Confidence if strictly scoped):**
  - **P0 Core Vertical Slice:** Imperial Noir UI + High-Contrast mode, Kannada/English UI switcher, Multi-Tenant Auth & RBAC isolation, Contractor Site Workspace, Quote Intelligence -> SmartContract v1, ScopeLock 11-state change-order engine & settlement math, ProfitGuard live paise dashboard, Customer Portal (redacted view + change approval), Kannada VoiceOS Expense & Attendance confirmation flow (online Web Speech + audio-note/keypad fallback), Offline IndexedDB draft queue, minimal LeadConnect public page, and Cloud deployment on Cloudflare Workers + D1 (pending `ADR-002` R2 card decision).
- **Schedule Risk / Defer to P1 (Jan 2027) & P2 (Q1 2027):**
  - Full Supplier PO portal, Accountant GST export suite, full Dependency Intelligence DAG UI, HiddenWorks spatial tagging, full BuildingLife transfer workflows, and multi-page public portfolio CMS.

---

## 2. Phased Milestones (Phases 0–11)

|    Phase     | Scope                                                                                                                                                                                                                         |           Priority           | Target Window               | Gate Criteria                                                                         |
| :----------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------: | :-------------------------- | :------------------------------------------------------------------------------------ |
| **Phase 0**  | Master blueprint, architecture, schemas, specs & ADR log                                                                                                                                                                      |              P0              | Dec 2, 2026 _(Complete)_    | All 23 docs internally consistent & reviewed                                          |
| **Phase 1**  | Monorepo setup, `packages/schemas`, `packages/ui` (Imperial Noir + High-Contrast + local fonts + NN monogram), `apps/web` & `apps/api` hello-world                                                                            |              P0              | Dec 3–4                     | `tsc`, `lint`, `build`, bundle size check pass                                        |
| **Phase 2**  | D1 migrations (`0001_init.sql` + `0002_phase2_auth_and_guards.sql`), WebAuthn Passkey Auth + 128-bit Recovery Codes (`ADR-013`), `__Host-nn_session`, CSRF, Tenant & Project RBAC middleware + negative cross-tenant tests    |              P0              | Dec 5–7 _(Closed)_          | All cross-tenant & RBAC negative tests pass; physical Android checks passed           |
| **Phase 3**  | Contractor Core: Customer Directory, SiteSync Projects (non-photo cards), Quote Intelligence, SmartContract v1 (append-only), Expenses, PayTrack payments, LabourTrack attendance/wages & Simplified Kannada guided workflows |              P0              | Dec 8–11                    | Integration tests for customers, quotes, contracts, expenses, payments & wages pass   |
| **Phase 4**  | **ScopeLock** (11-state FSM + settlement engine) & **ProfitGuard** (integer-paise financial intelligence) in `packages/domain` + API + UI                                                                                     |              P0              | Dec 12–15                   | 100% branch coverage on `packages/domain` financial/FSM rules; concurrency tests pass |
| **Phase 5**  | **Customer Portal** (isolated DTOs, progress photos, quote approval, ScopeLock review/approval/dispute, PayTrack balance) + minimal Public LeadConnect page                                                                   |              P0              | Dec 16–17                   | Customer privacy leakage tests pass; E2E quote -> ScopeLock -> v2 flow passes         |
| **Phase 6**  | **Workers, Supervisors & Suppliers:** P0 minimal worker wage/task view + P1 full subcontractor bills, supervisor inspections & supplier PO portal                                                                             | P0 (Worker view) / P1 (Full) | Dec 18 (P0) / Jan 2027 (P1) | Worker data isolation verified (`OWN` records only)                                   |
| **Phase 7**  | **Kannada VoiceOS & Accessibility:** Mic FAB, `kn-IN`/`en-IN` parser, prerecorded Kannada audio cues, guided correction keypad, `MediaRecorder` fallback, WCAG 2.2 AA audit                                                   |              P0              | Dec 19–20                   | Voice confirmation, mic-denied, offline & noisy-site fallback tests pass              |
| **Phase 8**  | **Dependency Intelligence, HiddenWorks & BuildingLife Passports:** Concealed-work locks, overrides, passport export & controlled access grants                                                                                |              P1              | Jan 2027                    | DAG cycle rejection + concealed inspection lock tests pass                            |
| **Phase 9**  | **Cloud Deployment & Offline Sync:** Dexie outbox queue, SW caching, logout wipe, GitHub Actions CI/CD, Cloudflare Workers + D1 deployment (with founder approval)                                                            |              P0              | Dec 21–22                   | Offline -> online sync E2E + zero-duplicate idempotency tests pass                    |
| **Phase 10** | **Security Hardening, Performance & E2E Optimization:** Pen-test checklist, bundle budgets, slow-3G verification, D1 backup/restore drill                                                                                     |              P0              | Dec 23                      | Zero critical/high security findings; backup restore verified                         |
| **Phase 11** | **Private Release & Founder Demonstration:** Isolated fictional pilot demo over cellular 4G with founder's laptop completely powered off                                                                                      |              P0              | Dec 24–25                   | Laptop-off cloud verification passed; ready for private demo                          |
