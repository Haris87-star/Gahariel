import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Share2,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { Button, InputField, LoadingState, SelectField, SurfaceCard, useToast } from '@gahariel/ui';
import type { ExportCategory, ExportFormat } from '@gahariel/schemas';
import { z } from 'zod';
import { apiRequest } from '../../lib/apiClient.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { useContractorNavItems } from './ContractorNav.js';

const projectsMiniSchema = z.object({
  projects: z.array(z.object({ id: z.string(), name: z.string() })),
});
const suppliersMiniSchema = z.object({
  suppliers: z.array(z.object({ id: z.string(), displayName: z.string() })),
});
const workersMiniSchema = z.object({
  workers: z.array(z.object({ id: z.string(), displayName: z.string() })),
});

export default function DocumentExportCentrePage() {
  const { csrfToken } = useAuth();
  const { locale, isOnline } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);
  const isKn = locale === 'kn';

  const [category, setCategory] = useState<ExportCategory>('saturday_accounts');
  const [period, setPeriod] = useState('weekly');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [projectId, setProjectId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; displayName: string }>>([]);
  const [workers, setWorkers] = useState<Array<{ id: string; displayName: string }>>([]);
  const [filtersLoading, setFiltersLoading] = useState(true);
  const [filtersError, setFiltersError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [lastFormat, setLastFormat] = useState<ExportFormat>('xlsx');
  const [batchInfo, setBatchInfo] = useState<{
    returnedCount: number;
    totalCount: number;
    hasMore: boolean;
    nextOffset: number | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const categoryLabels: Record<ExportCategory, { en: string; kn: string }> = {
    saturday_accounts: { en: 'Saturday Business Accounts', kn: 'ಶನಿವಾರ ವ್ಯವಹಾರ ಖಾತೆಗಳು' },
    supplier_statement: { en: 'Supplier Account Statement', kn: 'ಪೂರೈಕೆದಾರರ ಖಾತೆ ವಿವರ' },
    purchase_bill: { en: 'Purchase Bills (MaterialPulse)', kn: 'ಖರೀದಿ ಬಿಲ್‌ಗಳು (MaterialPulse)' },
    worker_settlements: { en: 'Worker Settlements', kn: 'ಕಾರ್ಮಿಕರ ವೇತನ ಪಾವತಿಗಳು' },
    customer_receipts: { en: 'Customer Receipts', kn: 'ಗ್ರಾಹಕರ ರಸೀದಿಗಳು' },
    quotations_contracts: { en: 'Quotations & Contracts', kn: 'ಕೋಟೇಶನ್‌ಗಳು ಮತ್ತು ಒಪ್ಪಂದಗಳು' },
    scopelock: { en: 'ScopeLock Change Orders', kn: 'ಸ್ಕೋಪ್‌ಲಾಕ್ ಕೆಲಸದ ಬದಲಾವಣೆಗಳು' },
    profitguard: { en: 'ProfitGuard Financial Summary', kn: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ ಹಣಕಾಸು ಸಾರಾಂಶ' },
    building_passport: { en: 'BuildingLife Handover Passport', kn: 'ಬಿಲ್ಡಿಂಗ್‌ಲೈಫ್ ಹಸ್ತಾಂತರ ದಾಖಲೆ' },
    full_business_bundle: { en: 'Complete Business Export', kn: 'ಸಂಪೂರ್ಣ ವ್ಯವಹಾರ ರಫ್ತು' },
  };

  const loadFilters = useCallback(async () => {
    setFiltersLoading(true);
    setFiltersError(null);
    const results = await Promise.allSettled([
      apiRequest('/api/v1/projects?limit=50', projectsMiniSchema).then((r) =>
        setProjects(r.data.projects),
      ),
      apiRequest('/api/v1/suppliers', suppliersMiniSchema).then((r) =>
        setSuppliers(r.data.suppliers),
      ),
      apiRequest('/api/v1/workers', workersMiniSchema).then((r) => setWorkers(r.data.workers)),
    ]);
    if (results.every((r) => r.status === 'rejected')) {
      setFiltersError(
        isKn
          ? 'ಸೈಟ್, ಸಪ್ಲೈಯರ್ ಮತ್ತು ಕಾರ್ಮಿಕ ಫಿಲ್ಟರ್‌ಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
          : 'Unable to load site, supplier, and worker filters.',
      );
    }
    setFiltersLoading(false);
  }, [isKn]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadFilters();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadFilters]);

  const validateCustomRange = (): boolean => {
    if (period !== 'custom') {
      setDateError(null);
      return true;
    }
    if (!startDate || !endDate) {
      setDateError(
        isKn
          ? 'ದಯವಿಟ್ಟು ಪ್ರಾರಂಭ ಮತ್ತು ಅಂತಿಮ ದಿನಾಂಕ ಎರಡನ್ನೂ ಆಯ್ಕೆಮಾಡಿ.'
          : 'Please select both a start date and an end date for a custom range.',
      );
      return false;
    }
    if (startDate > endDate) {
      setDateError(
        isKn
          ? 'ಪ್ರಾರಂಭ ದಿನಾಂಕವು ಅಂತಿಮ ದಿನಾಂಕಕ್ಕಿಂತ ಮುಂಚಿತವಾಗಿರಬೇಕು.'
          : 'Start date must be on or before end date.',
      );
      return false;
    }
    setDateError(null);
    return true;
  };

  const speakGuidance = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(
      isKn
        ? 'ವರದಿ ವರ್ಗ ಮತ್ತು ಅವಧಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ, ನಂತರ PDF, Excel ಅಥವಾ ZIP ಬಟನ್ ಒತ್ತಿ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ.'
        : 'Select a report category and date period, then choose Print PDF, CSV, XLSX, ZIP, or JSON to download.',
    );
    utter.lang = isKn ? 'kn-IN' : 'en-IN';
    window.speechSynthesis.speak(utter);
  };

  const handleDownload = async (format: ExportFormat, targetOffset = offset) => {
    if (!isOnline || !validateCustomRange()) return;
    setBusy(true);
    setLastFormat(format);
    setOffset(targetOffset);
    try {
      const res = await fetch('/api/v1/exports/generate', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken ?? '',
        },
        body: JSON.stringify({
          category,
          format,
          locale,
          period,
          limit: 200,
          offset: targetOffset,
          ...(projectId ? { projectId } : {}),
          ...(supplierId ? { supplierId } : {}),
          ...(workerId ? { workerId } : {}),
          ...(period === 'custom' && startDate && endDate ? { startDate, endDate } : {}),
        }),
      });
      if (!res.ok) {
        throw new Error(`Export failed (${String(res.status)})`);
      }
      const totalHeader = Number(res.headers.get('X-Export-Total-Count') ?? '0');
      const returnedHeader = Number(res.headers.get('X-Export-Returned-Count') ?? '0');
      const hasMoreHeader = res.headers.get('X-Export-Has-More') === 'true';
      const nextOffsetHeader = res.headers.get('X-Export-Next-Offset');
      setBatchInfo({
        returnedCount: Number.isFinite(returnedHeader) ? returnedHeader : 0,
        totalCount: Number.isFinite(totalHeader) ? totalHeader : 0,
        hasMore: hasMoreHeader,
        nextOffset: nextOffsetHeader ? Number(nextOffsetHeader) : null,
      });

      const blob = await res.blob();
      if (format === 'print_html') {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const ext =
          format === 'xlsx' ? 'xlsx' : format === 'zip' ? 'zip' : format === 'csv' ? 'csv' : 'json';
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `gahariel-${category}.${ext}`;
        a.click();
        URL.revokeObjectURL(a.href);
      }

      pushToast({
        title: `Exported ${categoryLabels[category].en} (${format.toUpperCase()})`,
        titleKn: `${categoryLabels[category].kn} ವರದಿ ಡೌನ್‌ಲೋಡ್ ಸಿದ್ಧವಾಗಿದೆ`,
        tone: 'verified',
      });
    } catch {
      pushToast({
        title: 'Unable to generate export',
        titleKn: 'ರಫ್ತು ವಿಫಲವಾಗಿದೆ',
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    if (!isOnline || !validateCustomRange()) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      setBusy(true);
      try {
        const res = await fetch('/api/v1/exports/generate', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken ?? '',
          },
          body: JSON.stringify({
            category,
            format: 'csv',
            locale,
            period,
            limit: 200,
            offset,
            ...(projectId ? { projectId } : {}),
            ...(supplierId ? { supplierId } : {}),
            ...(workerId ? { workerId } : {}),
            ...(period === 'custom' && startDate && endDate ? { startDate, endDate } : {}),
          }),
        });
        if (res.ok) {
          const blob = await res.blob();
          const file = new File([blob], `gahariel-${category}.csv`, { type: 'text/csv' });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: 'Gahariel Business Report',
              files: [file],
            });
            return;
          }
        }
        await navigator.share({
          title: 'Gahariel Business Report',
          text: isKn
            ? 'ಗಹಾರಿಯೆಲ್ ದಾಖಲೆ ಮತ್ತು ವರದಿ ಕೇಂದ್ರದಿಂದ ರಫ್ತು ಮಾಡಲಾಗಿದೆ.'
            : 'Exported from Gahariel Document & Export Centre.',
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        pushToast({
          title: 'Unable to share report directly',
          titleKn: 'ವರದಿಯನ್ನು ನೇರವಾಗಿ ಹಂಚಿಕೊಳ್ಳಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
          tone: 'critical',
        });
      } finally {
        setBusy(false);
      }
    } else {
      pushToast({
        title: 'Download the file above and share manually via your device apps.',
        titleKn: 'ಡೌನ್‌ಲೋಡ್ ಮಾಡಿದ ಫೈಲ್ ಅನ್ನು ನಿಮ್ಮ ಫೋನ್‌ನಿಂದ ನೇರವಾಗಿ ಹಂಚಿಕೊಳ್ಳಿ',
        tone: 'verified',
      });
    }
  };

  return (
    <AuthenticatedShell
      roleLabel={isKn ? 'ದಾಖಲೆ ಮತ್ತು ರಫ್ತು ಕೇಂದ್ರ' : 'Document & Export Centre'}
      navItems={navItems}
    >
      <div className="space-y-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/app/commercial-privacy"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]/60 px-4 py-2 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <ArrowLeft className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>{isKn ? 'ಖಾತೆ ಮತ್ತು ಗೌಪ್ಯತೆಗೆ ಹಿಂತಿರುಗಿ' : 'Back to Plan & Privacy'}</span>
          </Link>
          <Button size="md" variant="secondary" className="min-h-[48px]" onClick={speakGuidance}>
            <Volume2 className="mr-2 h-4 w-4 text-[var(--gh-accent)]" />
            <span>{isKn ? 'ಧ್ವನಿ ಮಾರ್ಗದರ್ಶನ ಕೇಳಿ' : 'Listen to Guidance'}</span>
          </Button>
        </div>

        <ContextualPageHeader
          eyebrow={isKn ? 'ಗಹಾರಿಯೆಲ್ ಡೇಟಾ ಸ್ವಾತಂತ್ರ್ಯ' : 'Gahariel Data Freedom'}
          title={isKn ? 'ದಾಖಲೆ ಮತ್ತು ರಫ್ತು ಕೇಂದ್ರ' : 'Document & Export Centre'}
          subtitle={
            isKn
              ? 'ನಿಮ್ಮ ವ್ಯವಹಾರದ ಎಲ್ಲಾ ಅಧಿಕೃತ ದಾಖಲೆಗಳನ್ನು ಯಾವುದೇ ಹೆಚ್ಚುವರಿ ಶುಲ್ಕವಿಲ್ಲದೆ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ. ಬಾಕಿ ಆಫ್‌ಲೈನ್ ಕರಡುಗಳು ಪ್ರತ್ಯೇಕವಾಗಿರುತ್ತವೆ.'
              : 'Download your authorized business records at zero extra export fee, even after subscription expiry. Pending offline drafts are excluded from authoritative totals.'
          }
          imageSrc="/images/sunlit/blueprint-desk.webp"
        />

        {!isOnline ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-[8px] border border-[#8C5610] bg-[rgba(198,139,60,0.14)] p-3.5 text-sm text-[var(--gh-ink)]"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8C5610]" aria-hidden="true" />
            <span>
              {isKn
                ? 'ನೀವು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿದ್ದೀರಿ. ಅಧಿಕೃತ ದಾಖಲೆಗಳನ್ನು ರಫ್ತು ಮಾಡಲು ಮತ್ತು ಹಂಚಿಕೊಳ್ಳಲು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ.'
                : 'You are offline. Generating and sharing authoritative business exports requires an internet connection.'}
            </span>
          </div>
        ) : null}

        <SurfaceCard className="space-y-5 p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectField
              label={isKn ? 'ದಾಖಲೆ ವರ್ಗ' : 'Document Category'}
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as ExportCategory);
                setOffset(0);
                setBatchInfo(null);
              }}
              options={[
                {
                  value: 'saturday_accounts',
                  label: categoryLabels.saturday_accounts[isKn ? 'kn' : 'en'],
                },
                {
                  value: 'supplier_statement',
                  label: categoryLabels.supplier_statement[isKn ? 'kn' : 'en'],
                },
                {
                  value: 'purchase_bill',
                  label: categoryLabels.purchase_bill[isKn ? 'kn' : 'en'],
                },
                {
                  value: 'worker_settlements',
                  label: categoryLabels.worker_settlements[isKn ? 'kn' : 'en'],
                },
                {
                  value: 'customer_receipts',
                  label: categoryLabels.customer_receipts[isKn ? 'kn' : 'en'],
                },
                {
                  value: 'quotations_contracts',
                  label: categoryLabels.quotations_contracts[isKn ? 'kn' : 'en'],
                },
                {
                  value: 'full_business_bundle',
                  label: categoryLabels.full_business_bundle[isKn ? 'kn' : 'en'],
                },
              ]}
            />
            <SelectField
              label={isKn ? 'ಅವಧಿ' : 'Accounting Period'}
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value);
                setDateError(null);
                setOffset(0);
                setBatchInfo(null);
              }}
              options={[
                { value: 'weekly', label: isKn ? 'ವಾರದ ವರದಿ' : 'Weekly' },
                { value: 'saturday', label: isKn ? 'ಶನಿವಾರ ಸೈಕಲ್' : 'Saturday Cycle' },
                { value: 'monthly', label: isKn ? 'ತಿಂಗಳ ವರದಿ' : 'Monthly' },
                { value: 'yearly', label: isKn ? 'ವಾರ್ಷಿಕ ವರದಿ' : 'Yearly' },
                { value: 'all_time', label: isKn ? 'ಎಲ್ಲಾ ಅವಧಿ' : 'All Time' },
                { value: 'custom', label: isKn ? 'ನಿರ್ದಿಷ್ಟ ದಿನಾಂಕ' : 'Custom Range' },
              ]}
            />
          </div>

          {period === 'custom' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <InputField
                  label={isKn ? 'ಪ್ರಾರಂಭ ದಿನಾಂಕ' : 'Start Date'}
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setDateError(null);
                    setOffset(0);
                    setBatchInfo(null);
                  }}
                />
                <InputField
                  label={isKn ? 'ಅಂತಿಮ ದಿನಾಂಕ' : 'End Date'}
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setDateError(null);
                    setOffset(0);
                    setBatchInfo(null);
                  }}
                />
              </div>
              {dateError ? (
                <div
                  role="alert"
                  className="rounded-[6px] border border-[var(--gh-danger)] bg-[var(--gh-surface)] p-3 text-sm font-semibold text-[var(--gh-danger)]"
                >
                  {dateError}
                </div>
              ) : null}
            </div>
          )}

          {filtersLoading ? (
            <LoadingState
              label={isKn ? 'ಫಿಲ್ಟರ್ ಆಯ್ಕೆಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗುತ್ತಿದೆ...' : 'Loading filter options...'}
            />
          ) : filtersError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#8C5610] bg-[rgba(198,139,60,0.12)] p-3 text-sm text-[var(--gh-ink)]">
              <span>{filtersError}</span>
              <Button
                type="button"
                size="md"
                variant="secondary"
                className="min-h-[44px]"
                onClick={() => void loadFilters()}
              >
                {isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}
              </Button>
            </div>
          ) : (
            (projects.length > 0 || suppliers.length > 0 || workers.length > 0) && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {projects.length > 0 && (
                  <SelectField
                    label={isKn ? 'ಸೈಟ್ ಫಿಲ್ಟರ್' : 'Site Filter'}
                    value={projectId}
                    onChange={(e) => {
                      setProjectId(e.target.value);
                      setOffset(0);
                      setBatchInfo(null);
                    }}
                    options={[
                      { value: '', label: isKn ? 'ಎಲ್ಲಾ ಸೈಟ್‌ಗಳು' : 'All Authorized Sites' },
                      ...projects.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                  />
                )}
                {suppliers.length > 0 && (
                  <SelectField
                    label={isKn ? 'ಸಪ್ಲೈಯರ್ ಫಿಲ್ಟರ್' : 'Supplier Filter'}
                    value={supplierId}
                    onChange={(e) => {
                      setSupplierId(e.target.value);
                      setOffset(0);
                      setBatchInfo(null);
                    }}
                    options={[
                      { value: '', label: isKn ? 'ಎಲ್ಲಾ ಸಪ್ಲೈಯರ್‌ಗಳು' : 'All Suppliers' },
                      ...suppliers.map((s) => ({ value: s.id, label: s.displayName })),
                    ]}
                  />
                )}
                {workers.length > 0 && (
                  <SelectField
                    label={isKn ? 'ಕಾರ್ಮಿಕ ಫಿಲ್ಟರ್' : 'Worker Filter'}
                    value={workerId}
                    onChange={(e) => {
                      setWorkerId(e.target.value);
                      setOffset(0);
                      setBatchInfo(null);
                    }}
                    options={[
                      { value: '', label: isKn ? 'ಎಲ್ಲಾ ಕಾರ್ಮಿಕರು' : 'All Workers' },
                      ...workers.map((w) => ({ value: w.id, label: w.displayName })),
                    ]}
                  />
                )}
              </div>
            )
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Button
              size="md"
              className="min-h-[48px] w-full"
              disabled={busy || !isOnline}
              loading={busy && lastFormat === 'print_html'}
              onClick={() => void handleDownload('print_html')}
            >
              <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>{isKn ? 'ಬ್ರೌಸರ್ ಪ್ರಿಂಟ್ / Save as PDF' : 'Print / Save as PDF (Browser)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px] w-full"
              disabled={busy || !isOnline}
              loading={busy && lastFormat === 'xlsx'}
              onClick={() => void handleDownload('xlsx')}
            >
              <FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>{isKn ? 'Excel (.xlsx)' : 'Excel (.xlsx)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px] w-full"
              disabled={busy || !isOnline}
              loading={busy && lastFormat === 'csv'}
              onClick={() => void handleDownload('csv')}
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>{isKn ? 'CSV (Excel-safe)' : 'CSV (Excel-safe)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px] w-full"
              disabled={busy || !isOnline}
              loading={busy && lastFormat === 'zip'}
              onClick={() => void handleDownload('zip')}
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>{isKn ? 'ZIP ಆರ್ಕೈವ್' : 'ZIP Archive'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px] w-full"
              disabled={busy || !isOnline}
              loading={busy && lastFormat === 'json'}
              onClick={() => void handleDownload('json')}
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>JSON</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px] w-full"
              disabled={busy || !isOnline}
              onClick={() => void handleShare()}
            >
              <Share2 className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>{isKn ? 'ಹಂಚಿಕೊಳ್ಳಿ' : 'Share'}</span>
            </Button>
          </div>
          {batchInfo && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#34363C] bg-[var(--gh-surface)] px-3 py-2 text-xs text-[var(--gh-ink)]">
              <span>
                {isKn
                  ? `ಬ್ಯಾಚ್: ${batchInfo.returnedCount} ದಾಖಲೆಗಳು (ಒಟ್ಟು ${batchInfo.totalCount})`
                  : `Batch exported: ${batchInfo.returnedCount} records (offset ${offset}, total ${batchInfo.totalCount})`}
              </span>
              <div className="flex gap-2">
                {offset > 0 && (
                  <Button
                    size="md"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleDownload(lastFormat, 0)}
                  >
                    {isKn ? 'ಮೊದಲ ಬ್ಯಾಚ್ ಡೌನ್‌ಲೋಡ್' : 'Download First Batch'}
                  </Button>
                )}
                {batchInfo.hasMore && batchInfo.nextOffset !== null && (
                  <Button
                    size="md"
                    disabled={busy}
                    onClick={() => void handleDownload(lastFormat, batchInfo.nextOffset ?? 0)}
                  >
                    {isKn ? 'ಮುಂದಿನ ಬ್ಯಾಚ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ' : 'Download Next Batch'}
                  </Button>
                )}
              </div>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
              {isKn ? 'BOQ ಮತ್ತು ಸ್ಕೋಪ್‌ಲಾಕ್ ಸಾರಾಂಶ' : 'BOQ & ScopeLock Print Summary'}
            </h2>
            <p className="mt-1 text-sm text-[var(--gh-ink-soft)]">
              {isKn
                ? 'ಒಪ್ಪಂದ ಆವೃತ್ತಿಯ BOQ ಸಾಲುಗಳು, ಮೂಲ-ಪರಿಷ್ಕೃತ ವ್ಯತ್ಯಾಸ ಮತ್ತು ವೇಳಾಪಟ್ಟಿ ಪರಿಣಾಮವನ್ನು ಮುದ್ರಿಸಬಹುದಾದ ಹಾಳೆಯಲ್ಲಿ ನೋಡಿ.'
                : 'Open a ScopeLock change to print its BOQ lines, base-vs-revised diff, and schedule impact as a clean sheet.'}
            </p>
          </div>
          <Link
            to="/app/contractor/scopelock"
            className="gh-glass inline-flex min-h-[48px] items-center gap-2 rounded-[6px] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
          >
            <Printer className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{isKn ? 'ಸ್ಕೋಪ್‌ಲಾಕ್ ತೆರೆಯಿರಿ' : 'Open ScopeLock'}</span>
          </Link>
        </SurfaceCard>
      </div>
    </AuthenticatedShell>
  );
}
