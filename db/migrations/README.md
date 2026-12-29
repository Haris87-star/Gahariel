# Database Migrations

Authoritative SQLite / Cloudflare D1 schema migrations (`0001` through `0019`):

- `0001_init.sql` — 39 core multi-tenant construction, contract, ScopeLock, ledger, media, voice, passport, and audit tables (`docs/DATABASE_SCHEMA.md`).
- `0002_phase2_auth_and_guards.sql` — WebAuthn passkeys, challenges, recovery codes, rate limits, founder bootstrap lock, and atomic D1 batch concurrency guards.
- `0003`–`0019` — Phase 3–11 contractor core, ScopeLock, ProfitGuard, ClientConnect, LeadConnect, Workforce/MaterialPulse, VoiceOS, Supplier/Saturday Accounts, Building Intelligence, HiddenWorks/BuildingLife, Commercial/Offline Sync/OTP/Privacy, Lifecycle, and Complete 27-Trade Catalogue.

## Local Application

Use the idempotent launcher (checks and applies pending **local** migrations automatically to `%USERPROFILE%\.gahariel-local-qa\d1-state` outside OneDrive):

```powershell
pnpm api:start
```

Or run manually against an explicit local persistence directory:

```powershell
pnpm --filter @gahariel/api exec wrangler d1 migrations list nirmaan-nexus-local --local --persist-to "$env:USERPROFILE\.gahariel-local-qa\d1-state"
pnpm --filter @gahariel/api exec wrangler d1 migrations apply nirmaan-nexus-local --local --persist-to "$env:USERPROFILE\.gahariel-local-qa\d1-state"
```

See [`docs/LOCAL_DEV.md`](../../docs/LOCAL_DEV.md) for the full Windows PowerShell workflow.
