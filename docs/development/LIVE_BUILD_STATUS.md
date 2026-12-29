# Gahariel — Live Build Status

Updated: 2026-12-27 (Local Development Session — Production Untouched)

## Running Local Services (Persistent Daemons)

| Service                                      | URL                     | Backing Store                                                                               | Status   |
| -------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------- | -------- |
| **Cloudflare Worker API (local)**            | `http://127.0.0.1:8787` | Isolated local D1 (`C:\Users\Harish\.gahariel-local-qa\d1-state`, migrations `0001`–`0021`) | RUNNING  |
| **Web Frontend (Vite HMR)**                  | `http://localhost:5173` | Proxied to `http://127.0.0.1:8787`                                                          | RUNNING  |
| **Flutter Development Preview (Web target)** | `http://127.0.0.1:5180` | **Flutter Web Preview — NOT native Android** (Vivo `V2348` intentionally untouched)         | STARTING |

## Visible Browser Tabs

- **Tab 1 — Public Website:** `http://localhost:5173/` (also check `/about`, `/install`)
- **Tab 2 — Web Application / Auth:** `http://localhost:5173/login` (safe local test account: `cw-a-1798305899803@example.com` — fictional data only)
- **Tab 3 — Flutter Web Preview:** `http://127.0.0.1:5180/` (clearly labelled browser simulation, NOT physical Android verification)

## Module Status Ledger

| Module                                     | Current State                                         | Preview Route                                    | Notes                                                                              |
| ------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Public Website (`/`, `/about`, `/install`) | VISUALLY INSPECTED                                    | `http://localhost:5173/`                         | Server-driven EN/KN registration note implemented (`open`/`restricted`/`disabled`) |
| Email + Password Auth + Passkey + Recovery | AUTOMATED-TESTED / VISUALLY INSPECTED                 | `http://localhost:5173/login`                    | `160/160` Vitest + live local E2E; live Brevo recovery untested locally            |
| 30-Day Card-Free Trial Onboarding          | VISUALLY INSPECTED (Web) / AUTOMATED-TESTED (Flutter) | `http://localhost:5173/app/contractor`           | Explicit confirmation, EN/KN, shared `EntitlementSnapshot` on Flutter              |
| Contractor Workspace / Sites               | VISUALLY INSPECTED                                    | `http://localhost:5173/app/contractor`           | Real local D1 site `IND-99803 Indiranagar Villa`                                   |
| Customers & Leads                          | VISUALLY INSPECTED                                    | `http://localhost:5173/app/contractor/customers` | `Ananya Sharma` persisted & tenant-isolated                                        |
| Labour, Trades & Attendance                | AUTOMATED-TESTED                                      | `http://localhost:5173/app/contractor/labour`    | `Manjunath Mason` (`mason` + `tile_worker`), `GET /api/v1/attendance` verified     |
| Finance & ProfitGuard                      | VISUALLY INSPECTED                                    | `http://localhost:5173/app/contractor/money`     | Reconciles `₹50,000` / `₹20,000` / `₹900` → `₹20,900` actual cost                  |
| Saturday Accounts                          | AUTOMATED-TESTED                                      | `GET /api/v1/accounts/saturday-summary`          | EN/KN spoken summaries verified                                                    |
| Suppliers & Purchase Orders                | AUTOMATED-TESTED                                      | `http://localhost:5173/app/contractor/money`     | Create/list/statement + PO create/list verified (`PATCH /suppliers/:id` pending)   |
| Quotations, Contracts & ScopeLock          | AUTOMATED-TESTED                                      | `http://localhost:5173/app/contractor/quotes`    | Create/list/get/update quotes + create/list contracts + ScopeLock list verified    |
| VoiceOS / Simple Mode                      | VISUALLY INSPECTED                                    | `http://localhost:5173/app/contractor/simple`    | EN/KN shorthand verified live (`record_expense`); mic requires physical device     |
| Physical Android (`V2348`)                 | BLOCKED (No Install Approved)                         | `10BE8X145P00238` detected                       | Intentionally untouched — awaiting explicit approval before any APK install        |

## Next Action

1. Confirm tabs 1–3 are visibly open in Google Chrome on the desktop.
2. Implement `PATCH /api/v1/suppliers/:id` (edit supplier name/phone/notes) with Zod validation & tenant isolation, then show it live in Tab 2.
