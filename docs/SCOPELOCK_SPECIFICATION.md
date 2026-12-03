# ScopeLock Specification — Change Management & Settlement Engine

ScopeLock governs all additions, specification changes, dimension modifications, replacements, cancellations, suspensions, defect corrections, and terminations after a construction contract is active.

---

## 1. Supported Change Scenarios (`change_type`)

1. `add_work` — Adding new rooms, electrical points, compound walls, etc.
2. `modify_spec` — Changing material grades/brands (e.g., vitrified tiles to Italian marble).
3. `modify_dimensions` — Changing wall lengths, slab thicknesses, openings.
4. `replace_work` — Substituting an existing item with an alternative.
5. `cancel_unstarted` — Cancelling contracted work not yet started.
6. `cancel_partial` — Cancelling work already partially executed.
7. `cancel_demolition` — Cancelling completed work that must be demolished/redone.
8. `temporary_suspension` — Pausing site execution with standby/demobilization documentation.
9. `project_termination` — Full early contract closure and final settlement.
10. `defect_rework` — Contractor-caused defect correction (customer delta MUST default to `0` paise; cost absorbed internally in `contractor_profit_impact_paise`).

---

## 2. Formal 11-State Finite State Machine (FSM)

Canonical states:

1. `draft`
2. `submitted`
3. `under_review`
4. `clarification_requested`
5. `contractor_approved`
6. `customer_approved`
7. `rejected`
8. `withdrawn`
9. `disputed`
10. `superseded`
11. `implemented`

### Transition Matrix

| From State                                           | To State                  | Permitted Actors                                                            | Preconditions & Side Effects                                                                                                                                                                                                                                                                   |
| :--------------------------------------------------- | :------------------------ | :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _(new)_                                              | `draft`                   | `contractor_owner`, `contractor_manager`, `supervisor_engineer`, `customer` | References active `contract_id` & `base_contract_version_id`                                                                                                                                                                                                                                   |
| `draft`                                              | `submitted`               | Creator (`contractor_*`, `supervisor_engineer`, `customer`)                 | Non-empty description; valid integer-paise line items if priced                                                                                                                                                                                                                                |
| `draft`                                              | `withdrawn`               | Creator                                                                     | Cancels unsubmitted draft                                                                                                                                                                                                                                                                      |
| `submitted`                                          | `under_review`            | Receiving party (`contractor_*` or `customer`)                              | Locks line items from silent editing                                                                                                                                                                                                                                                           |
| `submitted`                                          | `withdrawn`               | Creator                                                                     | Only before review/approval                                                                                                                                                                                                                                                                    |
| `under_review`                                       | `clarification_requested` | Reviewer (`contractor_*` or `customer`)                                     | Mandatory `comment` explaining needed clarification                                                                                                                                                                                                                                            |
| `clarification_requested`                            | `submitted`               | Original requester (after revision)                                         | Increments `version`, records revised delta                                                                                                                                                                                                                                                    |
| `clarification_requested`                            | `withdrawn`               | Original requester                                                          | Closes CR                                                                                                                                                                                                                                                                                      |
| `under_review`                                       | `contractor_approved`     | `contractor_owner` (or delegated `contractor_manager`)                      | Full settlement fields populated & validated (`packages/domain`)                                                                                                                                                                                                                               |
| `under_review`                                       | `rejected`                | `contractor_owner`, `customer`                                              | Mandatory `comment`                                                                                                                                                                                                                                                                            |
| `contractor_approved`                                | `customer_approved`       | Assigned `customer`                                                         | Customer explicitly confirms revised value, schedule impact, and credits/refunds                                                                                                                                                                                                               |
| `contractor_approved`                                | `disputed`                | Assigned `customer`                                                         | Mandatory `comment` explaining disputed figure/liability                                                                                                                                                                                                                                       |
| `contractor_approved`                                | `superseded`              | `contractor_owner`, `contractor_manager`                                    | Linked to `superseded_by_cr_id` when replaced by newer revision                                                                                                                                                                                                                                |
| `customer_approved`                                  | `disputed`                | `contractor_owner`, `customer`                                              | Only allowed prior to `implemented` state                                                                                                                                                                                                                                                      |
| `customer_approved`                                  | `implemented`             | `contractor_owner`, `contractor_manager`                                    | **Atomic transaction:** verifies `base_contract_version_id == contracts.current_version_id`; appends immutable `contract_versions` (`v+1`); updates `contracts.current_version_id`; posts `scopelock_credit` to `payment_transactions` if `net_customer_delta_paise < 0`; records `audit_logs` |
| `disputed`                                           | `under_review`            | `contractor_owner`, `customer`                                              | Re-opens negotiation with documented comment                                                                                                                                                                                                                                                   |
| `disputed`                                           | `rejected`                | Mutual / `contractor_owner`                                                 | Closes unagreed change                                                                                                                                                                                                                                                                         |
| `rejected`, `withdrawn`, `superseded`, `implemented` | _(terminal)_              | None                                                                        | **Invalid transition** (`422 SCOPELOCK_TERMINAL_STATE`)                                                                                                                                                                                                                                        |

**Note on Customer-Initiated Approval Order:** Even if a `customer` creates and submits a CR, it MUST still pass through `contractor_approved` (where the contractor documents exact material/labour/demolition cost impact) and then `customer_approved` (where the customer accepts that exact price/schedule impact) before `implemented`. Neither party can unilaterally lock a price without the other's approval.

---

## 3. Deterministic Settlement Calculation Rules

All fields stored in `change_requests` in integer paise:

1. `original_work_value_paise`: Contracted value of the affected scope items before this CR.
2. `revised_work_value_paise`: Contracted value of the replacement/added scope items (0 for pure cancellation).
3. `completed_work_value_paise`: Documented value of work already executed on affected items.
4. `remaining_work_value_paise = max(0, original_work_value_paise - completed_work_value_paise)`.
5. `material_purchases_paise`: Verified cost of non-cancellable materials already purchased for the cancelled/replaced item.
6. `recoverable_material_credit_paise`: Credit for unused/returnable/reusable materials (`<= material_purchases_paise`).
7. `labour_commitments_paise`: Verified committed labour already incurred/bound for the affected item.
8. `demolition_rework_paise`: Documented cost to dismantle/demolish completed work.
9. `additional_eligible_expenses_paise`: Other agreed direct costs (equipment mobilization, restocking fees).
10. `tax_delta_paise`: Exact integer GST delta computed per line item using `roundHalfUp((delta * tax_bps) / 10000)`.
11. **Net Customer Delta (`net_customer_delta_paise`):**
    - For `defect_rework`: MUST equal `0` unless explicitly documented as mixed scope with customer-approved addition.
    - For additions/modifications/cancellations:
      $$\text{NetDelta} = (\text{RevisedWork} + \text{CompletedWork} + \text{NonRecoverableMaterials} + \text{LabourCommitments} + \text{DemolitionRework} + \text{AdditionalEligible} - \text{OriginalWork}) + \text{TaxDelta}$$
      Where $\text{NonRecoverableMaterials} = \text{MaterialPurchases} - \text{RecoverableMaterialCredit}$.
    - **Duplicate-Charge Guard (`packages/domain` invariant):** Validation MUST reject any CR where `completed_work_value_paise + remaining_work_value_paise != original_work_value_paise` (for cancelled original items) or where an already-paid completed item is billed a second time inside `revised_work_value_paise`.
12. **No Automatic Penalties:** `packages/domain` contains zero penalty percentage formulas. Any settlement charge must be an explicit documented cost line item approved by both parties.
13. **Transactional Revisions, Edit Invalidation, Material Recoveries & Rebase Protection:**
    - Every mutable `change_requests` update carries `expected_version` (`WHERE id = ? AND tenant_id = ? AND version = ?`) enforced by `trg_change_request_version_guard`.
    - Editing a CR in `draft`, `clarification_requested`, `contractor_approved`, or `customer_approved` automatically resets prior approval state back to `draft` and clears `approved_snapshot_sha256` / approval metadata so neither party is bound to stale figures.
    - Recoverable material entries live in `change_request_material_recoveries` with `UNIQUE (project_id, change_request_id, material_reference_key)` (`idx_cr_mat_rec_unique_ref`) to block duplicate recovery credits against the same bill/batch.
    - When transitioning `customer_approved` -> `implemented`, the server executes a single atomic Cloudflare D1 `db.batch([...])` transaction:
      1. Inserts a guard row into `contract_implementation_locks` (`trg_contract_impl_lock_stale_guard` verifies `base_contract_version_id == contracts.current_version_id`, aborting stale concurrent implementations with `409 CONTRACT_VERSION_STALE`), forcing sequential `/rebase` before approval/implementation.
      2. Appends immutable `contract_versions` (`v+1`) first, then updates `contracts` (`current_version_id = :nextVerId`, `agreed_amount_paise = :nextAgreedPaise`, `version = version + 1`) — guarded by `trg_contract_immutable_guard`.
      3. Transitions `change_requests` (`state = 'implemented'`, `resulting_contract_version_id = :nextVerId`, `implementation_credit_payment_id = :creditPaymentId`, `version = version + 1`), inserts append-only `change_request_events` (`trg_change_request_events_no_update`/`delete`), posts `scopelock_credit` or `customer_refund` to `payment_transactions` if `net_customer_delta_paise < 0`, and writes `audit_logs` atomically.
