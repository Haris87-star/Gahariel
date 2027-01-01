import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Calendar, Check, Plus, Volume2, Wallet } from 'lucide-react';
import { Button, Drawer, MoneyAmount } from '@gahariel/ui';
import { z } from 'zod';
import { OfflineOutboxPanel } from '../../components/OfflineOutboxPanel.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { parseRupeesToPaise, todayIsoIst } from '../../lib/moneyInput.js';
import { enqueueOfflineMutation, isOfflineNetworkError } from '../../lib/offlineOutbox.js';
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

const saturdayReportSchema = z.object({
  period: z.object({ kind: z.string(), start_date: z.string(), end_date: z.string() }),
  auto_settled: z.boolean(),
  attachment_storage_status: z.string(),
  balances: z.object({
    opening_supplier_due_paise: z.number(),
    new_purchases_net_paise: z.number(),
    payments_paise: z.number(),
    closing_supplier_due_paise: z.number(),
  }),
  purchases: z.array(
    z.object({
      id: z.string(),
      project_id: z.string(),
      supplier_id: z.string(),
      supplier_name: z.string(),
      purchase_date: z.string(),
      bill_number: z.string().nullable(),
      total_amount_paise: z.number(),
      paid_at_purchase_paise: z.number(),
      credit_note_paise: z.number(),
      outstanding_paise: z.number(),
      recording_pathway: z.string(),
      status: z.string(),
      description: z.string().nullable(),
      document_origin: z.string(),
    }),
  ),
});

type SupplierItem = z.infer<typeof supplierListSchema>['suppliers'][number];
type SaturdaySummaryData = z.infer<typeof saturdaySummarySchema>;
type SaturdayReportData = z.infer<typeof saturdayReportSchema>;

export function SaturdayAccountsPage() {
  const { csrfToken, user, activeMembership } = useAuth();
  const { locale } = usePreferences();
  const isKn = locale === 'kn';
  const [outboxRefresh, setOutboxRefresh] = useState(0);

  const today = todayIsoIst();
  const [reportPeriod, setReportPeriod] = useState<
    'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom'
  >('weekly');
  const [filterSiteId, setFilterSiteId] = useState('');
  const [filterSupplierId, setFilterSupplierId] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [summary, setSummary] = useState<SaturdaySummaryData | null>(null);
  const [report, setReport] = useState<SaturdayReportData | null>(null);
  const [selectedPurchase, setSelectedPurchase] = useState<
    SaturdayReportData['purchases'][number] | null
  >(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newSupplierName, setNewSupplierName] = useState('');
  const [purchaseProjectId, setPurchaseProjectId] = useState('');
  const [purchaseSupplierId, setPurchaseSupplierId] = useState('');
  const [purchasePathway, setPurchasePathway] = useState<
    'manual' | 'contractor_voice' | 'shopkeeper_assisted_voice' | 'future_bill_scan'
  >('manual');
  const [shopkeeperConsent, setShopkeeperConsent] = useState(false);
  const [purchaseBillNo, setPurchaseBillNo] = useState('');
  const [purchaseTotalOnly, setPurchaseTotalOnly] = useState(true);
  const [purchaseMaterialName, setPurchaseMaterialName] = useState('');
  const [purchaseMaterialUnit, setPurchaseMaterialUnit] = useState('bags');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [priceHistoryHint, setPriceHistoryHint] = useState<{
    prefix: string;
    rate?: string;
  } | null>(null);
  const [purchaseTotalRupees, setPurchaseTotalRupees] = useState('');
  const [purchasePaidRupees, setPurchasePaidRupees] = useState('0');
  const [purchaseDesc, setPurchaseDesc] = useState('');

  const [paySupplierId, setPaySupplierId] = useState('');
  const [payRupees, setPayRupees] = useState('');
  const [supplierDrawerOpen, setSupplierDrawerOpen] = useState(false);
  const [purchaseDrawerOpen, setPurchaseDrawerOpen] = useState(false);
  const [payDrawerOpen, setPayDrawerOpen] = useState(false);

  const showErr = useCallback(
    (err: unknown, fallback: string) => {
      const msg = localizeApiErrorToast(err, locale, fallback);
      setErrorMsg(isKn ? msg.titleKn : msg.title);
    },
    [isKn, locale],
  );

  const buildReportUrl = useCallback(() => {
    const qs = new URLSearchParams({ period: reportPeriod });
    if (reportPeriod === 'custom') {
      qs.set('startDate', startDate);
      qs.set('endDate', endDate);
    }
    if (filterSiteId) qs.set('siteId', filterSiteId);
    if (filterSupplierId) qs.set('supplierId', filterSupplierId);
    return `/api/v1/accounts/saturday-report?${qs.toString()}`;
  }, [endDate, filterSiteId, filterSupplierId, reportPeriod, startDate]);

  const refreshData = useCallback(async () => {
    try {
      const [supRes, prjRes, satRes, repRes] = await Promise.all([
        apiRequest('/api/v1/suppliers', supplierListSchema),
        apiRequest('/api/v1/projects?limit=25', projectsSchema),
        apiRequest(
          `/api/v1/accounts/saturday-summary?startDate=${startDate}&endDate=${endDate}`,
          saturdaySummarySchema,
        ),
        apiRequest(buildReportUrl(), saturdayReportSchema),
      ]);
      setSuppliers(supRes.data.suppliers);
      setProjects(prjRes.data.projects);
      setSummary(satRes.data);
      setReport(repRes.data);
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
  }, [buildReportUrl, endDate, isKn, purchaseProjectId, purchaseSupplierId, showErr, startDate]);

  useEffect(() => {
    void Promise.resolve().then(() => refreshData());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportPeriod, filterSiteId, filterSupplierId, startDate, endDate]);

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
      setSupplierDrawerOpen(false);
    } catch (err) {
      showErr(err, isKn ? 'ಸಪ್ಲೈಯರ್ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Failed to add supplier.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckPriceHistory = async () => {
    if (!purchaseMaterialName.trim() || !purchaseMaterialUnit.trim()) return;
    try {
      const qs = new URLSearchParams({
        materialName: purchaseMaterialName.trim(),
        unit: purchaseMaterialUnit.trim(),
      });
      const res = await apiRequest(
        `/api/v1/purchases/price-history?${qs.toString()}`,
        z.object({
          compatible_count: z.number().optional(),
          average_unit_rate_paise: z.number().nullable().optional(),
          entries: z.array(z.unknown()).optional(),
        }),
      );
      const count = res.data.compatible_count ?? res.data.entries?.length ?? 0;
      if (count > 0 && res.data.average_unit_rate_paise) {
        const inr = (res.data.average_unit_rate_paise / 100).toFixed(2);
        setPriceHistoryHint({
          prefix: isKn
            ? `ಹಿಂದಿನ ಹೊಂದಾಣಿಕೆಯ ದರ (${count} ದಾಖಲೆಗಳು): `
            : `Compatible historical avg (${count} records): `,
          rate: `₹${inr}/${purchaseMaterialUnit}`,
        });
      } else {
        setPriceHistoryHint({
          prefix: isKn
            ? 'ಹೊಂದಾಣಿಕೆಯ ಹಿಂದಿನ ದರ ಲಭ್ಯವಿಲ್ಲ (ಅಂದಾಜು ದರ ತೋರಿಸಲಾಗುವುದಿಲ್ಲ).'
            : 'No compatible historical prices recorded yet (no synthetic market rates shown).',
        });
      }
    } catch {
      setPriceHistoryHint(null);
    }
  };

  const handleRecordPurchase = async (acknowledgePossibleDuplicate = false) => {
    if (purchasePathway === 'future_bill_scan') {
      setErrorMsg(
        isKn
          ? 'ಬಿಲ್ ಫೋಟೋ OCR ಸ್ಕ್ಯಾನಿಂಗ್ ಮತ್ತು ಕ್ಲೌಡ್ ಸಂಗ್ರಹಣೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ (₹0 ನೀತಿ). ದಯವಿಟ್ಟು ಧ್ವನಿ ಅಥವಾ ಕೈಯಾರೆ ನಮೂದಿಸಿ.'
          : 'Bill photo OCR scanning & cloud storage remain deferred (₹0 policy). Use Voice or Manual entry.',
      );
      return;
    }
    if (purchasePathway === 'shopkeeper_assisted_voice' && !shopkeeperConsent) {
      setErrorMsg(
        isKn
          ? 'ಅಂಗಡಿಯವರ ಸಹಾಯದ ಧ್ವನಿ ನಮೂದುಗಾಗಿ ದಯವಿಟ್ಟು ಅವರ ಮೌಖಿಕ ಸಮ್ಮತಿ ದಾಖಲಿಸಿ.'
          : 'Record verbal shopkeeper consent before submitting shopkeeper-assisted voice entry.',
      );
      return;
    }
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
    setDuplicateWarning(null);
    try {
      if (!acknowledgePossibleDuplicate) {
        try {
          const dupRes = await apiRequest(
            '/api/v1/purchases/bill-intelligence/check-duplicate',
            z.object({
              possible_duplicate: z.boolean().optional(),
              matches: z.array(z.object({ id: z.string() })).optional(),
            }),
            {
              method: 'POST',
              csrfToken,
              body: {
                supplierId: purchaseSupplierId,
                purchaseDate: endDate,
                totalAmountPaise: totalPaise,
                ...(purchaseBillNo.trim() ? { billNumber: purchaseBillNo.trim() } : {}),
              },
            },
          );
          if (dupRes.data.possible_duplicate || (dupRes.data.matches?.length ?? 0) > 0) {
            setDuplicateWarning(
              isKn
                ? 'ಇದೇ ದಿನಾಂಕ/ಮೊತ್ತದ ಖರೀದಿ ಈಗಾಗಲೇ ಇದೆ. ಇದು ಬೇರೆ ಬಿಲ್ ಆಗಿದ್ದರೆ ಮಾತ್ರ "ಹೌದು, ಪ್ರತ್ಯೇಕ ಬಿಲ್ ಉಳಿಸಿ" ಒತ್ತಿರಿ.'
                : 'Possible duplicate purchase detected for this supplier/date/amount. Confirm only if this is a separate legitimate bill.',
            );
            setBusy(false);
            return;
          }
        } catch (dupErr) {
          if (!isOfflineNetworkError(dupErr)) throw dupErr;
        }
      }

      const clientMutationId = `spu_${crypto.randomUUID()}`;
      try {
        await apiRequest(
          '/api/v1/purchases/bill-intelligence/record',
          z.object({ id: z.string() }),
          {
            method: 'POST',
            csrfToken,
            body: {
              projectId: purchaseProjectId,
              supplierId: purchaseSupplierId,
              purchaseDate: endDate,
              recordingPathway: purchasePathway,
              shopkeeperConsentRecorded:
                purchasePathway === 'shopkeeper_assisted_voice' ? shopkeeperConsent : false,
              ...(purchaseBillNo.trim() ? { billNumber: purchaseBillNo.trim() } : {}),
              isTotalOnlyBreakdown: purchaseTotalOnly,
              totalAmountPaise: totalPaise,
              paidAtPurchasePaise: paidPaise,
              description: purchaseDesc.trim(),
              items: [],
              confirmedByUser: true,
              acknowledgePossibleDuplicate,
              clientMutationId,
            },
          },
        );
        if (purchasePathway !== 'manual') {
          void speakStrictlyInLocale(
            isKn
              ? `ಖರೀದಿ ದಾಖಲಾಗಿದೆ: ಒಟ್ಟು ₹${purchaseTotalRupees}, ಪಾವತಿ ₹${purchasePaidRupees || '0'}.`
              : `Purchase recorded: total rupees ${purchaseTotalRupees}, paid ${purchasePaidRupees || '0'}.`,
            isKn ? 'kn-IN' : 'en-IN',
          );
        }
        setPurchaseTotalRupees('');
        setPurchasePaidRupees('0');
        setPurchaseDesc('');
        setPurchaseBillNo('');
        setShopkeeperConsent(false);
        setDuplicateWarning(null);
        setStatusMsg(isKn ? 'ಖರೀದಿ ಬಿಲ್ ದಾಖಲಾಗಿದೆ.' : 'Material purchase bill recorded.');
        await refreshData();
        setPurchaseDrawerOpen(false);
      } catch (innerErr) {
        if (isOfflineNetworkError(innerErr) && user?.id && activeMembership?.tenantId) {
          await enqueueOfflineMutation({
            clientMutationId,
            userId: user.id,
            tenantId: activeMembership.tenantId,
            projectId: purchaseProjectId,
            operation: 'supplier_purchase_create',
            schemaVersion: 1,
            confirmedByUser: true,
            status: 'queued',
            businessDate: endDate,
            payload: {
              supplierId: purchaseSupplierId,
              totalAmountPaise: totalPaise,
              paidAtPurchasePaise: paidPaise,
              applyAdvancePaise: 0,
              description: purchaseDesc.trim(),
            },
          });
          setPurchaseTotalRupees('');
          setPurchasePaidRupees('0');
          setPurchaseDesc('');
          setPurchaseBillNo('');
          setOutboxRefresh((n) => n + 1);
          setStatusMsg(
            isKn
              ? 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ನೆಟ್‌ವರ್ಕ್ ಬಂದಾಗ ಸಿಂಕ್ ಆಗುತ್ತದೆ.'
              : 'Saved offline — queued for server sync when online.',
          );
          setPurchaseDrawerOpen(false);
        } else {
          throw innerErr;
        }
      }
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
    const clientMutationId = `spy_${crypto.randomUUID()}`;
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
          clientMutationId,
        },
      });
      setPayRupees('');
      setStatusMsg(isKn ? 'ಸಪ್ಲೈಯರ್ ಪಾವತಿ ದಾಖಲಾಗಿದೆ.' : 'Supplier payment recorded.');
      await refreshData();
      setPayDrawerOpen(false);
    } catch (err) {
      if (isOfflineNetworkError(err) && user?.id && activeMembership?.tenantId) {
        await enqueueOfflineMutation({
          clientMutationId,
          userId: user.id,
          tenantId: activeMembership.tenantId,
          projectId: purchaseProjectId || projects[0]?.id || 'tenant_wide',
          operation: 'supplier_payment_create',
          schemaVersion: 1,
          confirmedByUser: true,
          status: 'queued',
          businessDate: endDate,
          payload: {
            supplierId: target.id,
            amountPaise,
            paymentKind: 'purchase_settlement',
            paymentMethod: 'cash',
          },
        });
        setPayRupees('');
        setOutboxRefresh((n) => n + 1);
        setStatusMsg(
          isKn
            ? 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ನೆಟ್‌ವರ್ಕ್ ಬಂದಾಗ ಸಿಂಕ್ ಆಗುತ್ತದೆ.'
            : 'Saved offline — queued for server sync when online.',
        );
        setPayDrawerOpen(false);
        return;
      }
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
    <div className="relative min-h-screen bg-[var(--gh-bg)] text-[var(--gh-ink)]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_75%_45%_at_80%_0%,rgba(198,164,119,0.12)_0%,transparent_60%),linear-gradient(180deg,var(--gh-bg)_0%,var(--gh-bg-soft)_50%,var(--gh-bg)_100%)]"
      />
      <div className="relative z-10 mx-auto max-w-4xl space-y-6 px-4 py-6 pb-28">
        <ContextualPageHeader
          eyebrow={isKn ? 'ಹಣ ಮತ್ತು ಸಪ್ಲೈಯರ್ ಲೆಕ್ಕ' : 'Money & Supplier Ledger'}
          title={isKn ? 'ಶನಿವಾರ ವ್ಯಾಪಾರ ಲೆಕ್ಕಗಳು' : 'Saturday Business Accounts'}
          subtitle={
            isKn
              ? 'ವಾರದ ಕಾರ್ಮಿಕರ ಪಾವತಿ, ಸಪ್ಲೈಯರ್ ಬಿಲ್ ಮತ್ತು ನಗದು ಸಾರಾಂಶ.'
              : 'Weekly crew settlements, supplier ledgers, and exact paise cash summaries.'
          }
          imageSrc="/images/sunlit/materials-yard.webp"
          actions={
            <Link
              to="/app/contractor/profitguard"
              className="inline-flex min-h-[44px] items-center rounded-md border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] px-4 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
            >
              {isKn ? '← ಹಣ-ಲಾಭ ವಿಭಾಗ' : '← Money & Profit'}
            </Link>
          }
        />

        {/* Three Prominent Simplicity-First Saturday Actions */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <a
            href="#record-accounts"
            className="flex min-h-[56px] items-center justify-center gap-2 rounded-lg border border-[#B3482C] bg-[#B3482C] px-4 py-3 text-center text-sm font-bold text-[#FAF7F2] transition-colors hover:bg-[#9A3C23]"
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
            className="rounded-lg border border-[var(--gh-danger)] bg-[var(--gh-surface)] p-3 text-sm font-medium text-[var(--gh-danger)]"
          >
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div
            role="status"
            className="rounded-lg border border-[var(--gh-accent)] bg-[var(--gh-surface)] p-3 text-sm text-[var(--gh-ink)]"
          >
            {statusMsg}
          </div>
        )}

        {/* Period Filter + Consolidated Statement */}
        <section className="space-y-4 rounded-xl border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] p-5">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="sat-start" className="block text-xs text-[var(--gh-ink-muted)]">
                {isKn ? 'ಆರಂಭ ದಿನಾಂಕ' : 'Period Start'}
              </label>
              <input
                id="sat-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-sm text-[var(--gh-ink)]"
              />
            </div>
            <div>
              <label htmlFor="sat-end" className="block text-xs text-[var(--gh-ink-muted)]">
                {isKn ? 'ಅಂತಿಮ ದಿನಾಂಕ' : 'Period End'}
              </label>
              <input
                id="sat-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-sm text-[var(--gh-ink)]"
              />
            </div>
          </div>

          {summary && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3">
                <p className="text-xs text-[var(--gh-ink-muted)]">
                  {isKn ? 'ಗ್ರಾಹಕರಿಂದ ಬಂದ ಹಣ' : 'Customer Receipts'}
                </p>
                <p className="mt-1 text-lg font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={summary.statement.customerInflowPaise} />
                </p>
              </div>
              <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3">
                <p className="text-xs text-[var(--gh-ink-muted)]">
                  {isKn ? 'ಒಟ್ಟು ವೆಚ್ಚ (Incurred)' : 'Incurred Cost'}
                </p>
                <p className="mt-1 text-lg font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={summary.statement.totalIncurredConstructionCostPaise} />
                </p>
              </div>
              <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3">
                <p className="text-xs text-[var(--gh-ink-muted)]">{isKn ? 'ನಗದು ಪಾವತಿ' : 'Cash Paid Out'}</p>
                <p className="mt-1 text-lg font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={summary.statement.totalConstructionCashOutflowPaise} />
                </p>
              </div>
              <div className="rounded-lg border border-[var(--gh-accent)] bg-[var(--gh-bg)] p-3">
                <p className="text-xs text-[var(--gh-ink-muted)]">
                  {isKn ? 'ಬಾಕಿ ಪಾವತಿಗಳು' : 'Outstanding Payables'}
                </p>
                <p className="mt-1 text-lg font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={summary.statement.totalPayablesPaise} />
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Supplier Credit & Payables Ledger */}
        <section
          id="record-accounts"
          className="space-y-5 rounded-xl border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gh-line,var(--gh-hairline))] pb-4">
            <div className="flex items-center gap-2">
              <Wallet className="h-5 w-5 text-[var(--gh-accent)]" />
              <h2 className="text-lg font-bold text-[var(--gh-ink)]">
                {isKn ? 'ಸಪ್ಲೈಯರ್ ಕ್ರೆಡಿಟ್ ಮತ್ತು ಬಾಕಿ ಲೆಕ್ಕ' : 'Supplier Credit & Payables'}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setSupplierDrawerOpen(true)}
              >
                {isKn ? '+ ಸಪ್ಲೈಯರ್ ಸೇರಿಸಿ' : '+ Add Supplier'}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => setPurchaseDrawerOpen(true)}
              >
                {isKn ? '+ ಖರೀದಿ ದಾಖಲಿಸಿ' : '+ Record Purchase'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setPayDrawerOpen(true)}
              >
                {isKn ? '+ ಸಪ್ಲೈಯರ್ ಪಾವತಿ' : '+ Pay Supplier'}
              </Button>
            </div>
          </div>

          {/* Drawer 1: Add Supplier */}
          <Drawer
            open={supplierDrawerOpen}
            onClose={() => setSupplierDrawerOpen(false)}
            title={isKn ? 'ಹೊಸ ಸಪ್ಲೈಯರ್ ಸೇರಿಸಿ' : 'Add Supplier'}
            closeLabel={isKn ? 'ಮುಚ್ಚಿ' : 'Close'}
            size="lg"
          >
            <div className="space-y-4">
              <input
                type="text"
                value={newSupplierName}
                onChange={(e) => setNewSupplierName(e.target.value)}
                placeholder={isKn ? 'ಹೊಸ ಸಪ್ಲೈಯರ್ ಹೆಸರು' : 'New supplier name'}
                className="min-h-[48px] w-full rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-sm text-[var(--gh-ink)]"
              />
              <Button
                size="accessible"
                disabled={busy || !newSupplierName.trim()}
                onClick={() => void handleCreateSupplier()}
                fullWidth
              >
                {isKn ? 'ಸಪ್ಲೈಯರ್ ಸೇರಿಸಿ' : 'Add Supplier'}
              </Button>
            </div>
          </Drawer>

          {/* Drawer 2: Record Material Purchase (MaterialPulse Bill Intelligence) */}
          <Drawer
            open={purchaseDrawerOpen}
            onClose={() => setPurchaseDrawerOpen(false)}
            title={
              isKn
                ? 'ಸಾಮಗ್ರಿ ಬಿಲ್ ಬುದ್ಧಿವಂತಿಕೆ (ಧ್ವನಿ / ಕೈಯಾರೆ / ನಗದು / ಸಾಲ)'
                : 'MaterialPulse Bill Intelligence (Voice / Manual / Cash or Credit)'
            }
            closeLabel={isKn ? 'ಮುಚ್ಚಿ' : 'Close'}
            size="lg"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                aria-label={isKn ? 'ದಾಖಲು ವಿಧಾನ' : 'Recording Pathway'}
                value={purchasePathway}
                onChange={(e) => {
                  setPurchasePathway(e.target.value as typeof purchasePathway);
                  setErrorMsg(null);
                }}
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
              >
                <option value="manual">{isKn ? 'ಕೈಯಾರೆ ನಮೂದು' : 'Manual Entry'}</option>
                <option value="contractor_voice">
                  {isKn ? 'ಗುತ್ತಿಗೆದಾರರ ಧ್ವನಿ ನಮೂದು' : 'Contractor Voice Entry'}
                </option>
                <option value="shopkeeper_assisted_voice">
                  {isKn
                    ? 'ಅಂಗಡಿಯವರ ಸಹಾಯದ ಧ್ವನಿ (ಖಾತೆ ಅಗತ್ಯವಿಲ್ಲ)'
                    : 'Shopkeeper-Assisted Voice (No Account Needed)'}
                </option>
                <option value="future_bill_scan">
                  {isKn ? 'ಬಿಲ್ ಫೋಟೋ OCR (ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಷ್ಕ್ರಿಯ)' : 'Bill Photo OCR (Deferred)'}
                </option>
              </select>
              <input
                type="text"
                value={purchaseBillNo}
                onChange={(e) => setPurchaseBillNo(e.target.value)}
                placeholder={isKn ? 'ಬಿಲ್ ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)' : 'Bill Number (optional)'}
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
              />
              {purchasePathway === 'shopkeeper_assisted_voice' && (
                <label className="flex items-center gap-2 rounded-md border border-[var(--gh-accent)]/50 bg-[var(--gh-surface)] p-2.5 text-xs text-[var(--gh-ink)] sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={shopkeeperConsent}
                    onChange={(e) => setShopkeeperConsent(e.target.checked)}
                    className="h-5 w-5"
                  />
                  <span>
                    {isKn
                      ? 'ಅಂಗಡಿಯವರಿಗೆ ಗಹಾರಿಯೆಲ್ ಖಾತೆ ಅಗತ್ಯವಿಲ್ಲ; ಮೌಖಿಕ ಸಮ್ಮತಿ ಪಡೆಯಲಾಗಿದೆ.'
                      : 'Shopkeeper verbal consent recorded (no Gahariel account or app required).'}
                  </span>
                </label>
              )}
              <select
                aria-label={isKn ? 'ಪ್ರಾಜೆಕ್ಟ್' : 'Project'}
                value={purchaseProjectId}
                onChange={(e) => setPurchaseProjectId(e.target.value)}
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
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
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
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
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
              />
              <input
                type="text"
                value={purchasePaidRupees}
                onChange={(e) => setPurchasePaidRupees(e.target.value)}
                placeholder={isKn ? 'ಈಗ ಪಾವತಿಸಿದ ಮೊತ್ತ (₹)' : 'Paid now (₹, 0 for credit)'}
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
              />
              <input
                type="text"
                value={purchaseDesc}
                onChange={(e) => setPurchaseDesc(e.target.value)}
                placeholder={
                  isKn ? 'ವಿವರ (ಉದಾ: 70 ಚೀಲ ಸಿಮೆಂಟ್)' : 'Description (e.g., 70 bags cement)'
                }
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)] sm:col-span-2"
              />
              <label className="flex items-center gap-2 text-xs text-[var(--gh-ink)] sm:col-span-2">
                <input
                  type="checkbox"
                  checked={purchaseTotalOnly}
                  onChange={(e) => setPurchaseTotalOnly(e.target.checked)}
                  className="h-4 w-4"
                />
                <span>
                  {isKn
                    ? 'ಒಟ್ಟು ಮೊತ್ತ ಮಾತ್ರ (ವಿವರವಾದ ಸಾಲು-ಐಟಂಗಳು ಲಭ್ಯವಿಲ್ಲದಿದ್ದಾಗ)'
                    : 'Total-only purchase record (when line-item breakdown is unavailable)'}
                </span>
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <input
                  type="text"
                  value={purchaseMaterialName}
                  onChange={(e) => setPurchaseMaterialName(e.target.value)}
                  placeholder={isKn ? 'ದರ ಹೋಲಿಕೆಗೆ ಸಾಮಗ್ರಿ (ಉದಾ: OPC Cement)' : 'Material for price check'}
                  className="min-h-[44px] flex-1 rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-xs text-[var(--gh-ink)]"
                />
                <input
                  type="text"
                  value={purchaseMaterialUnit}
                  onChange={(e) => setPurchaseMaterialUnit(e.target.value)}
                  placeholder="Unit (bags/kg)"
                  className="min-h-[44px] w-28 rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-xs text-[var(--gh-ink)]"
                />
                <Button size="md" variant="secondary" onClick={() => void handleCheckPriceHistory()}>
                  {isKn ? 'ಹಿಂದಿನ ದರ ನೋಡಿ' : 'Check Past Price'}
                </Button>
              </div>
              {priceHistoryHint && (
                <p className="text-xs text-[var(--gh-accent)] sm:col-span-2">
                  {priceHistoryHint.prefix}
                  {priceHistoryHint.rate ? (
                    <span className="font-mono tabular-nums">{priceHistoryHint.rate}</span>
                  ) : null}
                </p>
              )}
              {duplicateWarning && (
                <div className="rounded-md border border-[var(--gh-warning,#C68B3C)] bg-[var(--gh-surface)] p-3 text-xs text-[var(--gh-ink)] sm:col-span-2">
                  <p>{duplicateWarning}</p>
                  <Button
                    size="md"
                    className="mt-2"
                    disabled={busy}
                    onClick={() => void handleRecordPurchase(true)}
                  >
                    {isKn ? 'ಹೌದು, ಪ್ರತ್ಯೇಕ ಬಿಲ್ ಉಳಿಸಿ' : 'Acknowledge Possible Duplicate & Save'}
                  </Button>
                </div>
              )}
              <Button
                size="accessible"
                disabled={busy}
                onClick={() => void handleRecordPurchase(false)}
                className="sm:col-span-2"
              >
                <Check className="mr-2 h-4 w-4" />
                {isKn ? 'ಖರೀದಿ ಉಳಿಸಿ' : 'Save Material Purchase'}
              </Button>
            </div>
          </Drawer>

          {/* Drawer 3: Pay Supplier */}
          <Drawer
            open={payDrawerOpen}
            onClose={() => setPayDrawerOpen(false)}
            title={isKn ? 'ಸಪ್ಲೈಯರ್‌ಗೆ ಪಾವತಿಸಿ' : 'Pay Supplier'}
            closeLabel={isKn ? 'ಮುಚ್ಚಿ' : 'Close'}
            size="lg"
          >
            <div className="space-y-4">
              <select
                aria-label={isKn ? 'ಪಾವತಿಸುವ ಸಪ್ಲೈಯರ್' : 'Supplier to Pay'}
                value={paySupplierId}
                onChange={(e) => setPaySupplierId(e.target.value)}
                className="min-h-[48px] w-full rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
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
                className="min-h-[48px] w-full rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-3 text-sm text-[var(--gh-ink)]"
              />
              <Button
                size="accessible"
                disabled={busy || !payRupees}
                onClick={() => void handlePaySupplier()}
                fullWidth
              >
                {isKn ? 'ಸಪ್ಲೈಯರ್‌ಗೆ ಪಾವತಿಸಿ' : 'Pay Supplier'}
              </Button>
            </div>
          </Drawer>

          {/* Suppliers Ledger Header & Balances */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-wider text-[var(--gh-ink-muted)] uppercase">
                {isKn ? 'ಸಪ್ಲೈಯರ್ ಬಾಕಿ ಪಟ್ಟಿ' : 'Supplier Balances'}
              </h3>
            </div>
            {suppliers.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3"
              >
                <div>
                  <p className="font-bold text-[var(--gh-ink)]">{s.displayName}</p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {isKn ? 'ಖರ್ಚು:' : 'Incurred:'}{' '}
                    <MoneyAmount paise={s.summary.incurredMaterialCostPaise} /> ·{' '}
                    {isKn ? 'ಪಾವತಿ:' : 'Paid:'} <MoneyAmount paise={s.summary.totalCashPaidPaise} />
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-[var(--gh-ink-muted)]">{isKn ? 'ಬಾಕಿ' : 'Payable'}</p>
                  <p className="text-base font-bold text-[var(--gh-ink)]">
                    <MoneyAmount paise={s.summary.outstandingPayablePaise} />
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* Consolidated / Site-wise / Supplier-wise Purchase Archive & Balances */}
          <div className="mt-6 space-y-3 border-t border-[var(--gh-line,var(--gh-hairline))] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[var(--gh-ink)]">
                {isKn ? 'ಖರೀದಿ ದಾಖಲೆಗಳು ಮತ್ತು ಬಾಕಿ ವಿವರ' : 'Purchase Archive & Running Balances'}
              </h3>
              <span className="text-xs text-[var(--gh-ink-muted)]">
                {isKn ? 'ಸ್ವಯಂ-ಸೆಟಲ್ ಇಲ್ಲ (ಪರಿಶೀಲನೆ ಮಾತ್ರ)' : 'Review Only (Auto-settle disabled)'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                aria-label={isKn ? 'ಅವಧಿ' : 'Report Period'}
                value={reportPeriod}
                onChange={(e) => setReportPeriod(e.target.value as typeof reportPeriod)}
                className="min-h-[48px] rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-sm text-[var(--gh-ink)]"
              >
                <option value="daily">{isKn ? 'ದೈನಂದಿನ' : 'Daily'}</option>
                <option value="weekly">{isKn ? 'ಸಾಪ್ತಾಹಿಕ' : 'Weekly'}</option>
                <option value="monthly">{isKn ? 'ಮಾಸಿಕ' : 'Monthly'}</option>
                <option value="quarterly">{isKn ? 'ತ್ರೈಮಾಸಿಕ' : 'Quarterly'}</option>
                <option value="yearly">{isKn ? 'ವಾರ್ಷಿಕ' : 'Yearly'}</option>
                <option value="custom">{isKn ? 'ಕಸ್ಟಮ್ ದಿನಾಂಕ' : 'Custom Range'}</option>
              </select>
              <select
                aria-label={isKn ? 'ಸೈಟ್ ಫಿಲ್ಟರ್' : 'Filter by Site'}
                value={filterSiteId}
                onChange={(e) => setFilterSiteId(e.target.value)}
                className="min-h-[48px] rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-sm text-[var(--gh-ink)]"
              >
                <option value="">{isKn ? 'ಎಲ್ಲಾ ಸೈಟ್‌ಗಳು' : 'All Sites (Consolidated)'}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label={isKn ? 'ಸಪ್ಲೈಯರ್ ಫಿಲ್ಟರ್' : 'Filter by Supplier'}
                value={filterSupplierId}
                onChange={(e) => setFilterSupplierId(e.target.value)}
                className="min-h-[48px] rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-sm text-[var(--gh-ink)]"
              >
                <option value="">{isKn ? 'ಎಲ್ಲಾ ಸಪ್ಲೈಯರ್‌ಗಳು' : 'All Suppliers'}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName}
                  </option>
                ))}
              </select>
            </div>

            {report && (
              <>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-2.5">
                    <p className="text-[var(--gh-ink-muted)]">{isKn ? 'ಆರಂಭಿಕ ಬಾಕಿ' : 'Opening Due'}</p>
                    <p className="font-bold text-[var(--gh-ink)]">
                      <MoneyAmount paise={report.balances.opening_supplier_due_paise} />
                    </p>
                  </div>
                  <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-2.5">
                    <p className="text-[var(--gh-ink-muted)]">{isKn ? 'ಹೊಸ ಖರೀದಿ' : 'New Purchases'}</p>
                    <p className="font-bold text-[var(--gh-ink)]">
                      <MoneyAmount paise={report.balances.new_purchases_net_paise} />
                    </p>
                  </div>
                  <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-2.5">
                    <p className="text-[var(--gh-ink-muted)]">{isKn ? 'ಪಾವತಿಗಳು' : 'Payments'}</p>
                    <p className="font-bold text-[var(--gh-success,#2D5E44)]">
                      <MoneyAmount paise={report.balances.payments_paise} />
                    </p>
                  </div>
                  <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-2.5">
                    <p className="text-[var(--gh-ink-muted)]">{isKn ? 'ಅಂತಿಮ ಬಾಕಿ' : 'Closing Due'}</p>
                    <p className="font-bold text-[var(--gh-accent)]">
                      <MoneyAmount paise={report.balances.closing_supplier_due_paise} />
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {report.purchases.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPurchase(p)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3 text-left hover:border-[var(--gh-accent)]"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[var(--gh-ink)]">
                          {p.supplier_name} {p.bill_number ? `(#${p.bill_number})` : ''}
                        </p>
                        <p className="text-xs text-[var(--gh-ink-muted)]">
                          {p.purchase_date} · {p.description || p.recording_pathway}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-[var(--gh-ink)]">
                          <MoneyAmount paise={p.total_amount_paise} />
                        </p>
                        <p className="text-xs text-[var(--gh-accent)]">{isKn ? 'ವಿವರ ನೋಡಿ' : 'Open Bill'}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {selectedPurchase && (
              <div className="rounded-lg border border-[var(--gh-accent)]/70 bg-[var(--gh-bg)] p-4 text-xs text-[var(--gh-ink)]">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[var(--gh-accent)]">
                    {selectedPurchase.supplier_name} — {selectedPurchase.purchase_date}
                  </p>
                  <Button size="md" variant="secondary" onClick={() => setSelectedPurchase(null)}>
                    {isKn ? 'ಮುಚ್ಚಿ' : 'Close'}
                  </Button>
                </div>
                <p className="mt-1 text-[var(--gh-ink-muted)]">
                  {isKn ? 'ದಾಖಲೆ ಮೂಲ:' : 'Document Origin:'}{' '}
                  {selectedPurchase.document_origin === 'original_supplier_bill_deferred_on_device'
                    ? isKn
                      ? 'ಸಪ್ಲೈಯರ್ ಬಿಲ್ (ಮೂಲ ಫೋಟೋ ಸಾಧನದಲ್ಲಿದೆ)'
                      : 'Supplier-Issued Bill (Original photo deferred on device)'
                    : isKn
                      ? 'ಗಹಾರಿಯೆಲ್ ಖರೀದಿ ಸಾರಾಂಶ'
                      : 'Gahariel Generated Purchase Summary'}
                </p>
                <p className="mt-1">
                  {isKn ? 'ಒಟ್ಟು:' : 'Total:'}{' '}
                  <MoneyAmount paise={selectedPurchase.total_amount_paise} /> ·{' '}
                  {isKn ? 'ಪಾವತಿ:' : 'Paid:'}{' '}
                  <MoneyAmount paise={selectedPurchase.paid_at_purchase_paise} /> ·{' '}
                  {isKn ? 'ಬಾಕಿ:' : 'Outstanding:'}{' '}
                  <MoneyAmount paise={selectedPurchase.outstanding_paise} />
                </p>
              </div>
            )}
          </div>
        </section>

        <OfflineOutboxPanel refreshTrigger={outboxRefresh} onSynced={() => void refreshData()} />
      </div>
    </div>
  );
}
