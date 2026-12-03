import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ArrowLeft,
  CheckCircle2,
  CopyPlus,
  FileSignature,
  FileSpreadsheet,
  Plus,
  Printer,
  Send,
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
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest, ClientApiError } from '../../lib/apiClient.js';
import {
  formatMilliUnits,
  labelFromCatalog,
  MEASUREMENT_UNITS,
  parseDecimalToMilli,
  parsePercentToBps,
  parseRupeesToPaise,
  todayIsoIst,
} from '../../lib/moneyInput.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const projectsMiniSchema = z.object({
  projects: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      customerId: z.string().nullable().optional(),
    }),
  ),
});

const customersMiniSchema = z.object({
  customers: z.array(z.object({ id: z.string(), displayName: z.string() })),
});

const quoteSummaryRowSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  customerName: z.string().nullable(),
  quoteNumber: z.string(),
  revisionNumber: z.number(),
  status: z.string(),
  validUntil: z.string().nullable(),
  subtotalPaise: z.number(),
  taxPaise: z.number(),
  totalPaise: z.number(),
  version: z.number(),
});

const quoteDetailSchema = z.object({
  quotation: z.object({
    id: z.string(),
    projectId: z.string(),
    customerId: z.string().nullable(),
    quoteNumber: z.string(),
    revisionNumber: z.number(),
    status: z.string(),
    issueDate: z.string().nullable(),
    validUntil: z.string().nullable(),
    workDescription: z.string().nullable(),
    labourChargesPaise: z.number(),
    materialChargesPaise: z.number(),
    subcontractChargesPaise: z.number(),
    discountPaise: z.number(),
    taxMode: z.enum(['none', 'exclusive_flat', 'exclusive_itemized']),
    taxBps: z.number(),
    subtotalPaise: z.number(),
    taxPaise: z.number(),
    totalPaise: z.number(),
    termsExclusions: z.string().nullable(),
    notes: z.string().nullable(),
    estimatedInternalCostPaise: z.number().optional(),
    version: z.number(),
    items: z.array(
      z.object({
        id: z.string(),
        sortOrder: z.number(),
        category: z.string(),
        description: z.string(),
        unit: z.string(),
        quantityMilli: z.number(),
        unitRatePaise: z.number(),
        estimatedCostRatePaise: z.number().optional(),
        taxBps: z.number(),
        lineSubtotalPaise: z.number(),
        lineTaxPaise: z.number(),
        lineTotalPaise: z.number(),
      }),
    ),
  }),
  business: z
    .object({
      name: z.string(),
      legalName: z.string().nullable(),
      city: z.string(),
      state: z.string(),
      gstin: z.string().nullable(),
    })
    .nullable(),
  project: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    siteAddress: z.string(),
    city: z.string(),
  }),
  customer: z
    .object({
      id: z.string(),
      displayName: z.string(),
      phone: z.string().nullable(),
      address: z.string().nullable(),
      city: z.string(),
    })
    .nullable(),
  revisions: z.array(
    z.object({
      id: z.string(),
      revisionNumber: z.number(),
      status: z.string(),
      totalPaise: z.number(),
    }),
  ),
});

const contractSummarySchema = z.object({
  id: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  customerName: z.string().nullable(),
  contractNumber: z.string(),
  contractStage: z.string(),
  title: z.string().nullable(),
  agreedAmountPaise: z.number(),
  acceptanceProvenance: z.string(),
  version: z.number(),
});

const contractDetailSchema = z.object({
  contract: z.object({
    id: z.string(),
    projectId: z.string(),
    customerId: z.string().nullable(),
    sourceQuotationId: z.string().nullable(),
    contractNumber: z.string(),
    currentVersionId: z.string().nullable(),
    contractStage: z.string(),
    title: z.string().nullable(),
    scopeSummary: z.string().nullable(),
    materialResponsibility: z.string().nullable(),
    labourResponsibility: z.string().nullable(),
    exclusions: z.string().nullable(),
    agreedAmountPaise: z.number(),
    startDate: z.string().nullable(),
    targetEndDate: z.string().nullable(),
    termsText: z.string().nullable(),
    acceptanceProvenance: z.string(),
    externalAcceptedByName: z.string().nullable(),
    externalAcceptedAt: z.string().nullable(),
    version: z.number(),
  }),
  project: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    siteAddress: z.string(),
    city: z.string(),
  }),
  business: z
    .object({
      name: z.string(),
      legalName: z.string().nullable(),
      city: z.string(),
      state: z.string(),
    })
    .nullable(),
  customer: z
    .object({
      displayName: z.string(),
      phone: z.string().nullable(),
      address: z.string().nullable(),
      city: z.string(),
    })
    .nullable(),
  versions: z.array(
    z.object({
      id: z.string(),
      versionNumber: z.number(),
      originalValuePaise: z.number(),
      revisedValuePaise: z.number(),
      provenanceStatus: z.string(),
      provenanceNote: z.string().nullable(),
      contentSha256: z.string(),
      createdAt: z.string(),
    }),
  ),
});

interface QuoteDraftLine {
  description: string;
  unit: string;
  quantity: string;
  rateRupees: string;
  costRateRupees: string;
  taxPercent: string;
}

export function ContractorQuotesPage() {
  const { quoteId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<z.infer<typeof quoteSummaryRowSchema>[]>([]);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [customers, setCustomers] = useState<z.infer<typeof customersMiniSchema>['customers']>([]);
  const [detail, setDetail] = useState<z.infer<typeof quoteDetailSchema> | null>(null);

  // Builder state
  const [selectedProjectId, setSelectedProjectId] = useState(searchParams.get('projectId') ?? '');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  const [labourRupees, setLabourRupees] = useState('0');
  const [materialRupees, setMaterialRupees] = useState('0');
  const [subcontractRupees, setSubcontractRupees] = useState('0');
  const [discountRupees, setDiscountRupees] = useState('0');
  const [taxMode, setTaxMode] = useState<'none' | 'exclusive_flat' | 'exclusive_itemized'>('none');
  const [flatTaxPct, setFlatTaxPct] = useState('18');
  const [termsExclusions, setTermsExclusions] = useState(
    'Electrical fittings, sanitary fixtures & municipal approvals excluded unless itemized.',
  );
  const [lines, setLines] = useState<QuoteDraftLine[]>([
    {
      description: 'RCC & Masonry Superstructure',
      unit: 'sqft',
      quantity: '1200',
      rateRupees: '1850',
      costRateRupees: '1500',
      taxPercent: '18',
    },
  ]);
  const [saving, setSaving] = useState(false);

  async function loadList() {
    try {
      const pid = searchParams.get('projectId');
      const [qRes, pRes, cRes] = await Promise.all([
        apiRequest(
          `/api/v1/quotations${pid ? `?projectId=${pid}` : ''}`,
          z.object({ quotations: z.array(quoteSummaryRowSchema) }),
        ),
        apiRequest('/api/v1/projects', projectsMiniSchema),
        apiRequest('/api/v1/customers', customersMiniSchema),
      ]);
      setError(null);
      setQuotes(qRes.data.quotations);
      setProjects(pRes.data.projects);
      setCustomers(cRes.data.customers);
      if (!selectedProjectId && pRes.data.projects[0]) {
        setSelectedProjectId(pRes.data.projects[0].id);
        setSelectedCustomerId(pRes.data.projects[0].customerId ?? '');
      }
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : 'Unable to load quotations.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: string) {
    try {
      const res = await apiRequest(`/api/v1/quotations/${id}`, quoteDetailSchema);
      setError(null);
      setDetail(res.data);
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : 'Unable to load quotation.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (quoteId) {
        return loadDetail(quoteId);
      }
      return loadList();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteId]);

  async function handleCreateQuote(event: FormEvent) {
    event.preventDefault();
    if (!selectedProjectId) {
      pushToast({ title: 'Select a project first.', tone: 'critical' });
      return;
    }

    const parsedItems = [];
    for (const line of lines) {
      const qtyMilli = parseDecimalToMilli(line.quantity);
      const rate = parseRupeesToPaise(line.rateRupees);
      const cost = parseRupeesToPaise(line.costRateRupees);
      const taxBps = parsePercentToBps(line.taxPercent);
      if (qtyMilli === null || rate === null || cost === null || taxBps === null) {
        pushToast({ title: 'Enter valid numeric quantities, rates, and tax %.', tone: 'critical' });
        return;
      }
      parsedItems.push({
        description: line.description.trim(),
        unit: line.unit,
        quantityMilli: qtyMilli,
        unitRatePaise: rate,
        estimatedCostRatePaise: cost,
        taxBps,
      });
    }

    const labourPaise = parseRupeesToPaise(labourRupees);
    const matPaise = parseRupeesToPaise(materialRupees);
    const subPaise = parseRupeesToPaise(subcontractRupees);
    const discPaise = parseRupeesToPaise(discountRupees);
    const flatTaxBps = parsePercentToBps(flatTaxPct);
    if (
      labourPaise === null ||
      matPaise === null ||
      subPaise === null ||
      discPaise === null ||
      flatTaxBps === null
    ) {
      pushToast({ title: 'Check charges, discount, and tax inputs.', tone: 'critical' });
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest(
        `/api/v1/projects/${selectedProjectId}/quotations`,
        z.object({ quotation: z.object({ id: z.string(), quoteNumber: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
            issueDate: todayIsoIst(),
            ...(validUntil ? { validUntil } : {}),
            workDescription: workDescription.trim(),
            items: parsedItems,
            labourChargesPaise: labourPaise,
            materialChargesPaise: matPaise,
            subcontractChargesPaise: subPaise,
            discountPaise: discPaise,
            taxMode,
            taxBps: flatTaxBps,
            termsExclusions: termsExclusions.trim(),
          },
        },
      );
      pushToast({ title: `Quotation ${res.data.quotation.quoteNumber} created`, tone: 'verified' });
      void navigate(`/app/contractor/quotes/${res.data.quotation.id}`);
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to create quotation.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleIssueQuote() {
    if (!detail) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/quotations/${detail.quotation.id}/send`,
        z.object({ status: z.string() }),
        { method: 'POST', csrfToken, body: {} },
      );
      pushToast({ title: 'Quotation issued & locked against silent edits', tone: 'verified' });
      await loadDetail(detail.quotation.id);
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to issue quotation.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateRevision() {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await apiRequest(
        `/api/v1/quotations/${detail.quotation.id}/revise`,
        z.object({ quotationId: z.string(), revisionNumber: z.number() }),
        { method: 'POST', csrfToken, body: {} },
      );
      pushToast({ title: `Revision v${res.data.revisionNumber} draft created`, tone: 'verified' });
      void navigate(`/app/contractor/quotes/${res.data.quotationId}`);
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to revise quotation.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  if (quoteId) {
    return (
      <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
        <div className="space-y-6">
          <ContractorSubNav locale={locale} />
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/app/contractor/quotes"
              className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[#C6A477] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ಕೊಟೇಷನ್ ಪಟ್ಟಿ' : 'All Quotations'}</span>
            </Link>
            {detail ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => window.print()}
                >
                  {locale === 'kn' ? 'ಪ್ರಿಂಟ್ / PDF' : 'Print Quotation'}
                </Button>
                {detail.quotation.status === 'draft' ? (
                  <Button
                    type="button"
                    loading={saving}
                    leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleIssueQuote()}
                  >
                    {locale === 'kn' ? 'ಕೊಟೇಷನ್ ಬಿಡುಗಡೆ ಮಾಡಿ' : 'Issue Quotation'}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  loading={saving}
                  leftIcon={<CopyPlus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleCreateRevision()}
                >
                  {locale === 'kn' ? 'ಹೊಸ ಆವೃತ್ತಿ (Revision)' : 'Create New Revision'}
                </Button>
                <Link
                  to={`/app/contractor/contracts?projectId=${detail.project.id}&quoteId=${detail.quotation.id}`}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[#C6A477] bg-[#17181B] px-4 py-2 text-sm font-semibold text-[#F1EDE6] hover:bg-[#242528]"
                >
                  <FileSignature className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಒಪ್ಪಂದ ರಚಿಸಿ' : 'Draft SmartContract v1'}</span>
                </Link>
              </div>
            ) : null}
          </div>

          {loading ? (
            <LoadingState label={t.statusPage.loadingLabel} />
          ) : error || !detail ? (
            <StatusIndicator tone="critical" label={error ?? 'Quotation not found'} />
          ) : (
            <>
              {/* Printable Quotation Sheet (High-Contrast Pearl Ivory / White Print Safe) */}
              <article className="print-sheet rounded-[8px] border border-[rgba(198,164,119,0.35)] bg-[#F1EDE6] p-6 text-[#101113] sm:p-8">
                <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#101113]/20 pb-5">
                  <div>
                    <p className="text-xs font-bold tracking-widest text-[#6E522B] uppercase">
                      CONSTRUCTION QUOTATION ·{' '}
                      {detail.quotation.taxMode === 'none'
                        ? 'NON-TAX ESTIMATE'
                        : 'TAX-EXCLUSIVE ESTIMATE'}
                    </p>
                    <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#101113]">
                      {detail.business?.legalName ||
                        detail.business?.name ||
                        'Nirmaan Nexus Contractor'}
                    </h1>
                    <p className="text-sm text-[#242528]">
                      {detail.business?.city}, {detail.business?.state}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-bold text-[#101113]">
                      {detail.quotation.quoteNumber} · Rev v{detail.quotation.revisionNumber}
                    </p>
                    <p className="text-sm text-[#242528]">
                      Status: {humanizeStatus(detail.quotation.status, 'en').label}
                    </p>
                    {detail.quotation.issueDate ? (
                      <p className="text-xs text-[#242528]">Issued: {detail.quotation.issueDate}</p>
                    ) : null}
                    {detail.quotation.validUntil ? (
                      <p className="text-xs text-[#242528]">
                        Valid until: {detail.quotation.validUntil}
                      </p>
                    ) : null}
                  </div>
                </header>

                <div className="mt-5 grid grid-cols-1 gap-4 border-b border-[#101113]/15 pb-5 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-bold text-[#6E522B] uppercase">Prepared For</p>
                    <p className="mt-1 font-semibold">
                      {detail.customer?.displayName ?? 'Site Client'}
                    </p>
                    {detail.customer?.phone ? (
                      <p className="text-sm">{detail.customer.phone}</p>
                    ) : null}
                    {detail.customer?.address ? (
                      <p className="text-sm">{detail.customer.address}</p>
                    ) : null}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#6E522B] uppercase">Construction Site</p>
                    <p className="mt-1 font-semibold">
                      {detail.project.name} ({detail.project.code})
                    </p>
                    <p className="text-sm">
                      {detail.project.siteAddress}, {detail.project.city}
                    </p>
                  </div>
                </div>

                {detail.quotation.workDescription ? (
                  <p className="mt-4 text-sm leading-relaxed text-[#242528]">
                    <strong>Scope Overview:</strong> {detail.quotation.workDescription}
                  </p>
                ) : null}

                <div className="mt-5 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b-2 border-[#101113]/30 text-xs uppercase">
                        <th className="py-2 pr-3">#</th>
                        <th className="py-2 pr-3">Work Item</th>
                        <th className="py-2 pr-3 text-right">Qty</th>
                        <th className="py-2 pr-3">Unit</th>
                        <th className="py-2 pr-3 text-right">Rate</th>
                        <th className="py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#101113]/12">
                      {detail.quotation.items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 pr-3 font-mono">{item.sortOrder}</td>
                          <td className="py-2.5 pr-3">{item.description}</td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {formatMilliUnits(item.quantityMilli)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {labelFromCatalog(MEASUREMENT_UNITS, item.unit, 'en')}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            <MoneyAmount paise={item.unitRatePaise} />
                          </td>
                          <td className="py-2.5 text-right font-semibold tabular-nums">
                            <MoneyAmount paise={item.lineSubtotalPaise} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-6 flex flex-col items-end gap-1 border-t border-[#101113]/20 pt-4 text-sm tabular-nums">
                  {detail.quotation.labourChargesPaise > 0 ? (
                    <p>
                      Labour Charges: <MoneyAmount paise={detail.quotation.labourChargesPaise} />
                    </p>
                  ) : null}
                  {detail.quotation.materialChargesPaise > 0 ? (
                    <p>
                      Material Charges:{' '}
                      <MoneyAmount paise={detail.quotation.materialChargesPaise} />
                    </p>
                  ) : null}
                  {detail.quotation.subcontractChargesPaise > 0 ? (
                    <p>
                      Subcontract Work:{' '}
                      <MoneyAmount paise={detail.quotation.subcontractChargesPaise} />
                    </p>
                  ) : null}
                  {detail.quotation.discountPaise > 0 ? (
                    <p>
                      Discount: -<MoneyAmount paise={detail.quotation.discountPaise} />
                    </p>
                  ) : null}
                  <p>
                    Taxable Subtotal: <MoneyAmount paise={detail.quotation.subtotalPaise} />
                  </p>
                  <p>
                    Configured Tax (
                    {detail.quotation.taxMode === 'none'
                      ? 'None'
                      : `${detail.quotation.taxBps / 100}%`}
                    ): <MoneyAmount paise={detail.quotation.taxPaise} />
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold">
                    Total Estimate: <MoneyAmount paise={detail.quotation.totalPaise} />
                  </p>
                </div>

                {detail.quotation.termsExclusions ? (
                  <p className="mt-5 border-t border-[#101113]/15 pt-3 text-xs text-[#242528]">
                    <strong>Terms & Exclusions:</strong> {detail.quotation.termsExclusions}
                  </p>
                ) : null}
                <p className="mt-2 text-[11px] text-[#4c4d50]">
                  Estimate notice: This commercial quotation is for scope alignment and is not a
                  statutory GST tax invoice.
                </p>
              </article>

              {typeof detail.quotation.estimatedInternalCostPaise === 'number' ? (
                <SurfaceCard className="no-print">
                  <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                    Contractor-Only Internal Cost Estimate (Hidden from Print & Client Views)
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    <MoneyAmount paise={detail.quotation.estimatedInternalCostPaise} />
                  </p>
                </SurfaceCard>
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
        <div className="border-b border-[rgba(198,164,119,0.2)] pb-4">
          <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
            {locale === 'kn' ? 'ಕೊಟೇಷನ್ ಮತ್ತು ಅಂದಾಜು' : 'Quote Intelligence'}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಕೊಟೇಷನ್‌ಗಳು' : 'Itemized Quotations'}
          </h1>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : quotes.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಇನ್ನೂ ಕೊಟೇಷನ್ ಇಲ್ಲ' : 'No quotations drafted yet'}
            description={
              locale === 'kn'
                ? 'ಮೊದಲ ಐಟಂವಾರು ಕೊಟೇಷನ್ ಅನ್ನು ಕೆಳಗೆ ರಚಿಸಿ.'
                : 'Build an itemized estimate below with manual construction rates.'
            }
          />
        ) : (
          <DataTable
            caption="Quotations"
            rows={quotes}
            rowKey={(r) => r.id}
            emptyLabel="No quotes"
            columns={[
              {
                key: 'num',
                header: 'Quote #',
                render: (r) => (
                  <Link
                    to={`/app/contractor/quotes/${r.id}`}
                    className="font-mono font-semibold text-[#C6A477] hover:underline"
                  >
                    {r.quoteNumber} v{r.revisionNumber}
                  </Link>
                ),
              },
              { key: 'project', header: 'Site', render: (r) => r.projectName },
              {
                key: 'total',
                header: 'Total',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.totalPaise} />,
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
            ]}
          />
        )}

        <SurfaceCard elevated>
          <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಹೊಸ ಕೊಟೇಷನ್ ರಚಿಸಿ' : 'Create Itemized Quotation'}
          </h2>
          <form onSubmit={(e) => void handleCreateQuote(e)} className="mt-4 space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField
                label="Construction Site"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                required
              />
              <SelectField
                label="Customer (optional)"
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                options={[
                  { value: '', label: 'Use site default / none' },
                  ...customers.map((c) => ({ value: c.id, label: c.displayName })),
                ]}
              />
              <InputField
                label="Valid Until"
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            </div>

            <InputField
              label="Work Description"
              placeholder="G+1 residential civil & finishing scope"
              value={workDescription}
              onChange={(e) => setWorkDescription(e.target.value)}
              required
            />

            <div className="space-y-3 rounded-[6px] border border-[rgba(241,237,230,0.14)] bg-[#101113] p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[#F1EDE6]">Itemized Estimates</p>
                <Button
                  type="button"
                  size="md"
                  variant="secondary"
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      {
                        description: '',
                        unit: 'sqft',
                        quantity: '100',
                        rateRupees: '0',
                        costRateRupees: '0',
                        taxPercent: '0',
                      },
                    ])
                  }
                >
                  Add Line
                </Button>
              </div>
              {lines.map((line, index) => (
                <div
                  key={index}
                  className="grid grid-cols-1 gap-3 border-t border-[rgba(241,237,230,0.08)] pt-3 sm:grid-cols-6"
                >
                  <div className="sm:col-span-2">
                    <InputField
                      label={`Item ${index + 1} description`}
                      value={line.description}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === index ? { ...l, description: e.target.value } : l,
                          ),
                        )
                      }
                      required
                    />
                  </div>
                  <SelectField
                    label="Unit"
                    value={line.unit}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === index ? { ...l, unit: e.target.value } : l)),
                      )
                    }
                    options={MEASUREMENT_UNITS.map((u) => ({ value: u.value, label: u[locale] }))}
                  />
                  <InputField
                    label="Qty"
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === index ? { ...l, quantity: e.target.value } : l)),
                      )
                    }
                  />
                  <InputField
                    label="Quote Rate (₹)"
                    inputMode="decimal"
                    value={line.rateRupees}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === index ? { ...l, rateRupees: e.target.value } : l,
                        ),
                      )
                    }
                  />
                  <div className="flex items-end gap-2">
                    <InputField
                      label="Internal Cost (₹)"
                      inputMode="decimal"
                      value={line.costRateRupees}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === index ? { ...l, costRateRupees: e.target.value } : l,
                          ),
                        )
                      }
                    />
                    {lines.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={`Remove line ${index + 1}`}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                      >
                        <Trash2 className="h-4 w-4 text-[#B54B4B]" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
              <InputField
                label="Labour Charges (₹)"
                inputMode="decimal"
                value={labourRupees}
                onChange={(e) => setLabourRupees(e.target.value)}
              />
              <InputField
                label="Material Charges (₹)"
                inputMode="decimal"
                value={materialRupees}
                onChange={(e) => setMaterialRupees(e.target.value)}
              />
              <InputField
                label="Subcontract (₹)"
                inputMode="decimal"
                value={subcontractRupees}
                onChange={(e) => setSubcontractRupees(e.target.value)}
              />
              <InputField
                label="Discount (₹)"
                inputMode="decimal"
                value={discountRupees}
                onChange={(e) => setDiscountRupees(e.target.value)}
              />
              <SelectField
                label="Tax Mode"
                value={taxMode}
                onChange={(e) =>
                  setTaxMode(e.target.value as 'none' | 'exclusive_flat' | 'exclusive_itemized')
                }
                options={[
                  { value: 'none', label: 'No tax added' },
                  { value: 'exclusive_flat', label: 'Flat % GST on net' },
                  { value: 'exclusive_itemized', label: 'Item-wise % GST' },
                ]}
              />
            </div>

            {taxMode === 'exclusive_flat' ? (
              <InputField
                label="Flat Tax Rate (%)"
                inputMode="decimal"
                value={flatTaxPct}
                onChange={(e) => setFlatTaxPct(e.target.value)}
              />
            ) : null}

            <InputField
              label="Terms & Exclusions"
              value={termsExclusions}
              onChange={(e) => setTermsExclusions(e.target.value)}
            />

            <Button
              type="submit"
              loading={saving}
              leftIcon={<FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}
            >
              Calculate & Save Quotation Draft
            </Button>
          </form>
        </SurfaceCard>
      </div>
    </AuthenticatedShell>
  );
}

export function ContractorContractsPage() {
  const { contractId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [contracts, setContracts] = useState<z.infer<typeof contractSummarySchema>[]>([]);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [quotes, setQuotes] = useState<z.infer<typeof quoteSummaryRowSchema>[]>([]);
  const [detail, setDetail] = useState<z.infer<typeof contractDetailSchema> | null>(null);

  // Create form
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
  const [sourceQuoteId, setSourceQuoteId] = useState(searchParams.get('quoteId') ?? '');
  const [title, setTitle] = useState('Residential Construction Agreement');
  const [scopeSummary, setScopeSummary] = useState('');
  const [materialResp, setMaterialResp] = useState(
    'Contractor supplies structural steel, cement, sand & bricks.',
  );
  const [labourResp, setLabourResp] = useState(
    'Contractor manages masonry, centring & site supervision.',
  );
  const [exclusions, setExclusions] = useState(
    'BWSSB/BESCOM statutory deposits & interior woodwork excluded.',
  );
  const [agreedRupees, setAgreedRupees] = useState('');
  const [termsText, setTermsText] = useState(
    'Payments follow stage completion milestones. Any scope addition or reduction requires explicit written revision.',
  );
  const [extAcceptedBy, setExtAcceptedBy] = useState('');
  const [extAcceptedAt, setExtAcceptedAt] = useState(todayIsoIst());
  const [extProvenance, setExtProvenance] = useState<
    'externally_agreed_signed_copy' | 'externally_agreed_verbal_confirmation'
  >('externally_agreed_signed_copy');
  const [saving, setSaving] = useState(false);

  async function loadList() {
    try {
      const pid = searchParams.get('projectId');
      const [cRes, pRes, qRes] = await Promise.all([
        apiRequest(
          `/api/v1/contracts${pid ? `?projectId=${pid}` : ''}`,
          z.object({ contracts: z.array(contractSummarySchema) }),
        ),
        apiRequest('/api/v1/projects', projectsMiniSchema),
        apiRequest('/api/v1/quotations', z.object({ quotations: z.array(quoteSummaryRowSchema) })),
      ]);
      setError(null);
      setContracts(cRes.data.contracts);
      setProjects(pRes.data.projects);
      setQuotes(qRes.data.quotations);
      if (!projectId && pRes.data.projects[0]) setProjectId(pRes.data.projects[0].id);
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : 'Unable to load agreements.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: string) {
    try {
      const res = await apiRequest(`/api/v1/contracts/${id}`, contractDetailSchema);
      setError(null);
      setDetail(res.data);
      setExtAcceptedBy(res.data.customer?.displayName ?? '');
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : 'Unable to load agreement.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (contractId) {
        return loadDetail(contractId);
      }
      return loadList();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractId]);

  async function handleCreateContract(event: FormEvent) {
    event.preventDefault();
    if (!projectId) {
      pushToast({ title: 'Select a project first.', tone: 'critical' });
      return;
    }
    const manualPaise = agreedRupees.trim() ? parseRupeesToPaise(agreedRupees) : undefined;
    if (manualPaise === null) {
      pushToast({ title: 'Enter valid agreed amount in Rupees.', tone: 'critical' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest(
        `/api/v1/projects/${projectId}/contracts`,
        z.object({ contract: z.object({ id: z.string(), contractNumber: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            ...(sourceQuoteId ? { sourceQuotationId: sourceQuoteId } : {}),
            title: title.trim(),
            scopeSummary: scopeSummary.trim(),
            materialResponsibility: materialResp.trim(),
            labourResponsibility: labourResp.trim(),
            exclusions: exclusions.trim(),
            ...(manualPaise ? { agreedAmountPaise: manualPaise } : {}),
            termsText: termsText.trim(),
          },
        },
      );
      pushToast({
        title: `Draft agreement ${res.data.contract.contractNumber} prepared`,
        tone: 'verified',
      });
      void navigate(`/app/contractor/contracts/${res.data.contract.id}`);
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to create agreement draft.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleFinalize(action: 'issue' | 'record_external_agreement') {
    if (!detail) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/contracts/${detail.contract.id}/finalize`,
        z.object({ versionNumber: z.number(), contentSha256: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: detail.contract.version,
            action,
            ...(action === 'record_external_agreement'
              ? {
                  provenance: extProvenance,
                  externalAcceptedByName: extAcceptedBy.trim(),
                  externalAcceptedAt: extAcceptedAt,
                }
              : {}),
          },
        },
      );
      pushToast({
        title:
          action === 'issue'
            ? 'SmartContract v1 issued (append-only version locked)'
            : 'External agreement provenance recorded & v1 locked',
        tone: 'verified',
      });
      await loadDetail(detail.contract.id);
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to finalize agreement.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  if (contractId) {
    return (
      <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
        <div className="space-y-6">
          <ContractorSubNav locale={locale} />
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/app/contractor/contracts"
              className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[#C6A477] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>All Agreements</span>
            </Link>
            <Button
              type="button"
              variant="secondary"
              leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              Print Agreement Summary
            </Button>
          </div>

          {loading ? (
            <LoadingState label={t.statusPage.loadingLabel} />
          ) : error || !detail ? (
            <StatusIndicator tone="critical" label={error ?? 'Agreement not found'} />
          ) : (
            <>
              <article className="print-sheet rounded-[8px] border border-[rgba(198,164,119,0.35)] bg-[#F1EDE6] p-6 text-[#101113] sm:p-8">
                <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#101113]/20 pb-4">
                  <div>
                    <p className="text-xs font-bold tracking-widest text-[#6E522B] uppercase">
                      SMARTCONTRACT V1 · RECORDED WORK SCOPE
                    </p>
                    <h1 className="mt-1 font-editorial text-3xl font-semibold">
                      {detail.contract.title ?? detail.contract.contractNumber}
                    </h1>
                    <p className="text-sm text-[#242528]">
                      {detail.business?.name} · {detail.project.name} ({detail.project.code})
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-bold">{detail.contract.contractNumber}</p>
                    <p className="font-editorial text-2xl font-bold">
                      <MoneyAmount paise={detail.contract.agreedAmountPaise} />
                    </p>
                    <p className="text-xs font-semibold text-[#6E522B]">
                      {humanizeStatus(detail.contract.contractStage, 'en').label}
                    </p>
                  </div>
                </header>

                <div className="mt-4 space-y-3 text-sm leading-relaxed">
                  <p>
                    <strong>Scope:</strong> {detail.contract.scopeSummary}
                  </p>
                  <p>
                    <strong>Materials:</strong> {detail.contract.materialResponsibility}
                  </p>
                  <p>
                    <strong>Labour & Execution:</strong> {detail.contract.labourResponsibility}
                  </p>
                  {detail.contract.exclusions ? (
                    <p>
                      <strong>Exclusions:</strong> {detail.contract.exclusions}
                    </p>
                  ) : null}
                  <p>
                    <strong>Terms:</strong> {detail.contract.termsText}
                  </p>
                  <p className="rounded-[4px] border border-[#101113]/20 bg-white/60 p-3 text-xs">
                    <strong>Acceptance Provenance:</strong>{' '}
                    {detail.contract.acceptanceProvenance === 'pending'
                      ? 'Pending explicit homeowner agreement (never assumed accepted automatically).'
                      : `${detail.contract.acceptanceProvenance.replace(/_/g, ' ')} — confirmed with ${detail.contract.externalAcceptedByName ?? 'homeowner'} on ${detail.contract.externalAcceptedAt ?? ''}. Commercial record only; legal compliance depends on external signed documentation.`}
                  </p>
                </div>
              </article>

              {detail.contract.contractStage === 'draft' ||
              detail.contract.contractStage === 'issued' ? (
                <SurfaceCard className="no-print">
                  <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                    Issue or Record External Customer Agreement
                  </h2>
                  <div className="mt-4 space-y-4">
                    {detail.contract.contractStage === 'draft' ? (
                      <Button
                        type="button"
                        loading={saving}
                        leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => void handleFinalize('issue')}
                      >
                        Issue Agreement v1 (Lock Terms)
                      </Button>
                    ) : null}

                    <div className="grid grid-cols-1 gap-3 border-t border-[rgba(241,237,230,0.12)] pt-4 sm:grid-cols-3">
                      <SelectField
                        label="External Provenance"
                        value={extProvenance}
                        onChange={(e) =>
                          setExtProvenance(
                            e.target.value as
                              | 'externally_agreed_signed_copy'
                              | 'externally_agreed_verbal_confirmation',
                          )
                        }
                        options={[
                          {
                            value: 'externally_agreed_signed_copy',
                            label: 'Physical signed paper copy',
                          },
                          {
                            value: 'externally_agreed_verbal_confirmation',
                            label: 'Recorded phone / site confirmation',
                          },
                        ]}
                      />
                      <InputField
                        label="Confirmed By (Customer Name)"
                        value={extAcceptedBy}
                        onChange={(e) => setExtAcceptedBy(e.target.value)}
                      />
                      <InputField
                        label="Agreement Date"
                        type="date"
                        value={extAcceptedAt}
                        onChange={(e) => setExtAcceptedAt(e.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={saving}
                      leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => void handleFinalize('record_external_agreement')}
                    >
                      Record External Customer Agreement
                    </Button>
                  </div>
                </SurfaceCard>
              ) : null}

              <SurfaceCard className="no-print">
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  Immutable Agreement Version History
                </h2>
                {detail.versions.length === 0 ? (
                  <p className="mt-2 text-sm text-[#929395]">
                    Draft agreement — v1 cryptographic snapshot is created when issued or recorded.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {detail.versions.map((v) => (
                      <li
                        key={v.id}
                        className="rounded-[6px] border border-[rgba(198,164,119,0.25)] bg-[#101113] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#F1EDE6]">
                            Version v{v.versionNumber} · <MoneyAmount paise={v.revisedValuePaise} />
                          </span>
                          <span className="font-mono text-xs text-[#C6A477]">
                            SHA-256: {v.contentSha256.slice(0, 16)}…
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#929395]">{v.provenanceNote}</p>
                      </li>
                    ))}
                  </ul>
                )}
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
        <div className="border-b border-[rgba(198,164,119,0.2)] pb-4">
          <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
            SmartContract v1 Vault
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಒಪ್ಪಂದಗಳು' : 'Construction Agreements'}
          </h1>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : contracts.length === 0 ? (
          <EmptyState
            title="No construction agreements yet"
            description="Generate an agreement draft from an eligible quotation or prepare one directly below."
          />
        ) : (
          <DataTable
            caption="Agreements"
            rows={contracts}
            rowKey={(r) => r.id}
            emptyLabel="No agreements"
            columns={[
              {
                key: 'num',
                header: 'Agreement #',
                render: (r) => (
                  <Link
                    to={`/app/contractor/contracts/${r.id}`}
                    className="font-mono font-semibold text-[#C6A477] hover:underline"
                  >
                    {r.contractNumber}
                  </Link>
                ),
              },
              { key: 'title', header: 'Title', render: (r) => r.title ?? r.projectName },
              {
                key: 'amount',
                header: 'Agreed Value',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.agreedAmountPaise} />,
              },
              {
                key: 'stage',
                header: 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.contractStage, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
            ]}
          />
        )}

        <SurfaceCard elevated>
          <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
            Draft SmartContract v1
          </h2>
          <form
            onSubmit={(e) => void handleCreateContract(e)}
            className="mt-4 space-y-4"
            noValidate
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField
                label="Site"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                required
              />
              <SelectField
                label="Source Quotation (optional)"
                value={sourceQuoteId}
                onChange={(e) => setSourceQuoteId(e.target.value)}
                options={[
                  { value: '', label: 'None (enter amount manually)' },
                  ...quotes
                    .filter((q) => !projectId || q.projectId === projectId)
                    .map((q) => ({
                      value: q.id,
                      label: `${q.quoteNumber} v${q.revisionNumber}`,
                    })),
                ]}
              />
              <InputField
                label="Agreed Amount (₹, optional if quote linked)"
                inputMode="decimal"
                value={agreedRupees}
                onChange={(e) => setAgreedRupees(e.target.value)}
              />
            </div>
            <InputField
              label="Agreement Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <InputField
              label="Agreed Work Scope"
              placeholder="Structural civil construction, plastering, flooring & waterproofing"
              value={scopeSummary}
              onChange={(e) => setScopeSummary(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <InputField
                label="Material Responsibilities"
                value={materialResp}
                onChange={(e) => setMaterialResp(e.target.value)}
                required
              />
              <InputField
                label="Labour Responsibilities"
                value={labourResp}
                onChange={(e) => setLabourResp(e.target.value)}
                required
              />
            </div>
            <InputField
              label="Exclusions"
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
            />
            <InputField
              label="Contractor Terms"
              value={termsText}
              onChange={(e) => setTermsText(e.target.value)}
              required
            />
            <Button
              type="submit"
              loading={saving}
              leftIcon={<FileSignature className="h-4 w-4" aria-hidden="true" />}
            >
              Create Agreement Draft
            </Button>
          </form>
        </SurfaceCard>
      </div>
    </AuthenticatedShell>
  );
}
