import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Building2, CheckCircle2, ShieldAlert, Wrench } from 'lucide-react';
import {
  Button,
  InputField,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import type { Locale } from '@gahariel/schemas';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId, parseRupeesToPaise, todayIsoIst } from '../../lib/moneyInput.js';

const lifecycleResponseSchema = z.object({
  project: z.object({
    id: z.string(),
    name: z.string(),
    buildingId: z.string().nullable(),
    engagementCategory: z.string(),
    parentProjectId: z.string().nullable(),
    constructionCompletedAt: z.string().nullable(),
    handoverReportedAt: z.string().nullable(),
    handoverAcknowledgedAt: z.string().nullable(),
    completionNotes: z.string().nullable(),
    version: z.number(),
  }),
  states: z.object({
    physicalConstruction: z.string(),
    customerHandover: z.enum(['not_started', 'contractor_reported', 'customer_acknowledged']),
    customerReceivables: z.enum(['settled', 'pending', 'uncontracted']),
    supplierLiabilities: z.enum(['settled', 'pending']).optional(),
    workerLiabilities: z.enum(['settled', 'pending']).optional(),
    overallFinancialClosure: z.enum(['open', 'partially_settled', 'closed']).optional(),
    customerOutstandingPaise: z.number(),
    supplierOutstandingPaise: z.number().optional(),
    workerOutstandingPaise: z.number().optional(),
  }),
  warrantyDefectRecords: z
    .array(
      z.object({
        id: z.string(),
        record_kind: z.string(),
        description: z.string(),
        customer_charge_paise: z.number(),
        contractor_cost_paise: z.number(),
        recorded_date: z.string(),
        notes: z.string().nullable(),
      }),
    )
    .default([]),
  disclaimer: z.object({
    en: z.string(),
    kn: z.string(),
  }),
});

const buildingSummaryResponseSchema = z.object({
  building: z.object({
    id: z.string(),
    building_name: z.string(),
    building_name_kn: z.string().nullable().optional(),
    address_text: z.string(),
    city: z.string(),
  }),
  totals: z.object({
    totalContractedPaise: z.number(),
    totalReceivedPaise: z.number(),
    totalOutstandingPaise: z.number(),
    totalContractorCostPaise: z.number().optional(),
    totalWarrantyDefectCostPaise: z.number().optional(),
    activeQuotaSlotsUsed: z.number().optional(),
    completedEngagementCount: z.number(),
  }),
  engagements: z.array(
    z.object({
      projectId: z.string(),
      code: z.string(),
      name: z.string(),
      status: z.string(),
      engagementCategory: z.string(),
      handoverStatus: z.string(),
      constructionCompletedAt: z.string().nullable(),
      contractedPaise: z.number(),
      receivedPaise: z.number(),
      outstandingPaise: z.number(),
      contractorCostPaise: z.number().optional(),
      warrantyDefectCostPaise: z.number().optional(),
    }),
  ),
});

const completeResponseSchema = z.object({
  projectId: z.string(),
  status: z.string(),
  handoverStatus: z.string(),
  financialClosureStatus: z.string(),
  customerOutstandingPaise: z.number(),
  version: z.number(),
});

const handoverReportResponseSchema = z.object({
  projectId: z.string(),
  handoverStatus: z.string(),
  version: z.number(),
});

const buildingCreateResponseSchema = z.object({
  building: z.object({
    id: z.string(),
    buildingName: z.string(),
  }),
});

const engagementCreateResponseSchema = z.object({
  project: z.object({
    id: z.string(),
    buildingId: z.string(),
    code: z.string(),
    name: z.string(),
  }),
});

const warrantyCreateResponseSchema = z.object({
  record: z.object({
    id: z.string(),
    projectId: z.string(),
    recordKind: z.string(),
    customerChargePaise: z.number(),
    contractorCostPaise: z.number(),
  }),
});

function handoverLabel(
  status: 'not_started' | 'contractor_reported' | 'customer_acknowledged',
  locale: Locale,
): { label: string; tone: 'neutral' | 'bronze' | 'verified' } {
  if (status === 'customer_acknowledged') {
    return {
      label: locale === 'kn' ? 'ಗ್ರಾಹಕರು ಹಸ್ತಾಂತರ ಒಪ್ಪಿದ್ದಾರೆ' : 'Customer acknowledged handover',
      tone: 'verified',
    };
  }
  if (status === 'contractor_reported') {
    return {
      label:
        locale === 'kn'
          ? 'ಗುತ್ತಿಗೆದಾರರು ವರದಿ ಮಾಡಿದ್ದಾರೆ (ಗ್ರಾಹಕರ ಒಪ್ಪಿಗೆಗೆ ಬಾಕಿ)'
          : 'Contractor reported (awaiting customer acknowledgement)',
      tone: 'bronze',
    };
  }
  return {
    label: locale === 'kn' ? 'ಹಸ್ತಾಂತರ ಇನ್ನೂ ಆರಂಭವಾಗಿಲ್ಲ' : 'Handover not started',
    tone: 'neutral',
  };
}

function closureLabel(
  status: 'open' | 'partially_settled' | 'closed' | undefined,
  locale: Locale,
): { label: string; tone: 'neutral' | 'attention' | 'verified' } {
  if (status === 'closed') {
    return {
      label: locale === 'kn' ? 'ಹಣಕಾಸು ಸಂಪೂರ್ಣ ಪೂರ್ಣಗೊಂಡಿದೆ' : 'Financially settled',
      tone: 'verified',
    };
  }
  if (status === 'partially_settled') {
    return {
      label: locale === 'kn' ? 'ಬಾಕಿ ಪಾವತಿಗಳು ಇವೆ' : 'Outstanding payments pending',
      tone: 'attention',
    };
  }
  return {
    label: locale === 'kn' ? 'ಲೆಕ್ಕ ತೆರೆದಿದೆ' : 'Open ledger',
    tone: 'neutral',
  };
}

function warrantyKindLabel(kind: string, locale: Locale): string {
  if (kind === 'warranty_obligation') {
    return locale === 'kn' ? 'ವಾರಂಟಿ ಸೇವೆ (₹0 ಗ್ರಾಹಕ ಶುಲ್ಕ)' : 'Warranty obligation (₹0 charge)';
  }
  if (kind === 'contractor_defect_correction') {
    return locale === 'kn' ? 'ದೋಷ ಸರಿಪಡಿಸುವಿಕೆ (₹0 ಗ್ರಾಹಕ ಶುಲ್ಕ)' : 'Defect correction (₹0 charge)';
  }
  return locale === 'kn' ? 'ಭಾಗಶಃ ಶುಲ್ಕದ ದುರಸ್ತಿ' : 'Partially chargeable repair';
}

export function ProjectLifecyclePanel({
  projectId,
  projectName,
  siteAddress,
  city,
  locale,
  csrfToken,
  onLifecycleChanged,
}: {
  projectId: string;
  projectName: string;
  siteAddress: string;
  city: string;
  locale: Locale;
  csrfToken: string | null;
  onLifecycleChanged: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const [lifecycle, setLifecycle] = useState<z.infer<typeof lifecycleResponseSchema> | null>(null);
  const [buildingSummary, setBuildingSummary] = useState<z.infer<
    typeof buildingSummaryResponseSchema
  > | null>(null);
  const [busy, setBusy] = useState(false);

  // Completion form
  const [completionNotes, setCompletionNotes] = useState('');
  const [reportHandoverNow, setReportHandoverNow] = useState(true);
  const [confirmComplete, setConfirmComplete] = useState(false);

  // Building registration form
  const [buildingName, setBuildingName] = useState(projectName);
  const [buildingAddress, setBuildingAddress] = useState(siteAddress);
  const [buildingCity, setBuildingCity] = useState(city);

  // Returning customer engagement form
  const [engCode, setEngCode] = useState('');
  const [engName, setEngName] = useState('');
  const [engCategory, setEngCategory] = useState('renovation');
  const [engEstimateRupees, setEngEstimateRupees] = useState('');

  // Warranty / defect form
  const [wKind, setWKind] = useState<
    'warranty_obligation' | 'contractor_defect_correction' | 'partially_chargeable_repair'
  >('contractor_defect_correction');
  const [wDesc, setWDesc] = useState('');
  const [wCostRupees, setWCostRupees] = useState('');
  const [wChargeRupees, setWChargeRupees] = useState('0');
  const [wDate, setWDate] = useState(todayIsoIst());
  const [wConfirm, setWConfirm] = useState(false);

  async function loadLifecycle() {
    try {
      const lc = await apiRequest(
        `/api/v1/projects/${projectId}/lifecycle`,
        lifecycleResponseSchema,
      );
      setLifecycle(lc.data);
      if (lc.data.project.buildingId) {
        const bSum = await apiRequest(
          `/api/v1/buildings/${lc.data.project.buildingId}/summary`,
          buildingSummaryResponseSchema,
        );
        setBuildingSummary(bSum.data);
      } else {
        setBuildingSummary(null);
      }
    } catch {
      // Handled gracefully if route unavailable
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadLifecycle());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleCompleteConstruction(e: FormEvent) {
    e.preventDefault();
    if (!lifecycle || !confirmComplete) return;
    setBusy(true);
    try {
      await apiRequest(`/api/v1/projects/${projectId}/complete`, completeResponseSchema, {
        method: 'POST',
        csrfToken,
        body: {
          expectedVersion: lifecycle.project.version,
          completionNotes: completionNotes.trim() || undefined,
          reportHandoverNow,
          confirmedByUser: true,
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: 'Construction marked completed',
        titleKn: 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setConfirmComplete(false);
      await loadLifecycle();
      await onLifecycleChanged();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Could not complete construction.',
          'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReportHandover() {
    if (!lifecycle) return;
    setBusy(true);
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/handover/report`,
        handoverReportResponseSchema,
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: lifecycle.project.version,
            confirmedByUser: true,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: 'Handover reported to customer',
        titleKn: 'ಗ್ರಾಹಕರಿಗೆ ಹಸ್ತಾಂತರ ವರದಿ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadLifecycle();
      await onLifecycleChanged();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Could not report handover.',
          'ಹಸ್ತಾಂತರ ವರದಿ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBuilding(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/v1/buildings', buildingCreateResponseSchema, {
        method: 'POST',
        csrfToken,
        body: {
          buildingName: buildingName.trim(),
          addressText: buildingAddress.trim(),
          city: buildingCity.trim(),
          initialProjectId: projectId,
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: 'Permanent BuildingLife identity linked',
        titleKn: 'ಶಾಶ್ವತ ಕಟ್ಟಡ ಗುರುತು ಜೋಡಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadLifecycle();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Could not register building identity.',
          'ಕಟ್ಟಡ ಗುರುತು ನೋಂದಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateReturningEngagement(e: FormEvent) {
    e.preventDefault();
    if (!lifecycle?.project.buildingId) return;
    const estPaise = engEstimateRupees.trim() ? parseRupeesToPaise(engEstimateRupees) : 0;
    if (estPaise === null || estPaise < 0) {
      pushToast({
        title: 'Enter a valid non-negative estimated amount',
        titleKn: 'ಸರಿಯಾದ ಅಂದಾಜು ಮೊತ್ತ ನಮೂದಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest(
        `/api/v1/buildings/${lifecycle.project.buildingId}/engagements`,
        engagementCreateResponseSchema,
        {
          method: 'POST',
          csrfToken,
          body: {
            code: engCode.trim(),
            name: engName.trim(),
            engagementCategory: engCategory,
            parentProjectId: projectId,
            estimatedCostPaise: estPaise,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: `New engagement ${res.data.project.code} created`,
        titleKn: `ಹೊಸ ಕಾಮಗಾರಿ ${res.data.project.code} ರಚಿಸಲಾಗಿದೆ`,
        tone: 'verified',
      });
      setEngCode('');
      setEngName('');
      setEngEstimateRupees('');
      await loadLifecycle();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Could not create returning engagement.',
          'ಹೊಸ ಕಾಮಗಾರಿ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordWarrantyDefect(e: FormEvent) {
    e.preventDefault();
    if (!wConfirm) return;
    const costPaise = parseRupeesToPaise(wCostRupees || '0');
    const chargePaise =
      wKind === 'partially_chargeable_repair' ? parseRupeesToPaise(wChargeRupees || '0') : 0;
    if (costPaise === null || costPaise < 0 || chargePaise === null || chargePaise < 0) {
      pushToast({
        title: 'Enter valid non-negative rupee amounts',
        titleKn: 'ಸರಿಯಾದ ಮೊತ್ತ ನಮೂದಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setBusy(true);
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/warranty-defects`,
        warrantyCreateResponseSchema,
        {
          method: 'POST',
          csrfToken,
          body: {
            recordKind: wKind,
            description: wDesc.trim(),
            contractorCostPaise: costPaise,
            customerChargePaise: chargePaise,
            recordedDate: wDate,
            paymentMethod: 'cash',
            confirmedByUser: true,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: 'Warranty / defect record saved',
        titleKn: 'ವಾರಂಟಿ / ದೋಷ ದಾಖಲೆ ಉಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setWDesc('');
      setWCostRupees('');
      setWChargeRupees('0');
      setWConfirm(false);
      await loadLifecycle();
      await onLifecycleChanged();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Could not save warranty record.',
          'ವಾರಂಟಿ ದಾಖಲೆ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  if (!lifecycle) return null;

  const isCompleted = lifecycle.states.physicalConstruction === 'completed';
  const handover = handoverLabel(lifecycle.states.customerHandover, locale);
  const closure = closureLabel(lifecycle.states.overallFinancialClosure, locale);

  return (
    <div className="space-y-6">
      {/* 1. Separate Construction, Handover & Financial Closure States */}
      <SurfaceCard>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
              {locale === 'kn'
                ? 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸುವಿಕೆ, ಹಸ್ತಾಂತರ ಮತ್ತು ಹಣಕಾಸು ಸ್ಥಿತಿ'
                : 'Construction, Handover & Financial Closure'}
            </h2>
            <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? lifecycle.disclaimer.kn : lifecycle.disclaimer.en}
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
            <p className="text-xs font-semibold uppercase text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಭೌತಿಕ ಕಾಮಗಾರಿ' : 'Physical Construction'}
            </p>
            <div className="mt-2">
              <StatusIndicator
                tone={isCompleted ? 'verified' : 'bronze'}
                label={
                  isCompleted
                    ? locale === 'kn'
                      ? 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಂಡಿದೆ'
                      : 'Construction completed'
                    : locale === 'kn'
                      ? 'ಕಾಮಗಾರಿ ಪ್ರಗತಿಯಲ್ಲಿದೆ'
                      : 'In progress'
                }
              />
            </div>
            {lifecycle.project.constructionCompletedAt ? (
              <p className="mt-1.5 text-xs text-[var(--gh-ink-muted)]">
                {formatIndiaDate(lifecycle.project.constructionCompletedAt.slice(0, 10), locale)}
              </p>
            ) : null}
          </div>

          <div className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
            <p className="text-xs font-semibold uppercase text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಗ್ರಾಹಕ ಹಸ್ತಾಂತರ' : 'Customer Handover'}
            </p>
            <div className="mt-2">
              <StatusIndicator tone={handover.tone} label={handover.label} />
            </div>
            {isCompleted && lifecycle.states.customerHandover === 'not_started' ? (
              <Button
                type="button"
                variant="secondary"
                loading={busy}
                className="mt-3"
                onClick={() => void handleReportHandover()}
              >
                {locale === 'kn' ? 'ಹಸ್ತಾಂತರ ವರದಿ ಮಾಡಿ' : 'Report Handover to Customer'}
              </Button>
            ) : null}
          </div>

          <div className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
            <p className="text-xs font-semibold uppercase text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಹಣಕಾಸು ಮುಕ್ತಾಯ' : 'Financial Closure'}
            </p>
            <div className="mt-2">
              <StatusIndicator tone={closure.tone} label={closure.label} />
            </div>
            <div className="mt-2 space-y-1 text-xs text-[var(--gh-ink-soft)]">
              <div>
                {locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ: ' : 'Customer due: '}
                <MoneyAmount paise={lifecycle.states.customerOutstandingPaise} />
              </div>
              {typeof lifecycle.states.supplierOutstandingPaise === 'number' ? (
                <div>
                  {locale === 'kn' ? 'ಸಪ್ಲೈಯರ್ ಬಾಕಿ: ' : 'Supplier due: '}
                  <MoneyAmount paise={lifecycle.states.supplierOutstandingPaise} />
                </div>
              ) : null}
              {typeof lifecycle.states.workerOutstandingPaise === 'number' ? (
                <div>
                  {locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಬಾಕಿ: ' : 'Worker due: '}
                  <MoneyAmount paise={lifecycle.states.workerOutstandingPaise} />
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {!isCompleted ? (
          <form
            onSubmit={(e) => void handleCompleteConstruction(e)}
            className="mt-5 space-y-3 rounded-[6px] border border-[rgba(198,164,119,0.25)] bg-[var(--gh-surface)] p-4"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--gh-ink)]">
              <CheckCircle2 className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
              {locale === 'kn'
                ? 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ಗುರುತಿಸಿ (ತಪಾಸಣೆ ಪರಿಶೀಲನೆ ಸಹಿತ)'
                : 'Mark Physical Construction Completed (Enforces Concealed-Work Inspections)'}
            </h3>
            <InputField
              label={locale === 'kn' ? 'ಪೂರ್ಣಗೊಳಿಸುವಿಕೆ ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)' : 'Completion Notes (optional)'}
              value={completionNotes}
              onChange={(e) => setCompletionNotes(e.target.value)}
            />
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--gh-ink-soft)]">
              <input
                type="checkbox"
                checked={reportHandoverNow}
                onChange={(e) => setReportHandoverNow(e.target.checked)}
                className="h-4 w-4 accent-[#C6A477]"
              />
              {locale === 'kn'
                ? 'ಗ್ರಾಹಕರಿಗೆ ಹಸ್ತಾಂತರಕ್ಕೆ ಸಿದ್ಧವಾಗಿದೆ ಎಂದು ವರದಿ ಮಾಡಿ'
                : 'Report handover ready to customer now'}
            </label>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--gh-ink)]">
              <input
                type="checkbox"
                checked={confirmComplete}
                onChange={(e) => setConfirmComplete(e.target.checked)}
                className="h-4 w-4 accent-[#C6A477]"
                required
              />
              {locale === 'kn'
                ? 'ಭೌತಿಕ ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ನಾನು ದೃಢೀಕರಿಸುತ್ತೇನೆ (ಬಾಕಿ ಪಾವತಿಗಳು ಮುಂದುವರಿಯುತ್ತವೆ)'
                : 'I confirm physical construction is complete (pending receivables/payables remain open)'}
            </label>
            <Button type="submit" loading={busy} disabled={!confirmComplete}>
              {locale === 'kn' ? 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸಿ' : 'Complete Construction'}
            </Button>
          </form>
        ) : null}
      </SurfaceCard>

      {/* 2. Permanent Building Identity (BuildingLife) & Returning Customer Engagements */}
      <SurfaceCard>
        <h2 className="flex items-center gap-2 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          <Building2 className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
          {locale === 'kn'
            ? 'ಶಾಶ್ವತ ಕಟ್ಟಡ ಗುರುತು (BuildingLife) ಮತ್ತು ಮರು-ಕಾಮಗಾರಿಗಳು'
            : 'Permanent Building Identity (BuildingLife) & Returning Engagements'}
        </h2>

        {!buildingSummary ? (
          <form
            onSubmit={(e) => void handleCreateBuilding(e)}
            className="mt-4 grid gap-3 md:grid-cols-3"
          >
            <InputField
              label={locale === 'kn' ? 'ಕಟ್ಟಡದ ಹೆಸರು' : 'Building Name'}
              value={buildingName}
              onChange={(e) => setBuildingName(e.target.value)}
              required
            />
            <InputField
              label={locale === 'kn' ? 'ಸ್ಥಳದ ವಿಳಾಸ' : 'Site Address'}
              value={buildingAddress}
              onChange={(e) => setBuildingAddress(e.target.value)}
              required
            />
            <InputField
              label={locale === 'kn' ? 'ನಗರ' : 'City'}
              value={buildingCity}
              onChange={(e) => setBuildingCity(e.target.value)}
              required
            />
            <div className="md:col-span-3">
              <Button type="submit" loading={busy}>
                {locale === 'kn' ? 'ಶಾಶ್ವತ ಕಟ್ಟಡ ಗುರುತು ಜೋಡಿಸಿ' : 'Link Permanent Building Identity'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-[6px] border border-[rgba(198,164,119,0.25)] bg-[var(--gh-bg)] p-4">
              <p className="text-sm font-semibold text-[var(--gh-ink)]">
                {buildingSummary.building.building_name} — {buildingSummary.building.address_text},{' '}
                {buildingSummary.building.city}
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಒಟ್ಟು ಒಪ್ಪಂದ ಮೊತ್ತ' : 'Lifetime Agreed'}
                  </p>
                  <p className="text-base font-bold text-[var(--gh-ink)]">
                    <MoneyAmount paise={buildingSummary.totals.totalContractedPaise} />
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಒಟ್ಟು ಸ್ವೀಕರಿಸಿದ ಹಣ' : 'Lifetime Received'}
                  </p>
                  <p className="text-base font-bold text-[#7ad39a]">
                    <MoneyAmount paise={buildingSummary.totals.totalReceivedPaise} />
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಒಟ್ಟು ಬಾಕಿ' : 'Lifetime Outstanding'}
                  </p>
                  <p className="text-base font-bold text-[#ffd18b]">
                    <MoneyAmount paise={buildingSummary.totals.totalOutstandingPaise} />
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ವಾರಂಟಿ/ದೋಷ ವೆಚ್ಚ' : 'Warranty/Defect Cost'}
                  </p>
                  <p className="text-base font-bold text-[var(--gh-ink)]">
                    <MoneyAmount paise={buildingSummary.totals.totalWarrantyDefectCostPaise ?? 0} />
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase text-[var(--gh-ink-muted)]">
                {locale === 'kn' ? 'ಈ ಕಟ್ಟಡದ ಎಲ್ಲಾ ಕಾಮಗಾರಿಗಳು' : 'Linked Engagements on This Building'}
              </p>
              {buildingSummary.engagements.map((eng) => (
                <div
                  key={eng.projectId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-3 py-2 text-sm"
                >
                  <div>
                    <Link
                      to={`/app/contractor/projects/${eng.projectId}`}
                      className="font-semibold text-[var(--gh-ink)] hover:underline"
                    >
                      {eng.code} · {eng.name}
                    </Link>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {eng.engagementCategory} · {eng.status}
                    </p>
                  </div>
                  <div className="text-right text-xs text-[var(--gh-ink-soft)]">
                    <MoneyAmount paise={eng.contractedPaise} /> ·{' '}
                    {locale === 'kn' ? 'ಬಾಕಿ ' : 'Due '}
                    <MoneyAmount paise={eng.outstandingPaise} />
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => void handleCreateReturningEngagement(e)}
              className="grid gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4 md:grid-cols-4"
            >
              <div className="md:col-span-4">
                <p className="text-sm font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn'
                    ? 'ಅದೇ ಕಟ್ಟಡದಲ್ಲಿ ಹೊಸ ಕಾಮಗಾರಿ (ಮರು-ನವೀಕರಣ / ವಿಸ್ತರಣೆ)'
                    : 'Add Returning-Customer Engagement on This Building'}
                </p>
              </div>
              <InputField
                label={locale === 'kn' ? 'ಕೋಡ್' : 'Project Code'}
                value={engCode}
                onChange={(e) => setEngCode(e.target.value)}
                placeholder="REN-02"
                required
              />
              <InputField
                label={locale === 'kn' ? 'ಕಾಮಗಾರಿ ಹೆಸರು' : 'Engagement Name'}
                value={engName}
                onChange={(e) => setEngName(e.target.value)}
                placeholder={locale === 'kn' ? 'ಮೊದಲ ಮಹಡಿ ನವೀಕರಣ' : 'First Floor Renovation'}
                required
              />
              <SelectField
                label={locale === 'kn' ? 'ವಿಭಾಗ' : 'Category'}
                value={engCategory}
                onChange={(e) => setEngCategory(e.target.value)}
                options={[
                  { value: 'renovation', label: locale === 'kn' ? 'ನವೀಕರಣ' : 'Renovation' },
                  {
                    value: 'expansion_floor',
                    label: locale === 'kn' ? 'ಮಹಡಿ ವಿಸ್ತರಣೆ' : 'Floor Expansion',
                  },
                  {
                    value: 'additional_construction',
                    label: locale === 'kn' ? 'ಹೆಚ್ಚುವರಿ ಕಟ್ಟಡ' : 'Additional Construction',
                  },
                  { value: 'repairs', label: locale === 'kn' ? 'ದುರಸ್ತಿ' : 'Repairs' },
                  { value: 'maintenance', label: locale === 'kn' ? 'ನಿರ್ವಹಣೆ' : 'Maintenance' },
                ]}
              />
              <InputField
                label={locale === 'kn' ? 'ಅಂದಾಜು ಮೊತ್ತ (₹)' : 'Estimated Cost (₹)'}
                value={engEstimateRupees}
                onChange={(e) => setEngEstimateRupees(e.target.value)}
                inputMode="numeric"
              />
              <div className="md:col-span-4">
                <Button type="submit" loading={busy}>
                  {locale === 'kn' ? 'ಹೊಸ ಕಾಮಗಾರಿ ಸೇರಿಸಿ' : 'Create Returning Engagement'}
                </Button>
              </div>
            </form>
          </div>
        )}
      </SurfaceCard>

      {/* 3. Warranty & Defect Correction Recording */}
      <SurfaceCard>
        <h2 className="flex items-center gap-2 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          <Wrench className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
          {locale === 'kn'
            ? 'ವಾರಂಟಿ ಮತ್ತು ದೋಷ ಸರಿಪಡಿಸುವಿಕೆ ದಾಖಲೆ'
            : 'Warranty & Defect Correction Records'}
        </h2>
        <form
          onSubmit={(e) => void handleRecordWarrantyDefect(e)}
          className="mt-4 grid gap-3 md:grid-cols-3"
        >
          <SelectField
            label={locale === 'kn' ? 'ದಾಖಲೆ ವಿಧ' : 'Record Kind'}
            value={wKind}
            onChange={(e) =>
              setWKind(
                e.target.value as
                  | 'warranty_obligation'
                  | 'contractor_defect_correction'
                  | 'partially_chargeable_repair',
              )
            }
            options={[
              {
                value: 'contractor_defect_correction',
                label:
                  locale === 'kn'
                    ? 'ಗುತ್ತಿಗೆದಾರರ ದೋಷ ಸರಿಪಡಿಸುವಿಕೆ (₹0 ಗ್ರಾಹಕ ಶುಲ್ಕ)'
                    : 'Contractor Defect Correction (₹0 customer charge)',
              },
              {
                value: 'warranty_obligation',
                label:
                  locale === 'kn'
                    ? 'ವಾರಂಟಿ ಸೇವೆ (₹0 ಗ್ರಾಹಕ ಶುಲ್ಕ)'
                    : 'Warranty Obligation (₹0 customer charge)',
              },
              {
                value: 'partially_chargeable_repair',
                label: locale === 'kn' ? 'ಭಾಗಶಃ ಗ್ರಾಹಕ ಶುಲ್ಕದ ದುರಸ್ತಿ' : 'Partially Chargeable Repair',
              },
            ]}
          />
          <InputField
            label={locale === 'kn' ? 'ವಿವರ' : 'Description'}
            value={wDesc}
            onChange={(e) => setWDesc(e.target.value)}
            required
          />
          <InputField
            label={locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date'}
            type="date"
            value={wDate}
            onChange={(e) => setWDate(e.target.value)}
            required
          />
          <InputField
            label={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ವೆಚ್ಚ (₹)' : 'Contractor Cost (₹)'}
            value={wCostRupees}
            onChange={(e) => setWCostRupees(e.target.value)}
            inputMode="numeric"
            required
          />
          <InputField
            label={locale === 'kn' ? 'ಗ್ರಾಹಕ ಶುಲ್ಕ (₹)' : 'Customer Charge (₹)'}
            value={wKind === 'partially_chargeable_repair' ? wChargeRupees : '0'}
            onChange={(e) => setWChargeRupees(e.target.value)}
            disabled={wKind !== 'partially_chargeable_repair'}
            inputMode="numeric"
          />
          <div className="flex items-end">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs text-[var(--gh-ink)]">
              <input
                type="checkbox"
                checked={wConfirm}
                onChange={(e) => setWConfirm(e.target.checked)}
                className="h-4 w-4 accent-[#C6A477]"
                required
              />
              {locale === 'kn' ? 'ವೆಚ್ಚ ದೃಢೀಕರಿಸಿ' : 'Confirm warranty record'}
            </label>
          </div>
          <div className="md:col-span-3">
            <Button type="submit" loading={busy} disabled={!wConfirm}>
              {locale === 'kn' ? 'ವಾರಂಟಿ / ದೋಷ ದಾಖಲಿಸಿ' : 'Record Warranty / Defect'}
            </Button>
          </div>
        </form>

        {lifecycle.warrantyDefectRecords.length > 0 ? (
          <div className="mt-4 space-y-2">
            {lifecycle.warrantyDefectRecords.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] px-3 py-2 text-sm"
              >
                <div>
                  <p className="font-semibold text-[var(--gh-ink)]">{rec.description}</p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {warrantyKindLabel(rec.record_kind, locale)} ·{' '}
                    {formatIndiaDate(rec.recorded_date, locale)}
                  </p>
                </div>
                <div className="text-right text-xs text-[var(--gh-ink-soft)]">
                  <div>
                    {locale === 'kn' ? 'ವೆಚ್ಚ: ' : 'Cost: '}
                    <MoneyAmount paise={rec.contractor_cost_paise} />
                  </div>
                  <div>
                    {locale === 'kn' ? 'ಗ್ರಾಹಕ ಶುಲ್ಕ: ' : 'Charge: '}
                    <MoneyAmount paise={rec.customer_charge_paise} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 flex items-center gap-2 text-xs text-[var(--gh-ink-muted)]">
            <ShieldAlert className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
            {locale === 'kn'
              ? 'ಇನ್ನೂ ಯಾವುದೇ ವಾರಂಟಿ ಅಥವಾ ದೋಷ ದಾಖಲೆಗಳಿಲ್ಲ.'
              : 'No warranty or defect rectification records yet.'}
          </p>
        )}
      </SurfaceCard>
    </div>
  );
}

const customerAckResponseSchema = z.object({
  projectId: z.string(),
  handoverStatus: z.string(),
  version: z.number(),
});

export function CustomerLifecycleCard({
  projectId,
  locale,
  csrfToken,
  onChanged,
}: {
  projectId: string;
  locale: Locale;
  csrfToken: string | null;
  onChanged: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const [lifecycle, setLifecycle] = useState<z.infer<typeof lifecycleResponseSchema> | null>(null);
  const [buildingSummary, setBuildingSummary] = useState<z.infer<
    typeof buildingSummaryResponseSchema
  > | null>(null);
  const [ackNotes, setAckNotes] = useState('');
  const [confirmAck, setConfirmAck] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const lc = await apiRequest(
        `/api/v1/projects/${projectId}/lifecycle`,
        lifecycleResponseSchema,
      );
      setLifecycle(lc.data);
      if (lc.data.project.buildingId) {
        const bSum = await apiRequest(
          `/api/v1/buildings/${lc.data.project.buildingId}/summary`,
          buildingSummaryResponseSchema,
        );
        setBuildingSummary(bSum.data);
      } else {
        setBuildingSummary(null);
      }
    } catch {
      // Ignore if unavailable
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => load());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleAcknowledge(e: FormEvent) {
    e.preventDefault();
    if (!lifecycle || !confirmAck) return;
    setBusy(true);
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/handover/acknowledge`,
        customerAckResponseSchema,
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: lifecycle.project.version,
            notes: ackNotes.trim() || undefined,
            confirmedByUser: true,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: 'Handover acknowledged',
        titleKn: 'ಹಸ್ತಾಂತರ ಒಪ್ಪಿಗೆ ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      setConfirmAck(false);
      await load();
      await onChanged();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Could not acknowledge handover.',
          'ಹಸ್ತಾಂತರ ಒಪ್ಪಿಗೆ ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  if (!lifecycle) return null;

  const handover = handoverLabel(lifecycle.states.customerHandover, locale);
  const isCompleted = lifecycle.states.physicalConstruction === 'completed';

  return (
    <SurfaceCard>
      <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
        {locale === 'kn'
          ? 'ಕಾಮಗಾರಿ ಸ್ಥಿತಿ, ಹಸ್ತಾಂತರ ಮತ್ತು ಬಾಕಿ ವಿವರ'
          : 'Construction Status, Handover & Balance'}
      </h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
          <p className="text-xs text-[var(--gh-ink-muted)] uppercase">
            {locale === 'kn' ? 'ಕಾಮಗಾರಿ ಸ್ಥಿತಿ' : 'Construction'}
          </p>
          <div className="mt-2">
            <StatusIndicator
              tone={isCompleted ? 'verified' : 'bronze'}
              label={
                isCompleted
                  ? locale === 'kn'
                    ? 'ಪೂರ್ಣಗೊಂಡಿದೆ'
                    : 'Completed'
                  : locale === 'kn'
                    ? 'ಪ್ರಗತಿಯಲ್ಲಿದೆ'
                    : 'In progress'
              }
            />
          </div>
        </div>
        <div className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
          <p className="text-xs text-[var(--gh-ink-muted)] uppercase">
            {locale === 'kn' ? 'ಹಸ್ತಾಂತರ' : 'Handover'}
          </p>
          <div className="mt-2">
            <StatusIndicator tone={handover.tone} label={handover.label} />
          </div>
        </div>
        <div className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
          <p className="text-xs text-[var(--gh-ink-muted)] uppercase">
            {locale === 'kn' ? 'ಬಾಕಿ ಪಾವತಿ' : 'Outstanding Balance'}
          </p>
          <p className="mt-2 font-editorial text-xl font-bold text-[var(--gh-ink)]">
            <MoneyAmount paise={lifecycle.states.customerOutstandingPaise} />
          </p>
        </div>
      </div>

      {isCompleted && lifecycle.states.customerHandover !== 'customer_acknowledged' ? (
        <form
          onSubmit={(e) => void handleAcknowledge(e)}
          className="mt-4 space-y-3 rounded-[6px] border border-[rgba(198,164,119,0.25)] bg-[var(--gh-surface)] p-4"
        >
          <p className="text-xs text-[var(--gh-ink-muted)]">
            {locale === 'kn' ? lifecycle.disclaimer.kn : lifecycle.disclaimer.en}
          </p>
          <InputField
            label={locale === 'kn' ? 'ಹಸ್ತಾಂತರ ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)' : 'Handover Notes (optional)'}
            value={ackNotes}
            onChange={(e) => setAckNotes(e.target.value)}
          />
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--gh-ink)]">
            <input
              type="checkbox"
              checked={confirmAck}
              onChange={(e) => setConfirmAck(e.target.checked)}
              className="h-4 w-4 accent-[#C6A477]"
              required
            />
            {locale === 'kn'
              ? 'ಕಾಮಗಾರಿ ಹಸ್ತಾಂತರವನ್ನು ನಾನು ದೃಢೀಕರಿಸುತ್ತೇನೆ'
              : 'I acknowledge receipt of construction handover'}
          </label>
          <Button type="submit" loading={busy} disabled={!confirmAck}>
            {locale === 'kn' ? 'ಹಸ್ತಾಂತರ ಒಪ್ಪಿಗೆ ಸಲ್ಲಿಸಿ' : 'Acknowledge Handover'}
          </Button>
        </form>
      ) : null}

      {buildingSummary ? (
        <div className="mt-4 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3 text-sm">
          <p className="font-semibold text-[var(--gh-ink)]">
            {buildingSummary.building.building_name} —{' '}
            {locale === 'kn' ? 'ಕಟ್ಟಡದ ಒಟ್ಟು ಕಾಮಗಾರಿ ಇತಿಹಾಸ' : 'BuildingLife Summary'}
          </p>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-[var(--gh-ink-soft)]">
            <span>
              {locale === 'kn' ? 'ಒಟ್ಟು ಒಪ್ಪಂದ: ' : 'Total Agreed: '}
              <MoneyAmount paise={buildingSummary.totals.totalContractedPaise} />
            </span>
            <span>
              {locale === 'kn' ? 'ಪಾವತಿಸಿದ್ದು: ' : 'Total Paid: '}
              <MoneyAmount paise={buildingSummary.totals.totalReceivedPaise} />
            </span>
            <span>
              {locale === 'kn' ? 'ಬಾಕಿ: ' : 'Outstanding: '}
              <MoneyAmount paise={buildingSummary.totals.totalOutstandingPaise} />
            </span>
          </div>
        </div>
      ) : null}
    </SurfaceCard>
  );
}
