# Gahariel Visual Quality Ledger

Baseline captured: 2026-12-27 (Headless local Chrome against live `localhost:5173` + `127.0.0.1:8787`, no external browser launched).

## Status Legend
`NOT STARTED` | `AUDITED` | `IMPLEMENTED` | `SCREENSHOT VERIFIED` | `ACCEPTED`

## Web Visual Baseline Inventory

| Screen / Route | Baseline Screenshot | Identified Visual / UX Problems | Status |
| --- | --- | --- | --- |
| Public Homepage (`/`, desktop & 390px) | `visual_baseline/01-home-desktop.png`, `02-home-mobile.png` | Replaced lingering pilot-era copy in EN & KN (`voiceHonestNote`, `faqs[0]`, `faqs[3]`, `footerDisclaimer`) while preserving server-driven registration note (`pilotCount: 0`). Verified in `visual_after/01-home-desktop.png`, `02-home-mobile.png`. | `SCREENSHOT VERIFIED` |
| Login & Register (`/login`, `/register`) | `visual_baseline/03-login-desktop.png`, `04-register-desktop.png` | Clean Imperial Noir form; small `#C6A477` links on `#17181B`/`#242528` card background need formal WCAG 2.2 AA contrast verification; Kannada register tab wraps to 2 lines at `390px`. | `AUDITED` |
| Contractor Workspace (`/app/contractor`, desktop & 390px) | `visual_baseline/05-contractor-desktop.png`, `06-contractor-mobile.png` | Fixed `390px` bottom nav labels (`Operations`, `Clients`, `Money`, `Simple`), replaced clipped mobile `Construction Sites` table with unclipped stacked rows (`scrollWidth: 390 === innerWidth: 390`), and removed redundant 4-chip shortcut bar. Verified in `visual_after/05-contractor-desktop.png`, `06-contractor-mobile.png`. | `SCREENSHOT VERIFIED` |
| Crew, Attendance & Wages (`/app/contractor/labour`) | `visual_baseline/07-labour-desktop.png` | Reorganized `Add Worker to Directory` into a clean 4-column primary row (unclipped `Default Site`) + full-width expandable `Additional Skills` chips. Verified in `visual_after/07-labour-desktop.png`. | `SCREENSHOT VERIFIED` |
| Money & Profit (`/app/contractor/money`) | `visual_baseline/08-money-desktop.png` | Financial figures reconcile accurately (`₹20,900`), clean empty-estimate guard; sub-navigation requires clicking secondary header buttons (`Saturday Accounts & Suppliers`, `Open ScopeLock`) instead of clear module hierarchy. | `AUDITED` |
| Saturday Accounts | `visual_baseline/09-saturday-desktop.png` | `/app/contractor/saturday` is not a registered route (fell back to `PublicLandingPage` — actual route path is under `ContractorNav`/Money). | `AUDITED` |
| Itemized Quotations (`/app/contractor/quotes`) | `visual_baseline/10-quotes-desktop.png` | Clean table & form; bottom two accordions (`Competitive Quotes & Standalone Tenders`, `Document Studio Reusable Templates`) add dense secondary scaffolding below a long form. | `AUDITED` |
| ScopeLock (`/app/contractor/scopelock`) | `visual_baseline/11-scopelock-desktop.png` | Applied progressive disclosure: surfaced `Original Work Value (₹)` + `Revised Work Value (₹)` and moved 8 secondary cost/tax fields into an expandable `Detailed Cost, Material & Tax Breakdown (Optional)` section. Verified in `visual_after/11-scopelock-desktop.png`. | `SCREENSHOT VERIFIED` |
| Customers (`/app/contractor/customers`) | `visual_baseline/12-customers-desktop.png` | Clean customer directory & create form; functional and clear. | `AUDITED` |
| Project Detail (`/app/contractor/projects/:id`) | `visual_baseline/13-project-detail-desktop.png` | **Root-cause fix + progressive disclosure:** Fixed `apps/api/src/routes/phase11-lifecycle.ts` so `Financial Closure` (`Customer due`) filters `contract_stage IN ('issued','accepted_in_app','externally_agreed')` matching `Site Financial Separation` (`Cust. Balance: ₹0` == `Customer due: ₹0`). Grouped 9 shortcut pills into 4 primary actions + `More Site Tools`, and organized 8 stacked panels into 3 sub-tabs (`Milestones & Client Updates`, `Materials & Stock`, `Handover & Closure`). Verified in `visual_after/13-project-detail-en-desktop.png` & `14-project-closure-desktop.png`. | `SCREENSHOT VERIFIED` |

## Native Flutter Android Baseline
- **Status:** `NOT STARTED` (Visual inspection blocked).
- **Blocker:** Vivo V2348 (`10BE8X145P00238`) is intentionally untouched (no QA APK installed per strict rule), and no Android emulator is running. Source-code & widget tests (`31/31` passing) are **not** counted as visual or physical verification.
