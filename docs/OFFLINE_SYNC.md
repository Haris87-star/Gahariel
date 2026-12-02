# Offline-First & Synchronization Specification

Construction sites in Bengaluru basements, outer layouts, and peri-urban areas frequently lose cellular data. Nirmaan Nexus provides reliable offline drafting and safe synchronization without misleading users about unconfirmed approvals.

---

## 1. Local Storage Architecture (IndexedDB via Dexie.js)

Database name: `nirmaan_nexus_v1_<user_id_hash>` (partitioned by user so switching accounts never mixes drafts).

### Object Stores

1. `cached_read_models`: Read-only snapshots of assigned `projects`, `contracts`, `work_tasks`, and `workers` with `cached_at` timestamp (max age indicator displayed when offline).
2. `outbox_mutations`:
   - `local_id` (auto-increment)
   - `client_mutation_id` (UUIDv4 — sent as `Idempotency-Key`)
   - `tenant_id`, `project_id`, `user_id`
   - `entity_type` (`expense` | `attendance` | `voice_draft` | `site_photo` | `task_progress`)
   - `endpoint`, `method`, `payload_json`, `expected_version`
   - `status` (`queued` | `syncing` | `failed_retryable` | `conflict` | `synced`)
   - `attempt_count`, `next_retry_at`, `last_error`, `created_at`
3. `offline_blobs`: Compressed JPEG images (`<= 500 KB` client-side canvas compression for site photos) and `MediaRecorder` voice clips (`<= 2 MB`), referenced by `outbox_mutations`.

---

## 2. Strict Boundary: What Can vs. Cannot Finalize Offline

| Action                                                                    | Offline Capability           | Displayed Status                                                        |
| :------------------------------------------------------------------------ | :--------------------------- | :---------------------------------------------------------------------- |
| Draft Expense / Attendance / Voice Note                                   | Allowed locally              | **"Saved on phone — waiting for internet"** (Amber badge)               |
| Capture Site Photo / HiddenWorks Photo                                    | Allowed locally (compressed) | **"Photo queued on phone"**                                             |
| View Cached Contract / Quotation / Balance                                | Read-only cache              | Shows **"Last updated at <time> (Offline)"** banner                     |
| **Approve Quotation / Sign Contract**                                     | **Blocked offline**          | Disabled with clear message: _"Internet required to confirm agreement"_ |
| **ScopeLock `contractor_approved` / `customer_approved` / `implemented`** | **Blocked offline**          | Financial & contractual approvals NEVER appear finalized offline        |
| **Record Customer Cash/UPI Payment Receipt**                              | Draft only (optional P1)     | Never shown as settled receipt until server `201` confirmation          |

---

## 3. Sync Engine, Backoff & Conflict Detection

1. **Trigger Events:** App boot, `window.addEventListener('online')`, periodic foreground heartbeat (every 60s when dirty items exist), and manual "Sync Now" button.
2. **Sequential Replay:** Mutations replay FIFO per `(tenant_id, project_id)` to preserve ordering (e.g., upload photo blob first -> attach `media_asset_id` -> submit expense).
3. **Exponential Backoff:** On `5xx` or network error: `5s -> 15s -> 45s -> 2m -> 5m` (with jitter), max 10 automatic retries before marking `needs_attention`.
4. **Idempotency & Duplicate Prevention:** Server records `client_mutation_id` in `idempotency_keys`; retries return original `201` cleanly without duplicate rows.
5. **Conflict Resolution (`409 VERSION_CONFLICT`):** If another user updated the target entity on the server while offline, mutation moves to `conflict` state and surfaces a side-by-side prompt ("Server updated by X — Keep Server / Re-apply Draft") rather than silent last-write-wins overwrite.
6. **Restart Recovery:** In-flight `syncing` rows older than 60s on app boot automatically reset to `queued` so browser crashes mid-sync never strand drafts.

---

## 4. Shared-Device Security & Logout Cleanup

Contractors and site supervisors frequently hand phones to maistris or share tablets:

- **Explicit Logout Wipe:** Clicking Logout executes:
  1. `POST /api/v1/auth/logout` (best-effort if online; always clears local session state)
  2. Deletes user's `nirmaan_nexus_v1_*` Dexie IndexedDB database (`Dexie.delete(...)`)
  3. Purges private `/api/*` entries from Service Worker `caches`
  4. Resets in-memory React state & redirects to `/login`.
- **Unsynced Warning:** If `outbox_mutations` has unsynced items at logout time, UI warns the user in Kannada & English: _"X unsynced entries on this phone will be lost if you log out now. Sync first or confirm erase."_
