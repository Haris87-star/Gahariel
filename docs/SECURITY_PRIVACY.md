# Security & Privacy Architecture — Nirmaan Nexus

## 1. Threat Model & Multi-Tenant Isolation

Primary threats addressed:

1. **Cross-Tenant Data Leakage (IDOR / BOLA):** A malicious or buggy client requesting `/projects/:otherTenantProjectId`.
   - **Control:** Every tenant-scoped endpoint resolves `tenant_id` solely from the authenticated `sessions.active_tenant_id` (verified against `tenant_memberships`), and all SQL queries enforce `AND tenant_id = ?`. Negative cross-tenant tests are mandatory in CI.
2. **Customer Margin / Wage Exposure:** Customer reading contractor `estimated_cost_rate_paise`, `contractor_profit_impact_paise`, or worker wages.
   - **Control:** Separate explicit allow-listed response mappers (`toCustomerProjectDto`, `toCustomerChangeRequestDto`) and `403` guards on `/profitguard`, `/expenses`, `/attendance`.
3. **Platform Admin Over-Privilege:** Startup admin viewing private tenant financials.
   - **Control:** Admin routes physically query non-financial metadata only (`tenants`, usage counts). Diagnostic access requires a tenant-created, time-boxed (`<= 24h`) `support_access_grants` row and logs every read to `audit_logs`.

---

## 2. Authentication, Passkeys & Session Security

- **Passwordless Passkey-First Authentication (`ADR-013`, supersedes PBKDF2):**
  - Cloudflare Workers (`workerd`) enforces a `100,000`-iteration cap on `crypto.subtle` PBKDF2 and strict Free-tier CPU budgets. Rather than weakening password stretching below OWASP guidelines, Nirmaan Nexus uses **FIDO2/WebAuthn Passkeys** (`@simplewebauthn/server` v14 + `@simplewebauthn/browser` v14) verified with standard Web Crypto (`ES256`/`RS256`).
  - Passkeys are bound strictly to `RP_ID` and `EXPECTED_ORIGIN`, require `userVerification: 'required'` for privileged founder accounts, store credential public keys + sign counters in `webauthn_credentials`, and enforce single-use challenge consumption via `auth_challenges` + `token_consumptions` (`RAISE(ABORT)` trigger).
- **Recovery Codes & Step-Up Re-Authentication:**
  - Every account receives 8 single-use 128-bit recovery codes stored as per-code salted `SHA-256` hashes in `recovery_codes` (never stored or re-displayed in plaintext after enrollment/rotation).
  - Redeeming a recovery code establishes a limited-privilege `recovery_code` session (with epoch `recent_auth_at` explicitly denied by `requireRecentAuth`) requiring passkey enrollment (`POST /api/v1/auth/passkeys/add/verify`) to upgrade the session; sensitive governance actions (suspending tenants/users, revoking passkeys, rotating recovery codes) strictly enforce a recent WebAuthn step-up assertion (`recent_auth_at <= 15 minutes` and `auth_method !== 'recovery_code'`).
- **Custom-Domain `RP_ID` Migration (`ADR-016`):**
  - WebAuthn credentials enrolled on a staging `*.workers.dev` hostname cannot authenticate against a later custom domain because `RP_ID` is scope-locked per registrable domain. Before moving to a custom domain, confirm active users have unconsumed domain-independent recovery codes, cut over `RP_ID`/`EXPECTED_ORIGIN`/`ALLOWED_ORIGIN` together, revoke active `*.workers.dev` sessions, re-enroll custom-domain passkeys via `/recover` -> `/app/settings/security`, and rotate recovery codes post-enrollment.
- **Sessions:**
  - `32`-byte CSPRNG session token stored **hashed (SHA-256)** in `sessions.token_hash` (cookie theft/DB read cannot replay raw tokens).
  - Delivered via `__Host-nn_session` cookie in HTTPS production (`nn_session` fallback on HTTP `localhost`/`127.0.0.1`), `HttpOnly; SameSite=Lax; Path=/`, 12-hour idle expiry, 7-day absolute max, rotated on workspace switches and immediate server-side revocation on logout / `logout-all` / tenant or user suspension.
  - Shared-device sign-out wipes IndexedDB Dexie stores, private Cache Storage entries, and `sessionStorage`.

---

## 3. Transport, Input, Upload & Injection Defenses

- **HTTPS Everywhere:** HSTS (`max-age=31536000; includeSubDomains`), strict CSP (`default-src 'self'`; no `unsafe-inline` scripts), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.
- **CSRF Protection:** Double-submit / session-bound `X-CSRF-Token` header + strict `Origin` verification on all cookie-authenticated mutations.
- **SQL Injection Prevention:** 100% parameterized D1 `.bind(...)` queries; zero string interpolation of user input into SQL.
- **XSS Prevention:** React escaping + strict CSP + server-side Zod validation stripping unexpected HTML; printable views avoid `dangerouslySetInnerHTML`.
- **Secure File Uploads:**
  - Strict MIME allow-list (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `audio/webm`, `audio/ogg`).
  - Magic-byte inspection on Worker before writing to R2 (reject disguised `.html`/`.svg`/`.exe` uploads—SVG uploads disallowed to prevent stored XSS).
  - Size limits: Images `<= 5 MB`, PDFs `<= 10 MB`, Voice fallback clips `<= 2 MB`.
  - Served with `Content-Security-Policy: sandbox` and `X-Content-Type-Options: nosniff`.

---

## 4. Data Minimization, Privacy & Indian Compliance Review Items

- **Explicit Prohibited Data:** Platform MUST NOT collect Aadhaar numbers, biometric templates, or unnecessary personal identity scans.
- **Data Retention & Deletion:**
  - Transient VoiceOS audio clips auto-expire (`30` days confirmed / `7` days discarded).
  - Tenant export (`JSON` + media manifest) and account/tenant deletion workflow (`30`-day soft-delete grace window, subject to statutory financial retention exceptions) scoped for P1.
- **Indian Regulatory Questions Requiring Qualified Legal / CA Review (NOT Claimed Compliant Yet):**
  1. **Digital Personal Data Protection Act, 2023 (DPDPA):** Consent notice language (Kannada & English), Data Fiduciary obligations, retention schedules for worker wage & customer records, and breach notification procedures.
  2. **GST & Tax Invoicing Rules:** Whether contractor quotation/demand notes vs tax invoices require mandatory HSN/SAC codes, GSTIN formatting, and sequential tax invoice numbering per financial year.
  3. **Indian Contract Act, 1872 & IT Act, 2000:** Legal enforceability of clickwrap/OTP/timestamped digital approvals for ScopeLock construction agreements vs physical/Aadhaar eSign for high-value contracts.
  4. **Labour & Building Welfare Laws (BOCW / Karnataka):** Ensuring worker attendance/wage ledgers serve as accurate contractor operational records without misrepresenting statutory PF/ESI compliance filings.
