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
  - **No Automatic Caching of Private API Responses:** Authenticated API responses MUST emit `Cache-Control: no-store, private` (plus `Vary: Origin, Cookie`) so shared proxies/CDNs never cache private tenant/user data.
  - Shared-device sign-out wipes IndexedDB Dexie stores, private Cache Storage entries, and `sessionStorage`.

---

## 2A. Anti-Piracy & Server-Authoritative Subscription Entitlements (`ADR-019`)

- **Threat Assumption:** Because web/PWA JavaScript executes on user-controlled devices, copying frontend bundles, editing `localStorage`, or building modified clients **cannot be completely prevented**. Security MUST NOT rely on JavaScript obfuscation, CORS headers, client-side integrity checks, device identifiers, or hidden navigation links.
- **Backend Enforcement Gate:** Every protected API operation verifies: (1) valid hashed session, (2) tenant membership & user/tenant active status, (3) role & project membership permissions, and (4) authoritative server-side `subscription_entitlements` bound to `tenant_id`. Sensitive financial calculations, quotes, ScopeLock rules, and privileged mutations live solely on the backend.
- **Abuse & Billing Fraud Prevention:**
  - Client-submitted `subscription_tier`, `isPremium`, role hints, or promotional flags are ignored or rejected (`403`).
  - Complimentary premium access, lifetime complimentary grants (without recurring charges), temporary trials, promotional extensions, and suspension/revocation are managed strictly inside Founder Command Centre (`/app/admin/subscriptions`), gated by `platform_admin` + recent WebAuthn step-up authentication (`recent_auth_at <= 15 minutes`), logged immutably to `audit_logs`, and bound strictly to unique `tenant_id` (zero hardcoded personal names, phones, emails, or family flags; never grants `platform_admin`).
  - Future payment gateway integrations (disabled under `₹0` rule) MUST verify cryptographic webhook signatures, fetch/confirm authoritative provider payment status, enforce idempotent event consumption (`event_id`), and reject replayed/forged billing callbacks.

---

## 2B. Dual-Channel OTP Authentication, Canonical Identity & Provider Boundaries (`ADR-020`, `ADR-021`, `ADR-022`)

- **Extend WebAuthn Without Replacing It:** Email OTP and SMS OTP (`E.164` normalized phone numbers) provide optional verification, onboarding, and login paths mapped to one canonical `users` record—preserving all existing WebAuthn passkeys and 128-bit single-use recovery codes. Users without email addresses can register and authenticate via phone without synthesizing fake `@nirmaan` emails.
- **Canonical Identity & Anti-Takeover:** Unverified email addresses or phone numbers NEVER auto-merge accounts and NEVER authenticate sessions. Adding or changing a secondary contact method requires authenticated step-up verification and verified OTP ownership of the new channel.
- **Cryptographic & Operational OTP Controls (OWASP ASVS 5.0 Chapter 6 / WSTG Aligned):**
  - **Entropy & Lifetime:** Cryptographically random (`crypto.getRandomValues`) 6-digit codes (or vetted verification provider), strict 5-minute TTL (`300` seconds), single-use atomic consumption (`RAISE(ABORT)` guard against duplicate/concurrent verification), challenge & explicit `purpose` binding (`register_phone`, `register_email`, `login_phone`, `login_email`, `link_contact`, `recovery`).
  - **Keyed Verification Digest:** Stored internally as keyed `HMAC-SHA-256(OTP_PEPPER_SECRET, challengeId || ':' || purpose || ':' || otp)`—never plaintext and never an unsalted/unkeyed hash of a 6-digit code.
  - **Abuse & Enumeration Defenses:** Max 5 failed verification attempts per challenge, minimum `60s` resend cooldown, multi-layer rate limiting (per-account, per-destination, per-IP, and global daily spend cap), Cloudflare Turnstile hookability pre-launch, generic API responses reducing account enumeration, and atomic session rotation upon successful OTP verification.
  - **Zero Leakage & Test Adapter Isolation:** OTP codes MUST NEVER appear in production API responses, browser console, server logs, screenshots, Git history, or Founder Command Centre dashboards. Universal OTPs and fixed production test codes are forbidden; automated tests use an isolated test-only adapter strictly gated outside production/staging live traffic.
- **Privileged Auth Protection (`auth_method` Enforcement):**
  - OTP-only sessions (`auth_method = 'otp_sms' | 'otp_email'`) are **strictly blocked (`403`)** from `/app/admin/*` routes, founder account recovery, complimentary subscription grants, tenant/user suspension, `support_access_grants` escalation, `requireRecentAuth` step-up bypass, and silent enrollment of privileged passkeys. `platform_admin` authentication remains strictly locked to phishing-resistant WebAuthn passkeys (`userVerification: 'required'`) + 128-bit salted recovery codes.
- **Accessible Auth Safety:** Prioritize biometric/device screen-lock WebAuthn passkeys after assisted onboarding; provide Kannada spoken instructions on how OTP works, large accessible inputs, and WebOTP/SMS-autofill support—while **never reading numeric OTP codes aloud automatically in public environments**.
- **OTP Provider & India TRAI DLT Governance (`ADR-021`):** Both Email and SMS OTP channels use replaceable provider adapters kept `disabled` during the `₹0` closed pilot until explicit founder authorization, verified sender domain (SPF/DKIM/DMARC), Indian TRAI DLT Principal Entity + Header + Content Template approval (mandatory for Indian `+91` transactional SMS; ~₹5,000–₹5,900 one-time DLT fee, ~₹0.15–₹0.25/SMS on India-native gateways vs ~$0.05+$0.083/OTP on Twilio Verify with ILDO masking risk), and verified live delivery + security testing.
  - _(Email provider note: Cloudflare Workers Free Email Sending restricts outbound recipients to pre-verified addresses only; production external OTPs require Workers Paid or an external provider such as Resend [`100/day`, `3,000/mo`, 3 custom domains, GDPR DPA] or Brevo [`300/day` w/ branding, custom domain required] or Postmark [`100/mo` dev tier].)_

---

## 3. OWASP ASVS Application Security Hardening (Transport, Input, Cache & Incident Controls)

- **HTTPS Everywhere & Security Headers:** HSTS (`max-age=31536000; includeSubDomains`), strict CSP (`default-src 'self'`; no `unsafe-inline` scripts), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Cache-Control: no-store, private` on all authenticated API endpoints.
- **Server-Side Access Control & CSRF:** Deny-by-default RBAC + `tenant_id` membership + `project_memberships` + entitlement gate on every route; double-submit / session-bound `X-CSRF-Token` + strict `Origin` verification on all cookie-authenticated mutations.
- **SQL Injection & Input Validation:** 100% parameterized D1 `.bind(...)` queries; zero SQL string interpolation; strict server-side Zod schemas, bounded integers (`|amount_paise| <= 1_000_000_000_000`), and React escaping against XSS.
- **Dependency, Audit, Backup & Incident Controls:** Automated `pnpm audit --audit-level=high` in CI, immutable `audit_logs` + `RAISE(ABORT)` guards, 7-day D1 Time Travel + documented restore drills, active rate-limiting/anomaly logging (brute-force/OTP flooding/failed admin probes), session `logout-all` / tenant suspension incident response, private GitHub repository (`main`/`develop` protection), and zero secrets in `apps/web/` or `.git`.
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

---

## 8. Phase 5 ClientConnect, LeadConnect & Non-Production Indexing Controls

- **Same-Tenant Project Isolation (`pm.status = 'active'`):** Customer sessions verify `tenant_id` membership AND active per-project `project_memberships` on every request (`GET /customer/projects/:projectId`, quotations, contracts, payment reports, clarifications). Same-tenant homeowners never see each other's projects, quotations, or payments (`403`).
- **Allow-Listed Customer Projections:** Zero internal contractor pricing, margins, wages, personal worker phone numbers, or internal private update notes are ever returned or embedded in customer routes.
- **Public LeadConnect Safeguards:** Unpublished tenant profiles always return `404`, public enquiries are rate-limited per IP/slug (`auth_rate_limits`), Aadhaar/PAN prompts are absent, and staging responses inject `X-Robots-Tag: noindex, nofollow` across `/api/v1/public/*` when `APP_ENV !== 'production'`.
- **Gated Founder Attribution:** Extended founder biography and portrait remain private (`is_bio_published = 0`, `is_photo_published = 0`) until explicit WebAuthn step-up-verified `platform_admin` approval via `/api/v1/admin/founder-profile`.
- **Phase 5.1 Studio, Bidding, Showcase & Founder Impact Controls:** Declarative `document_templates` reject raw HTML/script injection and validate 6-digit `#RRGGBB` hex accents; standalone `competitive_quotes` strip internal estimated costs from client sheets and deny non-contractor roles (`403`); LeadConnect showcase filters public `portfolioItems` server-side on `isVisible === true && customerPublishConsent === true` and `testimonials` on `consentConfirmed === true`, keeping photo uploads disabled (`mediaUploadsEnabled = false`) until encrypted private object storage + EXIF metadata stripping are authorized; `requireAuth` + `app.onError` enforce `Cache-Control: no-store, private` on all protected `/api/*` paths (including `401` rejections); and planned Founder Impact Analytics (Phases 9–11) forbid repurposing `support_access_grants` for competition demos or accessing raw contractor/worker/customer records.

---

## 9. Zero-Cost Distribution, Cross-Platform Entitlements & Legal/Privacy Centre (Phases 8–11 + Post-Pilot)

- **Zero-Cost PWA Distribution & Future Packaging:** Installable PWA remains the primary zero-cost channel with centralized Cloudflare updates, an accessible EN/KN installation guide, and a locally generated installation QR code (`buildQrMatrix`). Future Android TWA packaging feasibility is documented in Phase 9 without registering paid developer accounts, publishing APKs, or enabling public registration prematurely.
- **Cross-Platform Server-Authoritative Entitlements (Phase 9–10):** Canonical identity (`user_id`), `tenant_memberships`, and `subscription_entitlements` apply across all supported devices regardless of installation channel. The server NEVER trusts APK integrity, `localStorage`, frontend flags, or app-store install status, and explicitly prevents role escalation, expired-subscription bypass, offline sync abuse, and active-project limit violations. Payment-provider adapters (web billing, Google Play billing, etc.) remain extensible and disabled until founder authorization.
- **Legal & Privacy Centre & Truthful Operator Identity (Phases 9–11):** Original Kannada and English policies cover Privacy Policy, Terms & EULA, Subscription/Trial/Renewal/Refund, Account Deletion & Data Retention, Acceptable Use, Voice & Microphone Consent, Worker Photo Consent, Customer Property Media Consent, Intellectual Property, Construction/Engineering Disclaimers, Support & Grievance Handling, and Private Beta Participation. Policies include versioned acceptance records, consent withdrawal controls, and functional data-access/export/deletion workflows, accurately reflecting actual data flows without claiming unestablished trademark registration, incorporation, GSTIN, or statutory certifications.

### Phase 9 Final Closure Privacy & Anti-Cloning Hardening (`0017`)

- **Verified Contact & Project-Scoped Handover:** Email-based passport grants validate `user_contacts` (`verified_at IS NOT NULL AND revoked_at IS NULL`) with explicit `grantee_user_id` precedence; passport handover requires project-specific recipient authorization (`projects.customer_id`, active `project_memberships`, or workspace owner/manager) and persists `transferred_to_user_id` while preserving original `transferred_at`.
- **Server-Validated Media Consent & Policy Digests:** Externally visible media (`visibility !== 'tenant_internal'`) requires an active, non-withdrawn `consent_records` row in D1; `POST /api/v1/privacy/policies/accept` validates against `BILINGUAL_POLICY_CATALOG` and server-computed SHA-256 digests; `POST /api/v1/privacy/consents` verifies tenant subject existence.
