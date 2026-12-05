import { assertSafePaise } from './money.js';
import { ACTIVE_QUOTA_CONSUMING_PROJECT_STATUSES } from './phase9.js';

export interface BuildingEngagementLedgerInput {
  projectId: string;
  status: string;
  engagementCategory: string;
  contractedPaise: number;
  receivedPaise: number;
  contractorCostPaise: number;
  warrantyDefectCostPaise: number;
}

export interface BuildingAggregationSummary {
  totalContractedPaise: number;
  totalReceivedPaise: number;
  totalOutstandingPaise: number;
  totalContractorCostPaise: number;
  totalWarrantyDefectCostPaise: number;
  activeQuotaSlotsUsed: number;
  completedEngagementCount: number;
}

export function summarizeBuildingEngagements(
  engagements: BuildingEngagementLedgerInput[],
): BuildingAggregationSummary {
  const quotaSet = new Set<string>(ACTIVE_QUOTA_CONSUMING_PROJECT_STATUSES);
  let contracted = 0n;
  let received = 0n;
  let outstanding = 0n;
  let contractorCost = 0n;
  let warrantyCost = 0n;
  let activeQuotaSlotsUsed = 0;
  let completedEngagementCount = 0;

  for (const e of engagements) {
    assertSafePaise(e.contractedPaise);
    assertSafePaise(e.receivedPaise);
    assertSafePaise(e.contractorCostPaise);
    assertSafePaise(e.warrantyDefectCostPaise);
    contracted += BigInt(e.contractedPaise);
    received += BigInt(e.receivedPaise);
    const engOutstanding =
      e.contractedPaise > e.receivedPaise ? e.contractedPaise - e.receivedPaise : 0;
    outstanding += BigInt(engOutstanding);
    contractorCost += BigInt(e.contractorCostPaise);
    warrantyCost += BigInt(e.warrantyDefectCostPaise);
    if (quotaSet.has(e.status)) {
      activeQuotaSlotsUsed += 1;
    }
    if (e.status === 'completed') {
      completedEngagementCount += 1;
    }
  }

  return {
    totalContractedPaise: assertSafePaise(Number(contracted)),
    totalReceivedPaise: assertSafePaise(Number(received)),
    totalOutstandingPaise: assertSafePaise(Number(outstanding)),
    totalContractorCostPaise: assertSafePaise(Number(contractorCost)),
    totalWarrantyDefectCostPaise: assertSafePaise(Number(warrantyCost)),
    activeQuotaSlotsUsed,
    completedEngagementCount,
  };
}

export interface ProjectLifecycleStateInput {
  projectStatus: string;
  handoverStatus: 'not_started' | 'contractor_reported' | 'customer_acknowledged';
  contractedPaise: number;
  receivedPaise: number;
  supplierOutstandingPaise: number;
  workerOutstandingPaise: number;
}

export interface ProjectLifecycleStates {
  physicalConstruction: string;
  customerHandover: 'not_started' | 'contractor_reported' | 'customer_acknowledged';
  customerReceivables: 'settled' | 'pending' | 'uncontracted';
  supplierLiabilities: 'settled' | 'pending';
  workerLiabilities: 'settled' | 'pending';
  overallFinancialClosure: 'open' | 'partially_settled' | 'closed';
  customerOutstandingPaise: number;
}

export function computeProjectLifecycleStates(
  input: ProjectLifecycleStateInput,
): ProjectLifecycleStates {
  const customerOutstandingPaise = Math.max(0, input.contractedPaise - input.receivedPaise);
  const customerReceivables: 'settled' | 'pending' | 'uncontracted' =
    input.contractedPaise === 0
      ? 'uncontracted'
      : customerOutstandingPaise > 0
        ? 'pending'
        : 'settled';
  const supplierLiabilities: 'settled' | 'pending' =
    input.supplierOutstandingPaise > 0 ? 'pending' : 'settled';
  const workerLiabilities: 'settled' | 'pending' =
    input.workerOutstandingPaise > 0 ? 'pending' : 'settled';

  const allSettled =
    customerReceivables !== 'pending' &&
    supplierLiabilities === 'settled' &&
    workerLiabilities === 'settled';

  let overallFinancialClosure: 'open' | 'partially_settled' | 'closed' = 'open';
  if (allSettled && (input.contractedPaise > 0 || input.receivedPaise > 0)) {
    overallFinancialClosure = 'closed';
  } else if (input.receivedPaise > 0) {
    overallFinancialClosure = 'partially_settled';
  }

  return {
    physicalConstruction: input.projectStatus,
    customerHandover: input.handoverStatus,
    customerReceivables,
    supplierLiabilities,
    workerLiabilities,
    overallFinancialClosure,
    customerOutstandingPaise,
  };
}
