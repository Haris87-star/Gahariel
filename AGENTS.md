# AGENTS.md: Gahariel Engineering Constitution

This file establishes mandatory, persistent rules for all future engineering sessions (human and AI) working on Gahariel. Every rule below overrides convenience shortcuts.

---

## 1. Truthfulness & Verification Invariant

- **Never claim a feature works unless it has been implemented AND verified** via automated tests or observed runtime execution after the final edit.
- Distinguish explicitly in every report between:
  - **Implemented & Verified** (with exact command + observed result)
  - **Implemented (Unverified)**
  - **Planned / Not Started**
- Never fabricate test results, Lighthouse scores, device compatibility, or offline Kannada transcription capability.
- Update [`docs/PROGRESS.md`](docs/PROGRESS.md) and [`docs/DECISION_LOG.md`](docs/DECISION_LOG.md) whenever architectural decisions or milestone statuses change.

---

## 2. Sacred Domain & Financial Rules

1. **Zero Floating-Point Currency:** All monetary amounts MUST be stored and calculated as **integer paise** (`1 INR = 100 paise`, column suffix `*_paise`). Quantities MUST use integer milli-units (`*_milli`) and percentages MUST use integer basis points (`*_bps`, e.g., `1800` = `18.00%`). Never use JavaScript `Number` floats for rupees or decimals in financial formulas.
2. **Estimates vs. Actuals:** ProfitGuard MUST never blend estimated costs, committed POs, and actual posted expenses into a single unlabelled figure.
3. **No Invented Rates, Stats, or Statutory Defaults:** Never hardcode material rates, sample profit margins, synthetic dashboard KPIs, or unverified statutory labour defaults (minimum wages, overtime multipliers, paid-leave mandates, or mandatory rest periods) in production code. All sample fixtures belong strictly under `db/seeds/` and test files; statutory workforce rules require qualified regulatory review before commercial rollout.
4. **No Automatic Penalties or Liability Assignment:** ScopeLock must never auto-apply cancellation fees or fault attribution; all settlements follow documented costs, contract terms, and explicit authorized approvals.
5. **Append-Only Legal & Audit History:** Approved `contract_versions`, `change_request_events`, and `audit_logs` are strictly append-only, auditable, tamper-evident records (`RAISE(ABORT)` database guards + SHA-256 digests where supported; never claim records are "absolutely tamper-proof"). Corrections create new superseding records or reversing ledger entries, never destructive `UPDATE`/`DELETE`.
6. **AI Input vs. Final Record Boundary:** Any AI/speech parser output creates a `draft` record requiring explicit human confirmation before mutating authoritative financial or contractual state.

---

## 3. Multi-Tenancy & Security Invariants

1. **Server-Derived Tenant Context:** NEVER trust `tenant_id` from a request body, query parameter, or client header without verifying authenticated user membership (`tenant_memberships`) and role permissions on the server.
2. **Row-Level Scoping:** Every query against tenant-owned tables MUST include `WHERE tenant_id = ?` bound to the verified session/request context.
3. **Customer Privacy Boundary:** Customer-facing endpoints MUST return dedicated DTOs that physically omit contractor cost breakdowns, profit margins, worker wages, worker personal phone numbers, and unrelated projects.
4. **Unified PWA & Privileged Founder Command Centre:** Maintain one shared installable PWA with role-specific authenticated workspaces, never an unnecessary separate admin frontend. Founder Command Centre routes (`/app/admin/*`) MUST be lazy-loaded, isolated, and gated by mandatory server-side authorization. Public registration MUST NEVER allow creating `platform_admin` accounts. Privileged founder accounts MUST require strong authentication (phishing-resistant MFA or WebAuthn passkeys preferred where supported). Keep dev credentials, source access, infra secrets, and deployment controls outside the public app.
5. **Admin Access Boundary:** Every privileged Founder Command Centre operation MUST be authorized, validated, and logged to `audit_logs`. Platform/startup admins (`is_platform_admin = 1`) MUST NOT have unrestricted routine read access to tenant financial tables or customer documents. Exceptional support access requires a time-boxed, tenant-authorized `support_access_grants` record and writes to `audit_logs`.
6. **Workers Runtime Crypto & Auth Constraint:** Cloudflare Workers (`workerd`) caps `crypto.subtle` PBKDF2 at `100_000` iterations (below modern OWASP PBKDF2 targets) and Free CPU budgets preclude heavy Argon2id WASM. Primary authentication uses **Email + Password** (`PBKDF2-SHA256` at `100_000` iterations with 16-byte random CSPRNG salt and constant-time verification) alongside optional phishing-resistant **WebAuthn passkeys** (`@simplewebauthn/server`, ES256/RS256), with **Email OTP** reserved strictly for password recovery and email verification (never passwordless login) and backed by high-entropy single-use 128-bit recovery codes stored as salted SHA-256 hashes. Never use short PINs or un-salted/plaintext credentials.
7. **No Sensitive IDs:** NEVER collect, store, or prompt for Aadhaar numbers, PAN cards (unless explicitly legally required later for GST invoicing and approved), or biometric templates.
8. **Secrets Hygiene:** Zero secrets in `apps/web/`, `.git`, logs, or client bundles. Use Wrangler secrets / GitHub encrypted secrets.
9. **Server-Authoritative Anti-Piracy & Subscription Entitlements:** Never trust frontend subscription flags, `localStorage`, modified JavaScript, client-submitted roles, device identifiers, or hidden navigation elements as proof of premium access. Enforce authentication, tenant boundaries, role/project permissions, and server-stored `subscription_entitlements` (bound to unique `tenant_id`, never hardcoded names, emails, phones, or family labels) on every protected backend operation. Never rely on JavaScript obfuscation, CORS, or client integrity checks as primary security controls, and never claim copied frontend bundles or modified clients can be completely prevented. Future billing webhooks MUST verify provider cryptographic signatures, payment status, and idempotency server-side. Complimentary, lifetime, trial, or revoked entitlements inside Founder Command Centre require `platform_admin` + recent WebAuthn passkey step-up authentication + immutable `audit_logs`.
10. **Dual-Channel OTP & Canonical Identity Boundary:** SMS OTP and Email OTP extend (and never replace) phishing-resistant WebAuthn passkeys (`ADR-013`). Maintain one canonical `user_id` per verified account: normalize phones (`E.164`), permit email-less phone onboarding without synthetic/fake emails, and NEVER auto-merge accounts on unverified email or phone matches. When enabled, OTP flows MUST use CSPRNG 6-digit codes (or vetted providers), 5-minute TTL, single-use atomic verification, challenge/purpose binding, attempt limits, resend cooldowns, multi-dimensional rate limits, keyed cryptographic digest storage (never plaintext or unprotected hashes of low-entropy codes), generic anti-enumeration responses, session rotation, zero OTP disclosure in API responses/logs/dashboards, zero universal/fixed production OTPs, and isolated test-only adapters. OTP-only sessions MUST NEVER unlock `/app/admin/*`, admin recovery, subscription grants, suspension, step-up bypass (`requireRecentAuth`), or silent privileged passkey enrollment. Never activate paid SMS/email OTP channels or custom domains without explicit founder authorization and real delivery + security verification.
11. **Cross-Business Worker Scheduling Confidentiality:** When one canonical worker account links securely to multiple authorized contractor businesses (`tenant_memberships`), tenant attendance, wage ledgers, pay rates, sites, and payment histories remain strictly tenant-isolated; cross-business conflict validation exposes only minimal busy/conflict availability without leaking any other business's name, site, client, wage rate, or confidential data.

---

## 4. Offline-First & VoiceOS Invariants

1. **Honest Sync State:** Offline mutations queued in IndexedDB MUST display clear pending/failed states. **Never** display a change-order approval, contract signature, or payment receipt as finalized until the server returns `200`/`201` confirmation.
2. **Idempotency:** Every mutating POST/PUT/PATCH endpoint supporting offline replay MUST require and enforce an `idempotency_key` (`client_mutation_id`).
3. **Shared-Device Cleanup:** Logging out MUST clear user/tenant IndexedDB stores, cached private API responses in Cache Storage, and in-memory state.
4. **VoiceOS Honesty & Literacy-Independent Primary Standard:** The founder's father is an experienced contractor who cannot read or write; Kannada translation alone is insufficient. Treat literacy-independent usability (one prominent microphone control, recognizable icons, worker photos with consent or spoken name selection, spoken Kannada navigation/instructions/read-back summaries, replay audio buttons, large visual Yes/Fix confirmation screens, minimal typing, zero reliance on reading toast errors, and never silently substituting English/Hindi audio when Kannada TTS is missing) as a primary product requirement, never an optional enhancement. Prioritize fingerprint or device screen-lock WebAuthn passkey authentication after assisted onboarding, support accessible OTP inputs and OS OTP autofill when enabled, and **never automatically read sensitive numeric OTP codes aloud in public environments**. Never assume browser `SpeechRecognition` works offline for `kn-IN`; maintain local prerecorded guidance and numeric keypad fallbacks. Do not claim literacy-independent usability or authentication until real-device and representative human testing completes.

---

## 5. UI / Imperial Noir & Accessibility Rules

1. **Exact Official Palette:**
   - Imperial Black: `#101113`
   - Graphite: `#242528`
   - Brushed Bronze: `#C6A477`
   - Pearl Ivory: `#F1EDE6`
   - Platinum Grey: `#929395`
2. **Contrast Compliance:** Never place `#C6A477` (Brushed Bronze) text at small sizes on `#242528` where WCAG 2.2 AA contrast fails; reserve bronze for accents, borders, large headings, or high-contrast dark-on-bronze badges (`#101113` text on `#C6A477`).
3. **High-Contrast Mode:** Every UI component MUST respect the High-Contrast Accessibility Mode toggle (`data-contrast="high"`), increasing borders, text contrast, and touch targets (`>= 48x48px`).
4. **Locally Bundled Fonts:** Bundle `Manrope`, `Cormorant Garamond`, and `Noto Sans Kannada` locally in `packages/ui` (verify SIL OFL license files are included); do not depend on external Google Fonts CDN at runtime so offline/slow-3G devices render cleanly.
5. **Reduced Motion:** Respect `prefers-reduced-motion: reduce` globally across Motion transitions.
6. **Zero AI Slop & Human-Centred Design:** The product must look and behave like a handcrafted commercial application. Avoid generic AI dashboard templates, excessive rounded cards, excessive glassmorphism/gradients, decorative glows, unnecessary badges, random decorative icons, excessive animations, artificial marketing language, repetitive copy, fake testimonials/statistics, unnatural Kannada translations, placeholder buttons, and simulated business logic. Design each role workspace around its user's actual job rather than cloning one template across roles.
7. **Human Language & No Raw Technical Copy:** Never display raw database enums (`contractor_approved`, `implemented`), internal engineering terms (`DTO`, `FSM`, `P0/P1/P2`, phase numbers), or API implementation notes in primary customer/worker/marketing copy; translate workflow states into natural Kannada and English phrases and keep honest release disclosures concise.
8. **Mobile Ergonomics & Safe Areas:** Verify `320px`, `360px`, `390px`, and `430px` viewports. Keep mobile headers compact (`pt-[env(safe-area-inset-top)]`, secondary controls cleanly tucked into an accessible menu without hiding accessibility toggles), reserve explicit bottom clearance (`env(safe-area-inset-bottom)`) above fixed mobile navigation so scrollable content is never obstructed, and ensure Simplified Contractor Mode centers one prominent microphone control above a clean 2-column grid of recognizable Kannada operational actions.

---

## 6. Engineering & Repository Rules

- **TypeScript Strict Mode:** `"strict": true`, `"noUncheckedIndexedAccess": true`, `"exactOptionalPropertyTypes": true` across all packages.
- **No Unapproved Dependencies:** Do not install new npm packages without verifying compatibility with Cloudflare Workers bundle limits and React/Vite versions.
- **Code Hygiene:** Review AI-generated code against the actual architecture and business rules; remove dead code, duplicated implementations, unnecessary abstractions, unused dependencies, and misleading comments.
- **OWASP ASVS & Security Hygiene:** Enforce OWASP ASVS / WSTG controls across server access control, parameterized SQL, XSS/CSP, CSRF + Origin checks, `Cache-Control: no-store, private` on authenticated API responses, strict Zod validation, dependency auditing, rate limits, and immutable audit logs.
- **No Unapproved Paid Services or Public Deploys:** Do not enable billing, attach payment methods, purchase domains, activate paid SMS credits/OTP providers, or deploy publicly without explicit founder authorization.
- **Data Protection:** Never access or copy real data from the founder's father's business into development or test environments without explicit authorization. Use strictly fictional seed data.
- **Testing & Visual Quality Gate:** Every PR / milestone change affecting `packages/domain`, `apps/api`, or auth/RBAC MUST pass `typecheck`, `lint`, unit tests, and cross-tenant negative authorization tests. Before approving any phase, inspect rendered desktop and mobile UIs, test every implemented interaction, verify accessibility/responsiveness, review EN/KN copy, check for placeholders, verify backend integration, inspect console errors, and explicitly report any remaining generic or unfinished design elements (never claim the product is free from AI slop merely because these rules exist).

---

## 7. Permanent Development Workflow

Every future phase MUST follow this exact sequence on the active `develop` branch (`main` remains the stable release branch):

1. Inspect the current repository (`git status`, `git branch -vv`, docs, and existing implementation).
2. Implement the authorized phase strictly within its approved scope.
3. Review visual craftsmanship and human-centred design (Imperial Noir restraint, mobile ergonomics, EN/KN natural copy).
4. Run formatting (`pnpm format:check`), dependency audit (`pnpm audit --audit-level=high`), strict typecheck (`pnpm typecheck`), lint (`pnpm lint`), build (`pnpm build`), unit/integration tests (`pnpm test`), and Playwright E2E tests (`pnpm test:e2e`).
5. Fix critical failures and re-verify after the final edit.
6. Scan tracked changes and history for secrets and sensitive information.
7. Create a meaningful Git commit on `develop`.
8. Push verified changes to `origin/develop`.
9. Verify remote commit synchronization (`git ls-remote --heads origin`, `git branch -vv`).
10. Update `docs/PROGRESS.md` and deliver an honest completion report separating implemented, verified, planned, and unverified functionality.

**Strict Repository Guardrails:**

- Maintain `main` as stable and `develop` as the active development branch.
- NEVER automatically merge unreviewed changes into `main`.
- NEVER force-push, rewrite pushed history, expose secrets, publish the private repository, or activate paid services without explicit founder authorization.
