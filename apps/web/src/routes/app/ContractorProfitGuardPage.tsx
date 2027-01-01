import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { AlertTriangle, ArrowLeft, Plus, ShieldCheck } from 'lucide-react';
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
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import { EXPENSE_CATEGORIES, parsePercentToBps, parseRupeesToPaise } from '../../lib/moneyInput.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const warningSchema = z.object({
  code: z.string(),
  severity: z.enum(['info', 'attention', 'critical']),
  titleEn: z.string(),
  titleKn: z.string(),
  detailEn: z.string(),
  detailKn: z.string(),
});

const metricsSchema = z.object({
  projectId: z.string(),
  projectCode: z.string(),
  projectName: z.string(),
  originalContractPaise: z.number(),
  approvedChangeOrdersDeltaPaise: z.number(),
  revisedContractPaise: z.number(),
  budgetBaselineSource: z.enum(['confirmed_budget', 'project_initial_estimate', 'missing']),
  originalEstimatedBudgetPaise: z.number().nullable(),
  approvedCrCostDeltaPaise: z.number(),
  revisedEstimatedBudgetPaise: z.number().nullable(),
  actualPaidExpensesPaise: z.number(),
  actualUnpaidExpensesPaise: z.number(),
  actualExpensesTotalPaise: z.number(),
  actualPaidWagesPaise: z.number(),
  actualUnpaidWagesPaise: z.number(),
  unadjustedWorkerAdvancesPaise: z.number(),
  incurredLabourCostPaise: z.number(),
  actualWagesTotalPaise: z.number(),
  actualTotalCostPaise: z.number(),
  actualCashOutflowPaise: z.number(),
  remainingOpenCommitmentsPaise: z.number(),
  remainingUncommittedEstimatePaise: z.number().nullable(),
  remainingEstimateBasis: z.enum(['budget_residual', 'manual_estimate_override', 'unavailable']),
  forecastCompleteness: z.enum(['complete', 'partial', 'incomplete']),
  incompleteForecastReasons: z.array(z.string()),
  forecastTotalCostPaise: z.number().nullable(),
  budgetVariancePaise: z.number().nullable(),
  projectedGrossProfitPaise: z.number().nullable(),
  projectedGrossMarginBps: z.number().nullable(),
  customerPaymentsReceivedPaise: z.number(),
  customerPendingPaymentsPaise: z.number(),
  customerOutstandingBalancePaise: z.number(),
  customerRefundableOverpaymentPaise: z.number(),
  netOperatingCashMovementPaise: z.number(),
  pendingScopeLockCount: z.number(),
  pendingScopeLockUpsidePaise: z.number(),
  pendingScopeLockDownsidePaise: z.number(),
  warnings: z.array(warningSchema),
});

const portfolioResponseSchema = z.object({
  portfolio: z.object({
    projectCount: z.number(),
    completeForecastCount: z.number(),
    partialForecastCount: z.number(),
    incompleteForecastCount: z.number(),
    portfolioForecastCompleteness: z.enum(['complete', 'partial', 'incomplete']),
    totalRevisedContractPaise: z.number(),
    totalForecastedContractPaise: z.number(),
    totalActualCostPaise: z.number(),
    totalUnpaidWagesPaise: z.number(),
    totalUnadjustedWorkerAdvancesPaise: z.number(),
    totalCashOutflowPaise: z.number(),
    totalOpenCommitmentsPaise: z.number(),
    totalRemainingUncommittedEstimatePaise: z.number().nullable(),
    totalForecastCostPaise: z.number().nullable(),
    totalProjectedGrossProfitPaise: z.number().nullable(),
    weightedGrossMarginBps: z.number().nullable(),
    totalCustomerReceivedPaise: z.number(),
    totalCustomerBalancePaise: z.number(),
    totalRefundableCreditPaise: z.number(),
    totalWarningsCount: z.number(),
    criticalWarningsCount: z.number(),
  }),
  projects: z.array(metricsSchema),
});

const projectProfitGuardSchema = z.object({
  metrics: metricsSchema,
  budgetConfig: z.object({
    id: z.string().nullable(),
    budgetBaselineSource: z.enum(['confirmed_budget', 'project_initial_estimate', 'missing']),
    originalEstimatedCostPaise: z.number().nullable(),
    approvedCrCostDeltaPaise: z.number(),
    manualRemainingUncommittedPaise: z.number().nullable(),
    minMarginWarningBps: z.number(),
    varianceThresholdBps: z.number(),
    notes: z.string().nullable(),
    version: z.number(),
  }),
  commitments: z.array(
    z.object({
      id: z.string(),
      vendorName: z.string(),
      category: z.string(),
      description: z.string(),
      originalCommittedPaise: z.number(),
      incurredConsumedPaise: z.number(),
      remainingCommittedPaise: z.number(),
      status: z.string(),
      expectedDate: z.string().nullable(),
      version: z.number(),
    }),
  ),
});

function formatMargin(
  bps: number | null,
  locale: 'en' | 'kn',
  forecastCompleteness?: 'complete' | 'partial' | 'incomplete',
): string {
  if (forecastCompleteness === 'incomplete') {
    return locale === 'kn' ? 'ಅಂದಾಜು ಬಾಕಿ' : 'Incomplete Estimate';
  }
  if (bps === null) return locale === 'kn' ? 'ಒಪ್ಪಂದವಿಲ್ಲ' : 'No Contract';
  return `${(bps / 100).toFixed(2)}%`;
}

export default function ContractorProfitGuardPage() {
  const { projectId } = useParams();
  const { csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [portfolioData, setPortfolioData] = useState<z.infer<
    typeof portfolioResponseSchema
  > | null>(null);
  const [siteData, setSiteData] = useState<z.infer<typeof projectProfitGuardSchema> | null>(null);

  // Budget form
  const [budgetRupees, setBudgetRupees] = useState('0');
  const [manualRemRupees, setManualRemRupees] = useState('');
  const [minMarginPct, setMinMarginPct] = useState('10');
  const [variancePct, setVariancePct] = useState('10');

  // Commitment form
  const [cmtVendor, setCmtVendor] = useState('');
  const [cmtCat, setCmtCat] = useState('steel');
  const [cmtDesc, setCmtDesc] = useState('');
  const [cmtRupees, setCmtRupees] = useState('');
  const [saving, setSaving] = useState(false);

  async function loadPage() {
    setLoading(true);
    try {
      if (projectId) {
        const res = await apiRequest(
          `/api/v1/projects/${projectId}/profitguard`,
          projectProfitGuardSchema,
        );
        setSiteData(res.data);
        setBudgetRupees(
          res.data.budgetConfig.originalEstimatedCostPaise !== null
            ? String(res.data.budgetConfig.originalEstimatedCostPaise / 100)
            : '',
        );
        setManualRemRupees(
          res.data.budgetConfig.manualRemainingUncommittedPaise !== null
            ? String(res.data.budgetConfig.manualRemainingUncommittedPaise / 100)
            : '',
        );
        setMinMarginPct(String(res.data.budgetConfig.minMarginWarningBps / 100));
        setVariancePct(String(res.data.budgetConfig.varianceThresholdBps / 100));
      } else {
        const res = await apiRequest('/api/v1/profitguard/portfolio', portfolioResponseSchema);
        setPortfolioData(res.data);
      }
      setError(null);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load ProfitGuard financial intelligence.',
          'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ ಆರ್ಥಿಕ ವಿಶ್ಲೇಷಣೆಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadPage());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleSaveBudget(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    const origBudgetPaise = budgetRupees.trim() ? parseRupeesToPaise(budgetRupees) : null;
    const manualRemPaise = manualRemRupees.trim() ? parseRupeesToPaise(manualRemRupees) : null;
    const minBps = parsePercentToBps(minMarginPct);
    const varBps = parsePercentToBps(variancePct);
    if (
      origBudgetPaise === null ||
      (manualRemRupees.trim() && manualRemPaise === null) ||
      minBps === null ||
      varBps === null
    ) {
      pushToast({
        title: 'Check budget and % inputs.',
        titleKn: 'ಬಜೆಟ್ ಮತ್ತು ಶೇಕಡಾವಾರು ಮೌಲ್ಯ ಪರಿಶೀಲಿಸಿ.',
        tone: 'critical',
      });
      return;
    }

    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/profitguard/budget`,
        z.object({ budgetId: z.string() }),
        {
          method: 'PUT',
          csrfToken,
          body: {
            originalEstimatedCostPaise: origBudgetPaise,
            manualRemainingUncommittedPaise: manualRemPaise,
            minMarginWarningBps: minBps,
            varianceThresholdBps: varBps,
          },
        },
      );
      pushToast({
        title: 'ProfitGuard budget updated',
        titleKn: 'ಬಜೆಟ್ ಮತ್ತು ಎಚ್ಚರಿಕೆ ಮಿತಿ ಉಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadPage();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to save budget.', 'ಬಜೆಟ್ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateCommitment(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    const paise = parseRupeesToPaise(cmtRupees);
    if (!paise || paise <= 0) {
      pushToast({
        title: 'Enter valid positive commitment amount.',
        titleKn: 'ಮಾನ್ಯ ಬದ್ಧತೆ ಮೊತ್ತ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/commitments`,
        z.object({ commitment: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            vendorName: cmtVendor.trim(),
            category: cmtCat,
            description: cmtDesc.trim(),
            originalCommittedPaise: paise,
          },
        },
      );
      setCmtVendor('');
      setCmtDesc('');
      setCmtRupees('');
      pushToast({
        title: 'Open vendor commitment recorded',
        titleKn: 'ತೆರೆದ ವ್ಯಾಪಾರಿ ಬದ್ಧತೆ ಸೇರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadPage();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to add commitment.', 'ಬದ್ಧತೆ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCancelCommitment(id: string, version: number) {
    setSaving(true);
    try {
      await apiRequest(`/api/v1/commitments/${id}`, z.object({ commitmentId: z.string() }), {
        method: 'PATCH',
        csrfToken,
        body: { expectedVersion: version, status: 'cancelled' },
      });
      pushToast({
        title: 'Commitment cancelled',
        titleKn: 'ಬದ್ಧತೆ ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadPage();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to cancel commitment.',
          'ಬದ್ಧತೆ ರದ್ದುಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  if (projectId) {
    const m = siteData?.metrics;
    return (
      <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
        <div className="space-y-6">
          <ContractorSubNav locale={locale} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/app/contractor/profitguard"
              className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[var(--gh-accent)] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ಎಲ್ಲಾ ಸೈಟ್ ಲಾಭ ವಿಶ್ಲೇಷಣೆ' : 'All Sites Portfolio'}</span>
            </Link>
            <Link
              to={`/app/contractor/projects/${projectId}/scopelock`}
              className="text-xs font-semibold text-[var(--gh-accent)] hover:underline"
            >
              {locale === 'kn' ? 'ಸೈಟ್ ಸ್ಕೋಪ್‌ಲಾಕ್ →' : 'Site ScopeLock Changes →'}
            </Link>
          </div>

          {loading ? (
            <LoadingState label={t.statusPage.loadingLabel} />
          ) : error || !siteData || !m ? (
            <StatusIndicator
              tone="critical"
              label={
                error ??
                (locale === 'kn' ? 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ ಡೇಟಾ ಲಭ್ಯವಿಲ್ಲ' : 'ProfitGuard metrics unavailable')
              }
            />
          ) : (
            <>
              <ContextualPageHeader
                eyebrow={m.projectCode}
                title={`${m.projectName} · ${locale === 'kn' ? 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ ವಿಶ್ಲೇಷಣೆ' : 'ProfitGuard Forecast'}`}
                subtitle={
                  locale === 'kn'
                    ? 'ಅಂದಾಜು, ಒಪ್ಪಂದ, ಖರ್ಚು ಮತ್ತು ನಗದು ಚಲನೆಯ ಪ್ರತ್ಯೇಕ ವಿಶ್ಲೇಷಣೆ.'
                    : 'Separated tracking of estimates, committed POs, actual expenses, and margin health.'
                }
                imageSrc="/images/sunlit/materials-yard.webp"
              />

              {/* Risk Warnings Panel */}
              {m.warnings.length === 0 ? (
                <StatusIndicator
                  tone="verified"
                  label={
                    locale === 'kn'
                      ? 'ಈ ಸೈಟ್‌ನಲ್ಲಿ ಸದ್ಯಕ್ಕೆ ಯಾವುದೇ ವೆಚ್ಚ ಅಥವಾ ಲಾಭದ ಅಪಾಯದ ಎಚ್ಚರಿಕೆಗಳಿಲ್ಲ.'
                      : 'No active budget overrun or cashflow warnings on this site.'
                  }
                />
              ) : (
                <section
                  className="space-y-2"
                  aria-label={locale === 'kn' ? 'ಆರ್ಥಿಕ ಎಚ್ಚರಿಕೆಗಳು' : 'Risk warnings'}
                >
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಸಕ್ರಿಯ ಎಚ್ಚರಿಕೆಗಳು' : 'Active Financial Risk Warnings'} (
                    {m.warnings.length})
                  </h2>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {m.warnings.map((w) => (
                      <div
                        key={w.code}
                        className={`flex items-start gap-3 rounded-[6px] border p-3 ${
                          w.severity === 'critical'
                            ? 'border-[var(--gh-danger)] bg-[var(--gh-surface)] text-[var(--gh-ink)]'
                            : w.severity === 'attention'
                              ? 'border-[#8C5610] bg-[var(--gh-surface)] text-[var(--gh-ink)]'
                              : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]'
                        }`}
                      >
                        <AlertTriangle
                          className={`mt-0.5 h-5 w-5 shrink-0 ${
                            w.severity === 'critical'
                              ? 'text-[var(--gh-danger)]'
                              : w.severity === 'attention'
                                ? 'text-[#8C5610]'
                                : 'text-[var(--gh-accent)]'
                          }`}
                          aria-hidden="true"
                        />
                        <div>
                          <p className="text-sm font-semibold text-[var(--gh-ink)]">
                            {locale === 'kn' ? w.titleKn : w.titleEn}
                          </p>
                          <p className="text-xs text-[var(--gh-ink-soft)]">
                            {locale === 'kn' ? w.detailKn : w.detailEn}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Explicitly Separated Cost Buckets (Estimates vs Commitments vs Actuals) */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <SurfaceCard elevated>
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? '1. ಪರಿಷ್ಕೃತ ಒಪ್ಪಂದದ ಆದಾಯ' : '1. Revised Contract Revenue'}
                  </p>
                  <p className="mt-1 font-editorial text-3xl font-bold text-[var(--gh-ink)]">
                    <MoneyAmount paise={m.revisedContractPaise} />
                  </p>
                  <p className="mt-2 text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಮೂಲ ಒಪ್ಪಂದ:' : 'Original:'}{' '}
                    <MoneyAmount paise={m.originalContractPaise} /> ·{' '}
                    {locale === 'kn' ? 'ಅನುಮೋದಿತ CR:' : 'Approved CRs:'}{' '}
                    <MoneyAmount paise={m.approvedChangeOrdersDeltaPaise} showSign />
                  </p>
                  <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn'
                      ? `ಬಾಕಿ CR (${m.pendingScopeLockCount}) ಒಪ್ಪಂದಕ್ಕೆ ಸೇರಿಲ್ಲ:`
                      : `Pending CRs (${m.pendingScopeLockCount}, excluded):`}{' '}
                    +<MoneyAmount paise={m.pendingScopeLockUpsidePaise} /> / -
                    <MoneyAmount paise={m.pendingScopeLockDownsidePaise} />
                  </p>
                </SurfaceCard>

                <SurfaceCard elevated>
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn'
                      ? '2. ಅಂದಾಜು ಒಟ್ಟು ವೆಚ್ಚ (ಪ್ರತ್ಯೇಕ)'
                      : '2. Forecast Total Cost (Separated)'}
                  </p>
                  {m.forecastTotalCostPaise !== null ? (
                    <p className="mt-1 font-editorial text-3xl font-bold text-[var(--gh-ink)]">
                      <MoneyAmount paise={m.forecastTotalCostPaise} />
                    </p>
                  ) : (
                    <p className="mt-1 text-base font-semibold text-[#8C5610]">
                      {locale === 'kn'
                        ? 'ಅಂದಾಜು ಅಪೂರ್ಣ — ವೆಚ್ಚದ ಬಜೆಟ್ ನಮೂದಿಸಿ'
                        : 'Incomplete Forecast — Add Cost Estimate'}
                    </p>
                  )}
                  <ul className="mt-2 space-y-1 text-xs text-[var(--gh-ink-soft)]">
                    <li>
                      {locale === 'kn' ? 'ವಾಸ್ತವ ವೆಚ್ಚ (ಖರ್ಚು + ಗಳಿಸಿದ ಕೂಲಿ):' : 'Actual Incurred:'}{' '}
                      <strong>
                        <MoneyAmount paise={m.actualTotalCostPaise} />
                      </strong>
                    </li>
                    <li>
                      {locale === 'kn' ? 'ಗಳಿಸಿದ ಕೂಲಿ / ಪಾವತಿಸಿದ ನಗದು:' : 'Earned Labour / Cash Paid:'}{' '}
                      <strong>
                        <MoneyAmount paise={m.incurredLabourCostPaise} />
                      </strong>{' '}
                      /{' '}
                      <strong>
                        <MoneyAmount paise={m.actualPaidWagesPaise} />
                      </strong>
                    </li>
                    {m.unadjustedWorkerAdvancesPaise > 0 ? (
                      <li className="text-[#8C5610]">
                        {locale === 'kn'
                          ? 'ಕಾರ್ಮಿಕರ ಹಂಚಿಕೆಯಾಗದ ಮುಂಗಡ (ವೆಚ್ಚವಲ್ಲ):'
                          : 'Unadjusted Worker Advance (Non-Cost):'}{' '}
                        <strong>
                          <MoneyAmount paise={m.unadjustedWorkerAdvancesPaise} />
                        </strong>
                      </li>
                    ) : null}
                    <li>
                      {locale === 'kn' ? 'ಬಾಕಿ ತೆರೆದ ಬದ್ಧತೆಗಳು:' : 'Remaining Open Commitments:'}{' '}
                      <strong>
                        <MoneyAmount paise={m.remainingOpenCommitmentsPaise} />
                      </strong>
                    </li>
                    <li>
                      {locale === 'kn' ? 'ಉಳಿದ ಬದ್ಧತೆ-ರಹಿತ ಅಂದಾಜು:' : 'Uncommitted Estimate:'}{' '}
                      <strong>
                        {m.remainingUncommittedEstimatePaise !== null ? (
                          <MoneyAmount paise={m.remainingUncommittedEstimatePaise} />
                        ) : locale === 'kn' ? (
                          'ಲಭ್ಯವಿಲ್ಲ'
                        ) : (
                          'Unavailable'
                        )}
                      </strong>
                    </li>
                    {m.budgetVariancePaise !== null ? (
                      <li>
                        {locale === 'kn'
                          ? 'ಬಜೆಟ್ ವ್ಯತ್ಯಾಸ (+ಉಳಿತಾಯ / -ಹೆಚ್ಚುವರಿ):'
                          : 'Budget Variance (+Under / -Overrun):'}{' '}
                        <strong
                          className={
                            m.budgetVariancePaise < 0 ? 'text-[var(--gh-danger)]' : 'text-[#1E6B47]'
                          }
                        >
                          <MoneyAmount paise={m.budgetVariancePaise} showSign />
                        </strong>
                      </li>
                    ) : null}
                  </ul>
                </SurfaceCard>

                <SurfaceCard elevated>
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? '3. ಅಂದಾಜು ನಿವ್ವಳ ಲಾಭ' : '3. Projected Gross Profit'}
                  </p>
                  {m.projectedGrossProfitPaise !== null ? (
                    <p
                      className={`mt-1 font-editorial text-3xl font-bold ${
                        m.projectedGrossProfitPaise < 0 ? 'text-[var(--gh-danger)]' : 'text-[#1E6B47]'
                      }`}
                    >
                      <MoneyAmount paise={m.projectedGrossProfitPaise} showSign />
                    </p>
                  ) : (
                    <p className="mt-1 text-base font-semibold text-[#8C5610]">
                      {locale === 'kn'
                        ? 'ಲಾಭ ಲೆಕ್ಕ ತಡೆಹಿಡಿಯಲಾಗಿದೆ — ಬಜೆಟ್ ಅಗತ್ಯ'
                        : 'Withheld — Cost Estimate Required'}
                    </p>
                  )}
                  <p className="mt-2 text-sm font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಅಂದಾಜು ಲಾಭಾಂಶ:' : 'Projected Margin:'}{' '}
                    {formatMargin(m.projectedGrossMarginBps, locale, m.forecastCompleteness)}
                  </p>
                  <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಬಂದ ಹಣ / ಗ್ರಾಹಕ ಬಾಕಿ:' : 'Collected / Customer Balance:'}{' '}
                    <MoneyAmount paise={m.customerPaymentsReceivedPaise} /> /{' '}
                    <MoneyAmount paise={m.customerOutstandingBalancePaise} />
                  </p>
                  <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ನೈಜ ನಗದು ಹೊರಹರಿವು / ಹರಿವು:' : 'Cash Outflow / Net Cash:'}{' '}
                    <MoneyAmount paise={m.actualCashOutflowPaise} /> /{' '}
                    <MoneyAmount paise={m.netOperatingCashMovementPaise} showSign />
                  </p>
                </SurfaceCard>
              </div>

              {/* Configure Budget & Thresholds */}
              <SurfaceCard>
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn'
                    ? 'ಬಜೆಟ್ ಮಿತಿ ಮತ್ತು ಎಚ್ಚರಿಕೆ ಗುರಿ ಹೊಂದಿಸಿ'
                    : 'Configure Cost Budget & Margin Thresholds'}
                </h2>
                <form
                  onSubmit={(e) => void handleSaveBudget(e)}
                  className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-4"
                >
                  <InputField
                    label={locale === 'kn' ? 'ಮೂಲ ವೆಚ್ಚ ಬಜೆಟ್ (₹)' : 'Original Cost Budget (₹)'}
                    placeholder={locale === 'kn' ? 'ಉದಾ: 850000' : 'e.g. 850000'}
                    inputMode="decimal"
                    value={budgetRupees}
                    onChange={(e) => setBudgetRupees(e.target.value)}
                    required
                  />
                  <InputField
                    label={
                      locale === 'kn'
                        ? 'ಉಳಿದ ಬದ್ಧತೆ-ರಹಿತ ಅಂದಾಜು (₹ ಐಚ್ಛಿಕ)'
                        : 'Manual Remaining Estimate (₹ opt.)'
                    }
                    inputMode="decimal"
                    value={manualRemRupees}
                    onChange={(e) => setManualRemRupees(e.target.value)}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಕನಿಷ್ಠ ಲಾಭದ ಎಚ್ಚರಿಕೆ (%)' : 'Min Margin Warning (%)'}
                    inputMode="decimal"
                    value={minMarginPct}
                    onChange={(e) => setMinMarginPct(e.target.value)}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಬಜೆಟ್ ವ್ಯತ್ಯಾಸ ಎಚ್ಚರಿಕೆ (%)' : 'Overrun Threshold (%)'}
                    inputMode="decimal"
                    value={variancePct}
                    onChange={(e) => setVariancePct(e.target.value)}
                  />
                  <div className="sm:col-span-4">
                    <Button
                      type="submit"
                      loading={saving}
                      disabled={!isOnline}
                      leftIcon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                    >
                      {locale === 'kn' ? 'ಬಜೆಟ್ ಮಿತಿ ಉಳಿಸಿ' : 'Save Budget Baseline'}
                    </Button>
                  </div>
                </form>
              </SurfaceCard>

              {/* Open Unincurred Commitments (Prevents Double Counting When Linked to Expenses) */}
              <SurfaceCard>
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn'
                    ? 'ತೆರೆದ ವ್ಯಾಪಾರಿ / ಉಪ-ಗುತ್ತಿಗೆ ಬದ್ಧತೆಗಳು'
                    : 'Open Unincurred Vendor Commitments'}
                </h2>
                <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                  {locale === 'kn'
                    ? 'ಖರ್ಚು ದಾಖಲಿಸುವಾಗ ಈ ಬದ್ಧತೆಯನ್ನು ಜೋಡಿಸಿದರೆ ಎರಡು ಬಾರಿ ಎಣಿಕೆಯಾಗುವುದಿಲ್ಲ.'
                    : 'Link posted site expenses to an open commitment in the Expense Ledger to convert committed balances into actuals with zero double counting.'}
                </p>

                {siteData.commitments.length > 0 ? (
                  <>
                    {/* Mobile stacked commitment cards (zero sideways scroll) */}
                    <div className="mt-4 space-y-3 md:hidden">
                      {siteData.commitments.map((c) => {
                        const st = humanizeStatus(c.status, locale);
                        return (
                          <div
                            key={c.id}
                            className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-3.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="font-semibold text-[var(--gh-ink)]">{c.vendorName}</p>
                                <p className="text-xs text-[var(--gh-ink-muted)]">{c.description}</p>
                              </div>
                              <StatusIndicator tone={st.tone} label={st.label} />
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[rgba(241,237,230,0.08)] pt-2.5 text-xs">
                              <div>
                                <p className="text-[var(--gh-ink-muted)]">
                                  {locale === 'kn' ? 'ಮೂಲ ಬದ್ಧತೆ' : 'Committed'}
                                </p>
                                <p className="font-semibold text-[var(--gh-ink)]">
                                  <MoneyAmount paise={c.originalCommittedPaise} />
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-[var(--gh-ink-muted)]">
                                  {locale === 'kn' ? 'ಬಾಕಿ ತೆರೆದ ಮೊತ್ತ' : 'Remaining'}
                                </p>
                                <p className="font-semibold text-[var(--gh-accent)]">
                                  <MoneyAmount paise={c.remainingCommittedPaise} />
                                </p>
                              </div>
                            </div>
                            <details className="mt-2 text-xs text-[var(--gh-ink-soft)]">
                              <summary className="cursor-pointer font-medium text-[var(--gh-accent)]">
                                {locale === 'kn' ? 'ಖರ್ಚಾದ ವಿವರ' : 'Incurred breakdown'}
                              </summary>
                              <div className="mt-2 flex items-center justify-between">
                                <span>{locale === 'kn' ? 'ಖರ್ಚಾದದ್ದು:' : 'Incurred:'}</span>
                                <MoneyAmount paise={c.incurredConsumedPaise} />
                              </div>
                              {c.status === 'open' || c.status === 'partially_incurred' ? (
                                <div className="mt-2">
                                  <Button
                                    type="button"
                                    size="md"
                                    variant="ghost"
                                    onClick={() => void handleCancelCommitment(c.id, c.version)}
                                  >
                                    {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
                                  </Button>
                                </div>
                              ) : null}
                            </details>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop table */}
                    <div className="mt-4 hidden md:block">
                      <DataTable
                        caption={locale === 'kn' ? 'ಬದ್ಧತೆ ಪಟ್ಟಿ' : 'Project Commitments'}
                        rows={siteData.commitments}
                        rowKey={(c) => c.id}
                        emptyLabel={locale === 'kn' ? 'ಬದ್ಧತೆಗಳಿಲ್ಲ' : 'No commitments'}
                        columns={[
                          {
                            key: 'vendor',
                            header: locale === 'kn' ? 'ವ್ಯಾಪಾರಿ / ವಿವರ' : 'Vendor & Scope',
                            render: (c) => (
                              <div>
                                <p className="font-semibold text-[var(--gh-ink)]">{c.vendorName}</p>
                                <p className="text-xs text-[var(--gh-ink-muted)]">{c.description}</p>
                              </div>
                            ),
                          },
                          {
                            key: 'orig',
                            header: locale === 'kn' ? 'ಮೂಲ ಬದ್ಧತೆ' : 'Committed',
                            align: 'right',
                            render: (c) => <MoneyAmount paise={c.originalCommittedPaise} />,
                          },
                          {
                            key: 'incurred',
                            header: locale === 'kn' ? 'ಖರ್ಚಾದದ್ದು' : 'Incurred',
                            align: 'right',
                            render: (c) => <MoneyAmount paise={c.incurredConsumedPaise} />,
                          },
                          {
                            key: 'rem',
                            header: locale === 'kn' ? 'ಬಾಕಿ ತೆರೆದ ಮೊತ್ತ' : 'Remaining',
                            align: 'right',
                            render: (c) => <MoneyAmount paise={c.remainingCommittedPaise} />,
                          },
                          {
                            key: 'status',
                            header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                            render: (c) => {
                              const st = humanizeStatus(c.status, locale);
                              return (
                                <div className="flex items-center gap-2">
                                  <StatusIndicator tone={st.tone} label={st.label} />
                                  {c.status === 'open' || c.status === 'partially_incurred' ? (
                                    <Button
                                      type="button"
                                      size="md"
                                      variant="ghost"
                                      onClick={() => void handleCancelCommitment(c.id, c.version)}
                                    >
                                      {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
                                    </Button>
                                  ) : null}
                                </div>
                              );
                            },
                          },
                        ]}
                      />
                    </div>
                  </>
                ) : null}

                <form
                  onSubmit={(e) => void handleCreateCommitment(e)}
                  className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--gh-hairline)] pt-4 sm:grid-cols-4"
                >
                  <InputField
                    label={locale === 'kn' ? 'ವ್ಯಾಪಾರಿ / ಉಪ-ಗುತ್ತಿಗೆದಾರ' : 'Vendor / Subcontractor'}
                    value={cmtVendor}
                    onChange={(e) => setCmtVendor(e.target.value)}
                    required
                  />
                  <SelectField
                    label={locale === 'kn' ? 'ವರ್ಗ' : 'Category'}
                    value={cmtCat}
                    onChange={(e) => setCmtCat(e.target.value)}
                    options={EXPENSE_CATEGORIES.map((ec) => ({
                      value: ec.value,
                      label: ec[locale],
                    }))}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಬದ್ಧತೆಯ ವಿವರಣೆ' : 'Commitment Scope'}
                    value={cmtDesc}
                    onChange={(e) => setCmtDesc(e.target.value)}
                    required
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಬದ್ಧತೆ ಮೊತ್ತ (₹)' : 'Committed Amount (₹)'}
                    inputMode="decimal"
                    value={cmtRupees}
                    onChange={(e) => setCmtRupees(e.target.value)}
                    required
                  />
                  <div className="sm:col-span-4">
                    <Button
                      type="submit"
                      variant="secondary"
                      loading={saving}
                      disabled={!isOnline}
                      leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                    >
                      {locale === 'kn' ? 'ಬದ್ಧತೆ ಸೇರಿಸಿ' : 'Record Vendor Commitment'}
                    </Button>
                  </div>
                </form>
              </SurfaceCard>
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
              ? 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ · ನೇರ ಲಾಭ ಮತ್ತು ವೆಚ್ಚ ಬುದ್ಧಿಮತ್ತೆ'
              : 'ProfitGuard · Financial Intelligence & Risk Warnings'
          }
          title={locale === 'kn' ? 'ಸೈಟ್‌ಗಳ ಲಾಭ ಮತ್ತು ವೆಚ್ಚ ನೋಟ' : 'Portfolio Profit & Margin Control'}
          subtitle={
            locale === 'kn'
              ? 'ಪ್ರತಿ ಸೈಟ್‌ನ ಬಜೆಟ್, ವೆಚ್ಚ ಮತ್ತು ನಗದು ಅಪಾಯಗಳ ನೇರ ಮೇಲ್ವಿಚಾರಣೆ.'
              : 'Monitor site-by-site cost separation, margin risks, and cashflow alerts.'
          }
          imageSrc="/images/sunlit/materials-yard.webp"
          actions={
            <div className="flex flex-wrap gap-2">
              <Link
                to="/app/contractor/accounts"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[#B3482C] bg-[#B3482C] px-4 py-2 text-sm font-semibold text-[#FAF7F2] hover:bg-[#9A3C23]"
              >
                <span>
                  {locale === 'kn' ? 'ಶನಿವಾರ ಲೆಕ್ಕ ಮತ್ತು ಸಪ್ಲೈಯರ್' : 'Saturday Accounts & Suppliers'}
                </span>
              </Link>
              <Link
                to="/app/contractor/scopelock"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
              >
                <span>{locale === 'kn' ? 'ಸ್ಕೋಪ್‌ಲಾಕ್ ಬದಲಾವಣೆಗಳು' : 'ScopeLock Changes'}</span>
              </Link>
            </div>
          }
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error || !portfolioData ? (
          <StatusIndicator
            tone="critical"
            label={error ?? (locale === 'kn' ? 'ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ' : 'Portfolio unavailable')}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[var(--gh-hairline)] lg:grid-cols-5">
              <div className="px-3 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಒಟ್ಟು ಪರಿಷ್ಕೃತ ಒಪ್ಪಂದ' : 'Portfolio Contracts'}
                </p>
                <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  <MoneyAmount paise={portfolioData.portfolio.totalRevisedContractPaise} />
                </p>
              </div>
              <div className="px-3 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ವಾಸ್ತವ ವೆಚ್ಚ + ಬದ್ಧತೆ' : 'Actual + Commitments'}
                </p>
                <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  <MoneyAmount
                    paise={
                      portfolioData.portfolio.totalActualCostPaise +
                      portfolioData.portfolio.totalOpenCommitmentsPaise
                    }
                  />
                </p>
              </div>
              <div className="px-3 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಒಟ್ಟು ಅಂದಾಜು ವೆಚ್ಚ' : 'Forecast Total Cost'}
                </p>
                {portfolioData.portfolio.totalForecastCostPaise !== null ? (
                  <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={portfolioData.portfolio.totalForecastCostPaise} />
                  </p>
                ) : (
                  <p className="mt-1 text-sm font-semibold text-[#8C5610]">
                    {locale === 'kn' ? 'ಅಂದಾಜು ಲಭ್ಯವಿಲ್ಲ' : 'Unavailable'}
                  </p>
                )}
              </div>
              <div className="px-3 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಅಂದಾಜು ಲಾಭ' : 'Projected Profit'}
                </p>
                {portfolioData.portfolio.totalProjectedGrossProfitPaise !== null ? (
                  <p
                    className={`mt-1 font-editorial text-2xl font-semibold ${
                      portfolioData.portfolio.totalProjectedGrossProfitPaise < 0
                        ? 'text-[var(--gh-danger)]'
                        : 'text-[#1E6B47]'
                    }`}
                  >
                    <MoneyAmount
                      paise={portfolioData.portfolio.totalProjectedGrossProfitPaise}
                      showSign
                    />
                  </p>
                ) : (
                  <p className="mt-1 text-sm font-semibold text-[#8C5610]">
                    {locale === 'kn' ? 'ಬಜೆಟ್ ಬಾಕಿ' : 'Awaiting Estimates'}
                  </p>
                )}
              </div>
              <div className="px-3 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ತೂಕದ ಲಾಭಾಂಶ / ಎಚ್ಚರಿಕೆ' : 'Weighted Margin'}
                </p>
                <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {formatMargin(
                    portfolioData.portfolio.weightedGrossMarginBps,
                    locale,
                    portfolioData.portfolio.portfolioForecastCompleteness,
                  )}
                </p>
                <p className="text-xs text-[var(--gh-ink-muted)]">
                  {portfolioData.portfolio.totalWarningsCount}{' '}
                  {locale === 'kn'
                    ? portfolioData.portfolio.totalWarningsCount === 1
                      ? 'ಎಚ್ಚರಿಕೆ'
                      : 'ಎಚ್ಚರಿಕೆಗಳು'
                    : portfolioData.portfolio.totalWarningsCount === 1
                      ? 'warning'
                      : 'warnings'}
                </p>
              </div>
            </div>

            {portfolioData.portfolio.incompleteForecastCount > 0 ? (
              <StatusIndicator
                tone="attention"
                label={
                  locale === 'kn'
                    ? `${portfolioData.portfolio.projectCount} ಸೈಟ್‌ಗಳಲ್ಲಿ ${portfolioData.portfolio.incompleteForecastCount} ಸೈಟ್‌ಗಳಿಗೆ ವೆಚ್ಚ ಬಜೆಟ್ ಅಂದಾಜು ಇಲ್ಲ — ಲಾಭಾಂಶ ಲೆಕ್ಕದಲ್ಲಿ ಪೂರ್ಣ ಅಂದಾಜು ಇರುವ ಸೈಟ್‌ಗಳನ್ನು ಮಾತ್ರ ಸೇರಿಸಲಾಗಿದೆ.`
                    : `${portfolioData.portfolio.incompleteForecastCount} of ${portfolioData.portfolio.projectCount} sites lack cost estimates — portfolio profit excludes incomplete sites.`
                }
              />
            ) : null}

            {portfolioData.projects.length === 0 ? (
              <EmptyState
                title={locale === 'kn' ? 'ಇನ್ನೂ ಸೈಟ್‌ಗಳಿಲ್ಲ' : 'No active sites yet'}
                description={
                  locale === 'kn'
                    ? 'ಮುಖಪುಟದಲ್ಲಿ ಮೊದಲ ನಿರ್ಮಾಣ ಸೈಟ್ ಸೇರಿಸಿ.'
                    : 'Register a construction site first to track live profit and commitments.'
                }
              />
            ) : (
              <>
                {/* Mobile responsive stacked financial cards (zero horizontal scroll) */}
                <div className="space-y-3 md:hidden">
                  {portfolioData.projects.map((r) => (
                    <SurfaceCard key={r.projectId} elevated>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <Link
                          to={`/app/contractor/projects/${r.projectId}/profitguard`}
                          className="font-semibold text-[var(--gh-accent)] hover:underline"
                        >
                          {r.projectName} ({r.projectCode})
                        </Link>
                        {r.warnings.length > 0 ? (
                          <StatusIndicator
                            tone={
                              r.warnings.some((w) => w.severity === 'critical')
                                ? 'critical'
                                : 'attention'
                            }
                            label={`${r.warnings.length}`}
                          />
                        ) : null}
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[rgba(241,237,230,0.08)] pt-2.5 text-xs">
                        <div>
                          <p className="text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಒಪ್ಪಂದ' : 'Contract'}</p>
                          <p className="font-semibold text-[var(--gh-ink)]">
                            <MoneyAmount paise={r.revisedContractPaise} />
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ಅಂದಾಜು ಲಾಭ' : 'Est. Profit'}
                          </p>
                          <p className="font-semibold text-[var(--gh-ink)]">
                            {r.projectedGrossProfitPaise !== null ? (
                              <MoneyAmount paise={r.projectedGrossProfitPaise} showSign />
                            ) : locale === 'kn' ? (
                              'ಅಪೂರ್ಣ'
                            ) : (
                              'Incomplete'
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ವಾಸ್ತವ ವೆಚ್ಚ' : 'Actual Cost'}
                          </p>
                          <p className="text-[var(--gh-ink)]">
                            <MoneyAmount paise={r.actualTotalCostPaise} />
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಲಾಭಾಂಶ' : 'Margin'}</p>
                          <p className="text-[var(--gh-ink)]">
                            {formatMargin(
                              r.projectedGrossMarginBps,
                              locale,
                              r.forecastCompleteness,
                            )}
                          </p>
                        </div>
                      </div>
                      <details className="mt-2 text-xs text-[var(--gh-ink-soft)]">
                        <summary className="cursor-pointer font-medium text-[var(--gh-accent)]">
                          {locale === 'kn' ? 'ಬದ್ಧತೆ ಮತ್ತು ನಗದು ವಿವರ' : 'Commitments & cash details'}
                        </summary>
                        <div className="mt-2 space-y-1">
                          <div className="flex justify-between">
                            <span>{locale === 'kn' ? 'ಬಾಕಿ ಬದ್ಧತೆ:' : 'Open Commitments:'}</span>
                            <MoneyAmount paise={r.remainingOpenCommitmentsPaise} />
                          </div>
                          <div className="flex justify-between">
                            <span>{locale === 'kn' ? 'ನಗದು ಹೊರಹರಿವು:' : 'Cash Outflow:'}</span>
                            <MoneyAmount paise={r.actualCashOutflowPaise} />
                          </div>
                          {r.unadjustedWorkerAdvancesPaise > 0 ? (
                            <div className="flex justify-between text-[#8C5610]">
                              <span>{locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಮುಂಗಡ:' : 'Worker Advances:'}</span>
                              <MoneyAmount paise={r.unadjustedWorkerAdvancesPaise} />
                            </div>
                          ) : null}
                        </div>
                      </details>
                    </SurfaceCard>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block">
                  <DataTable
                    caption={
                      locale === 'kn' ? 'ಸೈಟ್ ಲಾಭ ಮತ್ತು ಎಚ್ಚರಿಕೆ ಪಟ್ಟಿ' : 'Portfolio ProfitGuard Table'
                    }
                    rows={portfolioData.projects}
                    rowKey={(r) => r.projectId}
                    emptyLabel={locale === 'kn' ? 'ಸೈಟ್‌ಗಳಿಲ್ಲ' : 'No projects'}
                    columns={[
                      {
                        key: 'site',
                        header: locale === 'kn' ? 'ಸೈಟ್' : 'Site',
                        render: (r) => (
                          <Link
                            to={`/app/contractor/projects/${r.projectId}/profitguard`}
                            className="font-semibold text-[var(--gh-accent)] hover:underline"
                          >
                            {r.projectName} ({r.projectCode})
                          </Link>
                        ),
                      },
                      {
                        key: 'rev',
                        header: locale === 'kn' ? 'ಒಪ್ಪಂದ' : 'Contract',
                        align: 'right',
                        render: (r) => <MoneyAmount paise={r.revisedContractPaise} />,
                      },
                      {
                        key: 'actual',
                        header: locale === 'kn' ? 'ವಾಸ್ತವ ವೆಚ್ಚ' : 'Actual Cost',
                        align: 'right',
                        render: (r) => <MoneyAmount paise={r.actualTotalCostPaise} />,
                      },
                      {
                        key: 'commit',
                        header: locale === 'kn' ? 'ಬದ್ಧತೆ' : 'Committed',
                        align: 'right',
                        render: (r) => <MoneyAmount paise={r.remainingOpenCommitmentsPaise} />,
                      },
                      {
                        key: 'profit',
                        header: locale === 'kn' ? 'ಅಂದಾಜು ಲಾಭ' : 'Est. Profit',
                        align: 'right',
                        render: (r) =>
                          r.projectedGrossProfitPaise !== null ? (
                            <MoneyAmount paise={r.projectedGrossProfitPaise} showSign />
                          ) : (
                            <span className="text-xs text-[#8C5610]">
                              {locale === 'kn' ? 'ಅಪೂರ್ಣ' : 'Incomplete'}
                            </span>
                          ),
                      },
                      {
                        key: 'margin',
                        header: locale === 'kn' ? 'ಲಾಭಾಂಶ / ಎಚ್ಚರಿಕೆ' : 'Margin / Risks',
                        render: (r) => (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-[var(--gh-ink)]">
                              {formatMargin(
                                r.projectedGrossMarginBps,
                                locale,
                                r.forecastCompleteness,
                              )}
                            </span>
                            {r.warnings.length > 0 ? (
                              <StatusIndicator
                                tone={
                                  r.warnings.some((w) => w.severity === 'critical')
                                    ? 'critical'
                                    : 'attention'
                                }
                                label={`${r.warnings.length}`}
                              />
                            ) : null}
                          </div>
                        ),
                      },
                    ]}
                  />
                </div>
              </>
            )}
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
