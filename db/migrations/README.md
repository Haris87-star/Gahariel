# Database Migrations

Authoritative SQLite / Cloudflare D1 schema migrations:

- `0001_init.sql` — 39 core multi-tenant construction, contract, ScopeLock, ledger, media, voice, passport, and audit tables (`docs/DATABASE_SCHEMA.md`).
- `0002_phase2_auth_and_guards.sql` — 7 WebAuthn passkey, challenge, recovery code, rate-limit, founder bootstrap lock, and atomic D1 batch concurrency guard tables + SQLite `RAISE(ABORT)` triggers (46 total tables).

Apply locally in order:

```powershell
pnpm --filter @gahariel/api exec wrangler d1 migrations apply nirmaan-nexus-local --local
```
