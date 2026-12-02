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

## 2. Authentication, Password Hashing & Session Security

- **Password Hashing (Workers Runtime Constraint):**
  - Cloudflare Workers (`workerd`) enforces a **hard 100,000-iteration ceiling** on `crypto.subtle` PBKDF2 (higher counts throw `NotSupportedError` in production while passing locally).
  - Implementation: `PBKDF2-SHA256` with `100_000` iterations and `16`-byte CSPRNG salt, stored in versioned format `pbkdf2_sha256$100000$<salt_b64>$<hash_b64>`.
  - Compensating controls: Minimum 10-character password policy, breached/common password rejection, strict per-account exponential lockout (`5` failed attempts -> 15 min lock), and per-IP rate limiting on `/auth/login`.
- **Sessions:**
  - `32`-byte CSPRNG session token stored **hashed (SHA-256)** in `sessions.token_hash` (cookie theft/DB read cannot replay raw tokens).
  - Delivered via `__Host-nn_session` cookie (`HttpOnly; Secure; SameSite=Lax; Path=/`), 7-day rolling idle expiry, 30-day absolute max, immediate server-side revocation on logout or password reset.
- **Account Recovery:** Signed, single-use, SHA-256-hashed reset tokens (`15`-minute TTL) sent via transactional email (Resend). Phone-only low-literacy recovery option flagged in `DECISION_LOG.md` (`ADR-004`).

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
