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
  Drawer,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { apiRequest } from '../../lib/apiClient.js';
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
import {
  ContractorStudioBidsPanel,
  templatesListSchema,
  type DocumentTemplateItem,
} from './ContractorStudioBidsPanel.js';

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
  const [quoteSheetOpen, setQuoteSheetOpen] = useState(false);
  const [quotes, setQuotes] = useState<z.infer<typeof quoteSummaryRowSchema>[]>([]);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [customers, setCustomers] = useState<z.infer<typeof customersMiniSchema>['customers']>([]);
  const [templates, setTemplates] = useState<DocumentTemplateItem[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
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
    locale === 'kn'
      ? 'ಪ್ರತ್ಯೇಕವಾಗಿ ನಮೂದಿಸದ ಹೊರತು ಎಲೆಕ್ಟ್ರಿಕಲ್ ಫಿಟ್ಟಿಂಗ್‌ಗಳು, ಸ್ಯಾನಿಟರಿ ಸಾಮಗ್ರಿ ಮತ್ತು ಸರ್ಕಾರಿ ಅನುಮತಿ ಶುಲ್ಕಗಳು ಹೊರತುಪಡಿಸಲಾಗಿದೆ.'
      : 'Electrical fittings, sanitary fixtures & municipal approvals excluded unless itemized.',
  );
  const [lines, setLines] = useState<QuoteDraftLine[]>([
    {
      description: locale === 'kn' ? 'ಆರ್‌ಸಿಸಿ ಮತ್ತು ಕಟ್ಟಡ ಗೋಡೆ ಕೆಲಸ' : 'RCC & Masonry Superstructure',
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
      const [qRes, pRes, cRes, tRes] = await Promise.all([
        apiRequest(
          `/api/v1/quotations${pid ? `?projectId=${pid}` : ''}`,
          z.object({ quotations: z.array(quoteSummaryRowSchema) }),
        ),
        apiRequest('/api/v1/projects', projectsMiniSchema),
        apiRequest('/api/v1/customers', customersMiniSchema),
        apiRequest('/api/v1/document-templates', templatesListSchema).catch(() => ({
          data: { presets: [], templates: [] },
        })),
      ]);
      setError(null);
      setQuotes(qRes.data.quotations);
      setProjects(pRes.data.projects);
      setCustomers(cRes.data.customers);
      setTemplates(tRes.data.templates);
      if (!selectedProjectId && pRes.data.projects[0]) {
        setSelectedProjectId(pRes.data.projects[0].id);
        setSelectedCustomerId(pRes.data.projects[0].customerId ?? '');
      }
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load quotations.',
          'ಕೊಟೇಷನ್‌ಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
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
      setError(
        localizeApiError(err, locale, 'Unable to load quotation.', 'ಕೊಟೇಷನ್ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      );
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
      pushToast({
        title: 'Select a project first.',
        titleKn: 'ಮೊದಲು ಸೈಟ್ ಆಯ್ಕೆ ಮಾಡಿ.',
        tone: 'critical',
      });
      return;
    }

    const parsedItems = [];
    for (const line of lines) {
      const qtyMilli = parseDecimalToMilli(line.quantity);
      const rate = parseRupeesToPaise(line.rateRupees);
      const cost = parseRupeesToPaise(line.costRateRupees);
      const taxBps = parsePercentToBps(line.taxPercent);
      if (qtyMilli === null || rate === null || cost === null || taxBps === null) {
        pushToast({
          title: 'Enter valid numeric quantities, rates, and tax %.',
          titleKn: 'ಮಾನ್ಯ ಪ್ರಮಾಣ, ದರ ಮತ್ತು ತೆರಿಗೆ ಶೇಕಡಾವಾರು ನಮೂದಿಸಿ.',
          tone: 'critical',
        });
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
      pushToast({
        title: 'Check charges, discount, and tax inputs.',
        titleKn: 'ವೆಚ್ಚಗಳು, ರಿಯಾಯಿತಿ ಮತ್ತು ತೆರಿಗೆ ನಮೂದುಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
        tone: 'critical',
      });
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
            ...(selectedTemplateId ? { templateId: selectedTemplateId } : {}),
            termsExclusions: termsExclusions.trim(),
          },
        },
      );
      pushToast({
        title: `Quotation ${res.data.quotation.quoteNumber} created`,
        titleKn: `ಕೊಟೇಷನ್ ${res.data.quotation.quoteNumber} ರಚಿಸಲಾಗಿದೆ`,
        tone: 'verified',
      });
      setQuoteSheetOpen(false);
      void navigate(`/app/contractor/quotes/${res.data.quotation.id}`);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to create quotation.', 'ಕೊಟೇಷನ್ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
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
      pushToast({
        title: 'Quotation issued & locked against silent edits',
        titleKn: 'ಕೊಟೇಷನ್ ಬಿಡುಗಡೆ ಮಾಡಿ ಲಾಕ್ ಮಾಡಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadDetail(detail.quotation.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to issue quotation.',
          'ಕೊಟೇಷನ್ ಬಿಡುಗಡೆ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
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
      pushToast({
        title: `Revision v${res.data.revisionNumber} draft created`,
        titleKn: `ಪರಿಷ್ಕೃತ ಕರಡು v${res.data.revisionNumber} ರಚಿಸಲಾಗಿದೆ`,
        tone: 'verified',
      });
      void navigate(`/app/contractor/quotes/${res.data.quotationId}`);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to revise quotation.', 'ಕೊಟೇಷನ್ ಪರಿಷ್ಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleConvertAcceptedQuoteToContract() {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await apiRequest(
        `/api/v1/quotations/${detail.quotation.id}/convert-to-contract`,
        z.object({ contract: z.object({ id: z.string() }), alreadyConverted: z.boolean() }),
        {
          method: 'POST',
          csrfToken,
          body: { finalizeImmediately: true },
        },
      );
      pushToast({
        title: 'SmartContract v1 created & activated',
        titleKn: 'ಸ್ಮಾರ್ಟ್ ಒಪ್ಪಂದ v1 ರಚಿಸಿ ಸಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      void navigate(`/app/contractor/contracts/${res.data.contract.id}`);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to convert quotation to contract.',
          'ಕೊಟೇಷನ್‌ನಿಂದ ಒಪ್ಪಂದ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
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
              className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[var(--gh-accent)] hover:underline"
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
                {detail.quotation.status === 'customer_approved' ? (
                  <Button
                    type="button"
                    loading={saving}
                    leftIcon={<FileSignature className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleConvertAcceptedQuoteToContract()}
                  >
                    {locale === 'kn' ? 'SmartContract v1 ಸಕ್ರಿಯಗೊಳಿಸಿ' : 'Activate SmartContract v1'}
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
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                >
                  <FileSignature className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಒಪ್ಪಂದ ರಚಿಸಿ' : 'Draft SmartContract v1'}</span>
                </Link>
              </div>
            ) : null}
          </div>

          {loading ? (
            <LoadingState label={t.statusPage.loadingLabel} />
          ) : error || !detail ? (
            <StatusIndicator
              tone="critical"
              label={error ?? (locale === 'kn' ? 'ಕೊಟೇಷನ್ ಕಂಡುಬಂದಿಲ್ಲ' : 'Quotation not found')}
            />
          ) : (
            <>
              {/* Printable Quotation Sheet (High-Contrast Pearl Ivory / White Print Safe) */}
              <article className="print-sheet rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[#F1EDE6] p-6 text-[var(--gh-ink)] sm:p-8">
                <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--gh-hairline-strong)] pb-5">
                  <div>
                    <p className="text-xs font-bold tracking-widest text-[#6E522B] uppercase">
                      {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಕೊಟೇಷನ್' : 'CONSTRUCTION QUOTATION'} ·{' '}
                      {detail.quotation.taxMode === 'none'
                        ? locale === 'kn'
                          ? 'ತೆರಿಗೆ ರಹಿತ ಅಂದಾಜು'
                          : 'NON-TAX ESTIMATE'
                        : locale === 'kn'
                          ? 'ತೆರಿಗೆ-ಬಾಹ್ಯ ಅಂದಾಜು'
                          : 'TAX-EXCLUSIVE ESTIMATE'}
                    </p>
                    <h1 className="mt-1 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
                      {detail.business?.legalName ||
                        detail.business?.name ||
                        (locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ ಗುತ್ತಿಗೆದಾರ' : 'Gahariel Contractor')}
                    </h1>
                    <p className="text-sm text-[var(--gh-ink)]">
                      {detail.business?.city}, {detail.business?.state}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-bold text-[var(--gh-ink)]">
                      {detail.quotation.quoteNumber} · {locale === 'kn' ? 'ಆವೃತ್ತಿ' : 'Rev'} v
                      {detail.quotation.revisionNumber}
                    </p>
                    <p className="text-sm text-[var(--gh-ink)]">
                      {locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status'}:{' '}
                      {humanizeStatus(detail.quotation.status, locale).label}
                    </p>
                    {detail.quotation.issueDate ? (
                      <p className="text-xs text-[var(--gh-ink)]">
                        {locale === 'kn' ? 'ದಿನಾಂಕ' : 'Issued'}:{' '}
                        {formatIndiaDate(detail.quotation.issueDate, locale)}
                      </p>
                    ) : null}
                    {detail.quotation.validUntil ? (
                      <p className="text-xs text-[var(--gh-ink)]">
                        {locale === 'kn' ? 'ಮಾನ್ಯತೆ' : 'Valid until'}:{' '}
                        {formatIndiaDate(detail.quotation.validUntil, locale)}
                      </p>
                    ) : null}
                  </div>
                </header>

                <div className="mt-5 grid grid-cols-1 gap-4 border-b border-[var(--gh-hairline-strong)] pb-5 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-bold text-[#6E522B] uppercase">
                      {locale === 'kn' ? 'ಯಾರಿಗಾಗಿ' : 'Prepared For'}
                    </p>
                    <p className="mt-1 font-semibold">
                      {detail.customer?.displayName ??
                        (locale === 'kn' ? 'ಸೈಟ್ ಗ್ರಾಹಕರು' : 'Site Client')}
                    </p>
                    {detail.customer?.phone ? (
                      <p className="text-sm">{detail.customer.phone}</p>
                    ) : null}
                    {detail.customer?.address ? (
                      <p className="text-sm">{detail.customer.address}</p>
                    ) : null}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#6E522B] uppercase">
                      {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್' : 'Construction Site'}
                    </p>
                    <p className="mt-1 font-semibold">
                      {detail.project.name} ({detail.project.code})
                    </p>
                    <p className="text-sm">
                      {detail.project.siteAddress}, {detail.project.city}
                    </p>
                  </div>
                </div>

                {detail.quotation.workDescription ? (
                  <p className="mt-4 text-sm leading-relaxed text-[var(--gh-ink)]">
                    <strong>{locale === 'kn' ? 'ಕೆಲಸದ ವಿವರ:' : 'Scope Overview:'}</strong>{' '}
                    {detail.quotation.workDescription}
                  </p>
                ) : null}

                <div className="mt-5 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b-2 border-[var(--gh-hairline-strong)] text-xs uppercase">
                        <th className="py-2 pr-3">#</th>
                        <th className="py-2 pr-3">{locale === 'kn' ? 'ಕೆಲಸದ ವಿವರ' : 'Work Item'}</th>
                        <th className="py-2 pr-3 text-right">
                          {locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Qty'}
                        </th>
                        <th className="py-2 pr-3">{locale === 'kn' ? 'ಘಟಕ' : 'Unit'}</th>
                        <th className="py-2 pr-3 text-right">{locale === 'kn' ? 'ದರ' : 'Rate'}</th>
                        <th className="py-2 text-right">{locale === 'kn' ? 'ಮೊತ್ತ' : 'Amount'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--gh-hairline)]">
                      {detail.quotation.items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 pr-3 font-mono">{item.sortOrder}</td>
                          <td className="py-2.5 pr-3">{item.description}</td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {formatMilliUnits(item.quantityMilli)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {labelFromCatalog(MEASUREMENT_UNITS, item.unit, locale)}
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

                <div className="mt-6 flex flex-col items-end gap-1 border-t border-[var(--gh-hairline-strong)] pt-4 text-sm tabular-nums">
                  {detail.quotation.labourChargesPaise > 0 ? (
                    <p>
                      {locale === 'kn' ? 'ಕಾರ್ಮಿಕ ವೆಚ್ಚ:' : 'Labour Charges:'}{' '}
                      <MoneyAmount paise={detail.quotation.labourChargesPaise} />
                    </p>
                  ) : null}
                  {detail.quotation.materialChargesPaise > 0 ? (
                    <p>
                      {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ವೆಚ್ಚ:' : 'Material Charges:'}{' '}
                      <MoneyAmount paise={detail.quotation.materialChargesPaise} />
                    </p>
                  ) : null}
                  {detail.quotation.subcontractChargesPaise > 0 ? (
                    <p>
                      {locale === 'kn' ? 'ಉಪ-ಗುತ್ತಿಗೆ ಕೆಲಸ:' : 'Subcontract Work:'}{' '}
                      <MoneyAmount paise={detail.quotation.subcontractChargesPaise} />
                    </p>
                  ) : null}
                  {detail.quotation.discountPaise > 0 ? (
                    <p>
                      {locale === 'kn' ? 'ರಿಯಾಯಿತಿ:' : 'Discount:'} -
                      <MoneyAmount paise={detail.quotation.discountPaise} />
                    </p>
                  ) : null}
                  <p>
                    {locale === 'kn' ? 'ತೆರಿಗೆಗೆ ಮುನ್ನ ಉಪ-ಮೊತ್ತ:' : 'Taxable Subtotal:'}{' '}
                    <MoneyAmount paise={detail.quotation.subtotalPaise} />
                  </p>
                  <p>
                    {locale === 'kn' ? 'ತೆರಿಗೆ' : 'Configured Tax'} (
                    {detail.quotation.taxMode === 'none'
                      ? locale === 'kn'
                        ? 'ಇಲ್ಲ'
                        : 'None'
                      : `${detail.quotation.taxBps / 100}%`}
                    ): <MoneyAmount paise={detail.quotation.taxPaise} />
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold">
                    {locale === 'kn' ? 'ಒಟ್ಟು ಅಂದಾಜು:' : 'Total Estimate:'}{' '}
                    <MoneyAmount paise={detail.quotation.totalPaise} />
                  </p>
                </div>

                {detail.quotation.termsExclusions ? (
                  <p className="mt-5 border-t border-[var(--gh-hairline-strong)] pt-3 text-xs text-[var(--gh-ink)]">
                    <strong>
                      {locale === 'kn' ? 'ಷರತ್ತು ಮತ್ತು ವಿನಾಯಿತಿಗಳು:' : 'Terms & Exclusions:'}
                    </strong>{' '}
                    {detail.quotation.termsExclusions}
                  </p>
                ) : null}
                <p className="mt-2 text-[11px] text-[#4c4d50]">
                  {locale === 'kn'
                    ? 'ಅಂದಾಜು ಸೂಚನೆ: ಈ ವಾಣಿಜ್ಯ ಕೊಟೇಷನ್ ಕೆಲಸದ ವ್ಯಾಪ್ತಿಗಾಗಿಯಷ್ಟೇ; ಇದು ಶಾಸನಬದ್ಧ GST ತೆರಿಗೆ ರಶೀದಿಯಲ್ಲ.'
                    : 'Estimate notice: This commercial quotation is for scope alignment and is not a statutory GST tax invoice.'}
                </p>
              </article>

              {typeof detail.quotation.estimatedInternalCostPaise === 'number' ? (
                <SurfaceCard className="no-print">
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn'
                      ? 'ಗುತ್ತಿಗೆದಾರರಿಗೆ ಮಾತ್ರ: ಆಂತರಿಕ ವೆಚ್ಚದ ಅಂದಾಜು (ಪ್ರಿಂಟ್ ಮತ್ತು ಗ್ರಾಹಕರಿಂದ ಮರೆಮಾಡಲಾಗಿದೆ)'
                      : 'Contractor-Only Internal Cost Estimate (Hidden from Print & Client Views)'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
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
        <ContextualPageHeader
          eyebrow={locale === 'kn' ? 'ಕೊಟೇಷನ್ ಮತ್ತು ಅಂದಾಜು' : 'Quote Intelligence'}
          title={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಕೊಟೇಷನ್‌ಗಳು' : 'Itemized Quotations'}
          subtitle={
            locale === 'kn'
              ? 'ಐಟಂವಾರು ನಿರ್ಮಾಣ ದರಗಳು, ಪರಿಷ್ಕರಣೆಗಳು ಮತ್ತು ಗ್ರಾಹಕ ಅನುಮೋದನೆಗಳು.'
              : 'Prepare itemized BOQ estimates, revisions, and client-ready quotation previews.'
          }
          imageSrc="/images/sunlit/blueprint-desk.webp"
          actions={
            <Button
              type="button"
              variant="primary"
              onClick={() => setQuoteSheetOpen(true)}
            >
              {locale === 'kn' ? 'ಹೊಸ ಕೊಟೇಷನ್ ಸೇರಿಸಿ' : '+ New Quotation'}
            </Button>
          }
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : quotes.length === 0 ? (
          <div className="space-y-3">
            <EmptyState
              title={locale === 'kn' ? 'ಇನ್ನೂ ಕೊಟೇಷನ್ ಇಲ್ಲ' : 'No quotations drafted yet'}
              description={
                locale === 'kn'
                  ? 'ಮೊದಲ ಐಟಂವಾರು ಕೊಟೇಷನ್ ಅನ್ನು ರಚಿಸಿ.'
                  : 'Build an itemized estimate with manual construction rates.'
              }
            />
            <Button
              type="button"
              variant="primary"
              onClick={() => setQuoteSheetOpen(true)}
            >
              {locale === 'kn' ? 'ಹೊಸ ಕೊಟೇಷನ್ ಸೇರಿಸಿ' : '+ New Quotation'}
            </Button>
          </div>
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ಕೊಟೇಷನ್ ಪಟ್ಟಿ' : 'Quotations'}
            rows={quotes}
            rowKey={(r) => r.id}
            emptyLabel={locale === 'kn' ? 'ಕೊಟೇಷನ್ ಇಲ್ಲ' : 'No quotes'}
            columns={[
              {
                key: 'num',
                header: locale === 'kn' ? 'ಕೊಟೇಷನ್ #' : 'Quote #',
                render: (r) => (
                  <Link
                    to={`/app/contractor/quotes/${r.id}`}
                    className="font-mono font-semibold text-[var(--gh-accent)] hover:underline"
                  >
                    {r.quoteNumber} v{r.revisionNumber}
                  </Link>
                ),
              },
              {
                key: 'project',
                header: locale === 'kn' ? 'ಸೈಟ್' : 'Site',
                render: (r) => r.projectName,
              },
              {
                key: 'total',
                header: locale === 'kn' ? 'ಒಟ್ಟು ಮೊತ್ತ' : 'Total',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.totalPaise} />,
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
            ]}
          />
        )}

        <Drawer
          open={quoteSheetOpen}
          onClose={() => setQuoteSheetOpen(false)}
          title={locale === 'kn' ? 'ಹೊಸ ಕೊಟೇಷನ್ ರಚಿಸಿ' : 'Create Itemized Quotation'}
          closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
          size="xl"
        >
          <form onSubmit={(e) => void handleCreateQuote(e)} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField
                label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್' : 'Construction Site'}
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                required
              />
              <SelectField
                label={locale === 'kn' ? 'ಗ್ರಾಹಕರು (ಐಚ್ಛಿಕ)' : 'Customer (optional)'}
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                options={[
                  {
                    value: '',
                    label: locale === 'kn' ? 'ಸೈಟ್ ಡೀಫಾಲ್ಟ್ / ಯಾರೂ ಇಲ್ಲ' : 'Use site default / none',
                  },
                  ...customers.map((c) => ({ value: c.id, label: c.displayName })),
                ]}
              />
              <InputField
                label={locale === 'kn' ? 'ಮಾನ್ಯತೆ ದಿನಾಂಕ' : 'Valid Until'}
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            </div>

            <InputField
              label={locale === 'kn' ? 'ಕೆಲಸದ ವಿವರಣೆ' : 'Work Description'}
              placeholder={
                locale === 'kn'
                  ? 'ಜಿ+1 ಮನೆ ಕಟ್ಟಡ ಹಾಗೂ ಫಿನಿಶಿಂಗ್ ಕೆಲಸ'
                  : 'G+1 residential civil & finishing scope'
              }
              value={workDescription}
              onChange={(e) => setWorkDescription(e.target.value)}
              required
            />

            <div className="space-y-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಐಟಂವಾರು ಅಂದಾಜು' : 'Itemized Estimates'}
                </p>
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
                  {locale === 'kn' ? 'ಸಾಲು ಸೇರಿಸಿ' : 'Add Line'}
                </Button>
              </div>
              {lines.map((line, index) => (
                <div
                  key={index}
                  className="grid grid-cols-1 gap-3 border-t border-[rgba(241,237,230,0.08)] pt-3 sm:grid-cols-6"
                >
                  <div className="sm:col-span-2">
                    <InputField
                      label={
                        locale === 'kn' ? `ಐಟಂ ${index + 1} ವಿವರ` : `Item ${index + 1} description`
                      }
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
                    label={locale === 'kn' ? 'ಘಟಕ' : 'Unit'}
                    value={line.unit}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === index ? { ...l, unit: e.target.value } : l)),
                      )
                    }
                    options={MEASUREMENT_UNITS.map((u) => ({ value: u.value, label: u[locale] }))}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Qty'}
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === index ? { ...l, quantity: e.target.value } : l)),
                      )
                    }
                  />
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor={`quote-rate-${index}`}
                      className="text-[15px] font-medium text-[var(--gh-ink)]"
                    >
                      {locale === 'kn' ? 'ದರ (' : 'Quote Rate ('}
                      <span className="font-mono tabular-nums">₹</span>)
                    </label>
                    <input
                      id={`quote-rate-${index}`}
                      inputMode="decimal"
                      value={line.rateRupees}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === index ? { ...l, rateRupees: e.target.value } : l,
                          ),
                        )
                      }
                      className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex flex-1 flex-col gap-1.5">
                      <label
                        htmlFor={`quote-cost-${index}`}
                        className="text-[15px] font-medium text-[var(--gh-ink)]"
                      >
                        {locale === 'kn' ? 'ಆಂತರಿಕ ವೆಚ್ಚ (' : 'Internal Cost ('}
                        <span className="font-mono tabular-nums">₹</span>)
                      </label>
                      <input
                        id={`quote-cost-${index}`}
                        inputMode="decimal"
                        value={line.costRateRupees}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === index ? { ...l, costRateRupees: e.target.value } : l,
                            ),
                          )
                        }
                        className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                      />
                    </div>
                    {lines.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={
                          locale === 'kn' ? `ಸಾಲು ${index + 1} ತೆಗೆಯಿರಿ` : `Remove line ${index + 1}`
                        }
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
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="quote-labour-charges"
                  className="text-[15px] font-medium text-[var(--gh-ink)]"
                >
                  {locale === 'kn' ? 'ಕಾರ್ಮಿಕ ವೆಚ್ಚ (' : 'Labour Charges ('}
                  <span className="font-mono tabular-nums">₹</span>)
                </label>
                <input
                  id="quote-labour-charges"
                  inputMode="decimal"
                  value={labourRupees}
                  onChange={(e) => setLabourRupees(e.target.value)}
                  className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="quote-material-charges"
                  className="text-[15px] font-medium text-[var(--gh-ink)]"
                >
                  {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ವೆಚ್ಚ (' : 'Material Charges ('}
                  <span className="font-mono tabular-nums">₹</span>)
                </label>
                <input
                  id="quote-material-charges"
                  inputMode="decimal"
                  value={materialRupees}
                  onChange={(e) => setMaterialRupees(e.target.value)}
                  className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="quote-subcontract-charges"
                  className="text-[15px] font-medium text-[var(--gh-ink)]"
                >
                  {locale === 'kn' ? 'ಉಪ-ಗುತ್ತಿಗೆ (' : 'Subcontract ('}
                  <span className="font-mono tabular-nums">₹</span>)
                </label>
                <input
                  id="quote-subcontract-charges"
                  inputMode="decimal"
                  value={subcontractRupees}
                  onChange={(e) => setSubcontractRupees(e.target.value)}
                  className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="quote-discount-charges"
                  className="text-[15px] font-medium text-[var(--gh-ink)]"
                >
                  {locale === 'kn' ? 'ರಿಯಾಯಿತಿ (' : 'Discount ('}
                  <span className="font-mono tabular-nums">₹</span>)
                </label>
                <input
                  id="quote-discount-charges"
                  inputMode="decimal"
                  value={discountRupees}
                  onChange={(e) => setDiscountRupees(e.target.value)}
                  className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                />
              </div>
              <SelectField
                label={locale === 'kn' ? 'ತೆರಿಗೆ ವಿಧಾನ' : 'Tax Mode'}
                value={taxMode}
                onChange={(e) =>
                  setTaxMode(e.target.value as 'none' | 'exclusive_flat' | 'exclusive_itemized')
                }
                options={[
                  { value: 'none', label: locale === 'kn' ? 'ತೆರಿಗೆ ಇಲ್ಲ' : 'No tax added' },
                  {
                    value: 'exclusive_flat',
                    label: locale === 'kn' ? 'ಒಟ್ಟು ಮೊತ್ತಕ್ಕೆ GST %' : 'Flat % GST on net',
                  },
                  {
                    value: 'exclusive_itemized',
                    label: locale === 'kn' ? 'ಐಟಂವಾರು GST %' : 'Item-wise % GST',
                  },
                ]}
              />
            </div>

            {taxMode === 'exclusive_flat' ? (
              <InputField
                label={locale === 'kn' ? 'ತೆರಿಗೆ ದರ (%)' : 'Flat Tax Rate (%)'}
                inputMode="decimal"
                value={flatTaxPct}
                onChange={(e) => setFlatTaxPct(e.target.value)}
              />
            ) : null}

            {templates.length > 0 ? (
              <SelectField
                label={locale === 'kn' ? 'ದಾಖಲೆ ಸ್ಟುಡಿಯೋ ಟೆಂಪ್ಲೇಟ್' : 'Document Studio Template'}
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                options={[
                  { value: '', label: locale === 'kn' ? 'ಡೀಫಾಲ್ಟ್ ವಿನ್ಯಾಸ' : 'Auto / Default' },
                  ...templates.map((tpl) => ({ value: tpl.id, label: tpl.name })),
                ]}
              />
            ) : null}

            <InputField
              label={locale === 'kn' ? 'ಷರತ್ತು ಮತ್ತು ವಿನಾಯಿತಿಗಳು' : 'Terms & Exclusions'}
              value={termsExclusions}
              onChange={(e) => setTermsExclusions(e.target.value)}
            />

            <Button
              type="submit"
              loading={saving}
              leftIcon={<FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಲೆಕ್ಕ ಹಾಕಿ ಕೊಟೇಷನ್ ಕರಡು ಉಳಿಸಿ' : 'Calculate & Save Quotation Draft'}
            </Button>
          </form>
        </Drawer>

        <ContractorStudioBidsPanel
          locale={locale}
          csrfToken={csrfToken}
          templates={templates}
          onTemplatesUpdated={setTemplates}
          onBidConverted={loadList}
        />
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
  const [agreementSheetOpen, setAgreementSheetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contracts, setContracts] = useState<z.infer<typeof contractSummarySchema>[]>([]);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [quotes, setQuotes] = useState<z.infer<typeof quoteSummaryRowSchema>[]>([]);
  const [detail, setDetail] = useState<z.infer<typeof contractDetailSchema> | null>(null);

  // Create form
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
  const [sourceQuoteId, setSourceQuoteId] = useState(searchParams.get('quoteId') ?? '');
  const [title, setTitle] = useState(
    locale === 'kn' ? 'ಗೃಹ ನಿರ್ಮಾಣ ಒಪ್ಪಂದ' : 'Residential Construction Agreement',
  );
  const [scopeSummary, setScopeSummary] = useState('');
  const [materialResp, setMaterialResp] = useState(
    locale === 'kn'
      ? 'ಸ್ಟೀಲ್, ಸಿಮೆಂಟ್, ಮರಳು ಮತ್ತು ಇಟ್ಟಿಗೆಯನ್ನು ಗುತ್ತಿಗೆದಾರರು ಪೂರೈಸುತ್ತಾರೆ.'
      : 'Contractor supplies structural steel, cement, sand & bricks.',
  );
  const [labourResp, setLabourResp] = useState(
    locale === 'kn'
      ? 'ಕಟ್ಟಡ ಕೆಲಸ, ಸೆಂಟ್ರಿಂಗ್ ಮತ್ತು ಸೈಟ್ ಮೇಲ್ವಿಚಾರಣೆಯನ್ನು ಗುತ್ತಿಗೆದಾರರು ನಿರ್ವಹಿಸುತ್ತಾರೆ.'
      : 'Contractor manages masonry, centring & site supervision.',
  );
  const [exclusions, setExclusions] = useState(
    locale === 'kn'
      ? 'BWSSB/BESCOM ಶಾಸನಬದ್ಧ ಠೇವಣಿಗಳು ಮತ್ತು ಒಳಾಂಗಣ ಮರಗೆಲಸ ಹೊರತುಪಡಿಸಲಾಗಿದೆ.'
      : 'BWSSB/BESCOM statutory deposits & interior woodwork excluded.',
  );
  const [agreedRupees, setAgreedRupees] = useState('');
  const [termsText, setTermsText] = useState(
    locale === 'kn'
      ? 'ಹಂತಗಳ ಪೂರ್ಣಗೊಳಿಸುವಿಕೆಗೆ ಅನುಗುಣವಾಗಿ ಪಾವತಿಗಳು ನಡೆಯುತ್ತವೆ. ಕೆಲಸದ ಯಾವುದೇ ಸೇರ್ಪಡೆ ಅಥವಾ ಕಡಿತಕ್ಕೆ ಲಿಖಿತ ಅನುಮೋದನೆ ಅಗತ್ಯ.'
      : 'Payments follow stage completion milestones. Any scope addition or reduction requires explicit written revision.',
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
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load agreements.',
          'ಒಪ್ಪಂದಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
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
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load agreement.',
          'ಒಪ್ಪಂದವನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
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
      pushToast({
        title: 'Select a project first.',
        titleKn: 'ಮೊದಲು ಸೈಟ್ ಆಯ್ಕೆ ಮಾಡಿ.',
        tone: 'critical',
      });
      return;
    }
    const manualPaise = agreedRupees.trim() ? parseRupeesToPaise(agreedRupees) : undefined;
    if (manualPaise === null) {
      pushToast({
        title: 'Enter valid agreed amount in Rupees.',
        titleKn: 'ಮಾನ್ಯ ಒಪ್ಪಿತ ಮೊತ್ತವನ್ನು ರೂಪಾಯಿಗಳಲ್ಲಿ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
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
        titleKn: `ಒಪ್ಪಂದದ ಕರಡು ${res.data.contract.contractNumber} ಸಿದ್ಧವಾಗಿದೆ`,
        tone: 'verified',
      });
      setAgreementSheetOpen(false);
      void navigate(`/app/contractor/contracts/${res.data.contract.id}`);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to create agreement draft.',
          'ಒಪ್ಪಂದದ ಕರಡು ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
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
        titleKn:
          action === 'issue'
            ? 'ಸ್ಮಾರ್ಟ್ ಒಪ್ಪಂದ v1 ಬಿಡುಗಡೆಯಾಗಿ ಲಾಕ್ ಆಗಿದೆ'
            : 'ಬಾಹ್ಯ ಗ್ರಾಹಕ ಸಮ್ಮತಿ ದಾಖಲಿಸಿ v1 ಲಾಕ್ ಮಾಡಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadDetail(detail.contract.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to finalize agreement.',
          'ಒಪ್ಪಂದವನ್ನು ಅಂತಿಮಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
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
              className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[var(--gh-accent)] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ಎಲ್ಲಾ ಒಪ್ಪಂದಗಳು' : 'All Agreements'}</span>
            </Link>
            <Button
              type="button"
              variant="secondary"
              leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              {locale === 'kn' ? 'ಒಪ್ಪಂದ ಸಾರಾಂಶ ಪ್ರಿಂಟ್ ಮಾಡಿ' : 'Print Agreement Summary'}
            </Button>
          </div>

          {loading ? (
            <LoadingState label={t.statusPage.loadingLabel} />
          ) : error || !detail ? (
            <StatusIndicator
              tone="critical"
              label={error ?? (locale === 'kn' ? 'ಒಪ್ಪಂದ ಕಂಡುಬಂದಿಲ್ಲ' : 'Agreement not found')}
            />
          ) : (
            <>
              <article className="print-sheet rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[#F1EDE6] p-6 text-[var(--gh-ink)] sm:p-8">
                <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--gh-hairline-strong)] pb-4">
                  <div>
                    <p className="text-xs font-bold tracking-widest text-[#6E522B] uppercase">
                      {locale === 'kn'
                        ? 'ಸ್ಮಾರ್ಟ್ ಒಪ್ಪಂದ V1 · ದಾಖಲಿತ ಕೆಲಸದ ವ್ಯಾಪ್ತಿ'
                        : 'SMARTCONTRACT V1 · RECORDED WORK SCOPE'}
                    </p>
                    <h1 className="mt-1 font-editorial text-3xl font-semibold">
                      {detail.contract.title ?? detail.contract.contractNumber}
                    </h1>
                    <p className="text-sm text-[var(--gh-ink)]">
                      {detail.business?.name} · {detail.project.name} ({detail.project.code})
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-bold">{detail.contract.contractNumber}</p>
                    <p className="font-editorial text-2xl font-bold">
                      <MoneyAmount paise={detail.contract.agreedAmountPaise} />
                    </p>
                    <p className="text-xs font-semibold text-[#6E522B]">
                      {humanizeStatus(detail.contract.contractStage, locale).label}
                    </p>
                  </div>
                </header>

                <div className="mt-4 space-y-3 text-sm leading-relaxed">
                  <p>
                    <strong>{locale === 'kn' ? 'ಕೆಲಸದ ವ್ಯಾಪ್ತಿ:' : 'Scope:'}</strong>{' '}
                    {detail.contract.scopeSummary}
                  </p>
                  <p>
                    <strong>{locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಜವಾಬ್ದಾರಿ:' : 'Materials:'}</strong>{' '}
                    {detail.contract.materialResponsibility}
                  </p>
                  <p>
                    <strong>{locale === 'kn' ? 'ಕಾರ್ಮಿಕ ಮತ್ತು ನಿರ್ವಹಣೆ:' : 'Labour & Execution:'}</strong>{' '}
                    {detail.contract.labourResponsibility}
                  </p>
                  {detail.contract.exclusions ? (
                    <p>
                      <strong>{locale === 'kn' ? 'ವಿನಾಯಿತಿಗಳು:' : 'Exclusions:'}</strong>{' '}
                      {detail.contract.exclusions}
                    </p>
                  ) : null}
                  <p>
                    <strong>{locale === 'kn' ? 'ಷರತ್ತುಗಳು:' : 'Terms:'}</strong>{' '}
                    {detail.contract.termsText}
                  </p>
                  <p className="rounded-[4px] border border-[var(--gh-hairline-strong)] bg-white/60 p-3 text-xs">
                    <strong>{locale === 'kn' ? 'ಸಮ್ಮತಿ ದಾಖಲೆ:' : 'Acceptance Provenance:'}</strong>{' '}
                    {detail.contract.acceptanceProvenance === 'pending'
                      ? locale === 'kn'
                        ? 'ಮನೆ ಮಾಲೀಕರ ಸ್ಪಷ್ಟ ಸಮ್ಮತಿಗೆ ಬಾಕಿ ಇದೆ (ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಒಪ್ಪಿಗೆ ಎಂದು ಪರಿಗಣಿಸಲಾಗುವುದಿಲ್ಲ).'
                        : 'Pending explicit homeowner agreement (never assumed accepted automatically).'
                      : locale === 'kn'
                        ? `${humanizeStatus(detail.contract.acceptanceProvenance, locale).label} — ${detail.contract.externalAcceptedByName ?? 'ಮನೆ ಮಾಲೀಕರು'} ಅವರೊಂದಿಗೆ ${detail.contract.externalAcceptedAt ? formatIndiaDate(detail.contract.externalAcceptedAt, locale) : ''} ರಂದು ದೃಢೀಕರಿಸಲಾಗಿದೆ. ವಾಣಿಜ್ಯ ದಾಖಲೆ ಮಾತ್ರ.`
                        : `${humanizeStatus(detail.contract.acceptanceProvenance, locale).label} — confirmed with ${detail.contract.externalAcceptedByName ?? 'homeowner'} on ${detail.contract.externalAcceptedAt ? formatIndiaDate(detail.contract.externalAcceptedAt, locale) : ''}. Commercial record only; legal compliance depends on external signed documentation.`}
                  </p>
                </div>
              </article>

              {detail.contract.contractStage === 'draft' ||
              detail.contract.contractStage === 'issued' ? (
                <SurfaceCard className="no-print">
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn'
                      ? 'ಒಪ್ಪಂದ ಬಿಡುಗಡೆ ಮಾಡಿ ಅಥವಾ ಬಾಹ್ಯ ಗ್ರಾಹಕ ಸಮ್ಮತಿ ದಾಖಲಿಸಿ'
                      : 'Issue or Record External Customer Agreement'}
                  </h2>
                  <div className="mt-4 space-y-4">
                    {detail.contract.contractStage === 'draft' ? (
                      <Button
                        type="button"
                        loading={saving}
                        leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => void handleFinalize('issue')}
                      >
                        {locale === 'kn'
                          ? 'ಒಪ್ಪಂದ v1 ಬಿಡುಗಡೆ ಮಾಡಿ (ಷರತ್ತು ಲಾಕ್)'
                          : 'Issue Agreement v1 (Lock Terms)'}
                      </Button>
                    ) : !detail.contract.currentVersionId ? (
                      <Button
                        type="button"
                        loading={saving}
                        leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          void (async () => {
                            setSaving(true);
                            try {
                              await apiRequest(
                                `/api/v1/contracts/${detail.contract.id}/approve-v1`,
                                z.object({ contractId: z.string(), contractStage: z.string() }),
                                { method: 'POST', csrfToken, body: {} },
                              );
                              pushToast({
                                title: 'Agreement v1 countersigned & active',
                                titleKn: 'ಒಪ್ಪಂದ v1 ದೃಢೀಕರಿಸಿ ಸಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ',
                                tone: 'verified',
                              });
                              await loadDetail(detail.contract.id);
                            } catch (err) {
                              pushToast({
                                ...localizeApiErrorToast(
                                  err,
                                  'Unable to countersign agreement.',
                                  'ಒಪ್ಪಂದ ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
                                ),
                                tone: 'critical',
                              });
                            } finally {
                              setSaving(false);
                            }
                          })();
                        }}
                      >
                        {locale === 'kn' ? 'ಸಹಿ ಮಾಡಿ ಒಪ್ಪಂದ v1 ಸಕ್ರಿಯಗೊಳಿಸಿ' : 'Countersign & Activate v1'}
                      </Button>
                    ) : null}

                    <div className="grid grid-cols-1 gap-3 border-t border-[var(--gh-hairline)] pt-4 sm:grid-cols-3">
                      <SelectField
                        label={locale === 'kn' ? 'ಬಾಹ್ಯ ಸಮ್ಮತಿ ಮೂಲ' : 'External Provenance'}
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
                            label:
                              locale === 'kn' ? 'ಸಹಿ ಮಾಡಿದ ಕಾಗದದ ಪ್ರತಿ' : 'Physical signed paper copy',
                          },
                          {
                            value: 'externally_agreed_verbal_confirmation',
                            label:
                              locale === 'kn'
                                ? 'ದೂರವಾಣಿ / ಸೈಟ್ ದೃಢೀಕರಣ'
                                : 'Recorded phone / site confirmation',
                          },
                        ]}
                      />
                      <InputField
                        label={
                          locale === 'kn'
                            ? 'ದೃಢೀಕರಿಸಿದವರು (ಗ್ರಾಹಕರ ಹೆಸರು)'
                            : 'Confirmed By (Customer Name)'
                        }
                        value={extAcceptedBy}
                        onChange={(e) => setExtAcceptedBy(e.target.value)}
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಒಪ್ಪಂದದ ದಿನಾಂಕ' : 'Agreement Date'}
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
                      {locale === 'kn'
                        ? 'ಬಾಹ್ಯ ಗ್ರಾಹಕ ಸಮ್ಮತಿ ದಾಖಲಿಸಿ'
                        : 'Record External Customer Agreement'}
                    </Button>
                  </div>
                </SurfaceCard>
              ) : null}

              <SurfaceCard className="no-print">
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn'
                    ? 'ಬದಲಾಯಿಸಲಾಗದ ಒಪ್ಪಂದ ಆವೃತ್ತಿ ಇತಿಹಾಸ'
                    : 'Immutable Agreement Version History'}
                </h2>
                {detail.versions.length === 0 ? (
                  <p className="mt-2 text-sm text-[var(--gh-ink-muted)]">
                    {locale === 'kn'
                      ? 'ಕರಡು ಒಪ್ಪಂದ — ಬಿಡುಗಡೆ ಅಥವಾ ದಾಖಲಿಸಿದಾಗ v1 ಸ್ನ್ಯಾಪ್‌ಶಾಟ್ ರಚಿಸಲಾಗುತ್ತದೆ.'
                      : 'Draft agreement — v1 cryptographic snapshot is created when issued or recorded.'}
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {detail.versions.map((v) => (
                      <li
                        key={v.id}
                        className="rounded-[6px] border border-[rgba(198,164,119,0.25)] bg-[var(--gh-bg)] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--gh-ink)]">
                            {locale === 'kn' ? 'ಆವೃತ್ತಿ' : 'Version'} v{v.versionNumber} ·{' '}
                            <MoneyAmount paise={v.revisedValuePaise} />
                          </span>
                          <span className="font-mono text-xs text-[var(--gh-accent)]">
                            SHA-256: {v.contentSha256.slice(0, 16)}…
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                          {v.provenanceNote ?? humanizeStatus(v.provenanceStatus, locale).label}
                        </p>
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
        <ContextualPageHeader
          eyebrow={locale === 'kn' ? 'ಸ್ಮಾರ್ಟ್ ಒಪ್ಪಂದ v1 ದಾಖಲೆ' : 'SmartContract v1 Vault'}
          title={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಒಪ್ಪಂದಗಳು' : 'Construction Agreements'}
          subtitle={
            locale === 'kn'
              ? 'ಅನುಮೋದಿತ ಒಪ್ಪಂದ ಆವೃತ್ತಿಗಳು, ವ್ಯಾಪ್ತಿ ಮತ್ತು ಪಾವತಿ ನಿಯಮಗಳು.'
              : 'Immutable agreement versions, scope boundaries, and client acceptance records.'
          }
          imageSrc="/images/sunlit/blueprint-desk.webp"
          actions={
            <Button
              type="button"
              variant="primary"
              onClick={() => setAgreementSheetOpen(true)}
            >
              {locale === 'kn' ? 'ಹೊಸ ಒಪ್ಪಂದ ಸೇರಿಸಿ' : '+ New Agreement'}
            </Button>
          }
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : contracts.length === 0 ? (
          <div className="space-y-3">
            <EmptyState
              title={locale === 'kn' ? 'ಇನ್ನೂ ನಿರ್ಮಾಣ ಒಪ್ಪಂದಗಳಿಲ್ಲ' : 'No construction agreements yet'}
              description={
                locale === 'kn'
                  ? 'ಕೊಟೇಷನ್‌ನಿಂದ ಒಪ್ಪಂದ ಕರಡು ರಚಿಸಿ ಅಥವಾ ನೇರವಾಗಿ ಸಿದ್ಧಪಡಿಸಿ.'
                  : 'Generate an agreement draft from an eligible quotation or prepare one directly.'
              }
            />
            <Button
              type="button"
              variant="primary"
              onClick={() => setAgreementSheetOpen(true)}
            >
              {locale === 'kn' ? 'ಹೊಸ ಒಪ್ಪಂದ ಸೇರಿಸಿ' : '+ New Agreement'}
            </Button>
          </div>
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ಒಪ್ಪಂದಗಳು' : 'Agreements'}
            rows={contracts}
            rowKey={(r) => r.id}
            emptyLabel={locale === 'kn' ? 'ಒಪ್ಪಂದಗಳಿಲ್ಲ' : 'No agreements'}
            columns={[
              {
                key: 'num',
                header: locale === 'kn' ? 'ಒಪ್ಪಂದ #' : 'Agreement #',
                render: (r) => (
                  <Link
                    to={`/app/contractor/contracts/${r.id}`}
                    className="font-mono font-semibold text-[var(--gh-accent)] hover:underline"
                  >
                    {r.contractNumber}
                  </Link>
                ),
              },
              {
                key: 'title',
                header: locale === 'kn' ? 'ಶೀರ್ಷಿಕೆ' : 'Title',
                render: (r) => r.title ?? r.projectName,
              },
              {
                key: 'amount',
                header: locale === 'kn' ? 'ಒಪ್ಪಿತ ಮೌಲ್ಯ' : 'Agreed Value',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.agreedAmountPaise} />,
              },
              {
                key: 'stage',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.contractStage, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
            ]}
          />
        )}

        <Drawer
          open={agreementSheetOpen}
          onClose={() => setAgreementSheetOpen(false)}
          title={locale === 'kn' ? 'ಹೊಸ ಒಪ್ಪಂದ v1 ಕರಡು' : 'Draft SmartContract v1'}
          closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
          size="lg"
        >
          <form
            onSubmit={(e) => void handleCreateContract(e)}
            className="mt-4 space-y-4"
            noValidate
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField
                label={locale === 'kn' ? 'ಸೈಟ್' : 'Site'}
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                required
              />
              <SelectField
                label={locale === 'kn' ? 'ಮೂಲ ಕೊಟೇಷನ್ (ಐಚ್ಛಿಕ)' : 'Source Quotation (optional)'}
                value={sourceQuoteId}
                onChange={(e) => setSourceQuoteId(e.target.value)}
                options={[
                  {
                    value: '',
                    label:
                      locale === 'kn' ? 'ಯಾವುದೂ ಇಲ್ಲ (ಮೊತ್ತ ನಮೂದಿಸಿ)' : 'None (enter amount manually)',
                  },
                  ...quotes
                    .filter((q) => !projectId || q.projectId === projectId)
                    .map((q) => ({
                      value: q.id,
                      label: `${q.quoteNumber} v${q.revisionNumber}`,
                    })),
                ]}
              />
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="agreement-agreed-amount"
                  className="text-[15px] font-medium text-[var(--gh-ink)]"
                >
                  {locale === 'kn' ? (
                    <>
                      ಒಪ್ಪಿತ ಮೊತ್ತ (<span className="font-mono tabular-nums">₹</span>, ಕೊಟೇಷನ್ ಇದ್ದರೆ
                      ಐಚ್ಛಿಕ)
                    </>
                  ) : (
                    <>
                      Agreed Amount (<span className="font-mono tabular-nums">₹</span>, optional if
                      quote linked)
                    </>
                  )}
                </label>
                <input
                  id="agreement-agreed-amount"
                  inputMode="decimal"
                  value={agreedRupees}
                  onChange={(e) => setAgreedRupees(e.target.value)}
                  className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                />
              </div>
            </div>
            <InputField
              label={locale === 'kn' ? 'ಒಪ್ಪಂದದ ಶೀರ್ಷಿಕೆ' : 'Agreement Title'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <InputField
              label={locale === 'kn' ? 'ಒಪ್ಪಿತ ಕೆಲಸದ ವ್ಯಾಪ್ತಿ' : 'Agreed Work Scope'}
              placeholder={
                locale === 'kn'
                  ? 'ಕಟ್ಟಡ ಸಿವಿಲ್ ಕೆಲಸ, ಪ್ಲಾಸ್ಟರಿಂಗ್, ಫ್ಲೋರಿಂಗ್ ಮತ್ತು ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್'
                  : 'Structural civil construction, plastering, flooring & waterproofing'
              }
              value={scopeSummary}
              onChange={(e) => setScopeSummary(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <InputField
                label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಜವಾಬ್ದಾರಿಗಳು' : 'Material Responsibilities'}
                value={materialResp}
                onChange={(e) => setMaterialResp(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ಕಾರ್ಮಿಕ ಜವಾಬ್ದಾರಿಗಳು' : 'Labour Responsibilities'}
                value={labourResp}
                onChange={(e) => setLabourResp(e.target.value)}
                required
              />
            </div>
            <InputField
              label={locale === 'kn' ? 'ವಿನಾಯಿತಿಗಳು' : 'Exclusions'}
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
            />
            <InputField
              label={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ಷರತ್ತುಗಳು' : 'Contractor Terms'}
              value={termsText}
              onChange={(e) => setTermsText(e.target.value)}
              required
            />
            <Button
              type="submit"
              loading={saving}
              leftIcon={<FileSignature className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಒಪ್ಪಂದ ಕರಡು ರಚಿಸಿ' : 'Create Agreement Draft'}
            </Button>
          </form>
        </Drawer>
      </div>
    </AuthenticatedShell>
  );
}
