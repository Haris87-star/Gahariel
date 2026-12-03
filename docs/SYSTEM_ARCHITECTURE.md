# System Architecture — Nirmaan Nexus

## 1. Architectural Style: Modular Monolith on Edge-Native Monorepo

Nirmaan Nexus adopts a **modular monolith** deployed as a unified edge application rather than microservices. This minimizes operational overhead, latency on slow Indian mobile networks, and infrastructure cost (₹0 initial budget) while keeping strict domain boundaries in TypeScript packages.

```text
+-----------------------------------------------------------------------+
|                        Client Device (Android/iOS/Desktop)            |
|  React 18/19 + TypeScript (strict) + Vite + Tailwind + Motion         |
|  +-----------------------+    +------------------------------------+  |
|  |   Imperial Noir UI    |    |  Dexie.js (IndexedDB) Outbox       |  |
|  |   + High-Contrast     |    |  + Prerecorded Kannada Audio Cache |  |
|  +-----------------------+    +------------------------------------+  |
|  Service Worker (App Shell + Static Assets + Offline Draft Handling)  |
+----------------------------------+------------------------------------+
                                   | HTTPS (JSON + Multipart Uploads)
                                   v
+-----------------------------------------------------------------------+
|             Cloudflare Worker (Unified Deployment Unit)               |
|  +-------------------------------+  +------------------------------+  |
|  |   Workers Static Assets       |  |   Hono API Router (/api/v1)  |  |
|  |   Serves apps/web/dist        |  |   - Session & Tenant Auth    |  |
|  |   (Zero Worker CPU for static)|  |   - Rate Limiter & CSRF      |  |
|  +-------------------------------+  |   - Zod Request Validation   |  |
|                                     |   - Idempotency Middleware   |  |
|                                     +--------------+---------------+  |
|                                                    |                  |
|            +---------------------------------------+---------------+  |
|            |  Shared Domain Core (packages/domain)                 |  |
|            |  - ScopeLock FSM & Settlement Calculator              |  |
|            |  - ProfitGuard Paise Financial Engine                 |  |
|            |  - Dependency DAG & Override Validator                |  |
|            +---------------+-----------------------+---------------+  |
+----------------------------|-----------------------|------------------+
                             |                       |
              +--------------+------+         +------+--------------+
              |  Cloudflare D1      |         |  Cloudflare R2      |
              |  (SQLite Relational |         |  (Private Object    |
              |   Database)         |         |   Storage: Photos,  |
              +---------------------+         |   PDFs, Voice Notes)|
                                              +---------------------+
```

---

## 2. Monorepo Boundaries & Dependency Rules

Enforced via `pnpm` workspace configuration and TypeScript project references:

1. `packages/schemas` (Leaf package — depends only on `zod`)
   - Canonical entity DTOs, Zod input/output schemas, role enums, 11 ScopeLock states, error codes.
2. `packages/domain` (Depends only on `packages/schemas`)
   - Zero I/O, zero DOM, zero Node/Cloudflare bindings.
   - Contains deterministic ProfitGuard calculators, ScopeLock state transition & settlement engine, Dependency Intelligence DAG validator, and VoiceOS command/number parser.
   - Independently unit-tested with Vitest to 100% branch coverage on financial and state-transition rules.
3. `packages/ui` (Depends on React, Tailwind, Motion, `packages/schemas`)
   - Imperial Noir design tokens, High-Contrast theme provider, locally bundled fonts (`Manrope`, `Cormorant Garamond`, `Noto Sans Kannada`), NN SVG monogram, VoiceOS microphone & audio confirmation components.
4. `apps/api` (Cloudflare Worker + Hono + D1 + R2)
   - Depends on `packages/schemas` and `packages/domain`.
   - Routes grouped by domain module (`auth`, `tenants`, `projects`, `quotes`, `contracts`, `scopelock`, `profitguard`, `expenses`, `payments`, `labour`, `materials`, `tasks`, `hidden-works`, `passports`, `voice`, `admin`).
   - Enforces tenant scoping via middleware + SQL parameterized queries.
5. `apps/web` (React + Vite PWA + Dexie.js)
   - Depends on `packages/schemas`, `packages/domain` (for read-only draft previews—never authoritative), and `packages/ui`.
   - Route-level lazy loading (`React.lazy`) per workspace (Public, Contractor, Customer, Worker, Supervisor, Supplier, Accountant, Platform Admin) so low-end phones only download the code for their role.

---

## 3. Request Lifecycle & Tenant Isolation Pipeline

Every protected `/api/v1/*` request passes through an ordered Hono middleware chain:

1. **Request ID & Structured Logger:** Assigns `correlation_id` (`X-Request-Id`), strips sensitive headers/cookies/bodies.
2. **Security Headers & Origin Check:** Sets `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, CSP, and validates `Origin`/`Referer` + CSRF token on state-changing cookie-authenticated requests.
3. **Rate Limiter:** Sliding window / token bucket per IP + user for `/auth/*` and upload endpoints.
4. **Authentication Middleware:** Validates `HttpOnly; Secure; SameSite=Lax` session cookie (`__Host-nn_session`) against `sessions` table in D1 (hashed token lookup, checks `expires_at` and `revoked_at`).
5. **Tenant Context Resolver:** Reads active tenant from verified session (`active_tenant_id`) or path `/tenants/:tenantId/*`, queries `tenant_memberships` for `(tenant_id, user_id, status='active')`. **Rejects (`403`) if membership is absent**, regardless of any client-supplied header/body.
6. **Project & Role Authorization Guard:** Checks `ROLE_PERMISSION_MATRIX` and `project_memberships` (required for `customer`, `worker_subcontractor`, `supervisor_engineer`, `supplier`).
7. **Idempotency Middleware (Mutations):** Checks `client_mutation_id` (`Idempotency-Key` header) scoped to `(tenant_id, user_id, endpoint)` to safely replay offline retries without double-posting.
8. **Domain Execution + Atomic D1 Batch:** Runs pure `packages/domain` validation, executes `db.batch([...])` (writing business record + `audit_logs` entry atomically), returns typed JSON DTO.

---

## 4. Object Storage Adapter Boundary & Deferred Media Policy

- **Storage Adapter Interface (`MediaStorageAdapter`):** `apps/api` defines an abstract `MediaStorageAdapter` interface (`putObject`, `getObjectStream`, `deleteObject`, `healthCheck`) rather than coupling domain or route code directly to Cloudflare R2.
- **P0 Deferred Cloud Media (₹0 Card-Free Constraint):** Because Cloudflare R2 requires a payment card on file even for its 10 GB free tier, **R2 provisioning is deferred under `ADR-002`**. In Phase 1 and P0 without a configured card-free object store:
  - `MediaStorageAdapter` defaults to `DeferredStorageAdapter` (`storage_driver = 'deferred'`), returning `501 MEDIA_STORAGE_DEFERRED` on cloud binary upload attempts rather than faking cloud persistence.
  - Local client-side photo/audio drafts in IndexedDB MUST explicitly display **"Local device draft only — cloud media storage not enabled"** and MUST NEVER claim photos are backed up in the cloud.
- **Future Private-by-Default Key Layout:** Once an object store (authorized R2 or verified card-free store) is enabled:
  `tenants/{tenant_id}/projects/{project_id}/{asset_type}/{asset_id}.{ext}`
  Downloads will stream exclusively through authenticated `/api/v1/media/:assetId` after verifying tenant + project + visibility (`tenant_internal` | `customer_shared` | `passport_authorized`), with zero unauthenticated public buckets.

---

## 5. Offline & Voice Processing Flow

1. **Offline Draft Creation:** User records an expense or attendance entry offline (or via VoiceOS `MediaRecorder` fallback). `apps/web` stores a draft in IndexedDB (`outbox_mutations`) with a client-generated UUIDv4 `client_mutation_id` and displays a **"Saved on phone — waiting for internet"** indicator.
2. **Online Sync:** When `navigator.onLine` + background/foreground sync runs, `apps/web` replays queued mutations sequentially in FIFO order per project, sending `Idempotency-Key: <client_mutation_id>`.
3. **Server Validation & Confirmation:** Server validates current state/version, creates record, stores response in `idempotency_keys`, and returns `201 Created`. Only then does UI transition the item to **"Synced"**.
4. **Conflict Handling:** If a ScopeLock change request or task version moved (`expected_version !== db_version`), server returns `409 Conflict` with the latest server state; client flags the draft for explicit user resolution rather than silently overwriting.

---

## 6. Key Constraints & Failure Modes

| Constraint                                  | Impact                                                          | Architectural Mitigation                                                                                                                       |
| :------------------------------------------ | :-------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare Workers Free `10ms` CPU time     | Heavy PDF rendering or large JSON transforms could timeout      | Keep API payloads paginated (`<= 50` rows); generate printable PDFs client-side or via lightweight browser print CSS; keep D1 queries indexed  |
| `workerd` PBKDF2 `100,000` iteration cap    | Weakens password stretching below OWASP targets on Workers Free | Replaced passwords with FIDO2/WebAuthn passkeys (`ES256`/`RS256` Web Crypto, `ADR-013`) + 8 single-use 128-bit recovery codes (salted SHA-256) |
| D1 Free `100,000` rows written/day          | Bulk telemetry or noisy polling could exhaust daily write quota | Batch audit/sync writes cleanly; avoid polling loops; use targeted queries                                                                     |
| Web Speech API requires Google cloud online | Kannada `SpeechRecognition` fails offline                       | Never claim offline transcription; fall back to local `MediaRecorder` audio note + icon/number keypad                                          |
