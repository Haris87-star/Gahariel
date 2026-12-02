# Architectural Decision Log (ADRs) & Open Decisions

## Resolved & Provisional Decisions (Phase 0 + Phase 1 Review)

| ID | Decision | Rationale | Reversibility |
| :--- | :--- | :--- | :--- |
| **ADR-001** | **Unified Cloudflare Worker (Workers Static Assets + Hono API) + D1** as initial compute/DB stack. | Cloudflare's current official guidance recommends Workers + Static Assets over legacy Pages for full-stack apps; commercial use allowed on Free tier with no card required for Workers/D1; 7-day Time Travel built in. | High (standard Hono + SQLite/SQL). |
| **ADR-002** | **Defer Cloudflare R2 & Introduce `MediaStorageAdapter` Boundary (Phase 1 Founder Decision).** | Maintain strict ₹0 budget without attaching payment cards or enabling billing. Cloud binary uploads are cleanly deferred behind `MediaStorageAdapter` (`storage_driver = 'deferred'`); local device drafts never pretend to be cloud-persisted. Card-free storage alternatives will be evaluated post-Phase 1 without compromising tenant privacy. | High (adapter pattern). |
| **ADR-003** | **Use `*.workers.dev` Subdomain for Initial Pilot (Phase 1 Founder Decision).** | Maintains ₹0 budget with no domain purchase. External transactional email DKIM limitations remain documented; invitation onboarding relies on secure shareable invite tokens rather than paid SMS/domain infrastructure. | High. |
| **ADR-005** | **Integer Paise (`*_paise`), Milli-Units (`*_milli`), and Basis Points (`*_bps`)** with `BigInt` internal arithmetic & safe-integer JSON validation. | Eliminates IEEE-754 floating-point drift while avoiding `BigInt` JSON serialization failures (`Number.isSafeInteger` checked on outputs). | Irreversible core invariant. |
| **ADR-006** | **First-Party Session Auth on D1 using Full-Strength PBKDF2-SHA256 (`100_000` iterations) + Passkey Investigation (Phase 2).** | Never weaken password hashing to fit free Workers CPU limits; never use a short PIN as sole remote auth credential. If `workerd` CPU limits conflict during Phase 2 auth testing, the runtime incompatibility will be explicitly reported rather than weakening crypto. Investigate WebAuthn Passkeys + secure recovery for low-literacy users. | Moderate (versioned hash prefix). |
| **ADR-007** | **Local Font Bundling** (`Manrope`, `Cormorant Garamond`, `Noto Sans Kannada`) + locally bundled prerecorded Kannada audio architecture. | Guarantees Imperial Noir typography and spoken instructions work reliably on slow 3G and offline PWA sessions without external CDN dependencies. | High. |
| **ADR-008** | **Online Web Speech (`kn-IN`) + Offline `MediaRecorder` Audio-Note & Big-Keypad Fallback (No Fake Speech in Phase 1).** | Verified that Chrome Android `SpeechRecognition` requires online Google servers for `kn-IN`; Phase 1 marks voice recognition as planned/preview and prohibits simulated transcription. | High. |
| **ADR-010** | **Reconcile Schema to 39 Tables with Composite `(tenant_id, id)` Foreign Keys.** | Phase 0 completion report misstated 32 tables while defining 39. Phase 1 enforces composite `(tenant_id, fk_id)` FKs across all parent-child relationships to block cross-tenant joins at the SQLite constraint layer. | High (pre-migration). |
| **ADR-012** | **Unified PWA with Isolated, Lazy-Loaded Founder Command Centre.** | Maintain a single installable PWA rather than a separate admin frontend; isolate `/app/admin/*` in lazy-loaded chunks with server-side authorization, no public admin registration, strong MFA/passkey enforcement for founder accounts, and full audit logging while preserving tenant financial privacy. | High. |
| **ADR-013** | **Permanent Zero AI Slop, Role-Tailored Design & Quality Gate Policy.** | Enforce handcrafted role-specific screen grammars (never cloning one dashboard template across roles), remove dead/bloated code, and require rendered desktop/mobile inspection + honest reporting of any remaining generic/unfinished UI before approving any phase. | Permanent Governance. |

---

## Unresolved Decisions & Blockers Requiring Future Resolution

| ID | Topic | Options & Tradeoffs | Impacted Phases |
| :--- | :--- | :--- | :--- |
| **ADR-004** | **Low-Literacy Onboarding & Recovery Without Paid SMS/WhatsApp APIs** | Secure invitation-based onboarding + WebAuthn passkeys / manager-assisted recovery vs future authorized messaging channel. Short PIN alone is prohibited for remote auth. | Phase 2 (Auth), Phase 6–7. |
| **ADR-009** | **Legal / CA Sign-Off on GST Invoicing & ScopeLock Digital Signatures** | Confirm before commercial multi-tenant launch whether ScopeLock clickwrap approvals satisfy pilot evidentiary needs under IT Act 2000 / Indian Contract Act 1872 and how GST demand notes vs tax invoices should be formatted. | Pre-commercial Pilot Rollout (Post-Dec 25). |
| **ADR-011** | **Card-Free Private Object Storage Evaluation** | Evaluate card-free object storage options (or whether founder later authorizes R2 with card + $0 billing alerts) before Phase 3/7 photo/audio persistence. | Phase 2–3 (Media uploads). |
