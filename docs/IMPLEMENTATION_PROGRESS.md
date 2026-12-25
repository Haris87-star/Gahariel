# Gahariel — Phase B & C Implementation Progress

> **Base Commit:** `70b26fb01bd759387c99fa50c74dab21d3e351c9` (`develop`)
> **Design Direction:** `docs/REFERENCE_ANALYSIS.md` — Imperial Noir (`#101113`, `#242528`, `#C6A477`, `#F1EDE6`, `#929395`), Architectural Ivory light theme, locally bundled `Manrope` / `Cormorant Garamond` / `Noto Sans Kannada`, calm tonal surfaces, tabular `₹` formatting, and the **7 Mandatory App States** (_Empty, Loading/Skeleton, Error/Retry, Success, Disabled, Offline preserving cached data_).

---

## 1. Implementation Order

1. **Batch 1 (Highest-Priority Contractor Core — Flutter):** `ProjectDetailScreen` (done), `ContractorWorkspaceScreen`, `LabourScreen`, `FinanceOverviewScreen`.
2. **Batch 2 (Remaining Contractor Workflows — Flutter):** `CustomersLeadsScreen`, `AttendanceSheet`, `SuppliersSheet`, `QuotesScopeLockScreen`, `SimpleModeScreen`.
3. **Batch 3 (All Roles & Auth — Flutter):** `all_role_workspaces.dart`, `role_shell.dart`, `auth_screens.dart`, `utility_screens.dart`.
4. **Batch 4 (Authenticated Web Workspaces):** Contractor pages, Customer pages, Role workspaces, Founder Command Centre, Auth pages.
5. **Batch 5 (Phase C — Public Website):** `PublicLandingPage.tsx`, `FounderVisionPage.tsx`, `InstallGuidePage.tsx`, `PublicBusinessProfilePage.tsx`, `SystemStatusPage.tsx`.
6. **Phase D (Quality Gate):** `flutter test`, `pnpm --filter @gahariel/web build`, regression checks, Vivo V2348 physical-device verification where authorized.

---

## 2. Flutter Screen Checklist (13 Files)

| #   | File                                               | Role Scope                                                | 7-State / Design Rollout                                                                    | Status                       |
| --- | -------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------- |
| 1   | `features/contractor/project_detail_screen.dart`   | Contractor / Supervisor / Manager                         | `GaharielSkeletonCard` + `GaharielErrorState` + `_hasLoadedOnce` scroll-preserve            | `DONE` (`70b26fb`)           |
| 2   | `features/workspaces/contractor_workspace.dart`    | Contractor / Owner                                        | `GaharielSkeletonCard` + `GaharielEmptyState` + `GaharielErrorState`                        | `DONE` (Batch 1)             |
| 3   | `features/contractor/labour_screen.dart`           | Contractor / Manager                                      | Modal `AddWorkerSheet` (`_LabourTab` in `contractor_workspace.dart` updated)                | `DONE` (Batch 1)             |
| 4   | `features/contractor/finance_screens.dart`         | Contractor / Accountant                                   | `GaharielSkeletonCard` + `GaharielErrorState`                                               | `DONE` (Batch 1)             |
| 5   | `features/contractor/customers_leads_screen.dart`  | Contractor / Owner                                        | `GaharielSkeletonCard` + `GaharielEmptyState`                                               | `DONE` (Batch 2)             |
| 6   | `features/contractor/attendance_sheet.dart`        | Contractor / Supervisor                                   | `GaharielSkeletonCard` + `GaharielEmptyState`                                               | `DONE` (Batch 2)             |
| 7   | `features/contractor/suppliers_sheet.dart`         | Contractor / Accountant                                   | `GaharielSkeletonCard` + `GaharielErrorState` + `GaharielEmptyState`                        | `DONE` (Batch 2)             |
| 8   | `features/contractor/quotes_scopelock_screen.dart` | Contractor / Owner                                        | `GaharielSkeletonCard`                                                                      | `DONE` (Batch 2)             |
| 9   | `features/contractor/simple_mode_screen.dart`      | Contractor / Non-literate                                 | VoiceOS `v0.12.10` dictation + duplicate guard (`93ea786`)                                  | `DONE (Acoustic KN BLOCKED)` |
| 10  | `features/workspaces/all_role_workspaces.dart`     | Customer, Worker, Supervisor, Supplier, Accountant, Admin | `GaharielSkeletonCard` + `GaharielEmptyState` + `GaharielErrorState` + `humanizeStatus` fix | `DONE` (Batch 3)             |
| 11  | `features/workspaces/role_shell.dart`              | All roles                                                 | Shared shell preserved                                                                      | `DONE`                       |
| 12  | `features/auth/auth_screens.dart`                  | Public / Auth                                             | Editorial GH auth layout preserved                                                          | `DONE`                       |
| 13  | `features/settings/utility_screens.dart`           | All roles                                                 | `GaharielSkeletonCard` + `GaharielEmptyState`                                               | `DONE` (Batch 3)             |

---

## 3. Authenticated & Public Web Route Checklist (48 Files)

### A. Reusable Foundation

- `apps/web/src/components/AppStateViews.tsx` (`EmptyStateCard`, `SkeletonCard`, `OfflineNoticeBanner`, `ErrorStateCard`) — **`DONE` (`70b26fb`)**

### B. Contractor Workspaces (14 Files)

- `ContractorWorkspacePage.tsx`, `ContractorProjectDetailPage.tsx`, `ContractorLabourPage.tsx`, `ContractorExpensesPaymentsPage.tsx`, `SaturdayAccountsPage.tsx`, `ContractorCustomersPage.tsx`, `ContractorLeadConnectPage.tsx`, `ContractorProfitGuardPage.tsx`, `ContractorQuotesContractsPage.tsx`, `ContractorScopeLockPage.tsx`, `ContractorSimpleGuidedFlows.tsx`, `ContractorStudioBidsPanel.tsx`, `ContractorNav.tsx`, `VoiceOSPage.tsx` — **`PENDING`**

### C. Customer, Worker, Supervisor, Supplier, Accountant, Admin & Shared App (16 Files)

- `CustomerWorkspacePages.tsx`, `RoleWorkspacePages.tsx`, `Phase6RoleWorkspaces.tsx`, `Phase6MaterialPulsePanel.tsx`, `Phase6WorkforcePanels.tsx`, `ProjectIntelligencePage.tsx`, `ProjectLifecyclePanel.tsx`, `BuildingPassportPage.tsx`, `DocumentExportCentrePage.tsx`, `CommercialPrivacyHubPage.tsx`, `NotificationsPage.tsx`, `SecuritySettingsPage.tsx`, `WorkspaceHubPage.tsx`, `FounderCommandCentrePage.tsx`, `FounderPhase9Controls.tsx`, `AppShellGuards.tsx` — **`PENDING`**

### D. Auth & Role Shells (13 Files)

- `auth/AuthPageShell.tsx`, `auth/LoginPage.tsx`, `auth/RegisterPage.tsx`, `auth/RecoverPage.tsx`, `auth/InviteAcceptPage.tsx`, `auth/FounderSetupPage.tsx`, `auth/SecurityPages.tsx`, `shells/ContractorShell.tsx`, `shells/ContractorSimplifiedShell.tsx`, `shells/CustomerShell.tsx`, `shells/EcosystemRoleShells.tsx`, `shells/RoleShellLayout.tsx`, `shells/ProductionBlockedPage.tsx` — **`PENDING`**

### E. Public Website — Phase C (5 Files)

- `PublicLandingPage.tsx`, `FounderVisionPage.tsx`, `InstallGuidePage.tsx` (`v0.12.10` link fix done in `70b26fb`), `PublicBusinessProfilePage.tsx`, `SystemStatusPage.tsx` — **`PENDING`**
