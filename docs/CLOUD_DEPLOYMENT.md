# Cloud Deployment, Free-Tier Feasibility & Zero-Investment Analysis

**Objective:** Operate 100% independently of the founder's laptop on cloud infrastructure with **₹0 initial expenditure**, legally usable for commercial B2B SaaS, with documented quotas, upgrade triggers, backups, and rollback procedures.

---

## 1. Free-Tier Evaluation (Verified Against Official Documentation, Dec 2026)

| Service                                | Chosen Role                            | Free-Tier Quotas                                                                                                                              | Commercial Use Allowed?                                              | Billing Card Required?                                       | Overage / Hard-Stop Behavior                                                                                  |
| :------------------------------------- | :------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- | :----------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| **Cloudflare Workers + Static Assets** | Frontend hosting + Hono API backend    | **100,000 requests/day** (Workers), `10ms` CPU/req, `128 MB` RAM; Static asset bandwidth & requests unlimited (max 20,000 files, 25 MiB/file) | **Yes** (no commercial restriction on Free plan)                     | **No** (for Workers & Static Assets)                         | Hard-stop errors if daily Worker limit exceeded; no surprise charges without opting into Workers Paid ($5/mo) |
| **Cloudflare D1**                      | Primary relational database (SQLite)   | **10 DBs**, `500 MB`/DB (`5 GB` total), **5M rows read/day**, **100k rows written/day**; **7-day Time Travel** included                       | **Yes**                                                              | **No**                                                       | Queries fail with error until midnight UTC reset; no surprise billing on Free plan                            |
| **Cloudflare R2**                      | Private media & document storage       | **10 GB-month** storage, **1M Class A** (writes)/mo, **10M Class B** (reads)/mo, **$0 egress**                                                | **Yes** (must use custom domain for prod, not rate-limited `r2.dev`) | **YES — Credit card / payment method required to enable R2** | Billed usage-based ONLY if exceeding 10GB / 1M / 10M limits; zero charge within free limits                   |
| **Resend** _(Primary Email Option)_    | Transactional auth/invite/alert emails | **3,000 emails/month**, **100 emails/day**, 3 verified domains, no forced vendor footer                                                       | **Yes**                                                              | **No**                                                       | Hard-stop `429` at 100/day or 3,000/mo; paid starts at $20/mo                                                 |
| **Brevo** _(Backup Email Option)_      | High-daily-volume fallback             | **300 emails/day** (~9,000/mo)                                                                                                                | **Yes**                                                              | **No**                                                       | Daily cap; free tier **forcibly appends "Sent with Brevo" branding**                                          |
| **GitHub Actions**                     | CI/CD (private repository)             | **2,000 Linux mins/mo** ($12 included compute), 500 MB packages, 10 GB cache                                                                  | **Yes**                                                              | **No** ($0 default spending limit)                           | Workflows stop until next cycle; no charges unless spending limit raised                                      |

### Critical Commercial & ₹0 Findings

1. **R2 Deferred (`ADR-002`, `ADR-011`):** Although R2's 10 GB tier has ₹0 usage fees, Cloudflare requires a credit card / payment method on file to activate R2. Per founder directive, **R2 provisioning is deferred** and no billing card is attached. Binary cloud media uploads sit behind `MediaStorageAdapter` (`deferred` in Phase 1/P0); local device drafts are explicitly labeled local-only and never claim cloud persistence.
2. **Domain Cost (`ADR-003`):** Free `*.workers.dev` subdomains work at ₹0 for private demo and pilot testing without purchasing a domain. External transactional email DKIM limitations remain documented; invitation onboarding relies on secure shareable invite tokens.
3. **SMS / OTP Cost:** Commercial SMS OTP in India requires paid DLT registration + per-SMS fees. Therefore, P0 avoids paid SMS OTP and uses WebAuthn passkeys (`ADR-013`), recovery codes, and single-use invitation links.

---

## 2. Deployment & CI/CD Pipeline (GitHub Actions -> Cloudflare)

_(Will be activated only after founder approves deployment and configures secrets.)_

1. **CI Gate (every PR & push):**
   - `pnpm install --frozen-lockfile`
   - `pnpm typecheck` (`tsc --noEmit` strict)
   - `pnpm lint`
   - `pnpm test:unit` (Vitest: ProfitGuard, ScopeLock, Voice parser, DAG)
   - `pnpm test:integration` (Miniflare / D1 local worker + cross-tenant negative tests)
   - `pnpm build` (verify bundle size budgets)
2. **CD Pipeline (main branch / manual release tag):**
   - Apply D1 migrations (`wrangler d1 migrations apply nirmaan-nexus-prod --remote`)
   - Deploy unified Worker + Static Assets (`wrangler deploy`)
   - Run post-deploy read-only `/api/v1/health` smoke check.

3. **Staging & Production Environment Cutover (`ADR-015`, `ADR-016`):**
   - Private staging uses a dedicated Cloudflare Worker + D1 database (`nirmaan-nexus-staging`) with `REGISTRATION_MODE = "restricted"`, HTTPS `EXPECTED_ORIGIN`/`ALLOWED_ORIGIN`/`RP_ID` pinned to the staging `*.workers.dev` host, and Wrangler secrets (`FOUNDER_BOOTSTRAP_TOKEN_SHA256`, `TESTER_ACCESS_CODE_SHA256`) stored strictly in Cloudflare (never in `.git`).
   - Because WebAuthn passkeys are bound to `RP_ID`, migrating later from `*.workers.dev` to a custom domain requires users to redeem one single-use domain-independent recovery code on the custom domain and enroll a new passkey scoped to the custom domain `RP_ID` (before revoking old staging credentials).

### Staging Deployment Commands (Cloudflare Free Tier, No Billing Card)

Run manually only with an authenticated `wrangler` session (`wrangler login` or `CLOUDFLARE_API_TOKEN`):

```powershell
pnpm --filter @gahariel/api exec wrangler whoami
pnpm --filter @gahariel/api exec wrangler d1 create nirmaan-nexus-staging
# Set database_id in [env.staging] of apps/api/wrangler.toml, then apply migrations:
pnpm --filter @gahariel/api exec wrangler d1 migrations apply nirmaan-nexus-staging --env staging --remote
# Set hashed secrets (generate SHA-256 of offline high-entropy tokens, never commit plaintext):
pnpm --filter @gahariel/api exec wrangler secret put FOUNDER_BOOTSTRAP_TOKEN_SHA256 --env staging
pnpm --filter @gahariel/api exec wrangler secret put TESTER_ACCESS_CODE_SHA256 --env staging
pnpm build
pnpm --filter @gahariel/api exec wrangler deploy --env staging
```

---

## 3. Backup, Recovery & Rollback Strategy

- **D1 Time Travel (Built-in):** 7-day minute-level point-in-time recovery on Free plan via `wrangler d1 time-travel restore <db> --bookmark=<id>`.
- **Scheduled Logical Exports (Weekly):** Automated GitHub Action running `wrangler d1 export` to encrypted private artifact/backup storage (respecting 500 MB GitHub artifact cap) and testing restoration into a disposable local SQLite DB quarterly/monthly.
- **Application Rollback:** `wrangler rollback` reverts Worker code immediately; all D1 migrations MUST follow **expand-and-contract** discipline (additive columns/tables first; never drop columns in the same release as code changes) so Worker rollback remains schema-compatible.
- **Incident Recovery & Monitoring:** Cloudflare Worker invocation analytics + daily quota alerting (`> 70%` warning and `> 90%` critical thresholds across Workers requests/CPU, D1 reads/writes/storage, and future storage) + structured JSON error logs with `correlation_id`.

---

## 4. Maintenance Strategy, Safe PWA Updates & Scaling Policy

1. **Defect & Release Cadence:**
   - **Critical Hotfixes:** Immediate fixes for critical security vulnerabilities or integer-financial calculation/ledger defects as required.
   - **Weekly Maintenance Review:** Weekly review of error logs, quota utilization, latency, and queue health.
   - **Feature & Major Releases:** Useful feature releases every **2–4 weeks** where validated; major releases scheduled strictly around validated product/pilot needs.
   - **Monthly Security & Recovery Review:** Monthly audit of RBAC/entitlement rules, `pnpm audit`, access logs, secret rotation readiness, and D1 backup restore verification.
2. **Staging Verification & Draft-Preserving PWA Updates:** Every production release MUST pass verified staging deployment (`nirmaan-nexus-staging`) + full CI checks first, use expand-and-contract D1 migrations, and coordinate Service Worker lifecycle updates safely so active offline/IndexedDB user drafts are NEVER discarded during background app updates.
3. **Separated Database & Media Backups:** Relational D1 database backups (`wrangler d1 export` + 7-day Time Travel) and future authorized media object storage backups MUST maintain independent schedules, verification tests, and restore runbooks.
4. **Revenue-Funded Scaling & Honesty Guard:** Free-tier limits remain clearly documented (never claim unlimited free hosting or guaranteed 99.9x uptime SLA before paid multi-region infrastructure is authorized); capacity upgrades above free tiers are revenue-funded only upon explicit founder authorization.

---

## 5. Phase 9 Cloud Reliability, Backups & Future Android TWA Feasibility Plan

- **Pre-Migration Checkpoint & Additive Rollout (`0015`):** Capture D1 Time Travel bookmark (`npx wrangler d1 time-travel info nirmaan-nexus-staging --env staging --remote`) before applying `0015_phase9_commercial_offline_identity.sql`. Never commit private D1 dumps to Git or plaintext CI artifacts.
- **Monitoring & Quota Alert Thresholds:** Workers requests (`100,000/day` free limit), D1 reads (`5,000,000/day`), D1 writes (`100,000/day`), D1 storage (`500 MB/DB`): warning at `70%`, critical at `90%`. Redacted `security_events` and `offline_sync_batches` are visible in Founder Command Centre without exposing private tenant ledgers or credentials.
- **Future Android Trusted Web Activity (TWA) Feasibility (Deferred — ₹0 Policy):**
  - **No Paid Developer Account or APK in Phase 9:** PWA (`/install` + local SVG QR) remains the zero-cost primary channel.
  - **Future Requirements (Post-Pilot):** Google Play Console registration, Android Developer Identity Verification, Digital Asset Links (`/.well-known/assetlinks.json` bound to release signing key SHA-256), release signing key management, Play App Signing, R8 shrinking, Play Integrity API (server-side verdict verification as a supplementary signal, never blocking accessibility or ordinary browser PWA access), and Google Play Billing / user-choice compliance review. Note that TWA wraps the web origin and does **not** make downloaded web assets confidential.

- **Additive Closure Migrations (`0016`, `0017` & `0018`):** Pre-migration D1 Time Travel bookmarks captured before applying `0016_phase9_bill_intelligence_exports.sql`, `0017_phase9_closure_safeguards.sql`, and `0018_phase11_building_lifecycle.sql` to `nirmaan-nexus-staging`. Existing users, tenants, `platform_bootstrap_lock`, restricted registration, disabled billing, disabled live OTP, and deferred media/OCR remain preserved at `₹0` additional expenditure.

---

## 6. Phase 11 Private-Pilot Founder Operations & Backup Runbook

1. **Before Every Schema Change or Pilot Milestone:**
   - Record D1 Time Travel bookmark: `npx wrangler d1 time-travel info nirmaan-nexus-staging --env staging --remote`.
   - Take an encrypted offline SQLite export (`npx wrangler d1 export nirmaan-nexus-staging --env staging --remote --output <private-off-repo-backup.sql>`) stored strictly outside `.git`, CI artifacts, and public URLs.
2. **Rollback Procedure:**
   - Code rollback: `npx wrangler rollback --env staging`.
   - Data rollback (only if emergency recovery is authorized): `npx wrangler d1 time-travel restore nirmaan-nexus-staging --env staging --remote --bookmark=<bookmark_id>` followed by `/api/v1/health` and `/api/v1/version` verification.
3. **Zero-Cost Guardrails:**
   - Billing/AutoPay, paid SMS/Email OTP, external OCR, Cloudflare R2, and paid custom domains remain **disabled** until explicit founder authorization.
   - Do not expose `/founder-setup` (`platform_bootstrap_lock` remains locked) or enable open registration (`REGISTRATION_MODE = "restricted"`).
