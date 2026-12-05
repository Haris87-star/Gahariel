# Gahariel — Phase 10 Verification, Security, Recovery & Performance Report

**Target Version:** `0.10.0-phase10`  
**Branch:** `develop`  
**Release Target:** Private Cloudflare Staging (`https://nirmaan-nexus-staging.nirmaan-api.workers.dev`)  
**Additional Expenditure:** ₹0 (Billing, live SMS/Email OTP, OCR, and permanent cloud media storage remain disabled/deferred)

---

## 1. Phase 10 Acceptance Matrix

| ID     | Area                                                 | Severity            | Implementation Evidence                                                                                                                                                                                                        | Regression Evidence                                                                               | Status               |
| ------ | ---------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | -------------------- |
| P10-01 | Remote CI #36 Wage Settlement vs Payout Race         | Critical            | Atomic `db.batch` snapshot + `outstandingWagesPaise` check (`409 PAYOUT_EXCEEDS_OUTSTANDING_WAGES`) + `settlement_version` CAS in `phase3-ledger-labour.ts` & `phase6-workforce.ts`                                            | `tests/integration/phase6-workforce-materials.test.ts` (5x stress pass + D1 ledger sum check)     | Verified             |
| P10-02 | Concurrent Supplier Payments & Project Quota         | High                | `supplier_version_locks` + `reserveProjectSlot` atomic quota check                                                                                                                                                             | `tests/integration/phase10-hardening.test.ts` (Tests 2 & 3)                                       | Verified             |
| P10-03 | Concurrent Admin Entitlement Grants & Expired Replay | High                | `subscription_entitlement_version_locks` + `assertTenantWriteEntitled` (`403 FEATURE_NOT_ENTITLED`) on `/api/v1/sync/batch`, historical exports preserved (`200`)                                                              | `tests/integration/phase10-hardening.test.ts` (Tests 4 & 5)                                       | Verified             |
| P10-04 | Web Application Security & CSP                       | High                | Strict `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `Permissions-Policy` preserving `microphone=(self)`, `no-store, private` API caching, immutable `ASSETS` header cloning | `apps/api/src/app.ts`, `tests/integration/phase10-hardening.test.ts` (Test 1)                     | Verified             |
| P10-05 | Data Freedom Document Security                       | High                | CSV formula neutralization (`=`, `+`, `-`, `@`), ZIP archive path sanitization, genuine XLSX XML packaging                                                                                                                     | `tests/integration/phase10-hardening.test.ts` (Test 6), `tests/unit/phase9-bills-exports.test.ts` | Verified             |
| P10-06 | Dependency & Supply-Chain Audit                      | Medium              | Frozen lockfile (`pnpm-lock.yaml`), zero high/critical advisories                                                                                                                                                              | `pnpm audit --audit-level=high` (`0` vulnerabilities)                                             | Verified             |
| P10-07 | Disposable D1 Backup & Restore Drill                 | High                | Full 17-migration schema + row export/restore drill into disposable Miniflare D1                                                                                                                                               | `tests/integration/phase10-hardening.test.ts` (Test 7)                                            | Verified             |
| P10-08 | Warm API Latency Target (`p95 < 300ms`)              | Medium              | Miniflare lab benchmark across `/health`, `/version`, `/auth/me`, `/billing/entitlements`                                                                                                                                      | `tests/integration/phase10-hardening.test.ts` (Test 8)                                            | Verified (Lab)       |
| P10-09 | Physical Non-Literate Human Pilot & Field Metrics    | Deferred (Phase 11) | VoiceOS, simplified Kannada UI, and offline outbox implemented                                                                                                                                                                 | Deferred strictly to Phase 11 human pilot                                                         | Deferred to Phase 11 |

---

## 2. Threat Model & OWASP ASVS v4.0.3 / WSTG v4.2 Summary

- **Reference Standards:** OWASP ASVS v4.0.3 (Level 1 + applicable Level 2 access control/session/crypto controls) and OWASP WSTG v4.2. Automated tests verify specific controls in local Miniflare/Playwright environments and do **not** constitute independent third-party penetration-test certification.
- **Protected Assets:** Integer-paise financial ledgers (`wage_ledgers`, `supplier_purchases`, `supplier_payments`, `expenses`, `payments`), immutable `contract_versions` / `audit_logs`, WebAuthn credentials, `subscription_entitlements`, and tenant-scoped PII.
- **Trust Boundaries & Mitigations:**
  - _Browser Client -> Workers API:_ Server-derived `tenant_id` from verified session + `tenant_memberships`; CSRF (`X-CSRF-Token` double-submit); strict `Origin` CORS; CSP `script-src 'self'` + `frame-ancestors 'none'`.
  - _Tampered Client / Offline Outbox -> Sync Batch:_ `assertTenantWriteEntitled` revalidates active trial/subscription on the server before applying queued offline mutations; `clientMutationId` idempotency prevents duplicate replay.
  - _Privileged Founder Centre (`/app/admin/*`):_ `requirePlatformAdmin` + 15-minute WebAuthn `requireRecentAuth` step-up + `expectedVersion` optimistic locking + immutable `audit_logs`. OTP-only sessions are blocked from `/app/admin/*`.
- **Anti-Cloning Honesty:** Browser-delivered JS/CSS cannot be hidden from DevTools; security relies on server-side authorization, entitlement checks, and absence of `.map`/`.ts`/secrets in `apps/web/dist`.

---

## 3. Disposable D1 Backup & Restore Drill

- **Procedure:** Exported schema (`PRAGMA table_list`) and data rows (`users`, `tenants`) from the primary Miniflare D1 database, provisioned a fresh disposable D1 instance, applied all `17` SQL migrations (`0001`–`0017`), restored all rows, and verified table count (`110` user tables; `113` total SQLite/CF tables on remote D1) and exact row counts.
- **Measured Timings (Local Miniflare):** Export `23 ms`, Restore (migrations + data batch) `4,142 ms`.
- **Honest Limitation:** Cloudflare D1 Time Travel provides point-in-time recovery within Cloudflare's retention window, which is not an independent off-platform backup. Automated off-platform encrypted SQLite backup storage remains a zero-cost infrastructure limitation until paid object storage (R2/S3) is authorized. Permanent media storage remains deferred.

---

## 4. Performance Benchmarks (Lab Measurements)

> **Distinction:** All measurements below are **laboratory measurements** collected in local Miniflare (`vitest`) on Windows; real-user Android/3G field metrics (INP, LCP, CLS) will be collected during the Phase 11 pilot.

- **Warm API Latency (15 sequential requests per endpoint in Miniflare):**
  - `GET /api/v1/health`: p50 `25.33 ms`, p95 `32.50 ms` (target `< 300 ms`)
  - `GET /api/v1/version`: p50 `19.63 ms`, p95 `23.25 ms` (target `< 300 ms`)
  - `GET /api/v1/auth/me`: p50 `18.66 ms`, p95 `24.11 ms` (target `< 300 ms`)
  - `GET /api/v1/billing/entitlements`: p50 `39.57 ms`, p95 `49.54 ms` (target `< 300 ms`)
