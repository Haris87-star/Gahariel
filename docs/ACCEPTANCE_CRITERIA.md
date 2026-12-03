# Measurable Acceptance Criteria — Nirmaan Nexus

Every requirement below must be verified empirically before marking its corresponding phase complete.

---

## 1. Multi-Tenancy & Security Acceptance Criteria

- **AC-SEC-01:** Requesting any `/api/v1/projects/:id/*` resource belonging to Tenant B while authenticated as Tenant A returns HTTP `403` or `404` with zero Tenant B data in headers or body.
- **AC-SEC-02:** `customer` API payloads for projects, quotations, change requests, and ledgers contain zero contractor internal fields (`estimated_cost_paise`, `estimated_cost_rate_paise`, `contractor_profit_impact_paise`, worker wages).
- **AC-SEC-03:** `platform_admin` attempting to read tenant financial routes without an active `support_access_grants` row receives HTTP `403`.
- **AC-SEC-04:** Primary authentication executes cleanly on Cloudflare Workers (`workerd`) using FIDO2/WebAuthn passkeys (`ES256`/`RS256`, `ADR-013`), single-use expiring challenges, `userVerification: 'required'` for privileged founder accounts, and salted SHA-256 single-use 128-bit recovery codes without PBKDF2 CPU exhaustion.
- **AC-SEC-05:** Uploading a `.html` or `.svg` file renamed to `.jpg` is rejected by magic-byte validation (`415`/`422`).

## 2. ScopeLock & SmartContract Acceptance Criteria

- **AC-SL-01:** Approving a quotation creates `contracts` + `contract_versions` (`v1`) with valid `content_sha256`. Subsequent edits to the quotation are blocked (`409`).
- **AC-SL-02:** Every illegal state transition outside the 11-state FSM table returns `422 SCOPELOCK_INVALID_TRANSITION`.
- **AC-SL-03:** Concurrent `implemented` transitions on two CRs sharing the same `base_contract_version_id` allow exactly one to succeed (`200`) and reject the second with `409 CONTRACT_VERSION_STALE`.
- **AC-SL-04:** Implementing a `customer_approved` CR appends `contract_versions` (`v+1`), leaves `v1` byte-for-byte unchanged, and posts a `scopelock_credit` transaction when `net_customer_delta_paise < 0`.
- **AC-SL-05:** `defect_rework` CRs enforce `net_customer_delta_paise = 0` by default unless explicit mixed-scope addition is itemized and approved.

## 3. ProfitGuard Financial Engine Acceptance Criteria

- **AC-PG-01:** Zero floating-point types or decimal rounding drift across `10,000` randomized paise/milli-unit/bps property tests.
- **AC-PG-02:** Accruing worker daily wages and later marking a payout never double-counts labour cost in `actual_expenses_paise`.
- **AC-PG-03:** `customer_outstanding_paise` strictly equals `revised_contract_paise - cash_received_paise` across positive, zero, and negative (credit) ScopeLock adjustments.

## 4. VoiceOS & Literacy-Independent UX Acceptance Criteria

- **AC-VO-01:** A user can complete an expense entry (e.g., 10 bags cement @ ₹350 = ₹3,500) using site cover photo tap + VoiceOS flow + Confirm button without typing a single character.
- **AC-VO-02:** Turning off network connectivity disables online `SpeechRecognition` cleanly, plays the offline Kannada audio cue, saves a `MediaRecorder` / keypad draft locally, and displays **"Saved on phone — waiting for internet"**.
- **AC-VO-03:** Missing `kn-IN` OS TTS voice falls back to bundled Kannada audio clips without silent failure or uncaught console errors.

## 5. Offline Sync, Design & Cloud Deployment Acceptance Criteria

- **AC-OFF-01:** Creating 5 offline drafts, closing and reopening the browser, and restoring internet syncs all 5 drafts once (exact idempotency; zero duplicates).
- **AC-OFF-02:** Clicking Logout deletes the user's Dexie IndexedDB database and private Service Worker API cache entries.
- **AC-UI-01:** All P0 screens pass `@axe-core/playwright` WCAG 2.2 AA rules in both Imperial Noir and High-Contrast (`data-contrast="high"`) modes at `360x800` viewport with touch targets `>= 48x48px`.
- **AC-UI-02:** Responsive layouts across `320px`, `360px`, `390px`, and `430px` mobile viewports render with zero horizontal overflow (`scrollWidth <= innerWidth`), single-row compact headers (secondary controls cleanly tucked in an accessible menu), `viewport-fit=cover` safe-area support, and non-overlapping bottom clearance above fixed mobile navigation at full scroll.
- **AC-UI-03:** User-facing copy displays zero raw database enums (`contractor_approved`, `implemented`) or internal engineering jargon (`DTO`, `P0/P1/P2`, phase tags) outside developer-only previews.
- **AC-OPS-01 (Laptop-Off Gate):** Deployed app passes full end-to-end smoke test (Contractor login -> Voice expense -> ScopeLock CR -> Customer approval -> ProfitGuard check) from an independent mobile phone on cellular 4G while the founder's laptop is completely switched off.

## 6. Founder Command Centre, Security & Craft Quality Gate Criteria

- **AC-FND-01:** Public registration (`/api/v1/auth/register`) rejects or ignores any attempt to set `is_platform_admin = 1` or elevate privileges; Founder Command Centre routes are lazy-loaded in isolated chunks and enforce server-side `platform_admin` + strong MFA/passkey verification once Phase 2+ auth is active.
- **AC-FND-02:** Every privileged Founder Command Centre operation (tenant suspension, feature flag toggle, maintenance mode, pricing change, support entry) validates inputs, checks authorization, writes an immutable `audit_logs` record, and never grants unrestricted reads of tenant financial ledgers or customer documents without an active `support_access_grants` row.
- **AC-FND-03:** Fictional administrative previews are explicitly badged as fictional samples and physically excluded from production builds (`ProductionBlockedPage` / zero dev role switcher).
- **AC-QA-01 (Mandatory Phase Quality Gate):** Every phase completion report includes empirical verification of rendered desktop & mobile screens, tested interactions, `@axe-core/playwright` WCAG 2.2 AA & responsive checks, natural EN/KN copy review, placeholder audit, backend integration check, zero critical console errors, and an explicit honest disclosure of any remaining generic or unfinished UI elements.
