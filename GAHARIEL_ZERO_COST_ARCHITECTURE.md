# Gahariel — Zero-Investment Engineering & Scalability Architecture

**Target Additional Infrastructure Expenditure:** `₹0`  
**Deployment:** `https://gahariel.gahariel-api.workers.dev`

---

## 1. Infrastructure Inventory & Free-Tier Limits

| Layer                     | Technology                                                          | License / Plan               | Documented Free-Tier Allowance                                         | Commercial Compatibility                                                      |
| :------------------------ | :------------------------------------------------------------------ | :--------------------------- | :--------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| **Edge API + Static Web** | Cloudflare Workers + Workers Static Assets (`apps/api`, `apps/web`) | Cloudflare Workers Free Plan | 100,000 requests/day; 10 ms CPU/request                                | Allowed for commercial apps; automatic edge scaling across Cloudflare PoPs    |
| **Database**              | Cloudflare D1 (`nirmaan-nexus-staging`, SQLite-backed)              | D1 Free Plan                 | 5 GB storage, 5M rows read/day, 100k rows written/day                  | Allowed; single-region primary with parameterized queries & composite indexes |
| **Native Mobile App**     | Flutter + Dart (`apps/mobile`)                                      | BSD-3-Clause                 | ₹0 runtime cost; local SQLite (`sqflite`) + `flutter_secure_storage`   | Commercial distribution permitted                                             |
| **Speech & TTS**          | Android `SpeechToText` + `FlutterTts`                               | OS-provided (₹0)             | On-device / OS speech services; manual keypad & text fallback built-in | ₹0 API cost; no paid cloud ASR                                                |
| **CI/CD & Source**        | GitHub Actions + Private Repo (`Haris87-star/Gahariel`)             | GitHub Free                  | 2,000 CI minutes/month for private repos                               | Commercial use permitted                                                      |
| **Beta Distribution**     | Separate private-beta GitHub Releases + `/install` portal           | GitHub Free + Workers Assets | Included in free static assets                                         | No Play Store fee required during pilot                                       |

---

## 2. Current Resource Consumption & Measured Benchmarks

- **Remote D1 Database Size (`2026-12-06`):** `1,916,928` bytes (`~1.83 MB` of `5 GB` = `< 0.04%` used; backup SQL `242,280` bytes).
- **Worker Bundle Size:** `2,877.34 KiB` uncompressed / `485.43 KiB` gzipped (`109` static web assets + Hono API).
- **Measured Warm API Latency (`tests/integration/phase10-hardening.test.ts`):**
  - `/api/v1/health`: `p50 = 27.49 ms`, `p95 = 37.69 ms`
  - `/api/v1/version`: `p50 = 20.04 ms`, `p95 = 24.50 ms`
  - `/api/v1/auth/me`: `p50 = 21.72 ms`, `p95 = 29.22 ms`
  - `/api/v1/billing/entitlements`: `p50 = 42.28 ms`, `p95 = 49.12 ms`
- **Measured Local Concurrent Load Benchmark (`tests/integration/mobile-parity-contract.test.ts`, 60 requests, concurrency 10 on local Miniflare D1):**
  - Throughput: `35.5 req/s`, `0` failures (`0%` error rate)
  - Latency: `p50 = 276.34 ms`, `p95 = 313.80 ms`, `p99 = 314.24 ms`

---

## 3. Scalability, Reliability & Security Controls

- **Load Balancing & Auto-Scaling:** Cloudflare Workers runs stateless isolates across global edge PoPs with automatic horizontal scaling and zero idle cost.
- **Database Optimization & Future Sharding:** All queries enforce `WHERE tenant_id = ?` using composite `(tenant_id, ...)` indexes (`db/migrations/`). `tenant_id` is the natural partition key for future per-tenant or regional D1 database sharding without schema rewrites.
- **Offline-First & Idempotency:** Mobile writes queue in local SQLite (`sqflite`) ONLY on true `NETWORK_ERROR` (`statusCode == 0`), never on `4xx` validation/auth errors, and replay atomically via `POST /api/v1/sync/batch` with `clientMutationId` idempotency keys (`idempotency_keys` table).
- **Rate Limiting & Cost Protection:** Per-IP and per-tenant+user rate limits (`auth`, `recovery_redeem`, `sync/batch` 30/min, `exports/generate` 20/5min) prevent abuse and protect free-tier D1 read/write quotas.
- **Disaster Recovery & Rollback:**
  - Pre-migration SQL backup stored off-repo (`C:\Users\Harish\.gahariel-android\backups\nirmaan-nexus-staging-pre-gahariel-20261206.sql`).
  - Rollback Worker (`https://nirmaan-nexus-staging.gahariel-api.workers.dev`) preserved intact.

---

## 4. Quota Warning Thresholds & Cost Risk Register

| Threshold | D1 Rows Written / Day | Workers Requests / Day | Operational Action                                                      |
| :-------- | :-------------------- | :--------------------- | :---------------------------------------------------------------------- |
| **50%**   | `50,000`              | `50,000`               | Monitor via Cloudflare Analytics; audit polling intervals               |
| **70%**   | `70,000`              | `70,000`               | Increase client SQLite cache TTL; batch sync intervals                  |
| **85%**   | `85,000`              | `85,000`               | Defer non-critical analytics writes; alert founder                      |
| **95%**   | `95,000`              | `95,000`               | Graceful read-only degradation; queue eligible mobile mutations offline |

- **Cost Risks:** Exceeding Workers Free (100k req/day) or D1 Free (100k writes/day) as pilot tenants scale; Play Store developer registration ($25 one-time) when moving from private beta APK to public Play Store; paid SMS/OTP or R2 media storage if later enabled. None are activated without explicit founder authorization.
- **Revenue-Funded Scaling Strategy:** Upgrade to Workers Paid ($5/month base) only after paid `subscription_entitlements` revenue exceeds infrastructure cost, followed by R2 media storage (`STORAGE_MODE = "r2"`) and per-tenant D1 sharding.
