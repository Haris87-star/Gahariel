import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Calendar, Check, Plus, Volume2, Wallet } from 'lucide-react';
import { Button, MoneyAmount } from '@nirmaan/ui';
import { z } from 'zod';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { parseRupeesToPaise, todayIsoIst } from '../../lib/moneyInput.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { speakStrictlyInLocale } from '../../voice/speechAdapters.js';

const supplierListSchema = z.object({
  suppliers: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      phone: z.string().nullable(),
      version: z.number(),
      summary: z.object({
        incurredMaterialCostPaise: z.number(),
        totalCashPaidPaise: z.number(),
        outstandingPayablePaise: z.number(),
        unadjustedAdvancePaise: z.number(),
      }),
    }),
  ),
});

const saturdaySummarySchema = z.object({
  statement: z.object({
    periodStartDate: z.string(),
    periodEndDate: z.string(),
    customerInflowPaise: z.number(),
    totalIncurredConstructionCostPaise: z.number(),
    totalConstructionCashOutflowPaise: z.number(),
    totalPayablesPaise: z.number(),
    totalAdvancesPaidPaise: z.number(),
    netConstructionCashflowPaise: z.number(),
    ownerCapitalAndLoans: z.object({
      loansInPaise: z.number(),
      loanRepaymentsPaise: z.number(),
      ownerContributionsPaise: z.number(),
      ownerWithdrawalsPaise: z.number(),
    }),
  }),
  spokenSummaryEn: z.string(),
  spokenSummaryKn: z.string(),
});

const projectsSchema = z.object({
  projects: z.array(z.object({ id: z.string(), name: z.string(), code: z.string() })),
});

type SupplierItem = z.infer<typeof supplierListSchema>['suppliers'][number];
type SaturdaySummaryData = z.infer<typeof saturdaySummarySchema>;

export function SaturdayAccountsPage() {
  const { csrfToken } = useAuth();
  const { locale } = usePreferences();
  const isKn = locale === 'kn';

  const today = todayIsoIst();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [summary, setSummary] = useState<SaturdaySummaryData | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newSupplierName, setNewSupplierName] = useState('');
  const [purchaseProjectId, setPurchaseProjectId] = useState('');
  const [purchaseSupplierId, setPurchaseSupplierId] = useState('');
  const [purchaseTotalRupees, setPurchaseTotalRupees] = useState('');
  const [purchasePaidRupees, setPurchasePaidRupees] = useState('0');
  const [purchaseDesc, setPurchaseDesc] = useState('');

  const [paySupplierId, setPaySupplierId] = useState('');
  const [payRupees, setPayRupees] = useState('');

  const showErr = useCallback(
    (err: unknown, fallback: string) => {
      const msg = localizeApiErrorToast(err, locale, fallback);
      setErrorMsg(isKn ? msg.titleKn : msg.title);
    },
    [isKn, locale],
  );

  const refreshData = useCallback(async () => {
    try {
      const [supRes, prjRes, satRes] = await Promise.all([
        apiRequest('/api/v1/suppliers', supplierListSchema),
        apiRequest('/api/v1/projects?limit=25', projectsSchema),
        apiRequest(
          `/api/v1/accounts/saturday-summary?startDate=${startDate}&endDate=${endDate}`,
          saturdaySummarySchema,
        ),
      ]);
      setSuppliers(supRes.data.suppliers);
      setProjects(prjRes.data.projects);
      setSummary(satRes.data);
      if (prjRes.data.projects.length > 0 && !purchaseProjectId) {
        setPurchaseProjectId(prjRes.data.projects[0]!.id);
      }
      if (supRes.data.suppliers.length > 0 && !purchaseSupplierId) {
        setPurchaseSupplierId(supRes.data.suppliers[0]!.id);
        setPaySupplierId(supRes.data.suppliers[0]!.id);
      }
    } catch (err) {
      showErr(err, isKn ? 'ಡೇಟಾ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not load accounts.');
    }
  }, [endDate, isKn, purchaseProjectId, purchaseSupplierId, showErr, startDate]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest('/api/v1/suppliers', supplierListSchema),
      apiRequest('/api/v1/projects?limit=25', projectsSchema),
      apiRequest(
        `/api/v1/accounts/saturday-summary?startDate=${startDate}&endDate=${endDate}`,
        saturdaySummarySchema,
      ),
    ])
      .then(([supRes, prjRes, satRes]) => {
        if (!active) return;
        setSuppliers(supRes.data.suppliers);
        setProjects(prjRes.data.projects);
        setSummary(satRes.data);
        if (prjRes.data.projects.length > 0 && !purchaseProjectId) {
          setPurchaseProjectId(prjRes.data.projects[0]!.id);
        }
        if (supRes.data.suppliers.length > 0 && !purchaseSupplierId) {
          setPurchaseSupplierId(supRes.data.suppliers[0]!.id);
          setPaySupplierId(supRes.data.suppliers[0]!.id);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        showErr(err, isKn ? 'ಡೇಟಾ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not load accounts.');
      });
    return () => {
      active = false;
    };
  }, [endDate, isKn, purchaseProjectId, purchaseSupplierId, showErr, startDate]);

  const handleListenSummary = () => {
    if (!summary) return;
    const text = isKn ? summary.spokenSummaryKn : summary.spokenSummaryEn;
    const res = speakStrictlyInLocale(text, isKn ? 'kn-IN' : 'en-IN');
    if (!res.spoken) {
      setStatusMsg(text);
    }
  };

  const handleCreateSupplier = async () => {
    if (!newSupplierName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest('/api/v1/suppliers', z.object({ supplier: z.object({ id: z.string() }) }), {
        method: 'POST',
        csrfToken,
        body: {
          displayName: newSupplierName.trim(),
          clientMutationId: `sup_${crypto.randomUUID()}`,
        },
      });
      setNewSupplierName('');
      setStatusMsg(isKn ? 'ಸಪ್ಲೈಯರ್ ಸೇರಿಸಲಾಗಿದೆ.' : 'Supplier added.');
      await refreshData();
    } catch (err) {
      showErr(err, isKn ? 'ಸಪ್ಲೈಯರ್ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Failed to add supplier.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPurchase = async () => {
    const totalPaise = parseRupeesToPaise(purchaseTotalRupees);
    const paidPaise = parseRupeesToPaise(purchasePaidRupees || '0') ?? 0;
    if (
      !purchaseProjectId ||
      !purchaseSupplierId ||
      !totalPaise ||
      totalPaise <= 0 ||
      !purchaseDesc.trim()
    ) {
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(
        '/api/v1/suppliers/purchases',
        z.object({ purchase: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            projectId: purchaseProjectId,
            supplierId: purchaseSupplierId,
            purchaseDate: endDate,
            totalAmountPaise: totalPaise,
            paidAtPurchasePaise: paidPaise,
            description: purchaseDesc.trim(),
            clientMutationId: `spu_${crypto.randomUUID()}`,
          },
        },
      );
      setPurchaseTotalRupees('');
      setPurchasePaidRupees('0');
      setPurchaseDesc('');
      setStatusMsg(isKn ? 'ಖರೀದಿ ದಾಖಲಾಗಿದೆ.' : 'Material purchase recorded.');
      await refreshData();
    } catch (err) {
      showErr(err, isKn ? 'ಖರೀದಿ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not record purchase.');
    } finally {
      setBusy(false);
    }
  };

  const handlePaySupplier = async () => {
    const amountPaise = parseRupeesToPaise(payRupees);
    const target = suppliers.find((s) => s.id === paySupplierId);
    if (!target || !amountPaise || amountPaise <= 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest('/api/v1/suppliers/payments', z.object({ supplierVersion: z.number() }), {
        method: 'POST',
        csrfToken,
        body: {
          supplierId: target.id,
          paymentDate: endDate,
          paymentMethod: 'cash',
          amountPaise,
          paymentKind: 'purchase_settlement',
          allocationMode: 'oldest_first',
          expectedSupplierVersion: target.version,
          clientMutationId: `spy_${crypto.randomUUID()}`,
        },
      });
      setPayRupees('');
      setStatusMsg(isKn ? 'ಸಪ್ಲೈಯರ್ ಪಾವತಿ ದಾಖಲಾಗಿದೆ.' : 'Supplier payment recorded.');
      await refreshData();
    } catch (err) {
      showErr(err, isKn ? 'ಪಾವತಿ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not record supplier payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReview = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest('/api/v1/accounts/saturday-reviews', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          periodStartDate: startDate,
          periodEndDate: endDate,
          reviewDay: 'saturday',
          clientMutationId: `war_${crypto.randomUUID()}`,
        },
      });
      setStatusMsg(isKn ? 'ಶನಿವಾರ ವರದಿ ಉಳಿಸಲಾಗಿದೆ.' : 'Saturday account review saved.');
    } catch (err) {
      showErr(err, isKn ? 'ವರದಿ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not save review.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 pb-28 text-[#F1EDE6]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#34363B] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#C6A477]">
            {isKn ? 'ಹಣ ಮತ್ತು ಸಪ್ಲೈಯರ್ ಲೆಕ್ಕ' : 'Money & Supplier Ledger'}
          </p>
          <h1 className="text-2xl font-bold text-[#F1EDE6]">
            {isKn ? 'ಶನಿವಾರ ವ್ಯಾಪಾರ ಲೆಕ್ಕಗಳು' : 'Saturday Business Accounts'}
          </h1>
        </div>
        <Link
          to="/app/contractor/profitguard"
          className="inline-flex min-h-[48px] items-center rounded-md border border-[#34363B] bg-[#242528] px-4 text-sm font-semibold text-[#F1EDE6]"
        >
          {isKn ? '← ಹಣ-ಲಾಭ ವಿಭಾಗ' : '← Money & Profit'}
        </Link>
      </header>

      {/* Three Prominent Simplicity-First Saturday Actions */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <a
          href="#record-accounts"
          className="flex min-h-[56px] items-center justify-center gap-2 rounded-lg border border-[#C6A477] bg-[#C6A477] px-4 py-3 text-center text-sm font-bold text-[#101113]"
        >
          <Plus className="h-5 w-5" />
          {isKn ? 'ಈ ವಾರದ ಲೆಕ್ಕ ದಾಖಲಿಸಿ' : "Record this week's accounts"}
        </a>
        <Button size="accessible" variant="secondary" onClick={handleListenSummary}>
          <Volume2 className="mr-2 h-5 w-5" />
          {isKn ? 'ಈ ವಾರದ ಲೆಕ್ಕ ಕೇಳಿ' : "Listen to this week's accounts"}
        </Button>
        <Button
          size="accessible"
          variant="secondary"
          disabled={busy}
          onClick={() => void handleSaveReview()}
        >
          <Calendar className="mr-2 h-5 w-5" />
          {isKn ? 'ಹಿಂದಿನ / ವಾರದ ವಿಮರ್ಶೆ ಉಳಿಸಿ' : 'Save weekly review'}
        </Button>
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-400 bg-[#242528] p-3 text-sm text-red-200"
        >
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div
          role="status"
          className="rounded-lg border border-[#C6A477] bg-[#242528] p-3 text-sm text-[#F1EDE6]"
        >
          {statusMsg}
        </div>
      )}

      {/* Period Filter + Consolidated Statement */}
      <section className="space-y-4 rounded-xl border border-[#34363B] bg-[#242528] p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="sat-start" className="block text-xs text-[#929395]">
              {isKn ? 'ಆರಂಭ ದಿನಾಂಕ' : 'Period Start'}
            </label>
            <input
              id="sat-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 min-h-[48px] rounded-md border border-[#44474E] bg-[#101113] px-3 text-sm text-[#F1EDE6]"
            />
          </div>
          <div>
            <label htmlFor="sat-end" className="block text-xs text-[#929395]">
              {isKn ? 'ಅಂತಿಮ ದಿನಾಂಕ' : 'Period End'}
            </label>
            <input
              id="sat-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 min-h-[48px] rounded-md border border-[#44474E] bg-[#101113] px-3 text-sm text-[#F1EDE6]"
            />
          </div>
        </div>

        {summary && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-[#34363B] bg-[#101113] p-3">
              <p className="text-xs text-[#929395]">
                {isKn ? 'ಗ್ರಾಹಕರಿಂದ ಬಂದ ಹಣ' : 'Customer Receipts'}
              </p>
              <p className="mt-1 text-lg font-bold text-[#F1EDE6]">
                <MoneyAmount paise={summary.statement.customerInflowPaise} />
              </p>
            </div>
            <div className="rounded-lg border border-[#34363B] bg-[#101113] p-3">
              <p className="text-xs text-[#929395]">
                {isKn ? 'ಒಟ್ಟು ವೆಚ್ಚ (Incurred)' : 'Incurred Cost'}
              </p>
              <p className="mt-1 text-lg font-bold text-[#F1EDE6]">
                <MoneyAmount paise={summary.statement.totalIncurredConstructionCostPaise} />
              </p>
            </div>
            <div className="rounded-lg border border-[#34363B] bg-[#101113] p-3">
              <p className="text-xs text-[#929395]">{isKn ? 'ನಗದು ಪಾವತಿ' : 'Cash Paid Out'}</p>
              <p className="mt-1 text-lg font-bold text-[#F1EDE6]">
                <MoneyAmount paise={summary.statement.totalConstructionCashOutflowPaise} />
              </p>
            </div>
            <div className="rounded-lg border border-[#C6A477] bg-[#101113] p-3">
              <p className="text-xs text-[#929395]">
                {isKn ? 'ಬಾಕಿ ಪಾವತಿಗಳು' : 'Outstanding Payables'}
              </p>
              <p className="mt-1 text-lg font-bold text-[#F1EDE6]">
                <MoneyAmount paise={summary.statement.totalPayablesPaise} />
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Supplier Credit & Payables Ledger */}
      <section
        id="record-accounts"
        className="space-y-4 rounded-xl border border-[#34363B] bg-[#242528] p-5"
      >
        <div className="flex items-center gap-2">
          <Wallet className="h-5 w-5 text-[#C6A477]" />
          <h2 className="text-lg font-bold text-[#F1EDE6]">
            {isKn ? 'ಸಪ್ಲೈಯರ್ ಕ್ರೆಡಿಟ್ ಮತ್ತು ಬಾಕಿ ಲೆಕ್ಕ' : 'Supplier Credit & Payables'}
          </h2>
        </div>

        {/* Add Supplier */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={newSupplierName}
            onChange={(e) => setNewSupplierName(e.target.value)}
            placeholder={isKn ? 'ಹೊಸ ಸಪ್ಲೈಯರ್ ಹೆಸರು' : 'New supplier name'}
            className="min-h-[48px] flex-1 rounded-md border border-[#44474E] bg-[#101113] px-3 text-sm text-[#F1EDE6]"
          />
          <Button
            size="accessible"
            disabled={busy || !newSupplierName.trim()}
            onClick={() => void handleCreateSupplier()}
          >
            {isKn ? 'ಸಪ್ಲೈಯರ್ ಸೇರಿಸಿ' : 'Add Supplier'}
          </Button>
        </div>

        {/* Purchase Materials */}
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#34363B] bg-[#101113] p-4 sm:grid-cols-2">
          <h3 className="sm:col-span-2 text-sm font-bold text-[#F1EDE6]">
            {isKn ? 'ಸಾಮಗ್ರಿ ಖರೀದಿ ದಾಖಲಿಸಿ (ನಗದು / ಸಾಲ)' : 'Purchase Materials (Cash or Credit)'}
          </h3>
          <select
            aria-label={isKn ? 'ಪ್ರಾಜೆಕ್ಟ್' : 'Project'}
            value={purchaseProjectId}
            onChange={(e) => setPurchaseProjectId(e.target.value)}
            className="min-h-[48px] rounded-md border border-[#44474E] bg-[#242528] px-3 text-sm text-[#F1EDE6]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label={isKn ? 'ಸಪ್ಲೈಯರ್' : 'Supplier'}
            value={purchaseSupplierId}
            onChange={(e) => setPurchaseSupplierId(e.target.value)}
            className="min-h-[48px] rounded-md border border-[#44474E] bg-[#242528] px-3 text-sm text-[#F1EDE6]"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={purchaseTotalRupees}
            onChange={(e) => setPurchaseTotalRupees(e.target.value)}
            placeholder={isKn ? 'ಒಟ್ಟು ಮೊತ್ತ (₹)' : 'Total amount (₹)'}
            className="min-h-[48px] rounded-md border border-[#44474E] bg-[#242528] px-3 text-sm text-[#F1EDE6]"
          />
          <input
            type="text"
            value={purchasePaidRupees}
            onChange={(e) => setPurchasePaidRupees(e.target.value)}
            placeholder={isKn ? 'ಈಗ ಪಾವತಿಸಿದ ಮೊತ್ತ (₹)' : 'Paid now (₹, 0 for credit)'}
            className="min-h-[48px] rounded-md border border-[#44474E] bg-[#242528] px-3 text-sm text-[#F1EDE6]"
          />
          <input
            type="text"
            value={purchaseDesc}
            onChange={(e) => setPurchaseDesc(e.target.value)}
            placeholder={isKn ? 'ವಿವರ (ಉದಾ: 70 ಚೀಲ ಸಿಮೆಂಟ್)' : 'Description (e.g., 70 bags cement)'}
            className="sm:col-span-2 min-h-[48px] rounded-md border border-[#44474E] bg-[#242528] px-3 text-sm text-[#F1EDE6]"
          />
          <Button
            size="accessible"
            disabled={busy}
            onClick={() => void handleRecordPurchase()}
            className="sm:col-span-2"
          >
            <Check className="mr-2 h-4 w-4" />
            {isKn ? 'ಖರೀದಿ ಉಳಿಸಿ' : 'Save Material Purchase'}
          </Button>
        </div>

        {/* Pay Supplier */}
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#34363B] bg-[#101113] p-4 sm:grid-cols-3">
          <select
            aria-label={isKn ? 'ಪಾವತಿಸುವ ಸಪ್ಲೈಯರ್' : 'Supplier to Pay'}
            value={paySupplierId}
            onChange={(e) => setPaySupplierId(e.target.value)}
            className="min-h-[48px] rounded-md border border-[#44474E] bg-[#242528] px-3 text-sm text-[#F1EDE6]"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={payRupees}
            onChange={(e) => setPayRupees(e.target.value)}
            placeholder={isKn ? 'ಪಾವತಿ ಮೊತ್ತ (₹)' : 'Payment amount (₹)'}
            className="min-h-[48px] rounded-md border border-[#44474E] bg-[#242528] px-3 text-sm text-[#F1EDE6]"
          />
          <Button
            size="accessible"
            disabled={busy || !payRupees}
            onClick={() => void handlePaySupplier()}
          >
            {isKn ? 'ಸಪ್ಲೈಯರ್‌ಗೆ ಪಾವತಿಸಿ' : 'Pay Supplier'}
          </Button>
        </div>

        {/* Per-Supplier Balances */}
        <div className="space-y-2">
          {suppliers.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#34363B] bg-[#101113] p-3"
            >
              <div>
                <p className="font-bold text-[#F1EDE6]">{s.displayName}</p>
                <p className="text-xs text-[#929395]">
                  {isKn ? 'ಖರ್ಚು:' : 'Incurred:'}{' '}
                  <MoneyAmount paise={s.summary.incurredMaterialCostPaise} /> ·{' '}
                  {isKn ? 'ಪಾವತಿ:' : 'Paid:'} <MoneyAmount paise={s.summary.totalCashPaidPaise} />
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-[#929395]">{isKn ? 'ಬಾಕಿ' : 'Payable'}</p>
                <p className="text-base font-bold text-[#F1EDE6]">
                  <MoneyAmount paise={s.summary.outstandingPayablePaise} />
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
