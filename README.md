# Gahariel

**Intelligence. Integrity. Infinity.** · **The Art of Building Better.** _(Growth with Harmony. Success with Integrity.)_

Gahariel (Kannada: **ಗಹಾರಿಯೆಲ್**, formerly Nirmaan Nexus; repository `Haris87-star/Gahariel`, workspace `@gahariel/*`, API service `gahariel-api`; see [RESIDUAL_LEGACY_INVENTORY.md](docs/RESIDUAL_LEGACY_INVENTORY.md) for temporarily retained Cloudflare/storage compatibility identifiers) is a multi-tenant, Kannada-first, voice-enabled Construction Operating System built for residential and commercial building contractors, their customers, site engineers, supervisors, workers, subcontractors, suppliers, and accountants.

> **Current Stage:** Phase 10 — Security Hardening, Financial Integrity, Anti-Cloning, Reliability & Performance Optimization (`0.10.0-phase10`).
> `STORAGE_MODE = 'deferred'`, `REGISTRATION_MODE = 'restricted'`, Kannada (`kn`) & English (`en`) only.

---

## Local Development (Windows PowerShell)

Prerequisites: `Node.js >= 24.0.0`, `pnpm >= 11.0.0`, `Git`.

```powershell
# 1. Install workspace dependencies
pnpm install

# 2. Start local Frontend (http://127.0.0.1:5173) + Worker API (http://127.0.0.1:8787)
pnpm dev

# 3. Verification commands
pnpm typecheck
pnpm lint
pnpm build
pnpm test
pnpm test:e2e
```

Local URLs:

- Frontend Web App: `http://127.0.0.1:5173`
- Worker API Health: `http://127.0.0.1:8787/api/v1/health`
- Worker API Version: `http://127.0.0.1:8787/api/v1/version`
- Visual Audit Screenshots (local only, gitignored): `qa-artifacts/phase-1/`

---

## Core Design Principles

1. **Literacy-Independent Operation (VoiceOS):** Designed from day one so contractors and site workers who cannot read or write comfortably can record expenses, attendance, and progress via spoken Kannada (`kn-IN`), English, photo-driven site selection, and large audio-confirmed controls.
2. **Imperial Noir Luxury Identity:** Architectural black (`#101113`), graphite (`#242528`), brushed bronze (`#C6A477`), pearl ivory (`#F1EDE6`), and platinum grey (`#929395`), paired with a mandatory high-contrast accessibility mode.
3. **Deterministic Financial & Contractual Integrity:**
   - **ScopeLock:** 11-state versioned change-order workflow preventing duplicate charges, preserving append-only contract versions, and computing itemized settlement impacts.
   - **ProfitGuard:** Exact integer-paise (`1 INR = 100 paise`) financial engine separating estimates from actuals, committed costs, cash received, and liabilities.
4. **Offline-First & Low-End Device Ready:** Local IndexedDB/Dexie draft queue with idempotency keys, retry backoff, and strict rule that financial/contractual approvals finalize only upon server confirmation.
5. **Zero-Additional-Investment Cloud Architecture:** Modular monolith on Cloudflare Workers (Static Assets + Hono API), Cloudflare D1 (SQLite), and R2 object storage (subject to payment-method verification decision; see [Cloud Deployment](docs/CLOUD_DEPLOYMENT.md)).

---

## Planned Repository Structure

```text
Gahariel/
├── AGENTS.md                        # Persistent engineering rules for all implementation sessions
├── README.md                        # Project overview and documentation index
├── .gitignore
├── package.json                     # pnpm workspace root (Phase 1)
├── pnpm-workspace.yaml              # Monorepo workspaces (Phase 1)
├── apps/
│   ├── web/                         # React + TypeScript + Vite + Tailwind + Motion + Dexie PWA (Phase 1+)
│   └── api/                         # Cloudflare Worker + Hono + Zod + D1 + R2 API (Phase 1+)
├── packages/
│   ├── domain/                      # Pure TypeScript domain engines: ScopeLock, ProfitGuard, Dependency DAG, Voice parser
│   ├── schemas/                     # Shared Zod validation schemas, enums, error codes, RBAC matrix
│   └── ui/                          # Imperial Noir tokens, NN monogram, locally bundled fonts, accessible primitives
├── db/
│   ├── migrations/                  # Ordered D1 SQLite schema migrations
│   └── seeds/                       # Strictly fictional isolated test fixtures
├── tests/
│   ├── integration/                 # API + D1 + cross-tenant isolation tests
│   └── e2e/                         # Playwright mobile, accessibility, and offline-sync suites
├── infra/
│   ├── wrangler.toml                # Cloudflare Worker, D1, and R2 configuration template
│   └── .github/workflows/           # CI/CD pipelines (lint, typecheck, test, deploy)
└── docs/                            # Phase 0 Architecture & Product Specifications
```

---

## Documentation Index

| Document                                                   | Purpose                                                                                           |
| :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------ |
| [AGENTS.md](AGENTS.md)                                     | Non-negotiable engineering, security, verification, and scope rules for AI & human developers     |
| [Product Requirements](docs/PRODUCT_REQUIREMENTS.md)       | Vision, personas, 20 integrated modules, P0/P1/P2 scope, functional & non-functional requirements |
| [System Architecture](docs/SYSTEM_ARCHITECTURE.md)         | Modular monolith topology, monorepo boundaries, data flows, failure modes                         |
| [Database Schema](docs/DATABASE_SCHEMA.md)                 | Multi-tenant SQLite/D1 tables, integer-paise columns, indexes, integrity constraints              |
| [API Specification](docs/API_SPECIFICATION.md)             | REST/JSON Hono endpoints, idempotency, pagination, error schema, auth headers                     |
| [Role & Permission Matrix](docs/ROLE_PERMISSION_MATRIX.md) | 8 roles, resource-level & project-level RBAC, data-redaction boundaries                           |
| [Business Rules](docs/BUSINESS_RULES.md)                   | Core construction domain invariants, dependency rules, overrides, audit rules                     |
| [ScopeLock Specification](docs/SCOPELOCK_SPECIFICATION.md) | 11-state change-order FSM, transition matrix, settlement math, append-only contracts              |
| [Financial Engine](docs/FINANCIAL_ENGINE.md)               | ProfitGuard deterministic integer-paise formulas, estimates vs actuals, GST, rounding             |
| [VoiceOS Specification](docs/VOICEOS_SPECIFICATION.md)     | Kannada/English voice UX, prerecorded audio, noisy-site fallback, privacy & retention             |
| [Design System](docs/DESIGN_SYSTEM.md)                     | Imperial Noir tokens, typography, NN monogram, luxury rules, high-contrast mode                   |
| [Screen Inventory](docs/SCREEN_INVENTORY.md)               | Public, Contractor, Customer, Worker, Supervisor, Supplier, Accountant & Admin routes             |
| [Security & Privacy](docs/SECURITY_PRIVACY.md)             | Auth, PBKDF2-100k limit, tenant isolation, file uploads, Indian compliance questions              |
| [Offline Sync](docs/OFFLINE_SYNC.md)                       | Dexie IndexedDB schema, mutation outbox, conflict detection, shared-device logout wipe            |
| [Cloud Deployment](docs/CLOUD_DEPLOYMENT.md)               | Cloudflare/Resend/GitHub free-tier analysis, commercial terms, backups, rollback                  |
| [Testing Strategy](docs/TESTING_STRATEGY.md)               | Unit, financial, cross-tenant negative tests, offline sync, accessibility & release gate          |
| [Implementation Roadmap](docs/IMPLEMENTATION_ROADMAP.md)   | Phases 0–11, Dec 25 feasibility assessment, P0/P1/P2 critical path                                |
| [Acceptance Criteria](docs/ACCEPTANCE_CRITERIA.md)         | Measurable pass/fail verification criteria per phase and core workflow                            |
| [Risk Register](docs/RISK_REGISTER.md)                     | Technical, schedule, budget, literacy, and legal risks with mitigations                           |
| [Decision Log](docs/DECISION_LOG.md)                       | Architectural Decision Records (ADRs) and open questions                                          |
| [Progress](docs/PROGRESS.md)                               | Truthful, verified phase tracker                                                                  |
