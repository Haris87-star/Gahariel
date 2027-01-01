import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  GitBranch,
  Layers,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  Button,
  DataTable,
  EmptyState,
  InputField,
  LoadingState,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
  Drawer,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { humanizeRole, humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import {
  createMutationId,
  MEASUREMENT_UNITS,
  parseDecimalToMilli,
  parsePercentToBps,
  parseRupeesToPaise,
  parseSignedRupeesToPaise,
} from '../../lib/moneyInput.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const projectsMiniSchema = z.object({
  projects: z.array(z.object({ id: z.string(), code: z.string(), name: z.string() })),
});

const crSummarySchema = z.object({
  id: z.string(),
  projectId: z.string(),
  projectName: z.string().optional(),
  contractId: z.string(),
  contractNumber: z.string().optional(),
  baseContractVersionId: z.string(),
  isBaseVersionCurrent: z.boolean(),
  crNumber: z.string(),
  changeType: z.string(),
  title: z.string(),
  description: z.string(),
  state: z.string(),
  netCustomerDeltaPaise: z.number(),
  contractorInternalCostDeltaPaise: z.number().optional(),
  contractorProfitImpactPaise: z.number().optional(),
  scheduleImpactDays: z.number(),
  version: z.number(),
  createdAt: z.string(),
});

const crDetailSchema = z.object({
  changeRequest: crSummarySchema.extend({
    originalWorkValuePaise: z.number(),
    revisedWorkValuePaise: z.number(),
    completedWorkValuePaise: z.number(),
    remainingWorkValuePaise: z.number(),
    materialPurchasesPaise: z.number(),
    recoverableMaterialCreditPaise: z.number(),
    nonRecoverableMaterialPaise: z.number(),
    labourCommitmentsPaise: z.number(),
    demolitionReworkPaise: z.number(),
    additionalEligibleExpensesPaise: z.number(),
    taxDeltaPaise: z.number(),
    taxBasisNote: z.string().nullable(),
    mixedScopeApproved: z.boolean(),
    settlementNotes: z.string().nullable(),
    approvedSnapshotSha256: z.string().nullable(),
    resultingContractVersionId: z.string().nullable(),
    rebasedFromVersionId: z.string().nullable(),
  }),
  contract: z.object({
    id: z.string(),
    contractNumber: z.string(),
    currentVersionId: z.string().nullable(),
    contractStage: z.string(),
    agreedAmountPaise: z.number(),
  }),
  project: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    city: z.string(),
  }),
  items: z.array(
    z.object({
      id: z.string(),
      action: z.string(),
      description: z.string(),
      unit: z.string(),
      deltaQuantityMilli: z.number(),
      unitRatePaise: z.number(),
      taxBps: z.number(),
      netLineDeltaPaise: z.number(),
    }),
  ),
  materialRecoveries: z.array(
    z.object({
      id: z.string(),
      materialReferenceKey: z.string().nullable(),
      materialName: z.string(),
      unit: z.string(),
      quantityMilli: z.number(),
      recoveryType: z.string(),
      originalPurchasePaise: z.number(),
      estimatedRecoveryPaise: z.number(),
      verifiedRecoveryPaise: z.number().nullable(),
      restockingChargePaise: z.number(),
      status: z.string(),
      notes: z.string().nullable(),
    }),
  ),
  events: z.array(
    z.object({
      id: z.string(),
      fromState: z.string().nullable(),
      toState: z.string(),
      actorRole: z.string(),
      actorName: z.string(),
      comment: z.string().nullable(),
      snapshotHash: z.string(),
      createdAt: z.string(),
    }),
  ),
});

const boqItemSchema = z.object({
  category: z.string(),
  description: z.string(),
  descriptionKn: z.string().nullable(),
  unit: z.string(),
  quantityMilli: z.number(),
  unitRatePaise: z.number(),
  taxBps: z.number(),
  sortOrder: z.number(),
  lineSubtotalPaise: z.number(),
  lineTaxPaise: z.number(),
  lineTotalPaise: z.number(),
});

const boqTotalsSchema = z.object({
  itemCount: z.number(),
  subtotalPaise: z.number(),
  taxPaise: z.number(),
  grandTotalPaise: z.number(),
});

const boqResponseSchema = z.object({
  contractId: z.string(),
  contractNumber: z.string(),
  contractVersionId: z.string(),
  versionNumber: z.number(),
  parentVersionId: z.string().nullable(),
  contentSha256: z.string(),
  source: z.string(),
  items: z.array(boqItemSchema),
  totals: boqTotalsSchema,
});

const boqDiffSchema = z.object({
  contractId: z.string(),
  baseVersionId: z.string().nullable(),
  baseVersionNumber: z.number().nullable(),
  revisedVersionId: z.string(),
  revisedVersionNumber: z.number(),
  scheduleImpactDays: z.number(),
  changeRequest: z.object({ crNumber: z.string(), state: z.string() }).nullable(),
  entries: z.array(
    z.object({
      key: z.string(),
      category: z.string(),
      description: z.string(),
      unit: z.string(),
      change: z.string(),
      baseQuantityMilli: z.number().nullable(),
      revisedQuantityMilli: z.number().nullable(),
      baseTotalPaise: z.number().nullable(),
      revisedTotalPaise: z.number().nullable(),
      deltaQuantityMilli: z.number(),
      deltaTotalPaise: z.number(),
    }),
  ),
  baseTotals: boqTotalsSchema,
  revisedTotals: boqTotalsSchema,
  deltaSubtotalPaise: z.number(),
  deltaTaxPaise: z.number(),
  deltaGrandTotalPaise: z.number(),
});

const boqSaveResponseSchema = z.object({
  contractId: z.string(),
  contractVersionId: z.string(),
  versionNumber: z.number(),
  items: z.array(boqItemSchema),
  totals: boqTotalsSchema,
});

interface BoqDraftRow {
  category: string;
  description: string;
  unit: string;
  quantity: string;
  rateRupees: string;
  taxPercent: string;
}

export const CHANGE_TYPES = [
  { value: 'add_work', en: 'Add Extra Work', kn: 'ಹೆಚ್ಚುವರಿ ಕೆಲಸ ಸೇರ್ಪಡೆ' },
  { value: 'modify_spec', en: 'Modify Material / Spec', kn: 'ಸಾಮಗ್ರಿ / ವಿನ್ಯಾಸ ಬದಲಾವಣೆ' },
  { value: 'modify_dimensions', en: 'Modify Dimensions', kn: 'ಅಳತೆ ಬದಲಾವಣೆ' },
  { value: 'replace_work', en: 'Replace Existing Work', kn: 'ಹಳೆಯ ಕೆಲಸ ಬದಲಾಯಿಸಿ' },
  { value: 'cancel_unstarted', en: 'Cancel Unstarted Work', kn: 'ಆರಂಭವಾಗದ ಕೆಲಸ ರದ್ದು' },
  { value: 'cancel_partial', en: 'Partial Work Cancellation', kn: 'ಭಾಗಶಃ ಕೆಲಸ ರದ್ದತಿ' },
  { value: 'cancel_demolition', en: 'Cancel With Demolition', kn: 'ನೆಲಸಮದೊಂದಿಗೆ ಕೆಲಸ ರದ್ದು' },
  { value: 'temporary_suspension', en: 'Temporary Suspension', kn: 'ತಾತ್ಕಾಲಿಕ ಸ್ಥಗಿತ' },
  { value: 'project_termination', en: 'Full Site Settlement / Close', kn: 'ಸಂಪೂರ್ಣ ಒಪ್ಪಂದ ಮುಕ್ತಾಯ' },
  { value: 'defect_rework', en: 'Defect Repair / Rework (₹0 default)', kn: 'ದೋಷ ಸರಿಪಡಿಸುವಿಕೆ (₹0)' },
] as const;

const RECOVERY_TYPES = [
  { value: 'supplier_return', en: 'Return to Supplier', kn: 'ವ್ಯಾಪಾರಿಗೆ ವಾಪಸ್' },
  { value: 'same_project_reuse', en: 'Reuse on Same Site', kn: 'ಇದೇ ಸೈಟ್‌ನಲ್ಲಿ ಮರುಬಳಕೆ' },
  {
    value: 'approved_project_transfer',
    en: 'Transfer to Approved Site',
    kn: 'ಅನುಮೋದಿತ ಸೈಟ್‌ಗೆ ವರ್ಗಾವಣೆ',
  },
  { value: 'partial_recovery', en: 'Partial Salvage Credit', kn: 'ಭಾಗಶಃ ಮರುಪಡೆಯುವಿಕೆ' },
  { value: 'restocking_charge', en: 'Supplier Restocking Deduction', kn: 'ಮರು-ದಾಸ್ತಾನು ಶುಲ್ಕ' },
  { value: 'non_recoverable', en: 'Non-Recoverable Material', kn: 'ಮರುಪಡೆಯಲಾಗದ ಸಾಮಗ್ರಿ' },
] as const;

function labelForChangeType(value: string, locale: 'en' | 'kn') {
  return CHANGE_TYPES.find((c) => c.value === value)?.[locale] ?? value;
}

function labelForRecoveryType(value: string, locale: 'en' | 'kn') {
  return RECOVERY_TYPES.find((c) => c.value === value)?.[locale] ?? value;
}

interface DraftItemLine {
  action: 'add' | 'modify' | 'replace' | 'cancel';
  description: string;
  unit: string;
  quantity: string;
  unitRateRupees: string;
  taxPercent: string;
  internalCostRupees: string;
}

export default function ContractorScopeLockPage() {
  const { projectId: routeProjectId, crId } = useParams();
  const [searchParams] = useSearchParams();
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const initialProjId = routeProjectId ?? searchParams.get('projectId') ?? '';
  const [loading, setLoading] = useState(true);
  const [crSheetOpen, setCrSheetOpen] = useState(false);
  const [boqSheetOpen, setBoqSheetOpen] = useState(false);
  const [recoverySheetOpen, setRecoverySheetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [crList, setCrList] = useState<z.infer<typeof crSummarySchema>[]>([]);
  const [detail, setDetail] = useState<z.infer<typeof crDetailSchema> | null>(null);

  // New Change Request Builder State
  const [selectedProjectId, setSelectedProjectId] = useState(initialProjId);
  const [changeType, setChangeType] = useState<string>('add_work');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [origRupees, setOrigRupees] = useState('0');
  const [revRupees, setRevRupees] = useState('0');
  const [completedRupees, setCompletedRupees] = useState('0');
  const [matPurchaseRupees, setMatPurchaseRupees] = useState('0');
  const [matRecoverableRupees, setMatRecoverableRupees] = useState('0');
  const [labourCommitRupees, setLabourCommitRupees] = useState('0');
  const [demoReworkRupees, setDemoReworkRupees] = useState('0');
  const [extraExpRupees, setExtraExpRupees] = useState('0');
  const [taxDeltaRupees, setTaxDeltaRupees] = useState('0');
  const [internalCostRupees, setInternalCostRupees] = useState('0');
  const [scheduleDays, setScheduleDays] = useState('0');
  const [mixedScopeApproved, setMixedScopeApproved] = useState(false);
  const [items, setItems] = useState<DraftItemLine[]>([]);

  // Detail Workflow & Material Recovery State
  const [transitionComment, setTransitionComment] = useState('');
  const [recordCreditAdj, setRecordCreditAdj] = useState(true);
  const [mrecName, setMrecName] = useState('');
  const [mrecRefKey, setMrecRefKey] = useState('');
  const [mrecType, setMrecType] = useState('supplier_return');
  const [mrecQty, setMrecQty] = useState('10');
  const [mrecOrigRupees, setMrecOrigRupees] = useState('0');
  const [mrecEstRupees, setMrecEstRupees] = useState('0');
  const [mrecRestockRupees, setMrecRestockRupees] = useState('0');
  const [saving, setSaving] = useState(false);

  // Sprint 5 — BOQ setup, totals & base-vs-revised diff
  const [boqData, setBoqData] = useState<z.infer<typeof boqResponseSchema> | null>(null);
  const [boqDiff, setBoqDiff] = useState<z.infer<typeof boqDiffSchema> | null>(null);
  const [boqLoading, setBoqLoading] = useState(false);
  const [boqError, setBoqError] = useState<string | null>(null);
  const [boqSaving, setBoqSaving] = useState(false);
  const [boqRows, setBoqRows] = useState<BoqDraftRow[]>([
    { category: 'Civil', description: '', unit: 'sq.ft', quantity: '1', rateRupees: '0', taxPercent: '18' },
  ]);

  const isContractorManager =
    activeMembership?.roleCode === 'contractor_owner' ||
    activeMembership?.roleCode === 'contractor_manager';

  async function loadList(pid?: string) {
    try {
      const targetPid = pid ?? (routeProjectId || searchParams.get('projectId') || '');
      const [projRes, crRes] = await Promise.all([
        apiRequest('/api/v1/projects', projectsMiniSchema),
        apiRequest(
          targetPid ? `/api/v1/projects/${targetPid}/change-requests` : '/api/v1/change-requests',
          z.object({ changeRequests: z.array(crSummarySchema) }),
        ),
      ]);
      setError(null);
      setProjects(projRes.data.projects);
      setCrList(crRes.data.changeRequests);
      if (!selectedProjectId && projRes.data.projects[0]) {
        setSelectedProjectId(projRes.data.projects[0].id);
      }
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load ScopeLock change requests.',
          'ಕೆಲಸದ ಬದಲಾವಣೆ ಪಟ್ಟಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadBoq(contractId: string) {
    setBoqLoading(true);
    try {
      const [boqRes, diffRes] = await Promise.all([
        apiRequest(`/api/v1/contracts/${contractId}/boq`, boqResponseSchema),
        apiRequest(`/api/v1/contracts/${contractId}/boq/diff`, boqDiffSchema),
      ]);
      setBoqData(boqRes.data);
      setBoqDiff(diffRes.data);
      setBoqError(null);
    } catch (err) {
      setBoqData(null);
      setBoqDiff(null);
      setBoqError(
        localizeApiError(err, locale, 'BOQ details are unavailable.', 'BOQ ವಿವರಗಳು ಲಭ್ಯವಿಲ್ಲ.'),
      );
    } finally {
      setBoqLoading(false);
    }
  }

  async function handleSaveBoq(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    const parsed = [];
    for (const row of boqRows) {
      const quantityMilli = parseDecimalToMilli(row.quantity);
      const unitRatePaise = parseRupeesToPaise(row.rateRupees);
      const taxBps = parsePercentToBps(row.taxPercent);
      if (
        quantityMilli === null ||
        unitRatePaise === null ||
        taxBps === null ||
        !row.description.trim() ||
        !row.category.trim()
      ) {
        pushToast({
          title: 'Check BOQ quantity, rate, and tax %.',
          titleKn: 'BOQ ಪ್ರಮಾಣ ಮತ್ತು ದರವನ್ನು ಪರಿಶೀಲಿಸಿ.',
          tone: 'critical',
        });
        return;
      }
      parsed.push({
        category: row.category.trim(),
        description: row.description.trim(),
        unit: row.unit,
        quantityMilli,
        unitRatePaise,
        taxBps,
      });
    }
    setBoqSaving(true);
    try {
      await apiRequest(`/api/v1/contracts/${detail.contract.id}/boq-items`, boqSaveResponseSchema, {
        method: 'POST',
        csrfToken,
        body: { items: parsed },
      });
      pushToast({
        title: 'BOQ items saved for the current contract version.',
        titleKn: 'ಪ್ರಸ್ತುತ ಒಪ್ಪಂದ ಆವೃತ್ತಿಗೆ BOQ ಐಟಂಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ.',
        tone: 'verified',
      });
      setBoqSheetOpen(false);
      await loadBoq(detail.contract.id);
    } catch (err) {
      pushToast({
        title: 'Unable to save BOQ items.',
        titleKn: 'BOQ ಐಟಂಗಳನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        tone: 'critical',
      });
      void err;
    } finally {
      setBoqSaving(false);
    }
  }

  async function loadDetail(id: string) {
    try {
      const res = await apiRequest(`/api/v1/change-requests/${id}`, crDetailSchema);
      setError(null);
      setDetail(res.data);
      void loadBoq(res.data.contract.id);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load change request detail.',
          'ಬದಲಾವಣೆ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => {
      setLoading(true);
      if (crId) return loadDetail(crId);
      return loadList();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crId, routeProjectId]);

  async function handleCreateCr(event: FormEvent) {
    event.preventDefault();
    const activePid = selectedProjectId || projects[0]?.id || '';
    if (!activePid) {
      pushToast({
        title: 'Select a site first.',
        titleKn: 'ಮೊದಲು ಸೈಟ್ ಆಯ್ಕೆ ಮಾಡಿ.',
        tone: 'critical',
      });
      return;
    }

    const originalWorkValuePaise = parseRupeesToPaise(origRupees);
    const revisedWorkValuePaise = parseRupeesToPaise(revRupees);
    const completedWorkValuePaise = parseRupeesToPaise(completedRupees);
    const materialPurchasesPaise = parseRupeesToPaise(matPurchaseRupees);
    const recoverableMaterialCreditPaise = parseRupeesToPaise(matRecoverableRupees);
    const labourCommitmentsPaise = parseRupeesToPaise(labourCommitRupees);
    const demolitionReworkPaise = parseRupeesToPaise(demoReworkRupees);
    const additionalEligibleExpensesPaise = parseRupeesToPaise(extraExpRupees);
    const taxDeltaPaise = parseSignedRupeesToPaise(taxDeltaRupees);
    const contractorInternalCostDeltaPaise = parseSignedRupeesToPaise(internalCostRupees);

    if (
      originalWorkValuePaise === null ||
      revisedWorkValuePaise === null ||
      completedWorkValuePaise === null ||
      materialPurchasesPaise === null ||
      recoverableMaterialCreditPaise === null ||
      labourCommitmentsPaise === null ||
      demolitionReworkPaise === null ||
      additionalEligibleExpensesPaise === null ||
      taxDeltaPaise === null ||
      contractorInternalCostDeltaPaise === null
    ) {
      pushToast({
        title: 'Enter valid rupee amounts.',
        titleKn: 'ಎಲ್ಲಾ ರೂಪಾಯಿ ಮೊತ್ತಗಳನ್ನು ಸರಿಯಾಗಿ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }

    const parsedItems = [];
    for (const row of items) {
      const qtyMilli = parseDecimalToMilli(row.quantity);
      const unitRatePaise = parseRupeesToPaise(row.unitRateRupees);
      const taxBps = parsePercentToBps(row.taxPercent);
      const estCost = parseSignedRupeesToPaise(row.internalCostRupees);
      if (qtyMilli === null || unitRatePaise === null || taxBps === null || estCost === null) {
        pushToast({
          title: 'Check itemized quantity, rate, and tax %.',
          titleKn: 'ಐಟಂ ಪ್ರಮಾಣ ಮತ್ತು ದರವನ್ನು ಪರಿಶೀಲಿಸಿ.',
          tone: 'critical',
        });
        return;
      }
      parsedItems.push({
        action: row.action,
        description: row.description.trim(),
        unit: row.unit,
        deltaQuantityMilli: row.action === 'cancel' ? -Math.abs(qtyMilli) : qtyMilli,
        unitRatePaise,
        taxBps,
        estimatedInternalCostDeltaPaise: estCost,
      });
    }

    setSaving(true);
    try {
      const res = await apiRequest(
        `/api/v1/projects/${activePid}/change-requests`,
        z.object({ changeRequest: z.object({ id: z.string(), crNumber: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            changeType,
            title: title.trim(),
            description: description.trim(),
            originalWorkValuePaise,
            revisedWorkValuePaise,
            completedWorkValuePaise,
            materialPurchasesPaise,
            recoverableMaterialCreditPaise,
            labourCommitmentsPaise,
            demolitionReworkPaise,
            additionalEligibleExpensesPaise,
            taxDeltaPaise,
            contractorInternalCostDeltaPaise,
            mixedScopeApproved,
            scheduleImpactDays: Number.parseInt(scheduleDays || '0', 10) || 0,
            items: parsedItems,
            clientMutationId: createMutationId(),
          },
        },
      );
      setTitle('');
      setDescription('');
      setItems([]);
      pushToast({
        title: `ScopeLock draft ${res.data.changeRequest.crNumber} saved`,
        titleKn: `ಬದಲಾವಣೆ ಕರಡು ${res.data.changeRequest.crNumber} ಸಿದ್ಧವಾಗಿದೆ`,
        tone: 'verified',
      });
      setCrSheetOpen(false);
      await loadList(activePid);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to create change request.',
          'ಬದಲಾವಣೆ ವಿನಂತಿಯನ್ನು ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTransition(targetState: string) {
    if (!detail) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/change-requests/${detail.changeRequest.id}/transition`,
        z.object({ changeRequestId: z.string(), state: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            targetState,
            expectedVersion: detail.changeRequest.version,
            ...(transitionComment.trim() ? { comment: transitionComment.trim() } : {}),
            ...(targetState === 'implemented' &&
            detail.changeRequest.netCustomerDeltaPaise < 0 &&
            recordCreditAdj
              ? { rebalancePaymentAction: 'record_credit_adjustment' }
              : {}),
          },
        },
      );
      setTransitionComment('');
      pushToast({
        title:
          targetState === 'implemented'
            ? 'Change implemented & new immutable contract version recorded!'
            : humanizeStatus(targetState, 'en').label,
        titleKn:
          targetState === 'implemented'
            ? 'ಬದಲಾವಣೆ ಜಾರಿಯಾಗಿದೆ ಮತ್ತು ಹೊಸ ಒಪ್ಪಂದ ಆವೃತ್ತಿ ರಚಿಸಲಾಗಿದೆ!'
            : humanizeStatus(targetState, 'kn').label,
        tone: 'verified',
      });
      await loadDetail(detail.changeRequest.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update change request state.',
          'ಸ್ಥಿತಿಯನ್ನು ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRebase() {
    if (!detail) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/change-requests/${detail.changeRequest.id}/rebase`,
        z.object({ changeRequestId: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: detail.changeRequest.version,
            comment: 'Rebased onto latest contract baseline.',
          },
        },
      );
      pushToast({
        title: 'Rebased onto latest contract version — re-approval required.',
        titleKn: 'ಹೊಸ ಒಪ್ಪಂದ ಆವೃತ್ತಿಗೆ ರೀಬೇಸ್ ಮಾಡಲಾಗಿದೆ — ಮರು-ಅನುಮೋದನೆ ಅಗತ್ಯ.',
        tone: 'verified',
      });
      await loadDetail(detail.changeRequest.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to rebase CR.', 'ರೀಬೇಸ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleAddRecovery(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    const qtyMilli = parseDecimalToMilli(mrecQty);
    const origP = parseRupeesToPaise(mrecOrigRupees);
    const estP = parseRupeesToPaise(mrecEstRupees);
    const restP = parseRupeesToPaise(mrecRestockRupees);
    if (!qtyMilli || origP === null || estP === null || restP === null) {
      pushToast({
        title: 'Check quantity and rupee inputs.',
        titleKn: 'ಮಾನ್ಯ ಪ್ರಮಾಣ ಮತ್ತು ಮೊತ್ತ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/change-requests/${detail.changeRequest.id}/material-recoveries`,
        z.object({ recoveryId: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            ...(mrecRefKey.trim() ? { materialReferenceKey: mrecRefKey.trim() } : {}),
            materialName: mrecName.trim(),
            unit: 'unit',
            quantityMilli: qtyMilli,
            recoveryType: mrecType,
            originalPurchasePaise: origP,
            estimatedRecoveryPaise: estP,
            restockingChargePaise: restP,
          },
        },
      );
      setMrecName('');
      setMrecRefKey('');
      pushToast({
        title: 'Material recovery recorded',
        titleKn: 'ಸಾಮಗ್ರಿ ಮರುಪಡೆಯುವಿಕೆ ಸೇರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setRecoverySheetOpen(false);
      await loadDetail(detail.changeRequest.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to add material recovery.',
          'ಸಾಮಗ್ರಿ ಮರುಪಡೆಯುವಿಕೆ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyRecovery(recoveryId: string, verifiedPaise: number) {
    if (!detail) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/change-requests/${detail.changeRequest.id}/material-recoveries/${recoveryId}`,
        z.object({ recoveryId: z.string() }),
        {
          method: 'PATCH',
          csrfToken,
          body: { status: 'verified', verifiedRecoveryPaise: verifiedPaise },
        },
      );
      pushToast({
        title: 'Material recovery verified',
        titleKn: 'ಮರುಪಡೆಯುವಿಕೆ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadDetail(detail.changeRequest.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to verify recovery.', 'ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  if (crId) {
    return (
      <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
        <div className="space-y-6">
          <ContractorSubNav locale={locale} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/app/contractor/scopelock"
              className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[var(--gh-accent)] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ಎಲ್ಲಾ ಬದಲಾವಣೆಗಳು' : 'All ScopeLock Changes'}</span>
            </Link>
            {detail ? (
              <Link
                to={`/app/contractor/contracts/${detail.contract.id}`}
                className="text-xs font-semibold text-[var(--gh-accent)] hover:underline"
              >
                {detail.contract.contractNumber} (
                <MoneyAmount paise={detail.contract.agreedAmountPaise} />) →
              </Link>
            ) : null}
          </div>

          {loading ? (
            <LoadingState label={t.statusPage.loadingLabel} />
          ) : error || !detail ? (
            <StatusIndicator
              tone="critical"
              label={error ?? (locale === 'kn' ? 'ಬದಲಾವಣೆ ಕಂಡುಬಂದಿಲ್ಲ' : 'Change request not found')}
            />
          ) : (
            <>
              {!detail.changeRequest.isBaseVersionCurrent &&
              detail.changeRequest.state !== 'implemented' ? (
                <SurfaceCard className="border-[#8C5610] bg-[var(--gh-surface)] text-[var(--gh-ink)]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 text-[#8C5610]" aria-hidden="true" />
                      <div>
                        <p className="font-semibold text-[var(--gh-ink)]">
                          {locale === 'kn'
                            ? 'ಒಪ್ಪಂದವು ಹೊಸ ಆವೃತ್ತಿಗೆ ಬದಲಾಗಿದೆ — ರೀಬೇಸ್ ಅಗತ್ಯ'
                            : 'Contract moved to a newer version — Rebase required'}
                        </p>
                        <p className="text-xs text-[var(--gh-ink-soft)]">
                          {locale === 'kn'
                            ? 'ಹಿಂದಿನ ಬದಲಾವಣೆಯ ನಂತರ ಒಪ್ಪಂದ ನವೀಕರಿಸಲಾಗಿದೆ. ಅನುಮೋದನೆಗೆ ಮುನ್ನ ಹೊಸ ಆವೃತ್ತಿಗೆ ರೀಬೇಸ್ ಮಾಡಿ.'
                            : 'Another change was finalized while this request was open. Rebase onto the latest baseline before final sign-off.'}
                        </p>
                      </div>
                    </div>
                    {isContractorManager ? (
                      <Button
                        type="button"
                        loading={saving}
                        disabled={!isOnline}
                        leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => void handleRebase()}
                      >
                        {locale === 'kn' ? 'ಹೊಸ ಆವೃತ್ತಿಗೆ ರೀಬೇಸ್ ಮಾಡಿ' : 'Rebase to Latest Version'}
                      </Button>
                    ) : null}
                  </div>
                </SurfaceCard>
              ) : null}

              <SurfaceCard elevated>
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--gh-hairline)] pb-4">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[var(--gh-accent)]">
                      {detail.changeRequest.crNumber} · {detail.project.name} ·{' '}
                      {labelForChangeType(detail.changeRequest.changeType, locale)}
                    </p>
                    <h1 className="mt-1 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
                      {detail.changeRequest.title}
                    </h1>
                    <p className="mt-2 max-w-3xl text-sm text-[var(--gh-ink-soft)]">
                      {detail.changeRequest.description}
                    </p>
                  </div>
                  <div className="text-right">
                    <StatusIndicator
                      tone={humanizeStatus(detail.changeRequest.state, locale).tone}
                      label={humanizeStatus(detail.changeRequest.state, locale).label}
                    />
                    <p className="mt-2 font-editorial text-3xl font-bold text-[var(--gh-ink)]">
                      <MoneyAmount paise={detail.changeRequest.netCustomerDeltaPaise} showSign />
                    </p>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಗ್ರಾಹಕರ ನಿವ್ವಳ ಬದಲಾವಣೆ' : 'Net Customer Contract Delta'}
                    </p>
                  </div>
                </div>

                {/* Settlement Breakdown & Private Contractor Profit Impact */}
                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಮೂಲ ಕೆಲಸದ ಮೌಲ್ಯ' : 'Original Scope Value'}
                    </p>
                    <p className="font-semibold text-[var(--gh-ink)]">
                      <MoneyAmount paise={detail.changeRequest.originalWorkValuePaise} />
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಮುಗಿದ ಕೆಲಸ / ಪರಿಷ್ಕೃತ' : 'Completed / Revised'}
                    </p>
                    <p className="font-semibold text-[var(--gh-ink)]">
                      <MoneyAmount paise={detail.changeRequest.completedWorkValuePaise} /> /{' '}
                      <MoneyAmount paise={detail.changeRequest.revisedWorkValuePaise} />
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಮರುಪಡೆಯಲಾಗದ ಸಾಮಗ್ರಿ' : 'Non-Recoverable Materials'}
                    </p>
                    <p className="font-semibold text-[var(--gh-ink)]">
                      <MoneyAmount paise={detail.changeRequest.nonRecoverableMaterialPaise} />
                    </p>
                  </div>
                  {typeof detail.changeRequest.contractorProfitImpactPaise === 'number' ? (
                    <div>
                      <p className="text-xs text-[var(--gh-accent)]">
                        {locale === 'kn'
                          ? 'ಗುತ್ತಿಗೆದಾರರ ಲಾಭದ ಪರಿಣಾಮ (ಖಾಸಗಿ)'
                          : 'Contractor Profit Impact (Private)'}
                      </p>
                      <p className="font-semibold text-[var(--gh-accent)]">
                        <MoneyAmount
                          paise={detail.changeRequest.contractorProfitImpactPaise}
                          showSign
                        />
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Workflow Action Controls */}
                {detail.changeRequest.state !== 'implemented' &&
                detail.changeRequest.state !== 'rejected' &&
                detail.changeRequest.state !== 'withdrawn' &&
                detail.changeRequest.state !== 'superseded' ? (
                  <div className="mt-5 space-y-3 border-t border-[var(--gh-hairline)] pt-4">
                    <InputField
                      label={locale === 'kn' ? 'ಟಿಪ್ಪಣಿ / ಪ್ರತಿಕ್ರಿಯೆ (ಐಚ್ಛಿಕ)' : 'Workflow Note (optional)'}
                      value={transitionComment}
                      onChange={(e) => setTransitionComment(e.target.value)}
                    />
                    {detail.changeRequest.state === 'customer_approved' &&
                    detail.changeRequest.netCustomerDeltaPaise < 0 ? (
                      <label className="flex items-center gap-2 text-sm text-[var(--gh-ink)]">
                        <input
                          type="checkbox"
                          checked={recordCreditAdj}
                          onChange={(e) => setRecordCreditAdj(e.target.checked)}
                          className="h-4 w-4 accent-[#C6A477]"
                        />
                        <span>
                          {locale === 'kn'
                            ? 'PayTrack ನಲ್ಲಿ ಸ್ಕೋಪ್‌ಲಾಕ್ ಕ್ರೆಡಿಟ್ ಹೊಂದಾಣಿಕೆ ದಾಖಲಿಸಿ'
                            : 'Also record ScopeLock credit adjustment entry in PayTrack'}
                        </span>
                      </label>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {detail.changeRequest.state === 'draft' ? (
                        <Button
                          type="button"
                          loading={saving}
                          disabled={!isOnline}
                          onClick={() => void handleTransition('submitted')}
                        >
                          {locale === 'kn' ? 'ಪರಿಶೀಲನೆಗೆ ಕಳುಹಿಸಿ' : 'Submit for Review'}
                        </Button>
                      ) : null}
                      {isContractorManager &&
                      ['submitted', 'under_review', 'clarification_requested', 'disputed'].includes(
                        detail.changeRequest.state,
                      ) ? (
                        <Button
                          type="button"
                          loading={saving}
                          disabled={!isOnline || !detail.changeRequest.isBaseVersionCurrent}
                          onClick={() => void handleTransition('contractor_approved')}
                        >
                          {locale === 'kn'
                            ? 'ಗುತ್ತಿಗೆದಾರರಾಗಿ ಅನುಮೋದಿಸಿ (ಗ್ರಾಹಕರಿಗೆ ಕಳುಹಿಸಿ)'
                            : 'Approve as Contractor & Send to Homeowner'}
                        </Button>
                      ) : null}
                      {isContractorManager && detail.changeRequest.state === 'customer_approved' ? (
                        <Button
                          type="button"
                          loading={saving}
                          disabled={!isOnline || !detail.changeRequest.isBaseVersionCurrent}
                          leftIcon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void handleTransition('implemented')}
                        >
                          {locale === 'kn'
                            ? 'ಬದಲಾವಣೆ ಜಾರಿಗೊಳಿಸಿ ಮತ್ತು ಹೊಸ ಒಪ್ಪಂದ ಆವೃತ್ತಿ ರಚಿಸಿ'
                            : 'Implement Change & Lock New Contract Version'}
                        </Button>
                      ) : null}
                      {detail.changeRequest.state === 'contractor_approved' ? (
                        <StatusIndicator
                          tone="bronze"
                          label={
                            locale === 'kn'
                              ? 'ಮನೆ ಮಾಲೀಕರ ಖಾತೆಯಿಂದ ಅನುಮೋದನೆಗೆ ಕಾಯಲಾಗುತ್ತಿದೆ (ಗುತ್ತಿಗೆದಾರರು ಗ್ರಾಹಕರ ಪರವಾಗಿ ಒಪ್ಪಲು ಸಾಧ್ಯವಿಲ್ಲ)'
                              : 'Awaiting homeowner account sign-off (contractors cannot approve on customer behalf)'
                          }
                        />
                      ) : null}
                      {isContractorManager && detail.changeRequest.state !== 'customer_approved' ? (
                        <Button
                          type="button"
                          variant="ghost"
                          loading={saving}
                          disabled={!isOnline}
                          onClick={() => void handleTransition('withdrawn')}
                        >
                          {locale === 'kn' ? 'ಹಿಂಪಡೆಯಿರಿ' : 'Withdraw Request'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </SurfaceCard>

              {/* Material Recoveries Section */}
              <SurfaceCard>
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಮರುಪಡೆಯುವಿಕೆ ದಾಖಲೆ' : 'Recoverable Material Credits'}
                </h2>
                {detail.materialRecoveries.length === 0 ? (
                  <p className="mt-2 text-sm text-[var(--gh-ink-muted)]">
                    {locale === 'kn'
                      ? 'ಇನ್ನೂ ಯಾವುದೇ ಸಾಮಗ್ರಿ ಮರುಪಡೆಯುವಿಕೆ ದಾಖಲಿಸಿಲ್ಲ.'
                      : 'No recoverable material return, reuse, or transfer entries recorded yet.'}
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {detail.materialRecoveries.map((mr) => (
                      <div
                        key={mr.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-[var(--gh-ink)]">
                            {mr.materialName} · {labelForRecoveryType(mr.recoveryType, locale)}
                          </p>
                          <p className="text-xs text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ಖರೀದಿ:' : 'Bought:'}{' '}
                            <MoneyAmount paise={mr.originalPurchasePaise} /> ·{' '}
                            {locale === 'kn' ? 'ಮರುಪಡೆಯುವಿಕೆ:' : 'Recovery:'}{' '}
                            <MoneyAmount
                              paise={mr.verifiedRecoveryPaise ?? mr.estimatedRecoveryPaise}
                            />{' '}
                            · {locale === 'kn' ? 'ಶುಲ್ಕ:' : 'Restocking:'}{' '}
                            <MoneyAmount paise={mr.restockingChargePaise} />
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusIndicator
                            tone={mr.status === 'verified' ? 'verified' : 'bronze'}
                            label={humanizeStatus(mr.status, locale).label}
                          />
                          {isContractorManager &&
                          mr.status === 'estimated' &&
                          detail.changeRequest.state !== 'implemented' ? (
                            <Button
                              type="button"
                              size="md"
                              variant="secondary"
                              onClick={() =>
                                void handleVerifyRecovery(mr.id, mr.estimatedRecoveryPaise)
                              }
                            >
                              <CheckCircle2 className="mr-1 h-4 w-4" aria-hidden="true" />
                              {locale === 'kn' ? 'ದೃಢೀಕರಿಸಿ' : 'Verify'}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {isContractorManager && detail.changeRequest.state !== 'implemented' ? (
                  <>
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--gh-hairline)] pt-4">
                      <button type="button" onClick={() => setRecoverySheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]" >
                        <span>{locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಮರುಪಡೆಯುವಿಕೆ ಸೇರಿಸಿ' : '+ Material Recovery'}</span>
                      </button>
                    </div>
                    <Drawer
                      open={recoverySheetOpen}
                      onClose={() => setRecoverySheetOpen(false)}
                      title={locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಮರುಪಡೆಯುವಿಕೆ ಸೇರಿಸಿ' : 'Add Material Recovery'}
                      closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                      size="lg"
                    >
                  <form
                    onSubmit={(e) => void handleAddRecovery(e)}
                    className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--gh-hairline)] pt-4 sm:grid-cols-3"
                  >
                    <InputField
                      label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಹೆಸರು' : 'Material Name'}
                      value={mrecName}
                      onChange={(e) => setMrecName(e.target.value)}
                      required
                    />
                    <SelectField
                      label={locale === 'kn' ? 'ವಿಧಾನ' : 'Recovery Method'}
                      value={mrecType}
                      onChange={(e) => setMrecType(e.target.value)}
                      options={RECOVERY_TYPES.map((rt) => ({ value: rt.value, label: rt[locale] }))}
                    />
                    <InputField
                      label={
                        locale === 'kn' ? 'ಬ್ಯಾಚ್ / ಬಿಲ್ ಕೋಡ್ (ಐಚ್ಛಿಕ)' : 'Batch / Bill Key (optional)'
                      }
                      value={mrecRefKey}
                      onChange={(e) => setMrecRefKey(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Quantity'}
                      inputMode="decimal"
                      value={mrecQty}
                      onChange={(e) => setMrecQty(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಮೂಲ ಖರೀದಿ ಮೊತ್ತ (₹)' : 'Original Purchase (₹)'}
                      inputMode="decimal"
                      value={mrecOrigRupees}
                      onChange={(e) => setMrecOrigRupees(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಅಂದಾಜು ಮರುಪಡೆಯುವಿಕೆ (₹)' : 'Estimated Recovery (₹)'}
                      inputMode="decimal"
                      value={mrecEstRupees}
                      onChange={(e) => setMrecEstRupees(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಮರು-ದಾಸ್ತಾನು ಶುಲ್ಕ (₹)' : 'Restocking Charge (₹)'}
                      inputMode="decimal"
                      value={mrecRestockRupees}
                      onChange={(e) => setMrecRestockRupees(e.target.value)}
                    />
                    <div className="flex items-end">
                      <Button type="submit" variant="secondary" loading={saving}>
                        {locale === 'kn' ? 'ಮರುಪಡೆಯುವಿಕೆ ಸೇರಿಸಿ' : 'Add Material Recovery'}
                      </Button>
                    </div>
                  </form>
                    </Drawer>
                  </>
                ) : null}
              </SurfaceCard>

              {/* Immutable Event Timeline */}
              <SurfaceCard>
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn'
                    ? 'ಬದಲಾಯಿಸಲಾಗದ ಅನುಮೋದನೆ ಇತಿಹಾಸ'
                    : 'Append-Only ScopeLock Audit History'}
                </h2>
                <ul className="mt-3 space-y-2 text-sm">
                  {detail.events.map((ev) => (
                    <li
                      key={ev.id}
                      className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--gh-ink)]">
                          {humanizeStatus(ev.toState, locale).label}
                        </span>
                        <span className="text-xs text-[var(--gh-ink-muted)]">
                          {ev.actorName} ({humanizeRole(ev.actorRole, locale)}) ·{' '}
                          {formatIndiaDate(ev.createdAt.slice(0, 10), locale)}
                        </span>
                      </div>
                      {ev.comment ? (
                        <p className="mt-1 text-xs text-[var(--gh-ink-soft)]">{ev.comment}</p>
                      ) : null}
                      <p className="mt-1 font-mono text-[11px] text-[var(--gh-accent)]">
                        SHA-256: {ev.snapshotHash.slice(0, 16)}…
                      </p>
                    </li>
                  ))}
                </ul>
              </SurfaceCard>

              {/* Sprint 5 — BOQ setup, live diff & print summary */}
              <SurfaceCard>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'BOQ ಮತ್ತು ಒಪ್ಪಂದ ಆವೃತ್ತಿಗಳು' : 'BOQ & Contract Versions'}
                  </h2>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => window.print()}
                  >
                    {locale === 'kn' ? 'BOQ ಸಾರಾಂಶ ಮುದ್ರಿಸಿ' : 'Print BOQ Summary'}
                  </Button>
                </div>

                {boqLoading ? (
                  <div className="mt-4">
                    <LoadingState label={t.statusPage.loadingLabel} />
                  </div>
                ) : boqError ? (
                  <p role="alert" className="mt-3 text-sm font-medium text-[var(--nn-status-critical)]">
                    {boqError}
                  </p>
                ) : boqData ? (
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--gh-ink-soft)]">
                      <StatusIndicator tone="bronze" label={`${boqData.contractNumber} · v${boqData.versionNumber}`} />
                      {boqData.parentVersionId ? (
                        <span>
                          {locale === 'kn' ? 'ಮೂಲ:' : 'Parent:'} {boqData.parentVersionId.slice(0, 12)}…
                        </span>
                      ) : null}
                      <span className="font-mono">
                        SHA-256: {boqData.contentSha256.slice(0, 12)}…
                      </span>
                      <span>{boqData.source === 'table' ? 'BOQ items' : 'Quotation snapshot'}</span>
                    </div>

                    {boqData.items.length === 0 ? (
                      <p className="text-sm text-[var(--gh-ink-soft)]">
                        {locale === 'kn'
                          ? 'ಈ ಆವೃತ್ತಿಗೆ BOQ ಐಟಂಗಳಿಲ್ಲ. ಕೆಳಗೆ ಮೊದಲ ಬಿಲ್ ಆಫ್ ಕ್ವಾಂಟಿಟೀಸ್ ಸೆಟ್ ಮಾಡಿ.'
                          : 'No BOQ items for this version yet. Set up the first bill of quantities below.'}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {boqData.items.map((item) => (
                          <div
                            key={`${item.sortOrder}-${item.description}`}
                            className="flex items-baseline justify-between gap-3 border-b border-[var(--gh-hairline)] py-2 text-sm last:border-b-0"
                          >
                            <div className="min-w-0">
                              <p className="font-medium break-words text-[var(--gh-ink)]">{item.description}</p>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {item.category} · {item.quantityMilli / 1000} {item.unit} ×{' '}
                                <MoneyAmount paise={item.unitRatePaise} />
                                {item.taxBps > 0 ? ` · GST ${item.taxBps / 100}%` : ''}
                              </p>
                            </div>
                            <MoneyAmount paise={item.lineTotalPaise} className="shrink-0 font-semibold" />
                          </div>
                        ))}
                        <div className="flex flex-wrap justify-end gap-x-5 gap-y-1 pt-2 text-sm">
                          <span className="text-[var(--gh-ink-soft)]">
                            {locale === 'kn' ? 'ಉಪಮೊತ್ತ:' : 'Subtotal:'}{' '}
                            <MoneyAmount paise={boqData.totals.subtotalPaise} className="font-semibold text-[var(--gh-ink)]" />
                          </span>
                          <span className="text-[var(--gh-ink-soft)]">
                            GST: <MoneyAmount paise={boqData.totals.taxPaise} className="font-semibold text-[var(--gh-ink)]" />
                          </span>
                          <span className="text-[var(--gh-ink-soft)]">
                            {locale === 'kn' ? 'ಒಟ್ಟು:' : 'Grand Total:'}{' '}
                            <MoneyAmount paise={boqData.totals.grandTotalPaise} className="font-bold text-[var(--gh-ink)]" />
                          </span>
                        </div>
                      </div>
                    )}

                    {isContractorManager && boqData.items.length === 0 ? (
                      <>
                        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--gh-hairline)] pt-4">
                          <button type="button" onClick={() => setBoqSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]" >
                            <span>{locale === 'kn' ? 'BOQ ಸೇರಿಸಿ' : '+ Add BOQ Items'}</span>
                          </button>
                        </div>
                        <Drawer
                          open={boqSheetOpen}
                          onClose={() => setBoqSheetOpen(false)}
                          title={locale === 'kn' ? 'BOQ ಸೆಟಪ್' : 'BOQ Setup — current version only'}
                          subtitle={
                            locale === 'kn'
                              ? 'ಪ್ರಸ್ತುತ ಒಪ್ಪಂದ ಆವೃತ್ತಿಗೆ ಐಟಂಗಳನ್ನು ಸೇರಿಸಿ.'
                              : 'Add itemized BOQ rows to the current contract version.'
                          }
                          closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                          size="xl"
                        >
                      <form onSubmit={(e) => void handleSaveBoq(e)} className="space-y-3">
                        {boqRows.map((row, index) => (
                          <div key={index} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                            <InputField
                              label={locale === 'kn' ? 'ವರ್ಗ' : 'Category'}
                              value={row.category}
                              onChange={(e) =>
                                setBoqRows((prev) =>
                                  prev.map((r, i) => (i === index ? { ...r, category: e.target.value } : r)),
                                )
                              }
                              required
                            />
                            <div className="sm:col-span-2">
                              <InputField
                                label={locale === 'kn' ? 'ವಿವರಣೆ' : 'Description'}
                                value={row.description}
                                onChange={(e) =>
                                  setBoqRows((prev) =>
                                    prev.map((r, i) => (i === index ? { ...r, description: e.target.value } : r)),
                                  )
                                }
                                required
                              />
                            </div>
                            <SelectField
                              label={locale === 'kn' ? 'ಘಟಕ' : 'Unit'}
                              value={row.unit}
                              onChange={(e) =>
                                setBoqRows((prev) =>
                                  prev.map((r, i) => (i === index ? { ...r, unit: e.target.value } : r)),
                                )
                              }
                              options={MEASUREMENT_UNITS.map((u) => ({ value: u.value, label: u[locale] }))}
                            />
                            <InputField
                              label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Quantity'}
                              inputMode="decimal"
                              value={row.quantity}
                              onChange={(e) =>
                                setBoqRows((prev) =>
                                  prev.map((r, i) => (i === index ? { ...r, quantity: e.target.value } : r)),
                                )
                              }
                              required
                            />
                            <InputField
                              label={locale === 'kn' ? 'ದರ (₹)' : 'Rate (₹)'}
                              inputMode="decimal"
                              value={row.rateRupees}
                              onChange={(e) =>
                                setBoqRows((prev) =>
                                  prev.map((r, i) => (i === index ? { ...r, rateRupees: e.target.value } : r)),
                                )
                              }
                              required
                            />
                            <div className="flex items-end gap-2">
                              <InputField
                                label="GST %"
                                inputMode="decimal"
                                value={row.taxPercent}
                                onChange={(e) =>
                                  setBoqRows((prev) =>
                                    prev.map((r, i) => (i === index ? { ...r, taxPercent: e.target.value } : r)),
                                  )
                                }
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="md"
                                aria-label={locale === 'kn' ? 'ಸಾಲು ತೆಗೆಯಿರಿ' : 'Remove line'}
                                onClick={() => setBoqRows((prev) => prev.filter((_, i) => i !== index))}
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </div>
                          </div>
                        ))}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                            onClick={() =>
                              setBoqRows((prev) => [
                                ...prev,
                                { category: 'Civil', description: '', unit: 'sq.ft', quantity: '1', rateRupees: '0', taxPercent: '18' },
                              ])
                            }
                          >
                            {locale === 'kn' ? 'ಸಾಲು ಸೇರಿಸಿ' : 'Add Line'}
                          </Button>
                          <Button type="submit" loading={boqSaving}>
                            {locale === 'kn' ? 'BOQ ಉಳಿಸಿ' : 'Save BOQ Items'}
                          </Button>
                        </div>
                      </form>
                        </Drawer>
                      </>
                    ) : null}

                    {boqDiff && boqDiff.baseVersionId ? (
                      <div className="space-y-2 border-t border-[var(--gh-hairline)] pt-4">
                        <div className="flex flex-wrap gap-2">
                          <StatusIndicator
                            tone="neutral"
                            label={`v${boqDiff.baseVersionNumber} · ₹${(boqDiff.baseTotals.grandTotalPaise / 100).toLocaleString('en-IN')}`}
                          />
                          <StatusIndicator
                            tone="bronze"
                            label={`v${boqDiff.revisedVersionNumber} · ₹${(boqDiff.revisedTotals.grandTotalPaise / 100).toLocaleString('en-IN')}`}
                          />
                          <StatusIndicator
                            tone={boqDiff.deltaGrandTotalPaise >= 0 ? 'verified' : 'attention'}
                            label={`${boqDiff.deltaGrandTotalPaise >= 0 ? '+' : ''}₹${(boqDiff.deltaGrandTotalPaise / 100).toLocaleString('en-IN')}`}
                          />
                          {boqDiff.scheduleImpactDays !== 0 ? (
                            <StatusIndicator
                              tone="attention"
                              label={`${boqDiff.scheduleImpactDays > 0 ? '+' : ''}${boqDiff.scheduleImpactDays} ${locale === 'kn' ? 'ದಿನಗಳು' : 'days'}`}
                            />
                          ) : null}
                        </div>
                        <ul className="space-y-1 text-xs text-[var(--gh-ink-soft)]">
                          {boqDiff.entries
                            .filter((entry) => entry.change !== 'unchanged')
                            .slice(0, 8)
                            .map((entry) => (
                              <li key={entry.key} className="flex flex-wrap items-baseline justify-between gap-2">
                                <span className="break-words">
                                  <span className="font-semibold text-[var(--gh-ink)]">{entry.description}</span> ·{' '}
                                  {entry.change}
                                </span>
                                <MoneyAmount paise={entry.deltaTotalPaise} showSign className="font-semibold" />
                              </li>
                            ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-[var(--gh-ink-soft)]">
                    {locale === 'kn'
                      ? 'ಒಪ್ಪಂದದ BOQ ಲೋಡ್ ಮಾಡಲು ಬದಲಾವಣೆ ವಿನಂತಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.'
                      : 'Select a change request to load its contract BOQ.'}
                  </p>
                )}
              </SurfaceCard>

              {boqData ? (
                <section className="hidden print:block" aria-hidden="true">
                  <h2>BOQ & ScopeLock Summary — {boqData.contractNumber} v{boqData.versionNumber}</h2>
                  <p>
                    SHA-256: {boqData.contentSha256} · Grand Total:{' '}
                    <span className="font-mono tabular-nums">
                      ₹{(boqData.totals.grandTotalPaise / 100).toLocaleString('en-IN')}
                    </span>
                  </p>
                  <ul>
                    {boqData.items.map((item) => (
                      <li key={`${item.sortOrder}-${item.description}`}>
                        {item.description} — {item.quantityMilli / 1000} {item.unit} ×{' '}
                        <span className="font-mono tabular-nums">
                          ₹{(item.unitRatePaise / 100).toLocaleString('en-IN')} = ₹
                          {(item.lineTotalPaise / 100).toLocaleString('en-IN')}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {detail ? (
                    <p>
                      Change Request: {detail.changeRequest.crNumber} · {detail.changeRequest.state} · Schedule
                      impact: {boqDiff?.scheduleImpactDays ?? detail.changeRequest.scheduleImpactDays} days
                    </p>
                  ) : null}
                </section>
              ) : null}
            </>
          )}
        </div>
      </AuthenticatedShell>
    );
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <ContextualPageHeader
          eyebrow={
            locale === 'kn'
              ? 'ಸ್ಕೋಪ್‌ಲಾಕ್ · ಕೆಲಸ ಬದಲಾವಣೆ ಮತ್ತು ಒಪ್ಪಂದ ರಕ್ಷಣೆ'
              : 'ScopeLock · Work Change & Contract Integrity'
          }
          title={locale === 'kn' ? 'ಕೆಲಸದ ಬದಲಾವಣೆ ವಿನಂತಿಗಳು' : 'Change Requests & Settlements'}
          subtitle={
            locale === 'kn'
              ? 'ಹೆಚ್ಚುವರಿ ಕೆಲಸ, ವಿನ್ಯಾಸ ಬದಲಾವಣೆ ಮತ್ತು ದರ ಪರಿಷ್ಕರಣೆಗಳ ಪಾರದರ್ಶಕ ಅನುಮೋದನೆ.'
              : 'Track extra work, specification shifts, and client-approved scope settlements.'
          }
          imageSrc="/images/sunlit/blueprint-desk.webp"
          actions={
            <Link
              to="/app/contractor/profitguard"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-glass-bg-strong)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
            >
              <Layers className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ ತೆರೆಯಿರಿ' : 'Open ProfitGuard'}</span>
            </Link>
          }
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : crList.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಇನ್ನೂ ಬದಲಾವಣೆ ವಿನಂತಿಗಳಿಲ್ಲ' : 'No ScopeLock change requests yet'}
            description={
              locale === 'kn'
                ? 'ಸೈಟ್ ಒಪ್ಪಂದ v1 ಬಿಡುಗಡೆಯಾದ ನಂತರ ಯಾವುದೇ ಕೆಲಸ ಸೇರ್ಪಡೆ, ಬದಲಾವಣೆ ಅಥವಾ ರದ್ದತಿಯನ್ನು ಕೆಳಗೆ ದಾಖಲಿಸಿ.'
                : 'After SmartContract v1 is issued or agreed, record any extra work, specification shift, or fair cancellation below.'
            }
          />
        ) : (
          <>
            {/* Mobile stacked ScopeLock cards */}
            <div className="space-y-3 md:hidden">
              {crList.map((r) => {
                const st = humanizeStatus(r.state, locale);
                return (
                  <SurfaceCard key={r.id} elevated>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/app/contractor/scopelock/${r.id}`}
                          className="font-mono text-xs font-semibold text-[var(--gh-accent)] hover:underline"
                        >
                          {r.crNumber}
                        </Link>
                        <p className="mt-0.5 font-medium text-[var(--gh-ink)]">
                          <Link
                            to={`/app/contractor/scopelock/${r.id}`}
                            className="hover:text-[var(--gh-accent)]"
                          >
                            {r.title}
                          </Link>
                        </p>
                        <p className="text-xs text-[var(--gh-ink-muted)]">
                          {labelForChangeType(r.changeType, locale)}
                        </p>
                      </div>
                      <p className="font-editorial text-lg font-bold text-[var(--gh-ink)]">
                        <MoneyAmount paise={r.netCustomerDeltaPaise} showSign />
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[rgba(241,237,230,0.08)] pt-2">
                      <StatusIndicator tone={st.tone} label={st.label} />
                      {!r.isBaseVersionCurrent && r.state !== 'implemented' ? (
                        <StatusIndicator
                          tone="attention"
                          label={locale === 'kn' ? 'ರೀಬೇಸ್ ಬೇಕು' : 'Rebase Needed'}
                        />
                      ) : null}
                    </div>
                  </SurfaceCard>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block">
              <DataTable
                caption={locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ ಪಟ್ಟಿ' : 'ScopeLock Change Requests'}
                rows={crList}
                rowKey={(r) => r.id}
                emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ವಿನಂತಿಗಳಿಲ್ಲ' : 'No change requests'}
                columns={[
                  {
                    key: 'num',
                    header: locale === 'kn' ? 'ವಿನಂತಿ #' : 'CR #',
                    render: (r) => (
                      <Link
                        to={`/app/contractor/scopelock/${r.id}`}
                        className="font-mono font-semibold text-[var(--gh-accent)] hover:underline"
                      >
                        {r.crNumber}
                      </Link>
                    ),
                  },
                  {
                    key: 'title',
                    header: locale === 'kn' ? 'ವಿಷಯ' : 'Title',
                    render: (r) => (
                      <div>
                        <Link
                          to={`/app/contractor/scopelock/${r.id}`}
                          className="font-medium text-[var(--gh-ink)] hover:text-[var(--gh-accent)]"
                        >
                          {r.title}
                        </Link>
                        <p className="text-xs text-[var(--gh-ink-muted)]">
                          {labelForChangeType(r.changeType, locale)}
                        </p>
                      </div>
                    ),
                  },
                  {
                    key: 'delta',
                    header: locale === 'kn' ? 'ಗ್ರಾಹಕ ಮೊತ್ತ ಬದಲಾವಣೆ' : 'Customer Delta',
                    align: 'right',
                    render: (r) => <MoneyAmount paise={r.netCustomerDeltaPaise} showSign />,
                  },
                  {
                    key: 'state',
                    header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                    render: (r) => {
                      const st = humanizeStatus(r.state, locale);
                      return (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusIndicator tone={st.tone} label={st.label} />
                          {!r.isBaseVersionCurrent && r.state !== 'implemented' ? (
                            <StatusIndicator
                              tone="attention"
                              label={locale === 'kn' ? 'ರೀಬೇಸ್ ಬೇಕು' : 'Rebase Needed'}
                            />
                          ) : null}
                        </div>
                      );
                    },
                  },
                ]}
              />
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setCrSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]" >
            <span>{locale === 'kn' ? 'ಹೊಸ ಬದಲಾವಣೆ ಕರಡು ಸೇರಿಸಿ' : '+ New ScopeLock CR'}</span>
          </button>
        </div>
        <Drawer
          open={crSheetOpen}
          onClose={() => setCrSheetOpen(false)}
          title={locale === 'kn' ? 'ಹೊಸ ಕೆಲಸ ಬದಲಾವಣೆ ಕರಡು ರಚಿಸಿ' : 'Draft ScopeLock Change Request'}
          closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
          size="xl"
        >
          <form onSubmit={(e) => void handleCreateCr(e)} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField
                label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್' : 'Construction Site'}
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                required
              />
              <SelectField
                label={locale === 'kn' ? 'ಬದಲಾವಣೆ ವಿಧ' : 'Change Type'}
                value={changeType}
                onChange={(e) => setChangeType(e.target.value)}
                options={CHANGE_TYPES.map((ct) => ({ value: ct.value, label: ct[locale] }))}
              />
              <InputField
                label={locale === 'kn' ? 'ಕಾಲಾವಧಿ ಬದಲಾವಣೆ (ದಿನಗಳು)' : 'Schedule Impact (days)'}
                inputMode="numeric"
                value={scheduleDays}
                onChange={(e) => setScheduleDays(e.target.value)}
              />
            </div>

            <InputField
              label={locale === 'kn' ? 'ಬದಲಾವಣೆ ಶೀರ್ಷಿಕೆ' : 'Change Title'}
              placeholder={
                locale === 'kn' ? 'ಟೆರೇಸ್ ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ ಸೇರ್ಪಡೆ' : 'Terrace Waterproofing & Coba Upgrade'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <InputField
              label={locale === 'kn' ? 'ವಿವರಣೆ ಮತ್ತು ಕಾರಣ' : 'Scope & Reason'}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <InputField
                label={locale === 'kn' ? 'ಮೂಲ ಕೆಲಸದ ಮೌಲ್ಯ (₹)' : 'Original Work Value (₹)'}
                inputMode="decimal"
                value={origRupees}
                onChange={(e) => setOrigRupees(e.target.value)}
              />
              <InputField
                label={locale === 'kn' ? 'ಪರಿಷ್ಕೃತ ಮೌಲ್ಯ (₹)' : 'Revised Work Value (₹)'}
                inputMode="decimal"
                value={revRupees}
                onChange={(e) => setRevRupees(e.target.value)}
              />
            </div>

            <details className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
              <summary className="cursor-pointer text-sm font-semibold text-[var(--gh-accent)]">
                {locale === 'kn'
                  ? 'ವಿವರವಾದ ವೆಚ್ಚ, ಸಾಮಗ್ರಿ ಮತ್ತು ತೆರಿಗೆ ವಿಂಗಡಣೆ (ಐಚ್ಛಿಕ)'
                  : 'Detailed Cost, Material & Tax Breakdown (Optional)'}
              </summary>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <InputField
                  label={locale === 'kn' ? 'ಪೂರ್ಣಗೊಂಡ ಕೆಲಸ (₹)' : 'Completed Work (₹)'}
                  inputMode="decimal"
                  value={completedRupees}
                  onChange={(e) => setCompletedRupees(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಆಂತರಿಕ ವೆಚ್ಚ ಬದಲಾವಣೆ (₹)' : 'Contractor Cost Delta (₹)'}
                  inputMode="decimal"
                  value={internalCostRupees}
                  onChange={(e) => setInternalCostRupees(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಖರೀದಿಸಿದ ಸಾಮಗ್ರಿ (₹)' : 'Material Purchases (₹)'}
                  inputMode="decimal"
                  value={matPurchaseRupees}
                  onChange={(e) => setMatPurchaseRupees(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಮರುಪಡೆಯುವ ಸಾಮಗ್ರಿ ಕ್ರೆಡಿಟ್ (₹)' : 'Recoverable Credit (₹)'}
                  inputMode="decimal"
                  value={matRecoverableRupees}
                  onChange={(e) => setMatRecoverableRupees(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಕಾರ್ಮಿಕ ಬದ್ಧತೆ (₹)' : 'Labour Commitments (₹)'}
                  inputMode="decimal"
                  value={labourCommitRupees}
                  onChange={(e) => setLabourCommitRupees(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ನೆಲಸಮ / ಇತರ ವೆಚ್ಚ (₹)' : 'Demolition / Rework (₹)'}
                  inputMode="decimal"
                  value={demoReworkRupees}
                  onChange={(e) => setDemoReworkRupees(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಹೆಚ್ಚುವರಿ ಅರ್ಹ ವೆಚ್ಚ (₹)' : 'Additional Eligible Exp (₹)'}
                  inputMode="decimal"
                  value={extraExpRupees}
                  onChange={(e) => setExtraExpRupees(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ತೆರಿಗೆ ಬದಲಾವಣೆ (₹)' : 'Tax Delta (₹)'}
                  inputMode="decimal"
                  value={taxDeltaRupees}
                  onChange={(e) => setTaxDeltaRupees(e.target.value)}
                />
              </div>
            </details>

            {changeType === 'defect_rework' ? (
              <label className="flex items-center gap-2 text-sm text-[var(--gh-ink)]">
                <input
                  type="checkbox"
                  checked={mixedScopeApproved}
                  onChange={(e) => setMixedScopeApproved(e.target.checked)}
                  className="h-4 w-4 accent-[#C6A477]"
                />
                <span>
                  {locale === 'kn'
                    ? 'ದೋಷ ಸರಿಪಡಿಸುವಿಕೆ ₹0 ಗ್ರಾಹಕ ಶುಲ್ಕದೊಂದಿಗೆ ಉಳಿಯುತ್ತದೆ (ಹೆಚ್ಚುವರಿ ಉನ್ನತೀಕರಣ ಇದ್ದಲ್ಲಿ ಮಾತ್ರ ಟಿಕ್ ಮಾಡಿ)'
                    : 'Defect repair stays ₹0 customer charge unless explicit mixed-scope upgrade approved'}
                </span>
              </label>
            ) : null}

            <div className="space-y-2 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಐಚ್ಛಿಕ ಐಟಂವಾರು ಸಾಲುಗಳು' : 'Optional Itemized Line Breakdown'}
                </p>
                <Button
                  type="button"
                  size="md"
                  variant="secondary"
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      {
                        action: 'add',
                        description: '',
                        unit: 'sqft',
                        quantity: '100',
                        unitRateRupees: '0',
                        taxPercent: '0',
                        internalCostRupees: '0',
                      },
                    ])
                  }
                >
                  {locale === 'kn' ? 'ಐಟಂ ಸೇರಿಸಿ' : 'Add Item Line'}
                </Button>
              </div>
              {items.map((row, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-6">
                  <div className="sm:col-span-2">
                    <InputField
                      label={locale === 'kn' ? 'ಐಟಂ ವಿವರ' : 'Item Description'}
                      value={row.description}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, description: e.target.value } : l,
                          ),
                        )
                      }
                      required
                    />
                  </div>
                  <SelectField
                    label={locale === 'kn' ? 'ಘಟಕ' : 'Unit'}
                    value={row.unit}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, unit: e.target.value } : l)),
                      )
                    }
                    options={MEASUREMENT_UNITS.map((u) => ({ value: u.value, label: u[locale] }))}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Qty'}
                    inputMode="decimal"
                    value={row.quantity}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)),
                      )
                    }
                  />
                  <InputField
                    label={locale === 'kn' ? 'ದರ (₹)' : 'Rate (₹)'}
                    inputMode="decimal"
                    value={row.unitRateRupees}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, unitRateRupees: e.target.value } : l,
                        ),
                      )
                    }
                  />
                  <div className="flex items-end gap-2">
                    <InputField
                      label={locale === 'kn' ? 'GST %' : 'Tax %'}
                      inputMode="decimal"
                      value={row.taxPercent}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, taxPercent: e.target.value } : l,
                          ),
                        )
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label={locale === 'kn' ? 'ಸಾಲು ತೆಗೆಯಿರಿ' : 'Remove item'}
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-4 w-4 text-[#B54B4B]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <Button
              type="submit"
              loading={saving}
              disabled={!isOnline}
              leftIcon={<GitBranch className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಬದಲಾವಣೆ ಕರಡು ಉಳಿಸಿ' : 'Save ScopeLock Draft'}
            </Button>
          </form>
        </Drawer>
      </div>
    </AuthenticatedShell>
  );
}
