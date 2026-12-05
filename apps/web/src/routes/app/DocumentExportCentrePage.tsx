import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Download, FileSpreadsheet, FileText, Share2, Volume2 } from 'lucide-react';
import { Button, InputField, SelectField, SurfaceCard, useToast } from '@gahariel/ui';
import type { ExportCategory, ExportFormat } from '@gahariel/schemas';
import { z } from 'zod';
import { apiRequest } from '../../lib/apiClient.js';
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
  const { locale } = usePreferences();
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
  const [offset, setOffset] = useState(0);
  const [lastFormat, setLastFormat] = useState<ExportFormat>('xlsx');
  const [batchInfo, setBatchInfo] = useState<{
    returnedCount: number;
    totalCount: number;
    hasMore: boolean;
    nextOffset: number | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void Promise.allSettled([
      apiRequest('/api/v1/projects?limit=50', projectsMiniSchema).then((r) =>
        setProjects(r.data.projects),
      ),
      apiRequest('/api/v1/suppliers', suppliersMiniSchema).then((r) =>
        setSuppliers(r.data.suppliers),
      ),
      apiRequest('/api/v1/workers', workersMiniSchema).then((r) => setWorkers(r.data.workers)),
    ]);
  }, []);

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
        title: isKn ? 'ವರದಿ ಡೌನ್‌ಲೋಡ್ ಸಿದ್ಧವಾಗಿದೆ' : `Exported ${category} (${format.toUpperCase()})`,
        tone: 'verified',
      });
    } catch {
      pushToast({
        title: isKn ? 'ರಫ್ತು ವಿಫಲವಾಗಿದೆ' : 'Unable to generate export',
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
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
      } catch {
        // Fall through to text share
      }
      await navigator
        .share({
          title: 'Gahariel Business Report',
          text: isKn
            ? 'ಗಹಾರಿಯೆಲ್ ದಾಖಲೆ ಮತ್ತು ವರದಿ ಕೇಂದ್ರದಿಂದ ರಫ್ತು ಮಾಡಲಾಗಿದೆ.'
            : 'Exported from Gahariel Document & Export Centre.',
        })
        .catch(() => undefined);
    } else {
      pushToast({
        title: isKn
          ? 'ಡೌನ್‌ಲೋಡ್ ಮಾಡಿದ ಫೈಲ್ ಅನ್ನು ನಿಮ್ಮ ಫೋನ್‌ನಿಂದ ನೇರವಾಗಿ ಹಂಚಿಕೊಳ್ಳಿ'
          : 'Download the file above and share manually via your device apps.',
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
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#242528] bg-[#242528]/60 px-4 py-2 text-sm text-[#F1EDE6] hover:border-[#C6A477]"
          >
            <ArrowLeft className="h-4 w-4 text-[#C6A477]" />
            <span>{isKn ? 'ಖಾತೆ ಮತ್ತು ಗೌಪ್ಯತೆಗೆ ಹಿಂತಿರುಗಿ' : 'Back to Plan & Privacy'}</span>
          </Link>
          <Button size="md" variant="secondary" className="min-h-[48px]" onClick={speakGuidance}>
            <Volume2 className="mr-2 h-4 w-4 text-[#C6A477]" />
            <span>{isKn ? 'ಧ್ವನಿ ಮಾರ್ಗದರ್ಶನ ಕೇಳಿ' : 'Listen to Guidance'}</span>
          </Button>
        </div>

        <SurfaceCard className="space-y-5 p-5">
          <div>
            <h1 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
              {isKn
                ? 'ಗಹಾರಿಯೆಲ್ ಡೇಟಾ ಸ್ವಾತಂತ್ರ್ಯ — ದಾಖಲೆ ಕೇಂದ್ರ'
                : 'Gahariel Data Freedom — Document & Export Centre'}
            </h1>
            <p className="mt-1 text-sm text-[#929395]">
              {isKn
                ? 'ನಿಮ್ಮ ವ್ಯವಹಾರದ ಎಲ್ಲಾ ಅಧಿಕೃತ ದಾಖಲೆಗಳನ್ನು ಯಾವುದೇ ಹೆಚ್ಚುವರಿ ಶುಲ್ಕವಿಲ್ಲದೆ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ. ಬಾಕಿ ಆಫ್‌ಲೈನ್ ಕರಡುಗಳು ಪ್ರತ್ಯೇಕವಾಗಿರುತ್ತವೆ.'
                : 'Download your authorized business records at zero extra export fee, even after subscription expiry. Pending offline drafts are excluded from authoritative totals.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectField
              label={isKn ? 'ದಾಖಲೆ ವರ್ಗ' : 'Document Category'}
              value={category}
              onChange={(e) => setCategory(e.target.value as ExportCategory)}
              options={[
                {
                  value: 'saturday_accounts',
                  label: isKn ? 'ಶನಿವಾರ ವ್ಯವಹಾರ ಖಾತೆಗಳು' : 'Saturday Business Accounts',
                },
                {
                  value: 'supplier_statement',
                  label: isKn ? 'ಪೂರೈಕೆದಾರರ ಖಾತೆ ವಿವರ' : 'Supplier Account Statement',
                },
                {
                  value: 'purchase_bill',
                  label: isKn ? 'ಖರೀದಿ ಬಿಲ್‌ಗಳು (MaterialPulse)' : 'Purchase Bills (MaterialPulse)',
                },
                {
                  value: 'worker_settlements',
                  label: isKn ? 'ಕಾರ್ಮಿಕರ ವೇತನ ಪಾವತಿಗಳು' : 'Worker Settlements',
                },
                {
                  value: 'customer_receipts',
                  label: isKn ? 'ಗ್ರಾಹಕರ ರಸೀದಿಗಳು' : 'Customer Receipts',
                },
                {
                  value: 'quotations_contracts',
                  label: isKn ? 'ಕೋಟೇಶನ್‌ಗಳು ಮತ್ತು ಒಪ್ಪಂದಗಳು' : 'Quotations & Contracts',
                },
                {
                  value: 'full_business_bundle',
                  label: isKn ? 'ಸಂಪೂರ್ಣ ವ್ಯವಹಾರ ರಫ್ತು' : 'Complete Business Export',
                },
              ]}
            />
            <SelectField
              label={isKn ? 'ಅವಧಿ' : 'Accounting Period'}
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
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
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <InputField
                label={isKn ? 'ಪ್ರಾರಂಭ ದಿನಾಂಕ' : 'Start Date'}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <InputField
                label={isKn ? 'ಅಂತಿಮ ದಿನಾಂಕ' : 'End Date'}
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          )}

          {(projects.length > 0 || suppliers.length > 0 || workers.length > 0) && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {projects.length > 0 && (
                <SelectField
                  label={isKn ? 'ಸೈಟ್ ಫಿಲ್ಟರ್' : 'Site Filter'}
                  value={projectId}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    setOffset(0);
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
                  }}
                  options={[
                    { value: '', label: isKn ? 'ಎಲ್ಲಾ ಕಾರ್ಮಿಕರು' : 'All Workers' },
                    ...workers.map((w) => ({ value: w.id, label: w.displayName })),
                  ]}
                />
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <Button
              size="md"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleDownload('print_html')}
            >
              <FileText className="mr-2 h-4 w-4" />
              <span>{isKn ? 'ಬ್ರೌಸರ್ ಪ್ರಿಂಟ್ / Save as PDF' : 'Print / Save as PDF (Browser)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleDownload('xlsx')}
            >
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              <span>{isKn ? 'Excel (.xlsx)' : 'Excel (.xlsx)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleDownload('csv')}
            >
              <Download className="mr-2 h-4 w-4" />
              <span>{isKn ? 'CSV (Excel-safe)' : 'CSV (Excel-safe)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleDownload('zip')}
            >
              <Download className="mr-2 h-4 w-4" />
              <span>{isKn ? 'ZIP ಆರ್ಕೈವ್' : 'ZIP Archive'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleDownload('json')}
            >
              <Download className="mr-2 h-4 w-4" />
              <span>JSON</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              onClick={() => void handleShare()}
            >
              <Share2 className="mr-2 h-4 w-4" />
              <span>{isKn ? 'ಹಂಚಿಕೊಳ್ಳಿ' : 'Share'}</span>
            </Button>
          </div>
          {batchInfo && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#34363C] bg-[#17181B] px-3 py-2 text-xs text-[#F1EDE6]">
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
      </div>
    </AuthenticatedShell>
  );
}
