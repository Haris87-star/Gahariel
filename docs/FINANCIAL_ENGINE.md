# ProfitGuard Financial Engine Specification

ProfitGuard provides deterministic, auditable, exact-integer financial intelligence in **Indian Rupees (INR)** stored strictly as **integer paise** (`1 INR = 100 paise`).

---

## 1. Arithmetic, Integer Bounds & JSON Serialization Standards

- **Zero Floating-Point Money:** `Number.isSafeInteger()` MUST hold for every monetary value in `packages/domain` (`Number.MAX_SAFE_INTEGER = 9,007,199,254,740,991` paise ≈ ₹90.07 trillion).
- **Explicit Domain Input Bounds:** To guarantee intermediate products (`quantity_milli * unit_rate_paise`) never overflow `BigInt` -> `Number` conversions after scaling:
  - Monetary amounts (`*_paise`): `[-1_000_000_000_000, +1_000_000_000_000]` (₹10,000 crore per line/project).
  - Quantities (`*_milli`): `[0, 1_000_000_000]` (1,000,000 units at 3 decimal places).
  - Rates (`*_bps`): `[0, 10000]` (`0.00%` to `100.00%`).
- **BigInt Across JSON API Boundaries:** `JSON.stringify` throws `TypeError` on `bigint`. Therefore:
  1. `BigInt` MUST remain strictly internal to `packages/domain` arithmetic helpers (`mulDivHalfUp`).
  2. Every arithmetic helper validates the final scaled integer with `Number.isSafeInteger(result)` (throwing `FinancialOverflowError` if exceeded) before returning a plain `number` to JSON DTOs.
  3. If a future multi-tenant rollup ever requires values exceeding `Number.MAX_SAFE_INTEGER`, API schemas MUST expose explicit `*_paise_str` integer strings—never silent floats.
- **Standard Rounding Helper (`packages/domain`):**
  ```ts
  // Exact integer multiplication + division with Half-Up rounding
  export function mulDivHalfUp(a: number, b: number, divisor: number): number {
    // Converts to BigInt internally, rounds half away from zero, asserts isSafeInteger
  }
  ```
- **Clear Data Separation:** Every ProfitGuard output DTO cleanly labels three distinct buckets:
  1. **Contracted Revenue & Credits** (Authoritative signed contracts + implemented ScopeLock CRs)
  2. **Actual Posted Records** (Confirmed expenses, paid/accrued wages, verified deliveries, cash received)
  3. **Estimates & Commitments** (Unspent estimated budget, issued unpaid POs)

---

## 2. Authoritative ProfitGuard Formulas (Per Project)

Given a project $P$ at point in time $T$:

1. **Original Contract Value (`original_contract_paise`):**
   Sum of `contract_versions` v1 (`original_value_paise`).
2. **Approved Change Orders (`approved_change_orders_paise`):**
   Sum of `net_customer_delta_paise` across all ScopeLock `change_requests` in state `implemented` (plus separate breakdown for `customer_approved` pending implementation).
3. **Revised Contract Value (`revised_contract_paise`):**
   $$\text{RevisedContract} = \text{OriginalContract} + \text{ApprovedChangeOrders}$$
4. **Estimated Project Cost (`estimated_cost_paise`):**
   Sum of contractor's internal `estimated_cost_rate_paise * quantity_milli / 1000` (from active contract/quote items + approved CR internal cost impact), or project-level contractor estimate if itemized costs are not yet entered. **Private to Contractor & Accountant.**
5. **Actual Expenses (`actual_expenses_paise`):**
   Sum of `expenses.total_paise` where `approval_status = 'confirmed'` (includes confirmed material purchases, site expenses, equipment, demolition, and wage payouts/accruals—preventing double counting between `wage_ledgers` and `expenses` by linking wage payouts cleanly).
   - _Double-Count Prevention Rule:_ Daily worker wages accrue in `wage_ledgers` (`entry_type = 'accrual'`); payouts record `entry_type = 'payout'`. ProfitGuard computes labour cost as $\max(\text{TotalAccruedWages}, \text{TotalWagePayouts})$ rather than summing both `expenses` + `attendance_logs` + `wage_ledgers`.
6. **Committed Expenses (`committed_expenses_paise`):**
   Unbilled/undelivered balance of open `project_commitments` (`original_committed_paise - incurred_consumed_paise` across `open` / `partially_incurred` commitments), plus future PO/subcontractor bills.
   - _Atomic Commitment-to-Actual Consumption Guard:_ Recording an `expense` linked via `commitment_id` atomically shifts balance via `MIN(original_committed_paise, incurred_consumed_paise + amount)` (`open` -> `partially_incurred` -> `fully_incurred`), and reversing that expense atomically releases `consumed_amount`, guaranteeing zero double counting between commitments and posted actuals.
7. **Expected Remaining Expenses (`expected_remaining_expenses_paise`):**
   $$\max(0, \text{EstimatedProjectCost} - (\text{ActualExpenses} + \text{CommittedExpenses}))$$
   _(Explicitly flagged as an estimate; contractors can override remaining cost forecast manually via `project_budgets.manual_remaining_uncommitted_paise` with audit logging.)_
8. **Projected Final Cost (`projected_final_cost_paise`):**
   $$\text{ActualExpenses} + \text{CommittedExpenses} + \text{ExpectedRemainingExpenses}$$
9. **Projected Gross Profit (`projected_gross_profit_paise`):**
   $$\text{RevisedContract} - \text{ProjectedFinalCost}$$
   And **Projected Gross Margin (`projected_gross_margin_bps`)**: `mulDivHalfUp(ProjectedGrossProfit, 10000, RevisedContract)` (or `0` when `RevisedContract === 0`). Portfolio rollups compute revenue-weighted gross margin across active sites in `calculatePortfolioProfitGuard`.
10. **Cash Received (`cash_received_paise`):**
    $\sum(\text{customer\_payment}) - \sum(\text{customer\_refund})$ from `payment_transactions`.
11. **Outstanding Customer Payment (`customer_outstanding_paise`):**
    $$\text{RevisedContract} - \text{CashReceived}$$
    _(Note: `scopelock_credit` reduces `RevisedContract` via implemented negative CRs, so it is never subtracted twice!)_
12. **Supplier Liabilities (`supplier_liabilities_paise`):**
    Sum of confirmed unpaid supplier expenses (`expenses.payment_state = 'unpaid_liability'`) + delivered unpaid PO balances.
13. **Worker Liabilities (`worker_liabilities_paise`):**
    $$\max(0, \sum\text{wage\_accrual} - \sum(\text{wage\_payout} + \text{wage\_advance}))$$
14. **Net Project Cash Position (`net_cash_flow_paise`):**
    $$\text{CashReceived} - \text{ActualCashOutflows}$$
    _(Always labeled separately from projected gross profit.)_
15. **Budget Variance (`budget_variance_paise`):**
    $$\text{EstimatedProjectCost} - (\text{ActualExpenses} + \text{CommittedExpenses})$$
    (Positive = under budget so far; negative = overrun).
16. **Material Wastage Indicator & Automated Financial Risk Warnings (`14` Codes in `detectProfitGuardWarnings`):**
    Deterministic server-side checks surface actionable warnings across budget/margin erosion (`MARGIN_BELOW_THRESHOLD`, `LOSS_PROJECTED`, `COST_OVERRUN_PROJECTED`, `COST_EXCEEDING_REVENUE`), ScopeLock states (`PENDING_SCOPELOCK_APPROVAL`, `STALE_BASE_CONTRACT_CR`, `DISPUTED_SCOPELOCK_CR`, `NEGATIVE_CONTRACT_REDUCTION_REFUND`, `DEFECT_REWORK_COST_ABSORBED`), cashflow/settlement risk (`COLLECTION_LAG_CASHFLOW_STRESS`, `CONTRACT_PAYMENT_OVER_COLLECTED`, `UNPAID_WAGES_RISK`, `UNPAID_SUPPLIER_LIABILITY_RISK`), and missing baselines (`NO_BUDGET_BASELINE`).

---

## 3. Visibility & Redaction Rules

- **Contractor Owner / Manager / Accountant:** Receives full `ProfitGuardSummaryDto`.
- **Customer:** Receives ONLY `CustomerFinancialSummaryDto`:
  - `original_contract_paise`
  - `approved_change_orders_paise`
  - `revised_contract_paise`
  - `cash_received_paise`
  - `customer_outstanding_paise`
  - `invoices` and `payment_transactions`
    Internal cost estimates, actual contractor expenses, supplier/worker liabilities, and profit margins are **never queried or serialized** on customer routes.
