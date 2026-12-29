# Local Development & Isolated QA Workflow (Windows PowerShell)

Gahariel uses a single idempotent local Worker launcher ([`scripts/local-worker.mjs`](../scripts/local-worker.mjs)) so local API startup, D1 isolation, migration checks, readiness probes, and clean shutdown are repeatable without editing `auth.ts` or leaving orphaned `workerd.exe` processes.

## Root Principles

- **Default `wrangler.toml` stays fail-closed:** `APP_ENV = "development"`, `REGISTRATION_MODE = "restricted"`, local D1 placeholder `nirmaan-nexus-local` (`00000000-0000-0000-0000-000000000001`). The launcher refuses to run if those safety assertions fail.
- **Persistent local D1 lives outside OneDrive:** `%USERPROFILE%\.gahariel-local-qa\d1-state` (override with `--persist-to <dir>` or `$env:GAHARIEL_LOCAL_D1_DIR`). Keeping SQLite files outside OneDrive avoids file-watcher `EPERM` errors and WAL/SHM sync corruption.
- **No `cmd.exe` wrapper:** Wrangler is spawned directly via Node with tracked PIDs and `worker-state.json` under `%USERPROFILE%\.gahariel-local-qa\`, so `stop` cleanly tears down the full verified process tree without touching unrelated processes.
- **No hardcoded test bypasses:** `apps/api/src/routes/auth.ts` preserves all WebAuthn, CSRF, session, RBAC, and tenant-isolation checks. Tampered/invalid WebAuthn challenges return HTTP `401`.

## Exact Windows PowerShell Commands

### Start local Worker (idempotent, background)

```powershell
pnpm api:start
```

Running `pnpm api:start` a second time detects the existing Gahariel Worker, verifies `/api/v1/health`, and exits `0` without spawning a duplicate.

In environments whose command runner uses a Windows Job Object to clean up child processes when a command exits, run attached instead:

```powershell
pnpm api:start -- --foreground
```

### Start local Worker for physical Android LAN QA (`0.0.0.0:8787`)

```powershell
pnpm api:start -- --lan
```

Use the printed LAN URL (for example `http://<LAN-IP>:8787`) when building `com.gahariel.app.qa`. Release builds stay HTTPS-only.

### Check status & health probes

```powershell
pnpm api:status
```

### Restart cleanly (for example to switch bind mode)

```powershell
pnpm api:restart
pnpm api:restart -- --lan
```

### Stop cleanly (verified ownership only)

```powershell
pnpm api:stop
```

### Start full web + API stack (`http://localhost:5173` + `http://127.0.0.1:8787`)

```powershell
pnpm dev
```

`pnpm dev` ensures the local Worker is up (reusing an existing one if already running), starts Vite with `/api` proxied to `http://127.0.0.1:8787`, and on `Ctrl+C` stops Vite (plus the Worker only if `pnpm dev` started it).

## Ephemeral `.dev.vars` for Local QA Registration

Do **not** commit `.dev.vars` or leave static test secrets behind. Because `REGISTRATION_MODE = "restricted"` is preserved by default, interactive local registration requires one of:

1. Copy `apps/api/.dev.vars.example` to ignored `apps/api/.dev.vars` strictly on your local machine with a generated SHA-256 hash:
   ```powershell
   $code = -join ((1..24) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
   $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($code))).Replace('-','').ToLower()
   Set-Content -Path apps/api/.dev.vars -Value "TESTER_ACCESS_CODE_SHA256=$hash"
   ```
   Remove `apps/api/.dev.vars` after your QA session (`Remove-Item apps/api/.dev.vars`).
2. Or run automated Vitest suites (`tests/integration/webauthn-error-mapping.test.ts`, `tests/integration/mobile-parity-contract.test.ts`), which inject isolated ephemeral `TESTER_ACCESS_CODE_SHA256` bindings and temporary D1 directories in memory without creating `.dev.vars`.

## Migrations

`local-worker.mjs` checks `wrangler d1 migrations list nirmaan-nexus-local --local --persist-to <dir>` and applies pending **local** migrations automatically with `--local --force`. To skip automatic migration apply:

```powershell
pnpm api:start -- --no-migrate
```

## Notes & Troubleshooting

- **OneDrive watcher warning:** `Assets directory watcher encountered an error ... EPERM` only affects hot-reloading of `apps/web/dist` when served by Wrangler directly; `/api/*` and Vite (`localhost:5173`) are unaffected.
- **Port 8787 occupied by another app:** The launcher prints the owning PID and command line and exits non-zero without killing it. Use `--port <other>` or stop the other process manually.
- **Logs:** Background Worker logs live at `%USERPROFILE%\.gahariel-local-qa\logs\worker.log`.
- **Android release lint / JDK:** Android Gradle Plugin `9.3.1` runs Lint detectors that call Java 21's `List.removeLast()`. Keep JDK 21 installed for full `lintVitalAnalyzeRelease` validation during `flutter build apk --release`.
