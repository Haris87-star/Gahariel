# Gahariel — Ecosystem Recovery Baseline & Unified Architecture Map

> Status snapshot generated directly from repository inspection and executed verification commands on branch `develop` (HEAD `aa77a31`, uncommitted local recovery work preserved). No claims are fabricated; every item carries an explicit evidence status.

---

## 1. Unified Architecture & Dependency Map (Stage B)

```mermaid
flowchart TB
  subgraph Clients["Unified Presentation Layer (Shared Brand & Auth)"]
    WEB["Public Website & 8 Role Web Apps (apps/web, React + Vite)"]
    AND["Standalone Native Android App (apps/mobile, Flutter / Dart)"]
  end

  subgraph Shared["Shared Domain & Contract Layer"]
    SCH["@gahariel/schemas (Zod API & Event Contracts)"]
    DOM["@gahariel/domain (Integer-Paise Finance, Voice, Trades, Lifecycle)"]
    UI["@gahariel/ui (Imperial Noir + Architectural Ivory Web Tokens)"]
  end

  subgraph Backend["Cloudflare Workers API (apps/api, Hono)"]
    MW["Request ID · CSP · CORS · Session · CSRF/Origin · RBAC · Rate Limits"]
    ROUTES["23 Versioned Route Modules (/api/v1/*)"]
    STORAGE["Storage Adapter (R2 deferred, honest 501/status)"]
  end

  subgraph Data["Persistence & Offline Layer"]
    D1["Cloudflare D1 SQLite (19 migrations, 114 tables)"]
    WEB_OFF["Web IndexedDB Outbox"]
    MOB_OFF["Android SQLite Outbox + SecureStorage"]
  end

  WEB --> UI
  WEB --> SCH
  WEB --> WEB_OFF
  WEB --> MW
  AND --> MOB_OFF
  AND --> MW
  ROUTES --> DOM
  ROUTES --> SCH
  MW --> ROUTES
  ROUTES --> D1
  ROUTES --> STORAGE
```

### Key Architectural Boundaries

- **Single backend, single identity, zero duplicate business logic:** Both `apps/web` and `apps/mobile` talk exclusively to `/api/v1/*` with integer paise (`*_paise`), milli-units (`*_milli`), and basis points (`*_bps`).
- **Local isolation:** Local dev uses `%USERPROFILE%\.gahariel-local-qa\d1-state` (outside OneDrive) via [`scripts/local-worker.mjs`](../scripts/local-worker.mjs) with fail-closed `wrangler.toml` assertions (`APP_ENV="development"`, `nirmaan-nexus-local`, placeholder DB ID).
- **Security invariants:** WebAuthn passkeys (`ES256`/`RS256`) + single-use 128-bit recovery codes, deterministic per-session `X-CSRF-Token`, strict `Origin` checks (hosted staging/production never allow LAN origins; `development` allows exact same-origin loopback/RFC1918 host while still requiring `X-CSRF-Token`), strict tenant `WHERE tenant_id = ?` scoping, and append-only audit/ScopeLock/contract triggers.

---

## 2. Root Causes Confirmed in Recovery Audit (Phases 1–3)

1. **"Downloads launch" investigation (Phase 1):**
   - `AndroidManifest.xml` declares only `MAIN`/`LAUNCHER` on `.MainActivity` and `VIEW`/`BROWSABLE` for `https://gahariel.gahariel-api.workers.dev/invite/` and `https://nirmaan-nexus-staging.gahariel-api.workers.dev/invite/`.
   - `apps/mobile/lib/` contains **zero** `url_launcher`, WebView, Chrome Custom Tabs, or Downloads intents.
   - `cmd package resolve-activity --brief -c android.intent.category.LAUNCHER com.gahariel.app.qa` resolved to `com.gahariel.app.qa/com.gahariel.app.MainActivity` (and `com.gahariel.app/.MainActivity` for production).
   - **Live Vivo V2348 verification** launched native `LoginScreen`, `VoiceOS Studio`, and `Project Studio` directly — no redirect to Downloads occurred. _(Note: `apps/mobile/android/app/src/main/kotlin/com/gahariel/gahariel_mobile/MainActivity.kt` is unused dead template residue; `com.gahariel.app.MainActivity` is the real activity.)_
2. **"Cross-device / cross-origin registration rejected" investigation (Phase 2):**
   - **Exact cause of HTTP `403` on LAN mutating requests (`task-2998.log`):** `apps/mobile/lib/core/network/api_client.dart` sends `Origin: <baseUrl>` (`http://10.237.133.225:8787`), while `apps/api/src/middleware/auth.ts:191-202` only accepted `http://localhost:5173`, rejecting **every** LAN `POST` (`buildings`, `passkeys/add/options`, `trial/activate`, `voice/interpret`) with `403 CSRF_ORIGIN_MISMATCH ("Cross-origin request rejected.")`.
   - **Exact cause of English error messages in Kannada UI:** `api_client.dart:192` read `details?['messageKn']` instead of top-level `errObj?['message_kn']` emitted by `apps/api/src/app.ts`.
   - **WebAuthn verification error mapping:** All 5 `verifyRegistrationResponse` / `verifyAuthenticationResponse` calls in `apps/api/src/routes/auth.ts` now classify failures via `toWebAuthnFailureError()` into HTTP `401` with `details.reason` (`origin_mismatch`, `rp_id_mismatch`, `challenge_mismatch`, `signature_or_format`) without leaking secrets or weakening verification.
   - **Real constraint:** Native Android Credential Manager passkeys strictly require HTTPS + Digital Asset Links matching the signing cert (`com.gahariel.app` release keystore matches `assetlinks.json`; debug-signed `com.gahariel.app.qa` and plain-HTTP LAN cannot complete native Credential Manager passkeys).
3. **Theme system gaps (Phase 3):**
   - Previously `themeModeProvider` defaulted to `dark` in memory (lost on restart), had no `System Default` mode, lacked `systemOverlayStyle`/dialog/sheet/snackbar/chip/segmented theme specs, and **~50 hardcoded dark-only color usages** existed across feature screens (making Light theme illegible on `auth_screens.dart`, etc.).
   - **Fixed:** Added `GaharielTokens` `ThemeExtension`, complete Dark (`Imperial Noir`) and Light (`Architectural Ivory`) Material 3 themes, `System Default` + persisted `FlutterSecureStorage` preferences (`themeMode`, `locale`, `highContrast`), shared `GaharielThemeModeButton`, and replaced hardcoded colors across `auth_screens.dart`, `role_shell.dart`, `utility_screens.dart`, `contractor_workspace.dart`, `simple_mode_screen.dart`, `project_detail_screen.dart`, `finance_screens.dart`, `labour_screen.dart`, `quotes_scopelock_screen.dart`, and `state_views.dart`. _(One intentional exception remains: white QR backing surface in `project_detail_screen.dart` for reliable scanning.)_

---

## 3. Evidence-Based Ecosystem Matrix (No Arbitrary Percentages)

| Capability                                                               | Implemented | Automated-Tested                                       | Visually Inspected               | Physically Verified                                               | Security-Verified                           | Current Status / Notes                                              |
| ------------------------------------------------------------------------ | ----------- | ------------------------------------------------------ | -------------------------------- | ----------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------- |
| Local Worker launcher & D1 isolation                                     | Yes         | Yes (`local-worker.mjs` Scenarios A–I)                 | N/A                              | Yes (Vivo LAN `200 OK`)                                           | Yes (refuses non-local DB / unrelated PIDs) | Ready                                                               |
| WebAuthn `401` + CSRF LAN Origin fix                                     | Yes         | Yes (`webauthn-error-mapping.test.ts`)                 | N/A                              | Pending re-test w/ new QA APK                                     | Yes (arbitrary & hosted LAN rejected `403`) | Ready for QA install                                                |
| Theme system (Dark / Light / System + persist)                           | Yes         | Yes (`widget_test.dart` Dark/Light/tokens)             | Pending new QA APK               | Pending founder approval                                          | N/A                                         | Ready for visual QA                                                 |
| Mobile auth (`Login`/`Register`/`Recover`, 8 error states)               | Yes         | Yes (`widget_test.dart` EN/KN)                         | Prior v0.13.1 dark login         | Passkey cancel verified; HTTPS pending                            | Yes (fail-closed)                           | Pending new QA visual pass                                          |
| Mobile Contractor (`Sites`/`Clients`/`Labour`/`Money`/`Project Details`) | Yes         | Yes (`widget_test.dart` + parity contract)             | Prior `Project Studio` dark only | Blocked (user active on phone; old QA had LAN `403`)              | Yes (RBAC + tenant isolation)               | Pending side-by-side QA                                             |
| VoiceOS (EN/KN + shorthand + confirmation)                               | Yes         | Yes (`phase7-voice` 8/8, `voice_mic_e2e_test` compile) | Prior `VoiceOS Studio` dark      | Acoustic `kn-IN` **Blocked** (no host TTS / human speech pending) | Yes (draft boundary)                        | Pending acoustic device test                                        |
| Public Website (`/` `/about` `/install` `/system-status` `/b/:slug`)     | Yes         | Yes (`@gahariel/web` typecheck/lint/build)             | Pending Playwright matrix        | N/A                                                               | Yes (CSP/HSTS/no secrets)                   | `InstallGuidePage` stays on deployed v0.13.0 until publish approval |
| Signed Android Release APK/AAB (`v0.13.1+1214`)                          | Yes         | `apksigner` + `assetlinks.json` match                  | N/A                              | **Not installed** (protected)                                     | Cert SHA-256 verified                       | **Lint-vital skipped** due to missing JDK 21                        |
| Cloud R2 object storage / real media upload                              | Deferred    | Status route tested                                    | N/A                              | N/A                                                               | Deferred (`501`)                            | Intentionally zero-cost deferred                                    |
| Commercial legal / CA / statutory workforce review                       | Not started | N/A                                                    | N/A                              | N/A                                                               | Required pre-RC                             | External blocker                                                    |
