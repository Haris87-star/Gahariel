# Testing Strategy & Quality Assurance Plan — Nirmaan Nexus

All tests MUST use strictly isolated fictional fixtures under `db/seeds/` and `tests/fixtures/`. **Never** access or import real data from the founder's father's business into development or automated test suites.

---

## 1. Test Pyramid & Tooling

1. **Unit & Domain Logic Tests (`Vitest` in `packages/domain`):**
   - **ProfitGuard:** Zero-floating-point verification across paise/milli-units/basis-points, `HALF_UP` rounding edge cases, separation of estimates vs committed vs actuals, anti-double-count checks between `attendance_logs`, `wage_ledgers`, and `expenses`, zero-division safety.
   - **ScopeLock FSM & Settlement:** Exhaustive matrix testing all 11 states (`draft`..`implemented`), every invalid transition returning `422`, duplicate-charge guard, `defect_rework` zero customer delta rule, zero automatic penalty rule, negative delta credit creation.
   - **Dependency Intelligence:** DAG cycle detection (`A -> B -> A`), concealed-work inspection gate blocking, override reason validation (`>= 15` chars).
   - **VoiceOS Parser:** Kannada words/digits (`ಹತ್ತು`, `ಮುನ್ನೂರ ಐವತ್ತು`), code-mixed phrases, ambiguity flagging (`unit_rate` vs `total`), noisy/empty transcripts.

2. **API Integration & Database Tests (`Vitest` + Cloudflare `wrangler` / Miniflare D1):**
   - Full HTTP lifecycle via `app.request` against ephemeral local D1 migrations (`db/migrations/*.sql`).
   - **Mandatory Cross-Tenant Negative Tests:** Tenant A user attempting to read/update/delete Tenant B projects, quotes, ScopeLock CRs, expenses, or media assets MUST receive `403` or `404` with zero leaked fields.
   - **Customer Privacy Leakage Tests:** Assert `customer` responses NEVER contain `estimated_cost_rate_paise`, `contractor_profit_impact_paise`, `estimated_cost_paise`, or `worker` wages.
   - **Platform Admin Privacy Tests:** Assert `platform_admin` receives `403` on tenant financial endpoints without an active, unexpired `support_access_grants` record.
   - **Idempotency & Concurrency Tests:**
     - Replaying identical `Idempotency-Key` 3 times creates exactly **1** expense / attendance log / CR.
     - Concurrent ScopeLock `implemented` transitions on same `base_contract_version_id`: first succeeds (`200`), second fails (`409 CONTRACT_VERSION_STALE`).

3. **End-to-End, Mobile & Accessibility Tests (`Playwright`):**
   - Viewports: `360x800` (entry-level Android), `768x1024` (tablet), `1440x900` (desktop).
   - Network throttling profiles: `Offline` -> `Slow 3G` -> `Online` transition verifying Dexie outbox queue drains cleanly without duplicates and never shows unconfirmed approvals as finalized.
   - VoiceOS confirmation flow with mocked `SpeechRecognition` + `MediaRecorder` fallback + denied mic permission + `kn-IN` missing TTS fallback.
   - **Accessibility (`@axe-core/playwright`):** WCAG 2.2 AA scan in both Imperial Noir default and High-Contrast mode (`data-contrast="high"`), keyboard tab navigation, `>= 48x48px` touch targets.

4. **Backup, Performance & Release Verification:**
   - **Backup Restoration Test:** Export D1 SQL dump, restore into a clean D1/SQLite instance, verify row counts and `contract_versions.content_sha256` integrity.
   - **Bundle & Slow-Network Budget Check:** Automated CI check on `apps/web/dist` verifying initial gzipped JS `<= 160 KB` and zero external font requests.
   - **Laptop-Off Cloud Release Gate (Phase 11):** After final deployment (with founder authorization), switch the founder's laptop completely off and execute full end-to-end contractor + customer + voice draft workflows from an independent mobile phone over cellular 4G against the deployed cloud URL.
