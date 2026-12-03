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
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest, ClientApiError } from '../../lib/apiClient.js';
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
  const { csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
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
      setError(err instanceof ClientApiError ? err.message : 'Unable to load expenses.');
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
      pushToast({ title: 'Enter a valid positive rupee amount.', tone: 'critical' });
      return;
    }
    if (scope === 'project' && !projectId) {
      pushToast({ title: 'Select a construction site.', tone: 'critical' });
      return;
    }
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
        title: locale === 'kn' ? 'ಖರ್ಚು ದಾಖಲಾಗಿದೆ' : 'Expense confirmed & recorded',
        tone: 'verified',
      });
      await loadExpenses();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to record expense.',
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
      pushToast({ title: 'Expense safely reversed in audit ledger', tone: 'verified' });
      await loadExpenses();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to reverse expense.',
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
        title: err instanceof ClientApiError ? err.message : 'Unable to add category.',
        tone: 'critical',
      });
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <div className="border-b border-[rgba(198,164,119,0.2)] pb-4">
          <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
            {locale === 'kn' ? 'ದೈನಂದಿನ ಖರ್ಚು ಲೆಕ್ಕ' : 'Daily Expense Ledger'}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಸೈಟ್ ಮತ್ತು ಕಚೇರಿ ಖರ್ಚುಗಳು' : 'Construction Expenses'}
          </h1>
        </div>

        {data ? (
          <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[rgba(198,164,119,0.18)] sm:grid-cols-4">
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Incurred (Filtered)</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={data.totals.filteredIncurredPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Actually Paid</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={data.totals.filteredPaidPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Unpaid Liabilities</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#C68B3C]">
                <MoneyAmount paise={data.totals.filteredUnpaidPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">This Month Total</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={data.totals.monthIncurredPaise} />
              </p>
            </div>
          </div>
        ) : null}

        <SurfaceCard elevated>
          <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಹೊಸ ಖರ್ಚು ದಾಖಲಿಸಿ' : 'Record Expense (Confirmation Required)'}
          </h2>
          <form onSubmit={openConfirmDialog} className="mt-4 space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField
                label="Expense Scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as 'project' | 'overhead')}
                options={[
                  { value: 'project', label: 'Project / Site Expense' },
                  { value: 'overhead', label: 'Business Overhead Expense' },
                ]}
              />
              {scope === 'project' ? (
                <SelectField
                  label="Construction Site"
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                  required
                />
              ) : null}
              <SelectField
                label="Operational Category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                options={[
                  ...EXPENSE_CATEGORIES.map((c) => ({ value: c.value, label: c[locale] })),
                  ...(customCats.length > 0 ? [{ value: 'custom', label: 'Custom Category' }] : []),
                ]}
              />
            </div>

            {category === 'custom' && customCats.length > 0 ? (
              <SelectField
                label="Select Custom Category"
                value={customCategoryId}
                onChange={(e) => setCustomCategoryId(e.target.value)}
                options={customCats.map((c) => ({ value: c.id, label: c.labelEn }))}
              />
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <InputField
                label="Description"
                placeholder="100 bags OPC 53 cement"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
              <InputField
                label="Payee / Vendor (optional)"
                placeholder="Sri Lakshmi Traders"
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
              />
              <InputField
                label="Amount (₹)"
                inputMode="decimal"
                placeholder="38500"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <InputField
                label="Expense Date"
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                required
              />
              <SelectField
                label="Payment State"
                value={paymentState}
                onChange={(e) => setPaymentState(e.target.value as 'paid' | 'unpaid_liability')}
                options={[
                  { value: 'paid', label: 'Paid (Cash outflow)' },
                  { value: 'unpaid_liability', label: 'Unpaid / Credit liability' },
                ]}
              />
              <SelectField
                label="Payment Method"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(
                    e.target.value as 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'credit',
                  )
                }
                options={[
                  ...PAYMENT_METHODS.map((m) => ({ value: m.value, label: m[locale] })),
                  { value: 'credit', label: 'Supplier Credit' },
                ]}
              />
              <InputField
                label="Reference / Bill No"
                placeholder="INV-8821"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-[#929395]">
                Receipt photo uploads remain disabled while cloud object storage is deferred.
              </p>
              <Button
                type="submit"
                leftIcon={<ReceiptText className="h-4 w-4" aria-hidden="true" />}
              >
                Review & Confirm Expense
              </Button>
            </div>
          </form>

          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-[rgba(241,237,230,0.1)] pt-4">
            <InputField
              label="Optional: Add Custom Category"
              placeholder="Waterproofing chemicals"
              value={newCustomLabel}
              onChange={(e) => setNewCustomLabel(e.target.value)}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleAddCustomCategory()}
            >
              Add Category
            </Button>
          </div>
        </SurfaceCard>

        {/* Search & Filters */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadExpenses();
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-4"
        >
          <SelectField
            label="Filter by Site"
            value={filterProjectId}
            onChange={(e) => setFilterProjectId(e.target.value)}
            options={[
              { value: '', label: 'All Sites & Overhead' },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <InputField
            label="Month (YYYY-MM)"
            type="month"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
          />
          <InputField
            label="Search description / vendor"
            value={filterSearch}
            onChange={(e) => setFilterSearch(e.target.value)}
          />
          <div className="flex items-end">
            <Button type="submit" variant="secondary" className="w-full">
              Apply Filter
            </Button>
          </div>
        </form>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : !data || data.expenses.length === 0 ? (
          <EmptyState
            title="No expenses recorded"
            description="Recorded site purchases and business overheads will appear here."
          />
        ) : (
          <DataTable
            caption="Expenses"
            rows={data.expenses}
            rowKey={(r) => r.id}
            emptyLabel="No expenses"
            columns={[
              {
                key: 'date',
                header: 'Date',
                render: (r) => <span className="font-mono text-xs">{r.expenseDate}</span>,
              },
              {
                key: 'desc',
                header: 'Item / Site',
                render: (r) => (
                  <div>
                    <p className="font-medium text-[#F1EDE6]">{r.description}</p>
                    <p className="text-xs text-[#929395]">
                      {r.customLabelEn ?? labelFromCatalog(EXPENSE_CATEGORIES, r.category, locale)}{' '}
                      · {r.projectName ?? 'Business Overhead'}
                      {r.vendorName ? ` · ${r.vendorName}` : ''}
                    </p>
                  </div>
                ),
              },
              {
                key: 'amt',
                header: 'Amount',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.totalPaise} />,
              },
              {
                key: 'state',
                header: 'Status',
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
                header: 'Action',
                render: (r) =>
                  r.approvalStatus !== 'reversed' ? (
                    <Button
                      size="md"
                      variant="ghost"
                      leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => void handleReverseExpense(r.id)}
                    >
                      Reverse
                    </Button>
                  ) : (
                    <span className="text-xs text-[#929395]">Reversed</span>
                  ),
              },
            ]}
          />
        )}

        <Dialog
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          title={locale === 'kn' ? 'ಖರ್ಚು ದೃಢೀಕರಿಸಿ' : 'Confirm Expense Submission'}
          closeLabel="Cancel"
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
                Edit
              </Button>
              <Button loading={saving} onClick={() => void submitConfirmedExpense()}>
                Confirm & Post Expense
              </Button>
            </>
          }
        >
          <p className="text-sm text-[#F1EDE6]">
            Post <strong>{description}</strong> (
            {paymentState === 'paid' ? 'Paid' : 'Unpaid liability'}) for{' '}
            <strong className="text-[#C6A477]">
              <MoneyAmount paise={parseRupeesToPaise(amountRupees) ?? 0} />
            </strong>
            ? Finalized expenses are corrected via audit reversals, never silent deletion.
          </p>
        </Dialog>
      </div>
    </AuthenticatedShell>
  );
}

export function ContractorPaymentsPage() {
  const [searchParams] = useSearchParams();
  const { csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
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
      setError(err instanceof ClientApiError ? err.message : 'Unable to load payments.');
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
    const amountPaise = parseRupeesToPaise(amountRupees);
    if (!projectId || !amountPaise || amountPaise <= 0) {
      pushToast({ title: 'Select a site and positive payment amount.', tone: 'critical' });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/payments`,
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
      pushToast({ title: 'Customer payment recorded in PayTrack', tone: 'verified' });
      await loadPayments();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to record payment.',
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
        tone: 'verified',
      });
      await loadPayments();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to update payment.',
        tone: 'critical',
      });
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <div className="border-b border-[rgba(198,164,119,0.2)] pb-4">
          <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
            PayTrack Customer Payment Ledger
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಗ್ರಾಹಕರಿಂದ ಬಂದ ಪಾವತಿಗಳು' : 'Customer Payments & Acknowledgements'}
          </h1>
          <p className="mt-1 text-xs text-[#929395]">
            Records manual cash, UPI, bank transfer, and cheque receipts. Bank verification is not
            automated.
          </p>
        </div>

        {data ? (
          <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[rgba(198,164,119,0.18)] sm:grid-cols-5">
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Agreed Contracts</p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={data.summary.agreedContractValuePaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Confirmed Received</p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={data.summary.paymentsReceivedPaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Pending Clearance</p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[#C68B3C]">
                <MoneyAmount paise={data.summary.pendingPaymentsPaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Outstanding Balance</p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={data.summary.outstandingCustomerBalancePaise} />
              </p>
            </div>
            <div className="px-3 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Excess / Unallocated</p>
              <p className="mt-1 font-editorial text-xl font-semibold text-[#63c18c]">
                <MoneyAmount paise={data.summary.customerOverpaymentCreditPaise} />
              </p>
            </div>
          </div>
        ) : null}

        {receiptPayment ? (
          <SurfaceCard className="print-sheet border-[#C6A477] bg-[#F1EDE6] text-[#101113]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-[#6E522B] uppercase">
                  OPERATIONAL PAYMENT ACKNOWLEDGEMENT
                </p>
                <h2 className="mt-1 font-editorial text-2xl font-semibold text-[#101113]">
                  {data?.business?.name ?? 'Nirmaan Nexus Contractor'}
                </h2>
                <p className="text-sm text-[#242528]">
                  Site: {receiptPayment.projectName} · Date: {receiptPayment.receivedAt}
                </p>
                <p className="mt-2 font-editorial text-3xl font-bold text-[#101113]">
                  <MoneyAmount paise={receiptPayment.amountPaise} />
                </p>
                <p className="text-xs text-[#242528]">
                  Method: {receiptPayment.method.toUpperCase()}
                  {receiptPayment.referenceNo ? ` · Ref: ${receiptPayment.referenceNo}` : ''}
                  {` · Status: ${receiptPayment.status}`}
                </p>
              </div>
              <div className="no-print flex gap-2">
                <Button size="md" variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button size="md" variant="ghost" onClick={() => setReceiptPayment(null)}>
                  Close
                </Button>
              </div>
            </div>
          </SurfaceCard>
        ) : null}

        <SurfaceCard elevated>
          <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
            Record Customer Payment
          </h2>
          <form onSubmit={(e) => void handleRecordPayment(e)} className="mt-4 space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <SelectField
                label="Site"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                required
              />
              <SelectField
                label="Payment Type"
                value={paymentKind}
                onChange={(e) => setPaymentKind(e.target.value as 'advance' | 'progress' | 'final')}
                options={[
                  { value: 'advance', label: 'Advance payment' },
                  { value: 'progress', label: 'Progress payment' },
                  { value: 'final', label: 'Final settlement' },
                ]}
              />
              <SelectField
                label="Method"
                value={method}
                onChange={(e) =>
                  setMethod(e.target.value as 'upi' | 'bank_transfer' | 'cheque' | 'cash')
                }
                options={PAYMENT_METHODS.map((m) => ({ value: m.value, label: m[locale] }))}
              />
              <SelectField
                label="Receipt Status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'confirmed' | 'pending')}
                options={[
                  { value: 'confirmed', label: 'Confirmed (Cleared)' },
                  { value: 'pending', label: 'Pending clearance (e.g. Cheque)' },
                ]}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <InputField
                label="Amount (₹)"
                inputMode="decimal"
                placeholder="250000"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                required
              />
              <InputField
                label="Payment Date"
                type="date"
                value={receivedAt}
                onChange={(e) => setReceivedAt(e.target.value)}
                required
              />
              <InputField
                label="Reference / UTR / Cheque No"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
              />
              <InputField
                label="Notes"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              loading={saving}
              leftIcon={<IndianRupee className="h-4 w-4" aria-hidden="true" />}
            >
              Record Payment
            </Button>
          </form>
        </SurfaceCard>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : !data || data.payments.length === 0 ? (
          <EmptyState
            title="No customer payments recorded"
            description="Record advance, progress, or final homeowner receipts above."
          />
        ) : (
          <DataTable
            caption="Customer Payments"
            rows={data.payments}
            rowKey={(r) => r.id}
            emptyLabel="No payments"
            columns={[
              {
                key: 'date',
                header: 'Date',
                render: (r) => <span className="font-mono text-xs">{r.receivedAt}</span>,
              },
              {
                key: 'site',
                header: 'Site & Type',
                render: (r) => (
                  <div>
                    <p className="font-medium text-[#F1EDE6]">{r.projectName}</p>
                    <p className="text-xs text-[#929395]">
                      {r.paymentKind} · {r.method}
                      {r.referenceNo ? ` · ${r.referenceNo}` : ''}
                    </p>
                  </div>
                ),
              },
              {
                key: 'amount',
                header: 'Amount',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.amountPaise} />,
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
              {
                key: 'actions',
                header: 'Actions',
                render: (r) => (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="md" variant="ghost" onClick={() => setReceiptPayment(r)}>
                      Receipt
                    </Button>
                    {r.status === 'pending' ? (
                      <Button
                        size="md"
                        variant="secondary"
                        leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => void handlePaymentTransition(r.id, 'confirm')}
                      >
                        Confirm
                      </Button>
                    ) : null}
                    {r.status !== 'reversed' ? (
                      <Button
                        size="md"
                        variant="ghost"
                        onClick={() => void handlePaymentTransition(r.id, 'reverse')}
                      >
                        Reverse
                      </Button>
                    ) : null}
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>
    </AuthenticatedShell>
  );
}
