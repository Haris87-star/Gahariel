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
4. **Estimated Project Cost & Baseline Provenance (`original_estimated_budget_paise | null`, `budgetBaselineSource`):**
   - `confirmed_budget`: Explicit `project_budgets` row saved by contractor (even if `original_estimated_cost_paise === 0` for owner-supplied/labour-only sites; never confused with missing!).
   - `project_initial_estimate`: Positive initial `projects.estimated_cost_paise > 0` when no `project_budgets` override exists yet.
   - `missing`: Neither exists (`null`). ProfitGuard never treats a missing cost estimate as `₹0` remaining cost. **Private to Contractor & Accountant.**
5. **Actual Incurred Cost & Per-Worker Labour Cost vs Advances (`actual_total_cost_paise`):**
   - **Non-Labour Expenses (`actual_expenses_total_paise`):** Confirmed `expenses` (`paid + unpaid_liability`).
   - **Incurred Labour Cost (`incurred_labour_cost_paise`):** Per worker $w$, $\text{Earned}_w = \sum(\text{accrual}_w + \text{adjustment}_w)$ and $\text{CashPaid}_w = \sum(\text{payout}_w + \text{advance}_w + \text{reversal}_w)$. Project `IncurredLabourCost` equals $\sum_w \text{Earned}_w$. Advances exceeding earned wages **never** inflate incurred labour cost or profit forecasts.
   - **Per-Worker Liabilities vs Unadjusted Advances (Zero Cross-Worker Netting):**
     - `OutstandingEarnedWages` = $\sum_w \max(0, \text{Earned}_w - \text{CashPaid}_w)$
     - `UnadjustedWorkerAdvances` = $\sum_w \max(0, \text{CashPaid}_w - \text{Earned}_w)$ (recoverable prepaid advance; automatically reduced when worker $w$ later earns wages without extra cash outflow; **never** netted against another worker's unpaid wages!).
     - Identity: $\text{IncurredLabourCost} - \text{CashPaidToWorkers} = \text{OutstandingEarnedWages} - \text{UnadjustedWorkerAdvances}$.
   - **Double-Count Prevention Rule:** `actual_total_cost_paise = actual_expenses_total_paise + incurred_labour_cost_paise`, strictly separate from `attendance_logs` and cash-advance balances.
6. **Committed Expenses (`remaining_open_commitments_paise`):**
   Unbilled/undelivered balance of open `project_commitments` (`original_committed_paise - incurred_consumed_paise` across `open` / `partially_incurred` commitments), plus future PO/subcontractor bills.
   - _Atomic Commitment-to-Actual Consumption Guard:_ Recording an `expense` linked via `commitment_id` atomically shifts balance via `MIN(original_committed_paise, incurred_consumed_paise + amount)` (`open` -> `partially_incurred` -> `fully_incurred`), and reversing that expense atomically releases `consumed_amount`, guaranteeing zero double counting between commitments and posted actuals.
7. **Expected Remaining Expenses & Forecast Completeness (`forecast_completeness: 'complete' | 'partial' | 'incomplete'`):**
   - When `manual_remaining_uncommitted_paise !== null`: `remaining = manual_remaining_uncommitted_paise` (`complete` if baseline exists, `partial` if budget baseline is `missing`).
   - Else when `revised_estimated_budget_paise !== null` (`confirmed_budget` or `project_initial_estimate`): $\text{remaining} = \max(0, \text{RevisedBudget} - \text{ActualTotalCost} - \text{OpenCommitments})$ (`complete`).
   - Else (`missing` baseline AND no manual remaining override): `remaining = null`, `forecast_total_cost_paise = null`, `projected_gross_profit_paise = null`, `projected_gross_margin_bps = null` (`incomplete`), and portfolio weighted margin excludes incomplete sites from projected profit & forecasted-contract denominator while disclosing `incompleteForecastCount`.
8. **Forecast Total Cost (`forecast_total_cost_paise | null`):**
   $$\text{ActualTotalCost} + \text{RemainingOpenCommitments} + \text{ExpectedRemainingExpenses}$$
   (`null` when `forecast_completeness === 'incomplete'`).
9. **Projected Gross Profit & Margin (`projected_gross_profit_paise | null`, `projected_gross_margin_bps | null`):**
   $$\text{RevisedContract} - \text{ForecastTotalCost}$$
   `projected_gross_margin_bps = mulDivHalfUp(ProjectedGrossProfit, 10000, RevisedContract)` (`null` when `RevisedContract === 0` or forecast is `'incomplete'`). Portfolio weighted margin divides summed projected profit by summed revised contracts across forecasted sites only.
10. **Cash Received (`customer_payments_received_paise`):**
    $\sum(\text{customer\_payment}) - \sum(\text{customer\_refund})$ from `payment_transactions`.
11. **Outstanding Customer Payment (`customer_outstanding_balance_paise`):**
    $\max(0, \text{RevisedContract} - \text{CashReceived})$ paired with $\text{CustomerRefundableOverpayment} = \max(0, \text{CashReceived} - \text{RevisedContract})$. (`scopelock_credit` reduces `RevisedContract` via implemented negative CRs, never subtracted twice.)
12. **Supplier Liabilities (`actual_unpaid_expenses_paise`):**
    Sum of confirmed unpaid supplier expenses (`expenses.payment_state = 'unpaid_liability'`) + delivered unpaid PO balances.
13. **Worker Liabilities & Unadjusted Advances:**
    Per-worker $\sum_w \max(0, \text{Earned}_w - \text{CashPaid}_w)$ payable and $\sum_w \max(0, \text{CashPaid}_w - \text{Earned}_w)$ unadjusted advance.
14. **Actual Cash Outflow & Net Operating Cash Movement (`actual_cash_outflow_paise`, `net_operating_cash_movement_paise`):**
    $$\text{ActualCashOutflow} = \text{ActualPaidExpenses} + \text{CashPaidToWorkers}$$
    $$\text{NetOperatingCashMovement} = \text{CashReceived} - \text{ActualCashOutflow}$$
    _(Always labeled separately from incurred costs and projected gross profit.)_
15. **Budget Variance (`budget_variance_paise | null`):**
    $$\text{RevisedEstimatedBudget} - \text{ForecastTotalCost}$$
    (Positive/zero = within or under budget; negative = projected budget overrun; `null` when budget baseline is `missing` or forecast is `incomplete`. Reconciled identically across `packages/domain`, API DTOs, UI, and documentation.)
16. **Material Wastage Indicator & Automated Financial Risk Warnings (`14` Codes in `detectProfitGuardWarnings`):**
    Deterministic checks cover actual & forecast cost overruns, negative/low projected margin (skipped honestly when forecast is `'incomplete'`), unbilled spend ahead of collections, unpaid supplier liabilities, unpaid worker wages, high open commitments, pending/stale/disputed ScopeLock CRs, customer overpayment/refund due, missing cost baseline (`UNLINKED_BUDGET_BASELINE`), and negative operating cashflow.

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
