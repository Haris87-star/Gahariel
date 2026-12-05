# Gahariel — Phase 10 Verification, Security, Recovery & Performance Report

**Target Version:** `0.10.0-phase10`  
**Branch:** `develop` (Baseline `5caeb193e7efa0785548a2c333843de94a194138`, CI #37 `47491585756` SUCCESS)  
**Remote `main` Discrepancy Note:** Remote `origin/main` is at `a8bf1585654ed6102becd8c85f25bb4168df5a08` (one README-only commit modifying five lines ahead of `1bed8f78e5adedfd6c4ca0e7064f01628316a3b0`). Preserved untouched per founder directive.  
**Release Target:** Private Cloudflare Staging (`https://nirmaan-nexus-staging.nirmaan-api.workers.dev`)  
**Additional Expenditure:** ₹0 (Billing, live SMS/Email OTP, OCR, and permanent cloud media storage remain disabled/deferred)

---

## 1. Phase 10 Acceptance Matrix

| ID     | Area                                                                 | Severity            | Implementation Evidence                                                                                                                                                                                               | Regression Evidence                                                                               | Status               |
| ------ | -------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------- |
| P10-01 | Remote CI #36 Wage Settlement vs Payout Race                         | Critical            | Atomic `db.batch` snapshot + `outstandingWagesPaise` check (`409 PAYOUT_EXCEEDS_OUTSTANDING_WAGES`) + `settlement_version` CAS in `phase3-ledger-labour.ts` & `phase6-workforce.ts`                                   | `tests/integration/phase6-workforce-materials.test.ts` (5x stress pass + D1 ledger sum check)     | Verified             |
| P10-02 | Concurrent Supplier Payments, Project Quota & Entitlement Revocation | High                | `supplier_version_locks` + `prepareProjectQuotaReservationStatements` + `subscription_entitlement_version_locks`                                                                                                      | `tests/integration/phase10-hardening.test.ts` (Tests 2, 3, 10)                                    | Verified             |
| P10-03 | Anti-Cloning, Origin/CORS, Tampered Sync & Worker Impersonation      | High                | Strict `ALLOWED_ORIGIN` CORS, server-derived `tenantId`, Zod/domain integer validation, `requireEntitledTenantRole`                                                                                                   | `tests/integration/phase10-hardening.test.ts` (Tests 4, 5, 9)                                     | Verified             |
| P10-04 | Web Application Security, CSP & OTP Abuse Protection                 | High                | `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `Permissions-Policy` preserving `microphone=(self)`, `no-store, private` caching, HMAC-SHA256 OTP + 5-attempt lockout | `apps/api/src/app.ts`, `tests/integration/phase10-hardening.test.ts` (Tests 1, 10)                | Verified             |
| P10-05 | Data Freedom Document Security                                       | High                | CSV formula neutralization (`=`, `+`, `-`, `@`), ZIP archive path sanitization, genuine XLSX XML packaging                                                                                                            | `tests/integration/phase10-hardening.test.ts` (Test 6), `tests/unit/phase9-bills-exports.test.ts` | Verified             |
| P10-06 | Dependency & Supply-Chain Audit                                      | Medium              | Frozen lockfile (`pnpm-lock.yaml`), zero high/critical advisories                                                                                                                                                     | `pnpm audit --audit-level=high` (`0` vulnerabilities)                                             | Verified             |
| P10-07 | Complete Representative D1 Backup & Restore Drill                    | High                | Full 17-migration schema + 32-table representative dataset (`57` rows) export/restore into disposable Miniflare D1, `PRAGMA foreign_key_check = 0`, ledger reconciliation, and API readability                        | `tests/integration/phase10-hardening.test.ts` (Test 7)                                            | Verified             |
| P10-08 | Slow-3G Browser Lab & Warm API Latency Benchmarks                    | Medium              | CDP Slow-3G (`390x844`, `400ms` RTT, `500 kbps`) + Miniflare warm API p95 `< 300ms`                                                                                                                                   | `tests/e2e/phase10.spec.ts` (Test 1), `tests/integration/phase10-hardening.test.ts` (Test 8)      | Verified (Lab)       |
| P10-09 | Multi-Workflow Offline Browser Persistence & Sync                    | High                | IndexedDB outbox persistence across tab close/reopen, exact-once server sync (`Expense` + `Attendance`), logout wipe                                                                                                  | `tests/e2e/phase10.spec.ts` (Test 2), `tests/e2e/phase9.spec.ts`                                  | Verified             |
| P10-10 | Physical Non-Literate Human Pilot & Field Metrics                    | Deferred (Phase 11) | VoiceOS, simplified Kannada UI, and offline outbox implemented                                                                                                                                                        | Deferred strictly to Phase 11 human pilot                                                         | Deferred to Phase 11 |

---

## 2. Threat Model & OWASP ASVS v4.0.3 / WSTG v4.2 Summary

- **Reference Standards:** OWASP ASVS v4.0.3 (Level 1 + applicable Level 2 access control/session/crypto controls) and OWASP WSTG v4.2. Automated tests verify specific controls in local Miniflare/Playwright environments and do **not** constitute independent third-party penetration-test certification.
- **Protected Assets:** Integer-paise financial ledgers (`wage_ledgers`, `supplier_purchases`, `supplier_payments`, `expenses`, `payment_transactions`), immutable `contract_versions` / `audit_logs`, WebAuthn credentials, `subscription_entitlements`, and tenant-scoped PII.
- **Trust Boundaries & Mitigations:**
  - _Browser Client -> Workers API:_ Server-derived `tenant_id` from verified session + `tenant_memberships`; CSRF (`X-CSRF-Token` double-submit); strict `Origin` CORS; CSP `script-src 'self'` + `frame-ancestors 'none'`.
  - _Tampered Client / Offline Outbox -> Sync Batch:_ `assertTenantWriteEntitled` revalidates active trial/subscription on the server before applying queued offline mutations; negative/tampered payloads are permanently rejected (`permanent_rejected`); `clientMutationId` idempotency prevents duplicate replay.
  - _Privileged Founder Centre (`/app/admin/*`):_ `requirePlatformAdmin` + 15-minute WebAuthn `requireRecentAuth` step-up + `expectedVersion` optimistic locking + immutable `audit_logs`. OTP-only sessions are blocked from `/app/admin/*`.
- **Anti-Cloning Honesty:** Browser-delivered JS/CSS cannot be hidden from DevTools; security relies on server-side authorization, entitlement checks, and absence of `.map`/`.ts`/secrets in `apps/web/dist`.

---

## 3. Complete Representative D1 Backup & Restore Drill

- **Procedure:** Seeded representative synthetic business records across all operational domains (users, webauthn credentials, sessions, tenants, memberships, subscription plans/entitlements, customers, projects, quotations, contracts, contract versions, ScopeLock change requests/items/events, workers, attendance, wage ledgers, weekly settlements, suppliers, purchases, payments, allocations, expenses, customer receipts, tasks, inspections, building passports, passport entries, consents, audit logs). Exported all `32` tables (`57` rows), provisioned a fresh disposable Miniflare D1 database, applied all `17` SQL migrations (`0001`–`0017`), restored all `32` tables, verified `PRAGMA foreign_key_check` (`0` violations), exact row counts across all `32` tables, `expenses` sum (`45_000` paise), and live application readability (`GET /api/v1/projects -> 200`).
- **Measured Timings (Local Miniflare):** Export `192 ms`, Restore (17 migrations + 32-table batch) `4,176 ms`.
- **Independent ₹0 Backup Options & Remaining Operational Limitation:**
  - _Zero-Cost Option:_ Scheduled `wrangler d1 export --remote` into an encrypted private archive (e.g., GPG/age-encrypted artifact stored in private founder-controlled offline/GitHub-private-release or local encrypted volume—never committed unencrypted to source control).
  - _Limitation:_ Cloudflare D1 Time Travel (7-day Free retention) alone is not an independent off-platform backup; automated zero-cost off-platform cloud object storage (R2/S3) and permanent media storage remain deferred until paid storage is authorized.

---

## 4. Performance Benchmarks (Laboratory Measurements)

> **Distinction:** All measurements below are **laboratory measurements** collected in local Miniflare and Playwright Chromium on Windows; real-user Android/3G field INP, LCP, and CLS will be collected during the Phase 11 pilot.

- **Slow-3G Browser Lab (`390x844`, CDP `400ms` RTT, `500 kbps` down/up, production `vite preview` bundle):**
  - Cold Load (`/`): `6,284 ms`
  - Cold LCP: `5,908 ms` (exceeds 2,500ms warm-4G target due to cold bundle + local Kannada/Latin font transfer over 500 kbps Slow-3G)
  - Warm Navigation (`/install`): `62 ms` (target `<= 200 ms`)
  - Interaction (`EN` toggle -> heading visible): `77 ms` (target `<= 100 ms` acknowledgement / `<= 200 ms` INP)
  - CLS: `0.0182` (target `<= 0.1`)
  - Main-thread Long Tasks (`> 50 ms`): `0` (`maxLongTaskMs: 0`)
- **Warm API Latency (Miniflare, 15 sequential requests/endpoint):**
  - `GET /api/v1/health`: p50 `23.24 ms`, p95 `31.33 ms` (target `< 300 ms`)
  - `GET /api/v1/version`: p50 `19.41 ms`, p95 `24.18 ms` (target `< 300 ms`)
  - `GET /api/v1/auth/me`: p50 `20.60 ms`, p95 `27.60 ms` (target `< 300 ms`)
  - `GET /api/v1/billing/entitlements`: p50 `43.95 ms`, p95 `52.90 ms` (target `< 300 ms`)
