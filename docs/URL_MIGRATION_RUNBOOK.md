# Gahariel — Branded URL Migration & Cutover Runbook

**Current Live Staging Origin:** `https://nirmaan-nexus-staging.nirmaan-api.workers.dev`  
**Target Branded Origin:** `https://gahariel.gahariel-api.workers.dev`  
**Cloudflare Account ID:** `8a07d0efe96bdc62be839eecaaf1e1c4`  
**Expenditure:** `₹0` (no custom domain purchased; uses Cloudflare `workers.dev`)

---

## 1. Account Subdomain Audit (Why Cutover Requires Founder Action)

- In Cloudflare Workers, **`workers.dev` has one account-level subdomain** (`nirmaan-api.workers.dev`).
- Changing `nirmaan-api` -> `gahariel-api` in Cloudflare Dashboard (**Workers & Pages -> Overview -> Change workers.dev subdomain**) immediately moves **all** Workers on account `8a07d0efe96bdc62be839eecaaf1e1c4` from `*.nirmaan-api.workers.dev` to `*.gahariel-api.workers.dev`.
- Currently, only `nirmaan-nexus-staging` is deployed on this account.
- **Preservation Rule:** Do NOT change the account subdomain until:
  1. All pending offline drafts on the old origin have been synced.
  2. Founder has verified their **128-bit single-use recovery codes** are accessible off-device.
  3. A D1 Time Travel checkpoint and logical SQL backup have been taken.

---

## 2. Migration Impact & Safeguards Checklist

| Component                                                                            | Impact of Moving Origin                                                                                                                                                                       | Safe Migration Procedure                                                                                                                                                                                                                                                  |
| :----------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. D1 Database (`nirmaan-nexus-staging`, `155a7f86-fcd1-47dc-923c-4ac494147ed7`)** | **Zero data loss.** `[env.gahariel]` in `apps/api/wrangler.toml` binds to the exact same D1 UUID.                                                                                             | Run `npx wrangler d1 time-travel info nirmaan-nexus-staging --env staging --remote` and `npx wrangler d1 export nirmaan-nexus-staging --env staging --remote --output <private-backup.sql>` before cutover. Apply additive `0019_phase11_worker_trades_completeness.sql`. |
| **2. Worker Config & Secrets**                                                       | `[env.gahariel]` deploys a clean Worker named `gahariel`.                                                                                                                                     | Verify `npx wrangler secret list --name nirmaan-nexus-staging` (currently `[]`; if `TESTER_ACCESS_CODE` or any secret is added for pilot invites, re-set via `npx wrangler secret put <KEY> --env gahariel`).                                                             |
| **3. Canonical User Identities (`users`, `user_contacts`)**                          | Preserved intact in D1 (`user_id`, `tenant_memberships`, `E.164` phones, emails).                                                                                                             | No schema or ID changes required.                                                                                                                                                                                                                                         |
| **4. WebAuthn `RP_ID` & `EXPECTED_ORIGIN`**                                          | **Critical:** Passkeys are cryptographically bound to `RP_ID`. Passkeys enrolled on `nirmaan-nexus-staging.nirmaan-api.workers.dev` will NOT validate on `gahariel.gahariel-api.workers.dev`. | `[env.gahariel.vars]` sets `RP_ID = "gahariel.gahariel-api.workers.dev"` and `EXPECTED_ORIGIN = "https://gahariel.gahariel-api.workers.dev"`.                                                                                                                             |
| **5. Secure Passkey Re-Enrollment**                                                  | Founder & pilot users must enroll a new passkey on `https://gahariel.gahariel-api.workers.dev`.                                                                                               | Use **Recover Account** (`/recover`) with a valid 128-bit recovery code -> enroll new device passkey -> generate & save fresh recovery codes.                                                                                                                             |
| **6. Recovery Mechanisms**                                                           | Existing recovery codes in `recovery_codes` remain valid across the origin change because they are salted SHA-256 hashes in D1, not origin-bound.                                             | Confirm at least 2 unused recovery codes exist for founder before cutover.                                                                                                                                                                                                |
| **7. Offline Drafts & IndexedDB**                                                    | IndexedDB (`nirmaan_nexus_v1_<hash>`) is strictly origin-scoped by the browser.                                                                                                               | Before switching, open the old origin, inspect `OfflineOutboxPanel`, and wait for **0 pending mutations**.                                                                                                                                                                |
| **8. PWA & Service Worker (`sw.js`)**                                                | Old installed PWA remains bound to old origin.                                                                                                                                                | Uninstall old staging PWA shortcut; install the signed **Gahariel Android App (`Gahariel.apk`, `com.gahariel.app`)** or install PWA from the new origin.                                                                                                                  |
| **9. Invitations & Shared Links**                                                    | Invitations store opaque `invite_token`s in D1 (`invitations` table).                                                                                                                         | Newly generated invite/profile links use `window.location.origin` / `EXPECTED_ORIGIN`, so all links created on the new origin point to `https://gahariel.gahariel-api.workers.dev`.                                                                                       |
| **10. Rollback Procedure**                                                           | Instant revert without data loss.                                                                                                                                                             | 1) Revert `workers.dev` subdomain back to `nirmaan-api` in Cloudflare Dashboard. 2) Re-deploy `[env.staging]` (`npx wrangler deploy --env staging`). 3) If needed, restore D1 via `wrangler d1 time-travel restore`.                                                      |

---

## 3. Exact Cutover Sequence (Founder-Executed)

1. Take D1 Time Travel checkpoint + off-repo SQL export.
2. Apply migration `0019_phase11_worker_trades_completeness.sql` (`npx wrangler d1 migrations apply nirmaan-nexus-staging --env staging --remote`).
3. Verify `[env.staging]` works with `0019` and `/.well-known/assetlinks.json`.
4. In Cloudflare Dashboard -> **Workers & Pages -> Overview -> Change workers.dev subdomain** -> set to `gahariel-api` (if available).
5. Deploy `[env.gahariel]`: `pnpm --filter @gahariel/api exec wrangler deploy --env gahariel`.
6. Open `https://gahariel.gahariel-api.workers.dev/recover`, sign in with recovery code, enroll new passkey, and verify `/api/v1/health`, `/api/v1/version`, and `/.well-known/assetlinks.json`.
7. Rebuild `Gahariel.apk` & `Gahariel.aab` with `origin = "https://gahariel.gahariel-api.workers.dev"` (if built prior to cutover against staging).
