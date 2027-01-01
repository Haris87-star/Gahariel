import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { CheckCircle2, IndianRupee, Printer, ReceiptText, RotateCcw } from 'lucide-react';
import {
  Button,
  DataTable,
  Dialog,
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
import { OfflineOutboxPanel } from '../../components/OfflineOutboxPanel.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { enqueueOfflineMutation, isOfflineNetworkError } from '../../lib/offlineOutbox.js';
import {
  createMutationId,
  EXPENSE_CATEGORIES,
  labelFromCatalog,
  parseRupeesToPaise,
  PAYMENT_METHODS,
  todayIsoIst,
} from '../../lib/moneyInput.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const projectsMiniSchema = z.object({
  projects: z.array(z.object({ id: z.string(), code: z.string(), name: z.string() })),
});

const expensesResponseSchema = z.object({
  expenses: z.array(
    z.object({
      id: z.string(),
      projectId: z.string().nullable(),
      projectName: z.string().nullable(),
      expenseScope: z.string(),
      category: z.string(),
      customLabelEn: z.string().nullable(),
      customLabelKn: z.string().nullable(),
      description: z.string(),
      vendorName: z.string().nullable(),
      paymentMethod: z.string(),
      referenceNo: z.string().nullable(),
      amountPaise: z.number(),
      taxPaise: z.number(),
      totalPaise: z.number(),
      expenseDate: z.string(),
      paymentState: z.string(),
      approvalStatus: z.string(),
      reversalReason: z.string().nullable(),
      recordedByName: z.string().nullable(),
    }),
  ),
  totals: z.object({
    filteredIncurredPaise: z.number(),
    filteredPaidPaise: z.number(),
    filteredUnpaidPaise: z.number(),
    todayIncurredPaise: z.number(),
    monthIncurredPaise: z.number(),
  }),
});

const customCatsSchema = z.object({
  customCategories: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      labelEn: z.string(),
      labelKn: z.string().nullable(),
    }),
  ),
});

const paymentsResponseSchema = z.object({
  summary: z.object({
    agreedContractValuePaise: z.number(),
    confirmedPaymentsPaise: z.number(),
    pendingPaymentsPaise: z.number(),
    reversedPaymentsPaise: z.number(),
    refundsPaise: z.number(),
    paymentsReceivedPaise: z.number(),
    unallocatedPaymentsPaise: z.number(),
    outstandingCustomerBalancePaise: z.number(),
    customerOverpaymentCreditPaise: z.number(),
  }),
  business: z.object({ name: z.string(), city: z.string(), state: z.string() }).nullable(),
  payments: z.array(
    z.object({
      id: z.string(),
      projectId: z.string(),
      projectName: z.string(),
      customerName: z.string().nullable(),
      direction: z.string(),
      paymentKind: z.string(),
      method: z.string(),
      referenceNo: z.string().nullable(),
      description: z.string().nullable(),
      status: z.string(),
      amountPaise: z.number(),
      receivedAt: z.string(),
      reversalReason: z.string().nullable(),
      recordedByName: z.string().nullable(),
    }),
  ),
});

export function ContractorExpensesPage() {
  const [searchParams] = useSearchParams();
  const { user, activeMembership, csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const [outboxTick, setOutboxTick] = useState(0);
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<z.infer<typeof expensesResponseSchema> | null>(null);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [customCats, setCustomCats] = useState<
    z.infer<typeof customCatsSchema>['customCategories']
  >([]);

  // Filters
  const [filterProjectId, setFilterProjectId] = useState(searchParams.get('projectId') ?? '');
  const [filterSearch, setFilterSearch] = useState('');
  const [filterMonth, setFilterMonth] = useState('');

  // Form
  const [scope, setScope] = useState<'project' | 'overhead'>('project');
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
  const [category, setCategory] = useState('cement');
  const [customCategoryId, setCustomCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<
    'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'credit'
  >('cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayIsoIst());
  const [paymentState, setPaymentState] = useState<'paid' | 'unpaid_liability'>('paid');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingMutationId, setPendingMutationId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [newCustomLabel, setNewCustomLabel] = useState('');

  async function loadExpenses() {
    try {
      const qs = new URLSearchParams();
      if (filterProjectId) qs.set('projectId', filterProjectId);
      if (filterSearch.trim()) qs.set('q', filterSearch.trim());
      if (filterMonth) qs.set('month', filterMonth);
      const [expRes, projRes, catRes] = await Promise.all([
        apiRequest(`/api/v1/expenses?${qs.toString()}`, expensesResponseSchema),
        apiRequest('/api/v1/projects', projectsMiniSchema),
        apiRequest('/api/v1/expense-categories', customCatsSchema),
      ]);
      setError(null);
      setData(expRes.data);
      setProjects(projRes.data.projects);
      setCustomCats(catRes.data.customCategories);
      if (!projectId && projRes.data.projects[0]) setProjectId(projRes.data.projects[0].id);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load expenses.',
          'ಖರ್ಚು ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadExpenses());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterProjectId, filterMonth]);

  function openConfirmDialog(event: FormEvent) {
    event.preventDefault();
    const paise = parseRupeesToPaise(amountRupees);
    if (!paise || paise <= 0) {
      pushToast({
        title: 'Enter a valid positive rupee amount.',
        titleKn: 'ಮಾನ್ಯವಾದ ಧನಾತ್ಮಕ ರೂಪಾಯಿ ಮೊತ್ತ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }
    const effectiveProjectId = projectId || projects[0]?.id || '';
    if (scope === 'project' && !effectiveProjectId) {
      pushToast({
        title: 'Select a construction site.',
        titleKn: 'ನಿರ್ಮಾಣ ಸೈಟ್ ಆಯ್ಕೆ ಮಾಡಿ.',
        tone: 'critical',
      });
      return;
    }
    if (!projectId && effectiveProjectId) setProjectId(effectiveProjectId);
    setPendingMutationId(createMutationId());
    setConfirmOpen(true);
  }

  async function submitConfirmedExpense() {
    if (saving) return;
    const amountPaise = parseRupeesToPaise(amountRupees);
    if (!amountPaise || amountPaise <= 0) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/expenses', z.object({ expense: z.object({ id: z.string() }) }), {
        method: 'POST',
        csrfToken,
        body: {
          expenseScope: scope,
          ...(scope === 'project' ? { projectId } : {}),
          category,
          ...(category === 'custom' && customCategoryId ? { customCategoryId } : {}),
          description: description.trim(),
          ...(vendorName.trim() ? { vendorName: vendorName.trim() } : {}),
          paymentMethod,
          ...(referenceNo.trim() ? { referenceNo: referenceNo.trim() } : {}),
          amountPaise,
          taxPaise: 0,
          expenseDate,
          paymentState,
          confirmedByUser: true,
          clientMutationId: pendingMutationId || createMutationId(),
        },
      });
      setConfirmOpen(false);
      setDescription('');
      setAmountRupees('');
      setReferenceNo('');
      pushToast({
        title: 'Expense confirmed & recorded',
        titleKn: 'ಖರ್ಚು ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      setExpenseSheetOpen(false);
      await loadExpenses();
    } catch (err) {
      if (
        scope === 'project' &&
        projectId &&
        user?.id &&
        activeMembership?.tenantId &&
        isOfflineNetworkError(err)
      ) {
        await enqueueOfflineMutation({
          clientMutationId: pendingMutationId || createMutationId(),
          userId: user.id,
          tenantId: activeMembership.tenantId,
          projectId,
          operation: 'expense_create',
          payload: {
            category,
            description: description.trim() || 'Offline site expense',
            paymentMethod,
            amountPaise,
            taxPaise: 0,
          },
          businessDate: expenseDate,
          status: 'queued',
          confirmedByUser: true,
          schemaVersion: 1,
        });
        setConfirmOpen(false);
        setDescription('');
        setAmountRupees('');
        setReferenceNo('');
        setOutboxTick((v) => v + 1);
        pushToast({
          title: 'Saved offline — pending server sync',
          titleKn: 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ಸರ್ವರ್ ಸಿಂಕ್ ಬಾಕಿ ಇದೆ',
          tone: 'verified',
        });
        setExpenseSheetOpen(false);
        return;
      }
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to record expense.', 'ಖರ್ಚು ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleReverseExpense(expenseId: string) {
    try {
      await apiRequest(
        `/api/v1/expenses/${expenseId}/reverse`,
        z.object({ reversedExpenseId: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: { reason: 'Contractor correction / reversal entry' },
        },
      );
      pushToast({
        title: 'Expense safely reversed in audit ledger',
        titleKn: 'ಖರ್ಚನ್ನು ಆಡಿಟ್ ದಾಖಲೆಯಲ್ಲಿ ರದ್ದುಪಡಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setExpenseSheetOpen(false);
      await loadExpenses();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to reverse expense.', 'ಖರ್ಚನ್ನು ರದ್ದುಪಡಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    }
  }

  async function handleAddCustomCategory() {
    if (!newCustomLabel.trim()) return;
    try {
      const res = await apiRequest(
        '/api/v1/expense-categories',
        z.object({ category: z.object({ id: z.string(), labelEn: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: { labelEn: newCustomLabel.trim() },
        },
      );
      setNewCustomLabel('');
      setCategory('custom');
      setCustomCategoryId(res.data.category.id);
      await loadExpenses();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to add category.', 'ಹೊಸ ವರ್ಗ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <ContextualPageHeader
          eyebrow={locale === 'kn' ? 'ದೈನಂದಿನ ಖರ್ಚು ಲೆಕ್ಕ' : 'Daily Expense Ledger'}
          title={locale === 'kn' ? 'ಸೈಟ್ ಮತ್ತು ಕಚೇರಿ ಖರ್ಚುಗಳು' : 'Construction Expenses'}
          actions={
            <button type="button" onClick={() => setExpenseSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಹೊಸ ಖರ್ಚು ದಾಖಲಿಸಿ' : '+ Record Expense'}</span></button>
          }
          subtitle={
            locale === 'kn'
              ? 'ಪ್ರತಿ ಸೈಟ್ ಖರ್ಚು, ಪಾವತಿ ಸ್ಥಿತಿ ಮತ್ತು ರಸೀದಿ ದಾಖಲೆಗಳನ್ನು ನಿಖರವಾಗಿ ನಿರ್ವಹಿಸಿ.'
              : 'Track site expenses, vendor settlements, and receipt statuses across active builds.'
          }
          imageSrc="/images/sunlit/materials-yard.webp"
        />

        {data ? (
          <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[var(--gh-hairline)] sm:grid-cols-4">
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಒಟ್ಟು ಖರ್ಚು' : 'Incurred (Filtered)'}
              </p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={data.totals.filteredIncurredPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ನಗದು ಪಾವತಿಸಿದದ್ದು' : 'Actually Paid'}
              </p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={data.totals.filteredPaidPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಬಾಕಿ ಹೊಣೆಗಾರಿಕೆ' : 'Unpaid Liabilities'}
              </p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#C68B3C]">
                <MoneyAmount paise={data.totals.filteredUnpaidPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಈ ತಿಂಗಳ ಖರ್ಚು' : 'This Month Total'}
              </p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={data.totals.monthIncurredPaise} />
              </p>
            </div>
          </div>
        ) : null}

        <Drawer
          open={expenseSheetOpen}
          onClose={() => setExpenseSheetOpen(false)}
          title={locale === 'kn' ? 'ಹೊಸ ಖರ್ಚು ದಾಖಲಿಸಿ' : 'Record Expense (Confirmation Required)'}
          closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
          size="lg"
        >
          <form onSubmit={openConfirmDialog} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField
                label={locale === 'kn' ? 'ಖರ್ಚಿನ ವ್ಯಾಪ್ತಿ' : 'Expense Scope'}
                value={scope}
                onChange={(e) => setScope(e.target.value as 'project' | 'overhead')}
                options={[
                  {
                    value: 'project',
                    label: locale === 'kn' ? 'ಸೈಟ್ ಖರ್ಚು' : 'Project / Site Expense',
                  },
                  {
                    value: 'overhead',
                    label: locale === 'kn' ? 'ಕಚೇರಿ / ಸಾಮಾನ್ಯ ಖರ್ಚು' : 'Business Overhead Expense',
                  },
                ]}
              />
              {scope === 'project' ? (
                <SelectField
                  label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್' : 'Construction Site'}
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                  required
                />
              ) : null}
              <SelectField
                label={locale === 'kn' ? 'ಖರ್ಚಿನ ವರ್ಗ' : 'Operational Category'}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                options={[
                  ...EXPENSE_CATEGORIES.map((c) => ({ value: c.value, label: c[locale] })),
                  ...(customCats.length > 0
                    ? [
                        {
                          value: 'custom',
                          label: locale === 'kn' ? 'ಕಸ್ಟಮ್ ವರ್ಗ' : 'Custom Category',
                        },
                      ]
                    : []),
                ]}
              />
            </div>

            {category === 'custom' && customCats.length > 0 ? (
              <SelectField
                label={locale === 'kn' ? 'ಕಸ್ಟಮ್ ವರ್ಗ ಆಯ್ಕೆ ಮಾಡಿ' : 'Select Custom Category'}
                value={customCategoryId}
                onChange={(e) => setCustomCategoryId(e.target.value)}
                options={customCats.map((c) => ({
                  value: c.id,
                  label: (locale === 'kn' ? c.labelKn : undefined) ?? c.labelEn,
                }))}
              />
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <InputField
                label={locale === 'kn' ? 'ವಿವರ' : 'Description'}
                placeholder={locale === 'kn' ? '100 ಚೀಲ ಸಿಮೆಂಟ್' : '100 bags OPC 53 cement'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ವ್ಯಾಪಾರಿ / ಅಂಗಡಿ (ಐಚ್ಛಿಕ)' : 'Payee / Vendor (optional)'}
                placeholder={locale === 'kn' ? 'ಶ್ರೀ ಲಕ್ಷ್ಮಿ ಟ್ರೇಡರ್ಸ್' : 'Sri Lakshmi Traders'}
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
              />
              <InputField
                label={locale === 'kn' ? 'ಮೊತ್ತ (₹)' : 'Amount (₹)'} className="font-mono tabular-nums"
                inputMode="decimal"
                placeholder="38500"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <InputField
                label={locale === 'kn' ? 'ಖರ್ಚಿನ ದಿನಾಂಕ' : 'Expense Date'}
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                required
              />
              <SelectField
                label={locale === 'kn' ? 'ಪಾವತಿ ಸ್ಥಿತಿ' : 'Payment State'}
                value={paymentState}
                onChange={(e) => setPaymentState(e.target.value as 'paid' | 'unpaid_liability')}
                options={[
                  {
                    value: 'paid',
                    label: locale === 'kn' ? 'ಪಾವತಿಸಲಾಗಿದೆ (ನಗದು ಹೊರಹರಿವು)' : 'Paid (Cash outflow)',
                  },
                  {
                    value: 'unpaid_liability',
                    label: locale === 'kn' ? 'ಸಾಲ / ಬಾಕಿ ಇದೆ' : 'Unpaid / Credit liability',
                  },
                ]}
              />
              <SelectField
                label={locale === 'kn' ? 'ಪಾವತಿ ವಿಧಾನ' : 'Payment Method'}
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(
                    e.target.value as 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'credit',
                  )
                }
                options={[
                  ...PAYMENT_METHODS.map((m) => ({ value: m.value, label: m[locale] })),
                  {
                    value: 'credit',
                    label: locale === 'kn' ? 'ವ್ಯಾಪಾರಿ ಸಾಲ (ಕ್ರೆಡಿಟ್)' : 'Supplier Credit',
                  },
                ]}
              />
              <InputField
                label={locale === 'kn' ? 'ಬಿಲ್ / ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ' : 'Reference / Bill No'}
                placeholder="INV-8821"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-[var(--gh-ink-muted)]">
                {locale === 'kn'
                  ? 'ಕ್ಲೌಡ್ ಸಂಗ್ರಹಣೆ ಸಕ್ರಿಯಗೊಳ್ಳುವವರೆಗೆ ರಸೀದಿ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ.'
                  : 'Receipt photo uploads remain disabled while cloud object storage is deferred.'}
              </p>
              <Button
                type="submit"
                disabled={loading}
                leftIcon={<ReceiptText className="h-4 w-4" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'ಪರಿಶೀಲಿಸಿ ಮತ್ತು ದೃಢೀಕರಿಸಿ' : 'Review & Confirm Expense'}
              </Button>
            </div>
          </form>

          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-[var(--gh-hairline)] pt-4">
            <InputField
              label={locale === 'kn' ? 'ಐಚ್ಛಿಕ: ಹೊಸ ವರ್ಗ ಸೇರಿಸಿ' : 'Optional: Add Custom Category'}
              placeholder={locale === 'kn' ? 'ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ ರಾಸಾಯನಿಕ' : 'Waterproofing chemicals'}
              value={newCustomLabel}
              onChange={(e) => setNewCustomLabel(e.target.value)}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleAddCustomCategory()}
            >
              {locale === 'kn' ? 'ವರ್ಗ ಸೇರಿಸಿ' : 'Add Category'}
            </Button>
          </div>
        </Drawer>

        {/* Search & Filters */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadExpenses();
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-4"
        >
          <SelectField
            label={locale === 'kn' ? 'ಸೈಟ್ ಮೂಲಕ ಫಿಲ್ಟರ್ ಮಾಡಿ' : 'Filter by Site'}
            value={filterProjectId}
            onChange={(e) => setFilterProjectId(e.target.value)}
            options={[
              {
                value: '',
                label: locale === 'kn' ? 'ಎಲ್ಲಾ ಸೈಟ್‌ಗಳು ಮತ್ತು ಕಚೇರಿ' : 'All Sites & Overhead',
              },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <InputField
            label={locale === 'kn' ? 'ತಿಂಗಳು (YYYY-MM)' : 'Month (YYYY-MM)'}
            type="month"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
          />
          <InputField
            label={locale === 'kn' ? 'ವಿವರ / ವ್ಯಾಪಾರಿ ಹುಡುಕಿ' : 'Search description / vendor'}
            value={filterSearch}
            onChange={(e) => setFilterSearch(e.target.value)}
          />
          <div className="flex items-end">
            <Button type="submit" variant="secondary" className="w-full">
              {locale === 'kn' ? 'ಫಿಲ್ಟರ್ ಅನ್ವಯಿಸಿ' : 'Apply Filter'}
            </Button>
          </div>
        </form>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : !data || data.expenses.length === 0 ? (
          <>
          <EmptyState
            title={locale === 'kn' ? 'ಯಾವುದೇ ಖರ್ಚು ದಾಖಲಾಗಿಲ್ಲ' : 'No expenses recorded'}
            description={
              locale === 'kn'
                ? 'ದಾಖಲಾದ ಸೈಟ್ ಖರ್ಚು ಮತ್ತು ಕಚೇರಿ ವೆಚ್ಚಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                : 'Recorded site purchases and business overheads will appear here.'
            }
          />
          <div className="mt-4 flex justify-center">
            <button type="button" onClick={() => setExpenseSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಹೊಸ ಖರ್ಚು ದಾಖಲಿಸಿ' : '+ Record Expense'}</span></button>
          </div>
          </>
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ಖರ್ಚುಗಳ ಪಟ್ಟಿ' : 'Expenses'}
            rows={data.expenses}
            rowKey={(r) => r.id}
            emptyLabel={locale === 'kn' ? 'ಖರ್ಚುಗಳಿಲ್ಲ' : 'No expenses'}
            columns={[
              {
                key: 'date',
                header: locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date',
                render: (r) => (
                  <span className="font-mono text-xs">
                    {formatIndiaDate(r.expenseDate, locale)}
                  </span>
                ),
              },
              {
                key: 'desc',
                header: locale === 'kn' ? 'ವಿವರ / ಸೈಟ್' : 'Item / Site',
                render: (r) => (
                  <div>
                    <p className="font-medium text-[var(--gh-ink)]">{r.description}</p>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {r.customLabelEn ?? labelFromCatalog(EXPENSE_CATEGORIES, r.category, locale)}{' '}
                      · {r.projectName ?? (locale === 'kn' ? 'ಕಚೇರಿ ವೆಚ್ಚ' : 'Business Overhead')}
                      {r.vendorName ? ` · ${r.vendorName}` : ''}
                    </p>
                  </div>
                ),
              },
              {
                key: 'amt',
                header: locale === 'kn' ? 'ಮೊತ್ತ' : 'Amount',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.totalPaise} />,
              },
              {
                key: 'state',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (r) => {
                  const st = humanizeStatus(
                    r.approvalStatus === 'reversed' ? 'reversed' : r.paymentState,
                    locale,
                  );
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
              {
                key: 'act',
                header: locale === 'kn' ? 'ಕ್ರಿಯೆ' : 'Action',
                render: (r) =>
                  r.approvalStatus !== 'reversed' ? (
                    <Button
                      size="md"
                      variant="ghost"
                      leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => void handleReverseExpense(r.id)}
                    >
                      {locale === 'kn' ? 'ರದ್ದುಮಾಡಿ' : 'Reverse'}
                    </Button>
                  ) : (
                    <span className="text-xs text-[var(--gh-ink-muted)]">
                      {humanizeStatus('reversed', locale).label}
                    </span>
                  ),
              },
            ]}
          />
        )}

        <OfflineOutboxPanel refreshTrigger={outboxTick} onSynced={() => void loadExpenses()} />

        <Dialog
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          title={locale === 'kn' ? 'ಖರ್ಚು ದೃಢೀಕರಿಸಿ' : 'Confirm Expense Submission'}
          closeLabel={locale === 'kn' ? 'ರದ್ದುಮಾಡಿ' : 'Cancel'}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
                {locale === 'kn' ? 'ತಿದ್ದುಪಡಿ ಮಾಡಿ' : 'Edit'}
              </Button>
              <Button loading={saving} onClick={() => void submitConfirmedExpense()}>
                {locale === 'kn' ? 'ದೃಢೀಕರಿಸಿ ಮತ್ತು ಉಳಿಸಿ' : 'Confirm & Post Expense'}
              </Button>
            </>
          }
        >
          <p className="text-sm text-[var(--gh-ink)]">
            {locale === 'kn' ? (
              <>
                <strong>{description}</strong> ({humanizeStatus(paymentState, locale).label}) ಮೊತ್ತ{' '}
                <strong className="text-[var(--gh-accent)]">
                  <MoneyAmount paise={parseRupeesToPaise(amountRupees) ?? 0} />
                </strong>{' '}
                ದಾಖಲಿಸಲೇ? ಉಳಿಸಿದ ಖರ್ಚನ್ನು ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ, ಆಡಿಟ್ ರದ್ದತಿ ಮೂಲಕ ಮಾತ್ರ ಸರಿಪಡಿಸಬಹುದು.
              </>
            ) : (
              <>
                Post <strong>{description}</strong> (
                {paymentState === 'paid' ? 'Paid' : 'Unpaid liability'}) for{' '}
                <strong className="text-[var(--gh-accent)]">
                  <MoneyAmount paise={parseRupeesToPaise(amountRupees) ?? 0} />
                </strong>
                ? Finalized expenses are corrected via audit reversals, never silent deletion.
              </>
            )}
          </p>
        </Dialog>
      </div>
    </AuthenticatedShell>
  );
}

export function ContractorPaymentsPage() {
  const [searchParams] = useSearchParams();
  const { user, activeMembership, csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const [outboxTick, setOutboxTick] = useState(0);
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<z.infer<typeof paymentsResponseSchema> | null>(null);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
  const [paymentKind, setPaymentKind] = useState<'advance' | 'progress' | 'final'>('progress');
  const [method, setMethod] = useState<'upi' | 'bank_transfer' | 'cheque' | 'cash'>('upi');
  const [status, setStatus] = useState<'confirmed' | 'pending'>('confirmed');
  const [amountRupees, setAmountRupees] = useState('');
  const [receivedAt, setReceivedAt] = useState(todayIsoIst());
  const [referenceNo, setReferenceNo] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [receiptPayment, setReceiptPayment] = useState<
    z.infer<typeof paymentsResponseSchema>['payments'][number] | null
  >(null);

  async function loadPayments() {
    try {
      const pid = searchParams.get('projectId');
      const [payRes, projRes] = await Promise.all([
        apiRequest(`/api/v1/payments${pid ? `?projectId=${pid}` : ''}`, paymentsResponseSchema),
        apiRequest('/api/v1/projects', projectsMiniSchema),
      ]);
      setError(null);
      setData(payRes.data);
      setProjects(projRes.data.projects);
      if (!projectId && projRes.data.projects[0]) setProjectId(projRes.data.projects[0].id);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load payments.',
          'ಪಾವತಿ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadPayments());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRecordPayment(event: FormEvent) {
    event.preventDefault();
    const effectiveProjectId = projectId || projects[0]?.id || '';
    const amountPaise = parseRupeesToPaise(amountRupees);
    if (!effectiveProjectId || !amountPaise || amountPaise <= 0) {
      pushToast({
        title: 'Select a site and positive payment amount.',
        titleKn: 'ಸೈಟ್ ಮತ್ತು ಧನಾತ್ಮಕ ಪಾವತಿ ಮೊತ್ತ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/projects/${effectiveProjectId}/payments`,
        z.object({ payment: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            direction: 'customer_payment',
            paymentKind,
            method,
            status,
            amountPaise,
            receivedAt,
            ...(referenceNo.trim() ? { referenceNo: referenceNo.trim() } : {}),
            ...(description.trim() ? { description: description.trim() } : {}),
            clientMutationId: createMutationId(),
          },
        },
      );
      setAmountRupees('');
      setReferenceNo('');
      setDescription('');
      pushToast({
        title: 'Customer payment recorded in PayTrack',
        titleKn: 'ಗ್ರಾಹಕರ ಪಾವತಿ ದಾಖಲಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setPaymentSheetOpen(false);
      await loadPayments();
    } catch (err) {
      if (user?.id && activeMembership?.tenantId && isOfflineNetworkError(err)) {
        await enqueueOfflineMutation({
          clientMutationId: createMutationId(),
          userId: user.id,
          tenantId: activeMembership.tenantId,
          projectId: effectiveProjectId,
          operation: 'customer_receipt_create',
          payload: {
            amountPaise,
            method,
          },
          businessDate: receivedAt,
          status: 'queued',
          confirmedByUser: true,
          schemaVersion: 1,
        });
        setAmountRupees('');
        setReferenceNo('');
        setDescription('');
        setOutboxTick((v) => v + 1);
        pushToast({
          title: 'Receipt saved offline — pending server sync',
          titleKn: 'ರಸೀದಿ ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ಸಿಂಕ್ ಬಾಕಿ ಇದೆ',
          tone: 'verified',
        });
        setPaymentSheetOpen(false);
        return;
      }
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to record payment.', 'ಪಾವತಿಯನ್ನು ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handlePaymentTransition(paymentId: string, action: 'confirm' | 'reverse') {
    try {
      await apiRequest(
        `/api/v1/payments/${paymentId}/transition`,
        z.object({ status: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            action,
            ...(action === 'reverse' ? { reason: 'Contractor payment reversal / bounce' } : {}),
          },
        },
      );
      pushToast({
        title: action === 'confirm' ? 'Pending payment confirmed' : 'Payment reversed',
        titleKn: action === 'confirm' ? 'ಪಾವತಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ' : 'ಪಾವತಿ ರದ್ದುಪಡಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setPaymentSheetOpen(false);
      await loadPayments();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to update payment.', 'ಪಾವತಿ ಸ್ಥಿತಿ ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <ContextualPageHeader
          eyebrow={
            locale === 'kn' ? 'ಗ್ರಾಹಕರ ಪಾವತಿ ಲೆಕ್ಕ (PayTrack)' : 'PayTrack Customer Payment Ledger'
          }
          title={locale === 'kn' ? 'ಗ್ರಾಹಕರಿಂದ ಬಂದ ಪಾವತಿಗಳು' : 'Customer Payments & Acknowledgements'}
          actions={
            <button type="button" onClick={() => setPaymentSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಪಾವತಿ ದಾಖಲಿಸಿ' : '+ Record Payment'}</span></button>
          }
          subtitle={
            locale === 'kn'
              ? 'ನಗದು, ಯುಪಿಐ, ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ ಮತ್ತು ಚೆಕ್ ರಸೀದಿಗಳನ್ನು ದಾಖಲಿಸುತ್ತದೆ. ಬ್ಯಾಂಕ್ ಪರಿಶೀಲನೆ ಸ್ವಯಂಚಾಲಿತವಲ್ಲ.'
              : 'Records manual cash, UPI, bank transfer, and cheque receipts. Bank verification is not automated.'
          }
          imageSrc="/images/sunlit/materials-yard.webp"
        />

        {data ? (
          <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[var(--gh-hairline)] sm:grid-cols-5">
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಒಪ್ಪಂದದ ಮೊತ್ತ' : 'Agreed Contracts'}
              </p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={data.summary.agreedContractValuePaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಬಂದ ಖಚಿತ ಹಣ' : 'Confirmed Received'}
              </p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={data.summary.paymentsReceivedPaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಕ್ಲಿಯರೆನ್ಸ್ ಬಾಕಿ' : 'Pending Clearance'}
              </p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[#C68B3C]">
                <MoneyAmount paise={data.summary.pendingPaymentsPaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಬರಬೇಕಾದ ಬಾಕಿ' : 'Outstanding Balance'}
              </p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={data.summary.outstandingCustomerBalancePaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಹೆಚ್ಚುವರಿ / ಜಮಾ' : 'Excess / Unallocated'}
              </p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[#63c18c]">
                <MoneyAmount paise={data.summary.customerOverpaymentCreditPaise} />
              </p>
            </div>
          </div>
        ) : null}

        {receiptPayment ? (
          <SurfaceCard className="print-sheet border-[var(--gh-accent)] bg-[#F1EDE6] text-[var(--gh-ink)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-[#6E522B] uppercase">
                  {locale === 'kn' ? 'ಪಾವತಿ ಸ್ವೀಕೃತಿ ಪತ್ರ' : 'OPERATIONAL PAYMENT ACKNOWLEDGEMENT'}
                </p>
                <h2 className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {data?.business?.name ?? t.meta.brandName}
                </h2>
                <p className="text-sm text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಸೈಟ್:' : 'Site:'} {receiptPayment.projectName} ·{' '}
                  {locale === 'kn' ? 'ದಿನಾಂಕ:' : 'Date:'}{' '}
                  {formatIndiaDate(receiptPayment.receivedAt, locale)}
                </p>
                <p className="mt-2 font-editorial text-3xl font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={receiptPayment.amountPaise} />
                </p>
                <p className="text-xs text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ವಿಧಾನ:' : 'Method:'}{' '}
                  {labelFromCatalog(PAYMENT_METHODS, receiptPayment.method, locale)}
                  {receiptPayment.referenceNo
                    ? ` · ${locale === 'kn' ? 'ಉಲ್ಲೇಖ:' : 'Ref:'} ${receiptPayment.referenceNo}`
                    : ''}
                  {` · ${locale === 'kn' ? 'ಸ್ಥಿತಿ:' : 'Status:'} ${humanizeStatus(receiptPayment.status, locale).label}`}
                </p>
              </div>
              <div className="no-print flex gap-2">
                <Button
                  size="md"
                  variant="secondary"
                  aria-label={locale === 'kn' ? 'ಮುದ್ರಿಸಿ' : 'Print'}
                  onClick={() => window.print()}
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button size="md" variant="ghost" onClick={() => setReceiptPayment(null)}>
                  {locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                </Button>
              </div>
            </div>
          </SurfaceCard>
        ) : null}

        <Drawer
          open={paymentSheetOpen}
          onClose={() => setPaymentSheetOpen(false)}
          title={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಪಾವತಿ ದಾಖಲಿಸಿ' : 'Record Customer Payment'}
          closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
          size="lg"
        >
          <form onSubmit={(e) => void handleRecordPayment(e)} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <SelectField
                label={locale === 'kn' ? 'ಸೈಟ್' : 'Site'}
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                required
              />
              <SelectField
                label={locale === 'kn' ? 'ಪಾವತಿ ವಿಧ' : 'Payment Type'}
                value={paymentKind}
                onChange={(e) => setPaymentKind(e.target.value as 'advance' | 'progress' | 'final')}
                options={[
                  { value: 'advance', label: locale === 'kn' ? 'ಮುಂಗಡ ಪಾವತಿ' : 'Advance payment' },
                  { value: 'progress', label: locale === 'kn' ? 'ಹಂತದ ಪಾವತಿ' : 'Progress payment' },
                  { value: 'final', label: locale === 'kn' ? 'ಅಂತಿಮ ಪಾವತಿ' : 'Final settlement' },
                ]}
              />
              <SelectField
                label={locale === 'kn' ? 'ವಿಧಾನ' : 'Method'}
                value={method}
                onChange={(e) =>
                  setMethod(e.target.value as 'upi' | 'bank_transfer' | 'cheque' | 'cash')
                }
                options={PAYMENT_METHODS.map((m) => ({ value: m.value, label: m[locale] }))}
              />
              <SelectField
                label={locale === 'kn' ? 'ರಸೀದಿ ಸ್ಥಿತಿ' : 'Receipt Status'}
                value={status}
                onChange={(e) => setStatus(e.target.value as 'confirmed' | 'pending')}
                options={[
                  {
                    value: 'confirmed',
                    label: locale === 'kn' ? 'ದೃಢೀಕರಿಸಲಾಗಿದೆ (ಪಡೆದಿದೆ)' : 'Confirmed (Cleared)',
                  },
                  {
                    value: 'pending',
                    label:
                      locale === 'kn'
                        ? 'ಕ್ಲಿಯರೆನ್ಸ್‌ಗೆ ಬಾಕಿ (ಉದಾ: ಚೆಕ್)'
                        : 'Pending clearance (e.g. Cheque)',
                  },
                ]}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <InputField
                label={locale === 'kn' ? 'ಮೊತ್ತ (₹)' : 'Amount (₹)'} className="font-mono tabular-nums"
                inputMode="decimal"
                placeholder="250000"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ಪಾವತಿ ದಿನಾಂಕ' : 'Payment Date'}
                type="date"
                value={receivedAt}
                onChange={(e) => setReceivedAt(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ಉಲ್ಲೇಖ / ಯುಟಿಆರ್ / ಚೆಕ್ ಸಂಖ್ಯೆ' : 'Reference / UTR / Cheque No'}
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
              />
              <InputField
                label={locale === 'kn' ? 'ಟಿಪ್ಪಣಿ' : 'Notes'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              loading={saving}
              disabled={loading}
              leftIcon={<IndianRupee className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಪಾವತಿ ದಾಖಲಿಸಿ' : 'Record Payment'}
            </Button>
          </form>
        </Drawer>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : !data || data.payments.length === 0 ? (
          <>
          <EmptyState
            title={locale === 'kn' ? 'ಇನ್ನೂ ಗ್ರಾಹಕರ ಪಾವತಿಗಳಿಲ್ಲ' : 'No customer payments recorded'}
            description={
              locale === 'kn'
                ? 'ಮೇಲೆ ಮುಂಗಡ, ಹಂತದ ಅಥವಾ ಅಂತಿಮ ಪಾವತಿಗಳನ್ನು ದಾಖಲಿಸಿ.'
                : 'Record advance, progress, or final homeowner receipts above.'
            }
          />
          <div className="mt-4 flex justify-center">
            <button type="button" onClick={() => setPaymentSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಪಾವತಿ ದಾಖಲಿಸಿ' : '+ Record Payment'}</span></button>
          </div>
          </>
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಪಾವತಿಗಳು' : 'Customer Payments'}
            rows={data.payments}
            rowKey={(r) => r.id}
            emptyLabel={locale === 'kn' ? 'ಪಾವತಿಗಳಿಲ್ಲ' : 'No payments'}
            columns={[
              {
                key: 'date',
                header: locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date',
                render: (r) => (
                  <span className="font-mono text-xs">{formatIndiaDate(r.receivedAt, locale)}</span>
                ),
              },
              {
                key: 'site',
                header: locale === 'kn' ? 'ಸೈಟ್ ಮತ್ತು ವಿಧ' : 'Site & Type',
                render: (r) => (
                  <div>
                    <p className="font-medium text-[var(--gh-ink)]">{r.projectName}</p>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {r.paymentKind === 'advance'
                        ? locale === 'kn'
                          ? 'ಮುಂಗಡ'
                          : 'advance'
                        : r.paymentKind === 'final'
                          ? locale === 'kn'
                            ? 'ಅಂತಿಮ'
                            : 'final'
                          : locale === 'kn'
                            ? 'ಹಂತದ ಪಾವತಿ'
                            : 'progress'}{' '}
                      · {labelFromCatalog(PAYMENT_METHODS, r.method, locale)}
                      {r.referenceNo ? ` · ${r.referenceNo}` : ''}
                    </p>
                  </div>
                ),
              },
              {
                key: 'amount',
                header: locale === 'kn' ? 'ಮೊತ್ತ' : 'Amount',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.amountPaise} />,
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
              {
                key: 'actions',
                header: locale === 'kn' ? 'ಕ್ರಿಯೆಗಳು' : 'Actions',
                render: (r) => (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="md" variant="ghost" onClick={() => setReceiptPayment(r)}>
                      {locale === 'kn' ? 'ರಸೀದಿ' : 'Receipt'}
                    </Button>
                    {r.status === 'pending' ? (
                      <Button
                        size="md"
                        variant="secondary"
                        leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => void handlePaymentTransition(r.id, 'confirm')}
                      >
                        {locale === 'kn' ? 'ದೃಢೀಕರಿಸಿ' : 'Confirm'}
                      </Button>
                    ) : null}
                    {r.status !== 'reversed' ? (
                      <Button
                        size="md"
                        variant="ghost"
                        onClick={() => void handlePaymentTransition(r.id, 'reverse')}
                      >
                        {locale === 'kn' ? 'ರದ್ದುಮಾಡಿ' : 'Reverse'}
                      </Button>
                    ) : null}
                  </div>
                ),
              },
            ]}
          />
        )}

        <OfflineOutboxPanel refreshTrigger={outboxTick} onSynced={() => void loadPayments()} />
      </div>
    </AuthenticatedShell>
  );
}
