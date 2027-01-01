import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowRightCircle,
  CopyPlus,
  FileText,
  Palette,
  Plus,
  Printer,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  Button,
  DataTable,
  InputField,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
  Drawer,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import type { Locale } from '@gahariel/schemas';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import {
  createMutationId,
  formatMilliUnits,
  labelFromCatalog,
  MEASUREMENT_UNITS,
  parseDecimalToMilli,
  parsePercentToBps,
  parseRupeesToPaise,
} from '../../lib/moneyInput.js';

const templateSchema = z.object({
  id: z.string(),
  name: z.string(),
  docType: z.enum(['all', 'quotation', 'competitive_bid', 'agreement', 'payment_request']),
  presetKey: z.enum(['imperial_noir_paper', 'classic_ledger', 'minimal_bilingual']),
  accentHex: z.string(),
  fontPair: z.enum(['editorial_serif', 'clean_sans']),
  businessDisplayName: z.string().nullable().optional(),
  headerTaglineEn: z.string().nullable().optional(),
  headerTaglineKn: z.string().nullable().optional(),
  gstinLabel: z.string().nullable().optional(),
  registrationNo: z.string().nullable().optional(),
  contactLine: z.string().nullable().optional(),
  numberPrefix: z.string().nullable().optional(),
  footerTermsEn: z.string().nullable().optional(),
  footerTermsKn: z.string().nullable().optional(),
  paymentTermsText: z.string().nullable().optional(),
  showSignatureBlock: z.boolean().optional(),
  isDefault: z.boolean(),
  signatureDisclaimer: z.string().optional(),
  version: z.number().optional(),
});

const templatesListSchema = z.object({
  presets: z.array(
    z.object({
      presetKey: z.string(),
      name: z.string(),
      nameKn: z.string(),
      accentHex: z.string(),
    }),
  ),
  templates: z.array(templateSchema),
});

const bidSummarySchema = z.object({
  id: z.string(),
  bidNumber: z.string(),
  revisionNumber: z.number(),
  bidType: z.string(),
  opportunityTitle: z.string(),
  prospectName: z.string(),
  siteLocation: z.string().nullable(),
  lifecycleStatus: z.string(),
  totalPaise: z.number(),
  estimatedMarginBps: z.number(),
  isBelowCost: z.boolean(),
  wonConvertedProjectId: z.string().nullable(),
  submittedAt: z.string().nullable(),
  version: z.number(),
});

const bidDetailSchema = z.object({
  business: z
    .object({
      name: z.string(),
      legalName: z.string().nullable(),
      city: z.string(),
      state: z.string(),
      gstin: z.string().nullable(),
    })
    .nullable(),
  competitiveQuote: z.object({
    id: z.string(),
    bidNumber: z.string(),
    revisionNumber: z.number(),
    bidType: z.string(),
    opportunityTitle: z.string(),
    prospectName: z.string(),
    prospectContact: z.string().nullable(),
    siteLocation: z.string().nullable(),
    workDescription: z.string(),
    submissionDeadline: z.string().nullable(),
    validUntil: z.string().nullable(),
    lifecycleStatus: z.string(),
    subtotalPaise: z.number(),
    contingencyPaise: z.number(),
    discountPaise: z.number(),
    taxPaise: z.number(),
    totalPaise: z.number(),
    estimatedInternalCostPaise: z.number().optional(),
    breakEvenPaise: z.number().optional(),
    estimatedMarginPaise: z.number().optional(),
    estimatedMarginBps: z.number().optional(),
    isBelowCost: z.boolean().optional(),
    outcomeReason: z.string().nullable(),
    wonConvertedProjectId: z.string().nullable(),
    templateSnapshot: templateSchema.partial().nullable().optional(),
    version: z.number(),
  }),
  items: z.array(
    z.object({
      id: z.string(),
      sortOrder: z.number(),
      description: z.string(),
      unit: z.string(),
      quantityMilli: z.number(),
      unitRatePaise: z.number(),
      estimatedCostRatePaise: z.number().optional(),
      lineTotalPaise: z.number(),
    }),
  ),
});

const BID_TYPES = [
  { value: 'item_rate', en: 'Item-Rate Quote', kn: 'ಐಟಂ ದರ ಕೊಟೇಷನ್' },
  { value: 'labour_only', en: 'Labour-Only Contract', kn: 'ಕಾರ್ಮಿಕ ಮಾತ್ರ' },
  { value: 'material_inclusive', en: 'Labour + Material', kn: 'ಸಾಮಗ್ರಿ ಸಹಿತ' },
  { value: 'lump_sum', en: 'Lump-Sum Turnkey', kn: 'ಒಟ್ಟು ಮೊತ್ತದ ಟರ್ನ್‌ಕೀ' },
  { value: 'budgetary_estimate', en: 'Budgetary Estimate', kn: 'ಅಂದಾಜು ವೆಚ್ಚ ಪಟ್ಟಿ' },
  { value: 'boq_tender', en: 'BOQ / Tender Bid', kn: 'BOQ / ಟೆಂಡರ್ ಬಿಡ್' },
] as const;

interface ContractorStudioBidsPanelProps {
  locale: Locale;
  csrfToken: string | null;
  templates: Array<z.infer<typeof templateSchema>>;
  onTemplatesUpdated: (templates: Array<z.infer<typeof templateSchema>>) => void;
  onBidConverted?: () => Promise<void>;
}

/**
 * Modular panel inside /app/contractor/quotes for Document Studio Reusable Templates
 * and Standalone Competitive Quotations & Tenders without cluttering Contractor Home.
 */
export function ContractorStudioBidsPanel({
  locale,
  csrfToken,
  templates,
  onTemplatesUpdated,
  onBidConverted,
}: ContractorStudioBidsPanelProps) {
  const { pushToast } = useToast();
  const [bids, setBids] = useState<Array<z.infer<typeof bidSummarySchema>>>([]);
  const [selectedBid, setSelectedBid] = useState<z.infer<typeof bidDetailSchema> | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [bidsOpen, setBidsOpen] = useState(false);
  const [bidSheetOpen, setBidSheetOpen] = useState(false);
  const [templateSheetOpen, setTemplateSheetOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);

  // Template creator state
  const [tplName, setTplName] = useState('Imperial Commercial Letterhead');
  const [tplDocType, setTplDocType] = useState<
    'all' | 'quotation' | 'competitive_bid' | 'agreement' | 'payment_request'
  >('all');
  const [tplPreset, setTplPreset] = useState<
    'imperial_noir_paper' | 'classic_ledger' | 'minimal_bilingual'
  >('imperial_noir_paper');
  const [tplAccentHex, setTplAccentHex] = useState('#6E522B');
  const [tplBusinessName, setTplBusinessName] = useState('');
  const [tplTaglineEn, setTplTaglineEn] = useState('Civil & Turnkey Construction Specialists');
  const [tplTaglineKn, setTplTaglineKn] = useState('ಸಿವಿಲ್ ಮತ್ತು ಟರ್ನ್‌ಕೀ ನಿರ್ಮಾಣ ತಜ್ಞರು');
  const [tplGstin, setTplGstin] = useState('');
  const [tplPaymentTerms, setTplPaymentTerms] = useState(
    'Stage payments aligned with verified work progress milestones.',
  );
  const [tplShowSig, setTplShowSig] = useState(true);
  const [tplDefault, setTplDefault] = useState(true);

  // Competitive Bid form state
  const [bidType, setBidType] = useState('item_rate');
  const [bidTitle, setBidTitle] = useState('');
  const [prospectName, setProspectName] = useState('');
  const [prospectPhone, setProspectPhone] = useState('');
  const [bidCity, setBidCity] = useState('Bengaluru');
  const [bidScope, setBidScope] = useState('');
  const [bidDeadline, setBidDeadline] = useState('');
  const [bidTemplateId, setBidTemplateId] = useState('');
  const [itemDesc, setItemDesc] = useState('RCC Column & Slab Concreting (M25)');
  const [itemUnit, setItemUnit] = useState('sqft');
  const [itemQty, setItemQty] = useState('1200');
  const [itemRate, setItemRate] = useState('220');
  const [itemEstCost, setItemEstCost] = useState('185');
  const [contingencyPct, setContingencyPct] = useState('5');
  const [taxPct, setTaxPct] = useState('0');
  const [convertProjectCode, setConvertProjectCode] = useState('');

  async function refreshBids(filter = statusFilter) {
    try {
      const qs = filter ? `?status=${encodeURIComponent(filter)}` : '';
      const res = await apiRequest(
        `/api/v1/competitive-quotes${qs}`,
        z.object({ competitiveQuotes: z.array(bidSummarySchema) }),
      );
      setBids(res.data.competitiveQuotes);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to load competitive bids.',
          'ಸ್ಪರ್ಧಾತ್ಮಕ ಬಿಡ್‌ಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => refreshBids());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openBidDetail(bidId: string) {
    try {
      const res = await apiRequest(`/api/v1/competitive-quotes/${bidId}`, bidDetailSchema);
      setSelectedBid(res.data);
      setConvertProjectCode(`WON-${res.data.competitiveQuote.bidNumber.slice(-3)}`);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to open bid.', 'ಬಿಡ್ ತೆರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    }
  }

  async function handleCreateTemplate(event: FormEvent) {
    event.preventDefault();
    if (!tplName.trim() || !tplBusinessName.trim()) {
      pushToast({
        title: 'Enter template name and business letterhead name',
        titleKn: 'ಟೆಂಪ್ಲೇಟ್ ಹೆಸರು ಮತ್ತು ಸಂಸ್ಥೆಯ ಹೆಸರು ನಮೂದಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/v1/document-templates', z.object({ template: templateSchema }), {
        method: 'POST',
        csrfToken,
        body: {
          name: tplName.trim(),
          docType: tplDocType,
          presetKey: tplPreset,
          accentHex: tplAccentHex.trim() || '#6E522B',
          fontPair: 'editorial_serif',
          businessDisplayName: tplBusinessName.trim(),
          ...(tplTaglineEn.trim() ? { headerTaglineEn: tplTaglineEn.trim() } : {}),
          ...(tplTaglineKn.trim() ? { headerTaglineKn: tplTaglineKn.trim() } : {}),
          ...(tplGstin.trim() ? { gstinLabel: tplGstin.trim() } : {}),
          ...(tplPaymentTerms.trim() ? { paymentTermsText: tplPaymentTerms.trim() } : {}),
          showSignatureBlock: tplShowSig,
          isDefault: tplDefault,
        },
      });
      const refreshed = await apiRequest('/api/v1/document-templates', templatesListSchema);
      onTemplatesUpdated(refreshed.data.templates);
      pushToast({
        title: 'Document Studio template saved',
        titleKn: 'ದಾಖಲೆ ಸ್ಟುಡಿಯೋ ಟೆಂಪ್ಲೇಟ್ ಉಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setTemplateSheetOpen(false);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to save template.', 'ಟೆಂಪ್ಲೇಟ್ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBid(event: FormEvent) {
    event.preventDefault();
    const qtyMilli = parseDecimalToMilli(itemQty);
    const ratePaise = parseRupeesToPaise(itemRate);
    const costPaise = parseRupeesToPaise(itemEstCost);
    const contBps = parsePercentToBps(contingencyPct) ?? 0;
    const taxBps = parsePercentToBps(taxPct) ?? 0;
    if (!qtyMilli || qtyMilli <= 0 || ratePaise === null || costPaise === null) {
      pushToast({
        title: 'Check line item quantity, quoted rate, and private cost inputs',
        titleKn: 'ಪ್ರಮಾಣ, ದರ ಮತ್ತು ಅಂದಾಜು ವೆಚ್ಚ ನಮೂದುಗಳನ್ನು ಪರಿಶೀಲಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    const baseCostPaise = Math.round((qtyMilli / 1000) * costPaise);
    const contingencyPaise = Math.round((baseCostPaise * contBps) / 10_000);
    setBusy(true);
    try {
      const created = await apiRequest(
        '/api/v1/competitive-quotes',
        z.object({
          competitiveQuote: z.object({
            id: z.string(),
            bidNumber: z.string(),
            isBelowCost: z.boolean(),
          }),
        }),
        {
          method: 'POST',
          csrfToken,
          body: {
            bidType,
            opportunityTitle: bidTitle.trim(),
            prospectName: prospectName.trim(),
            ...(prospectPhone.trim() ? { prospectContact: prospectPhone.trim() } : {}),
            siteLocation: bidCity.trim() || 'Bengaluru',
            workDescription: bidScope.trim(),
            ...(bidDeadline ? { submissionDeadline: bidDeadline } : {}),
            ...(bidTemplateId ? { templateId: bidTemplateId } : {}),
            contingencyPaise,
            taxMode: taxBps > 0 ? 'exclusive_flat' : 'none',
            taxBps,
            items: [
              {
                category: 'civil',
                description: itemDesc.trim(),
                unit: itemUnit,
                quantityMilli: qtyMilli,
                unitRatePaise: ratePaise,
                estimatedCostRatePaise: costPaise,
                taxBps: 0,
              },
            ],
            clientMutationId: createMutationId(),
          },
        },
      );
      const q = created.data.competitiveQuote;
      setBidTitle('');
      setProspectName('');
      setBidScope('');
      pushToast({
        title: q.isBelowCost
          ? `${q.bidNumber} saved with below-cost warning`
          : `${q.bidNumber} standalone bid drafted`,
        titleKn: q.isBelowCost
          ? `${q.bidNumber} ಕಡಿಮೆ-ವೆಚ್ಚದ ಎಚ್ಚರಿಕೆಯೊಂದಿಗೆ ಉಳಿಸಲಾಗಿದೆ`
          : `${q.bidNumber} ಬಿಡ್ ಕರಡು ರಚಿಸಲಾಗಿದೆ`,
        tone: q.isBelowCost ? 'attention' : 'verified',
      });
      setBidSheetOpen(false);
      await refreshBids();
      await openBidDetail(q.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to create competitive quote.',
          'ಸ್ಪರ್ಧಾತ್ಮಕ ಬಿಡ್ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleBidTransition(bidId: string, expectedVersion: number, targetStatus: string) {
    setBusy(true);
    try {
      await apiRequest(
        `/api/v1/competitive-quotes/${bidId}/transition`,
        z.object({ lifecycleStatus: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: { targetStatus, expectedVersion },
        },
      );
      await Promise.all([refreshBids(), openBidDetail(bidId)]);
      pushToast({
        title: 'Bid status updated',
        titleKn: 'ಬಿಡ್ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update bid status.',
          'ಬಿಡ್ ಸ್ಥಿತಿ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReviseBid(bidId: string) {
    setBusy(true);
    try {
      const res = await apiRequest(
        `/api/v1/competitive-quotes/${bidId}/revise`,
        z.object({ bidId: z.string(), revisionNumber: z.number() }),
        { method: 'POST', csrfToken, body: {} },
      );
      await Promise.all([refreshBids(), openBidDetail(res.data.bidId)]);
      pushToast({
        title: `Revision v${res.data.revisionNumber} draft created`,
        titleKn: `ಪರಿಷ್ಕೃತ ಬಿಡ್ ಕರಡು v${res.data.revisionNumber} ರಚಿಸಲಾಗಿದೆ`,
        tone: 'verified',
      });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to revise bid.', 'ಬಿಡ್ ಪರಿಷ್ಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleConvertWonBid(bid: z.infer<typeof bidDetailSchema>['competitiveQuote']) {
    setBusy(true);
    try {
      const res = await apiRequest(
        `/api/v1/competitive-quotes/${bid.id}/convert-to-project`,
        z.object({ projectId: z.string(), customerId: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: bid.version,
            projectName: bid.opportunityTitle,
            projectCode: convertProjectCode.trim() || `WON-${Date.now().toString().slice(-4)}`,
            siteAddress: bid.siteLocation || 'Bengaluru Site',
            city: bid.siteLocation || 'Bengaluru',
            createCustomerIfMissing: true,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: 'Won bid converted to Customer & Construction Site',
        titleKn: 'ಗೆದ್ದ ಬಿಡ್ ಅನ್ನು ಗ್ರಾಹಕ ಮತ್ತು ಸೈಟ್ ಆಗಿ ಪರಿವರ್ತಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await Promise.all([refreshBids(), openBidDetail(bid.id)]);
      if (onBidConverted) await onBidConverted();
      return res.data.projectId;
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to convert won bid.', 'ಗೆದ್ದ ಬಿಡ್ ಪರಿವರ್ತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Standalone Competitive Quotes & Tenders */}
      <section className="gh-glass-strong rounded-[8px] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setBidsOpen((prev) => !prev)}
            aria-expanded={bidsOpen}
            className="flex min-h-[44px] cursor-pointer flex-wrap items-center gap-2 text-left font-editorial text-xl font-semibold text-[var(--gh-ink)]"
          >
            <FileText className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? `ಸ್ಪರ್ಧಾತ್ಮಕ ಬಿಡ್‌ಗಳು ಮತ್ತು ಟೆಂಡರ್‌ಗಳು (${bids.length})`
                : `Competitive Quotes & Standalone Tenders (${bids.length})`}
            </span>
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-[var(--gh-ink-muted)]">
              {locale === 'kn'
                ? 'ಯಾವುದೇ ಸಕ್ರಿಯ ಸೈಟ್ ಇಲ್ಲದೆಯೇ ಟೆಂಡರ್ ತಯಾರಿಸಿ'
                : 'Draft & submit bids before winning a project'}
            </span>
            <Button
              type="button"
              variant="primary"
              onClick={() => setBidSheetOpen(true)}
            >
              {locale === 'kn' ? 'ಹೊಸ ಬಿಡ್ ಸೇರಿಸಿ' : '+ New Standalone Bid'}
            </Button>
          </div>
        </div>

        {bidsOpen ? (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="w-full sm:w-64">
                <SelectField
                  label={locale === 'kn' ? 'ಬಿಡ್ ಸ್ಥಿತಿ ಫಿಲ್ಟರ್' : 'Filter Bids'}
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    void refreshBids(e.target.value);
                  }}
                  options={[
                    { value: '', label: locale === 'kn' ? 'ಎಲ್ಲಾ ಬಿಡ್‌ಗಳು' : 'All Bids' },
                    { value: 'draft', label: humanizeStatus('draft', locale).label },
                    { value: 'submitted', label: humanizeStatus('submitted', locale).label },
                    { value: 'won', label: humanizeStatus('won', locale).label },
                    { value: 'unsuccessful', label: humanizeStatus('unsuccessful', locale).label },
                  ]}
                />
              </div>
            </div>

            {bids.length > 0 ? (
              <DataTable
                caption={locale === 'kn' ? 'ಸ್ಪರ್ಧಾತ್ಮಕ ಬಿಡ್ ಪಟ್ಟಿ' : 'Competitive Bids'}
                rows={bids}
                rowKey={(r) => r.id}
                emptyLabel={locale === 'kn' ? 'ಬಿಡ್‌ಗಳು ಇಲ್ಲ' : 'No bids'}
                columns={[
                  {
                    key: 'num',
                    header: locale === 'kn' ? 'ಬಿಡ್ #' : 'Bid #',
                    render: (r) => (
                      <button
                        type="button"
                        className="font-mono font-semibold text-[var(--gh-accent)] hover:underline"
                        onClick={() => void openBidDetail(r.id)}
                      >
                        {r.bidNumber} v{r.revisionNumber}
                      </button>
                    ),
                  },
                  {
                    key: 'title',
                    header: locale === 'kn' ? 'ಕೆಲಸ / ಗ್ರಾಹಕರು' : 'Tender / Prospect',
                    render: (r) => (
                      <span>
                        {r.opportunityTitle} ·{' '}
                        <span className="text-[var(--gh-ink-muted)]">{r.prospectName}</span>
                      </span>
                    ),
                  },
                  {
                    key: 'quoted',
                    header: locale === 'kn' ? 'ಉಲ್ಲೇಖಿತ ಮೊತ್ತ' : 'Quoted',
                    align: 'right',
                    render: (r) => <MoneyAmount paise={r.totalPaise} />,
                  },
                  {
                    key: 'margin',
                    header: locale === 'kn' ? 'ಖಾಸಗಿ ಲಾಭ %' : 'Est. Margin',
                    align: 'right',
                    render: (r) => (
                      <span
                        className={r.isBelowCost ? 'font-bold text-[var(--gh-danger)]' : 'text-[#1E6B47]'}
                      >
                        {(r.estimatedMarginBps / 100).toFixed(1)}%{r.isBelowCost ? ' !' : ''}
                      </span>
                    ),
                  },
                  {
                    key: 'status',
                    header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                    render: (r) => {
                      const st = humanizeStatus(r.lifecycleStatus, locale);
                      return <StatusIndicator tone={st.tone} label={st.label} />;
                    },
                  },
                ]}
              />
            ) : null}

            {selectedBid ? (
              <SurfaceCard elevated>
                <div className="space-y-4">
                  <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-hairline)] pb-3">
                    <div>
                      <p className="font-mono text-sm font-bold text-[var(--gh-accent)]">
                        {selectedBid.competitiveQuote.bidNumber} v
                        {selectedBid.competitiveQuote.revisionNumber}
                      </p>
                      <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                        {selectedBid.competitiveQuote.opportunityTitle} —{' '}
                        {selectedBid.competitiveQuote.prospectName}
                      </h3>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() => window.print()}
                        leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
                      >
                        {locale === 'kn' ? 'ಪ್ರಿಂಟ್ ಬಿಡ್' : 'Print Bid'}
                      </Button>
                      {selectedBid.competitiveQuote.lifecycleStatus === 'draft' ? (
                        <Button
                          type="button"
                          loading={busy}
                          onClick={() =>
                            void handleBidTransition(
                              selectedBid.competitiveQuote.id,
                              selectedBid.competitiveQuote.version,
                              'prepared',
                            )
                          }
                        >
                          {locale === 'kn' ? 'ಸಿದ್ಧ ಎಂದು ಗುರುತಿಸಿ' : 'Mark Prepared'}
                        </Button>
                      ) : null}
                      {selectedBid.competitiveQuote.lifecycleStatus === 'prepared' ? (
                        <Button
                          type="button"
                          loading={busy}
                          leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
                          onClick={() =>
                            void handleBidTransition(
                              selectedBid.competitiveQuote.id,
                              selectedBid.competitiveQuote.version,
                              'submitted',
                            )
                          }
                        >
                          {locale === 'kn' ? 'ಸಲ್ಲಿಸಿ ಮತ್ತು ಲಾಕ್ ಮಾಡಿ' : 'Submit & Lock Bid'}
                        </Button>
                      ) : null}
                      {selectedBid.competitiveQuote.lifecycleStatus === 'submitted' ||
                      selectedBid.competitiveQuote.lifecycleStatus === 'shortlisted' ||
                      selectedBid.competitiveQuote.lifecycleStatus === 'negotiation' ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            loading={busy}
                            onClick={() =>
                              void handleBidTransition(
                                selectedBid.competitiveQuote.id,
                                selectedBid.competitiveQuote.version,
                                'won',
                              )
                            }
                          >
                            {locale === 'kn' ? 'ಬಿಡ್ ಗೆದ್ದಿದೆ' : 'Mark Won'}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            loading={busy}
                            onClick={() =>
                              void handleBidTransition(
                                selectedBid.competitiveQuote.id,
                                selectedBid.competitiveQuote.version,
                                'unsuccessful',
                              )
                            }
                          >
                            {locale === 'kn' ? 'ಆಯ್ಕೆಯಾಗಲಿಲ್ಲ' : 'Unsuccessful'}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            loading={busy}
                            leftIcon={<CopyPlus className="h-4 w-4" aria-hidden="true" />}
                            onClick={() => void handleReviseBid(selectedBid.competitiveQuote.id)}
                          >
                            {locale === 'kn' ? 'ಹೊಸ ಆವೃತ್ತಿ' : 'Revise'}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {/* Private Contractor ProfitGuard Pre-Bid Economics (Hidden from Print) */}
                  {typeof selectedBid.competitiveQuote.estimatedInternalCostPaise === 'number' ? (
                    <div
                      className={`no-print rounded-[8px] border p-4 ${
                        selectedBid.competitiveQuote.isBelowCost
                          ? 'border-[var(--gh-danger)] bg-[var(--gh-surface)] text-[var(--gh-ink)]'
                          : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gh-accent)] uppercase">
                          {selectedBid.competitiveQuote.isBelowCost ? (
                            <AlertTriangle className="h-4 w-4 text-[var(--gh-danger)]" aria-hidden="true" />
                          ) : (
                            <ShieldAlert className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                          )}
                          <span>
                            {selectedBid.competitiveQuote.isBelowCost
                              ? locale === 'kn'
                                ? 'ಖಾಸಗಿ ಎಚ್ಚರಿಕೆ: ಉಲ್ಲೇಖಿತ ಮೊತ್ತ ಅಂದಾಜು ವೆಚ್ಚಕ್ಕಿಂತ ಕಡಿಮೆ ಇದೆ'
                                : 'Private ProfitGuard Warning: Below-Cost Bid Detected'
                              : locale === 'kn'
                                ? 'ಖಾಸಗಿ ಲಾಭ-ನಷ್ಟ ಅಂದಾಜು (ಪ್ರಿಂಟ್‌ನಲ್ಲಿ ಮರೆಮಾಡಲಾಗಿದೆ)'
                                : 'Private ProfitGuard Pre-Contract Margin (Hidden on Client Sheet)'}
                          </span>
                        </p>
                        <span className="font-mono text-sm font-bold text-[var(--gh-ink)]">
                          {((selectedBid.competitiveQuote.estimatedMarginBps ?? 0) / 100).toFixed(
                            2,
                          )}
                          %
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ಉಲ್ಲೇಖಿತ:' : 'Quoted:'}
                          </span>{' '}
                          <strong className="text-[var(--gh-ink)]">
                            <MoneyAmount paise={selectedBid.competitiveQuote.totalPaise} />
                          </strong>
                        </div>
                        <div>
                          <span className="text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ಅಂದಾಜು ವೆಚ್ಚ:' : 'Est. Cost:'}
                          </span>{' '}
                          <strong className="text-[var(--gh-ink)]">
                            <MoneyAmount
                              paise={selectedBid.competitiveQuote.estimatedInternalCostPaise}
                            />
                          </strong>
                        </div>
                        <div>
                          <span className="text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ಮೀಸಲು:' : 'Contingency:'}
                          </span>{' '}
                          <strong className="text-[var(--gh-ink)]">
                            <MoneyAmount paise={selectedBid.competitiveQuote.contingencyPaise} />
                          </strong>
                        </div>
                        <div>
                          <span className="text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ನಿವ್ವಳ ಅಂದಾಜು:' : 'Est. Profit:'}
                          </span>{' '}
                          <strong
                            className={
                              (selectedBid.competitiveQuote.estimatedMarginPaise ?? 0) < 0
                                ? 'text-[var(--gh-danger)]'
                                : 'text-[#1E6B47]'
                            }
                          >
                            <MoneyAmount
                              paise={selectedBid.competitiveQuote.estimatedMarginPaise ?? 0}
                              showSign
                            />
                          </strong>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {/* Explicit Atomic Win -> Site Conversion */}
                  {selectedBid.competitiveQuote.lifecycleStatus === 'won' &&
                  !selectedBid.competitiveQuote.wonConvertedProjectId ? (
                    <div className="no-print flex flex-wrap items-end gap-3 rounded-[8px] border border-[#1E6B47] bg-[var(--gh-bg)] p-4">
                      <div className="min-w-[180px] flex-1">
                        <InputField
                          label={locale === 'kn' ? 'ಹೊಸ ಸೈಟ್ ಕೋಡ್' : 'New Project Code'}
                          value={convertProjectCode}
                          onChange={(e) => setConvertProjectCode(e.target.value)}
                        />
                      </div>
                      <Button
                        type="button"
                        loading={busy}
                        leftIcon={<ArrowRightCircle className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => void handleConvertWonBid(selectedBid.competitiveQuote)}
                      >
                        {locale === 'kn'
                          ? 'ಗೆದ್ದ ಬಿಡ್ -> ಸೈಟ್ ಮತ್ತು ಗ್ರಾಹಕ ರಚಿಸಿ'
                          : 'Convert Won Bid -> Customer & Site'}
                      </Button>
                    </div>
                  ) : selectedBid.competitiveQuote.wonConvertedProjectId ? (
                    <div className="no-print">
                      <Link
                        to={`/app/contractor/projects/${selectedBid.competitiveQuote.wonConvertedProjectId}`}
                        className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#1E6B47] hover:underline"
                      >
                        <ArrowRightCircle className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {locale === 'kn'
                            ? 'ಪರಿವರ್ತಿತ ನಿರ್ಮಾಣ ಸೈಟ್ ತೆರೆಯಿರಿ'
                            : 'Open Converted Project Site'}
                        </span>
                      </Link>
                    </div>
                  ) : null}

                  {/* Printable Client Commercial Bid Sheet (Snapshot-Isolated Template) */}
                  <article
                    className="print-sheet rounded-[8px] border bg-[#F1EDE6] p-5 text-[var(--gh-ink)]"
                    style={{
                      borderColor:
                        selectedBid.competitiveQuote.templateSnapshot?.accentHex ?? '#6E522B',
                    }}
                  >
                    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gh-hairline-strong)] pb-3">
                      <div>
                        <p
                          className="text-xs font-bold uppercase"
                          style={{
                            color:
                              selectedBid.competitiveQuote.templateSnapshot?.accentHex ?? '#6E522B',
                          }}
                        >
                          {locale === 'kn' ? 'ವಾಣಿಜ್ಯ ಬಿಡ್ / ಅಂದಾಜು' : 'COMMERCIAL BID / TENDER'}
                        </p>
                        <h4 className="font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                          {selectedBid.competitiveQuote.templateSnapshot?.businessDisplayName ??
                            selectedBid.business?.name ??
                            'Gahariel Builder'}
                        </h4>
                        {selectedBid.competitiveQuote.templateSnapshot?.headerTaglineEn ? (
                          <p className="text-xs text-[var(--gh-ink)]">
                            {locale === 'kn' &&
                            selectedBid.competitiveQuote.templateSnapshot.headerTaglineKn
                              ? selectedBid.competitiveQuote.templateSnapshot.headerTaglineKn
                              : selectedBid.competitiveQuote.templateSnapshot.headerTaglineEn}
                          </p>
                        ) : null}
                        {selectedBid.competitiveQuote.templateSnapshot?.gstinLabel ? (
                          <p className="font-mono text-xs text-[var(--gh-ink)]">
                            GSTIN: {selectedBid.competitiveQuote.templateSnapshot.gstinLabel}
                          </p>
                        ) : null}
                      </div>
                      <div className="text-right text-xs text-[var(--gh-ink)]">
                        <p className="font-mono text-sm font-bold text-[var(--gh-ink)]">
                          {selectedBid.competitiveQuote.bidNumber} v
                          {selectedBid.competitiveQuote.revisionNumber}
                        </p>
                        <p>
                          {locale === 'kn' ? 'ಗ್ರಾಹಕ:' : 'For:'}{' '}
                          {selectedBid.competitiveQuote.prospectName}
                          {selectedBid.competitiveQuote.siteLocation
                            ? ` (${selectedBid.competitiveQuote.siteLocation})`
                            : ''}
                        </p>
                        {selectedBid.competitiveQuote.submissionDeadline ? (
                          <p>
                            {locale === 'kn' ? 'ಕೊನೆಯ ದಿನಾಂಕ:' : 'Due:'}{' '}
                            {formatIndiaDate(
                              selectedBid.competitiveQuote.submissionDeadline,
                              locale,
                            )}
                          </p>
                        ) : null}
                      </div>
                    </header>
                    <p className="mt-3 text-sm text-[var(--gh-ink)]">
                      {selectedBid.competitiveQuote.workDescription}
                    </p>
                    <div className="mt-4 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--gh-hairline-strong)] uppercase">
                          <th className="py-1.5">{locale === 'kn' ? 'ಕೆಲಸ' : 'Item'}</th>
                          <th className="py-1.5 text-right">{locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Qty'}</th>
                          <th className="py-1.5 text-right">{locale === 'kn' ? 'ದರ' : 'Rate'}</th>
                          <th className="py-1.5 text-right">
                            {locale === 'kn' ? 'ಮೊತ್ತ' : 'Total'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--gh-hairline)]">
                        {selectedBid.items.map((it) => (
                          <tr key={it.id}>
                            <td className="py-1.5">{it.description}</td>
                            <td className="py-1.5 text-right tabular-nums">
                              {formatMilliUnits(it.quantityMilli)}{' '}
                              {labelFromCatalog(MEASUREMENT_UNITS, it.unit, locale)}
                            </td>
                            <td className="py-1.5 text-right tabular-nums">
                              <MoneyAmount paise={it.unitRatePaise} />
                            </td>
                            <td className="py-1.5 text-right font-semibold tabular-nums">
                              <MoneyAmount paise={it.lineTotalPaise} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                    <div className="mt-3 flex justify-end border-t border-[var(--gh-hairline-strong)] pt-2 text-base font-bold">
                      <span>
                        {locale === 'kn' ? 'ಉಲ್ಲೇಖಿತ ಒಟ್ಟು:' : 'Total Bid:'}{' '}
                        <MoneyAmount paise={selectedBid.competitiveQuote.totalPaise} />
                      </span>
                    </div>
                    {selectedBid.competitiveQuote.templateSnapshot?.paymentTermsText ? (
                      <p className="mt-2 text-[11px] text-[var(--gh-ink)]">
                        {selectedBid.competitiveQuote.templateSnapshot.paymentTermsText}
                      </p>
                    ) : null}
                    {selectedBid.competitiveQuote.templateSnapshot?.showSignatureBlock ? (
                      <p className="mt-3 text-right text-[11px] font-semibold text-[var(--gh-ink)]">
                        {locale === 'kn'
                          ? 'ಅಧಿಕೃತ ಸಹಿ ಸ್ಥಳ — ವಿನ್ಯಾಸ ಲೇಬಲ್ ಮಾತ್ರ (ಕಾನೂನುಬದ್ಧ ಸಹಿ ಪ್ರಮಾಣಪತ್ರವಲ್ಲ)'
                          : 'Authorized Signatory — Non-binding commercial template label'}
                      </p>
                    ) : null}
                  </article>
                </div>
              </SurfaceCard>
            ) : null}

            <Drawer
              open={bidSheetOpen}
              onClose={() => setBidSheetOpen(false)}
              title={locale === 'kn' ? 'ಸ್ವತಂತ್ರ ಬಿಡ್ ಕರಡು ರಚಿಸಿ' : 'New Standalone Bid'}
              closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
              size="xl"
            >
            <form
              onSubmit={(e) => void handleCreateBid(e)}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SelectField
                  label={locale === 'kn' ? 'ಬಿಡ್ ಪ್ರಕಾರ' : 'Bid Type'}
                  value={bidType}
                  onChange={(e) => setBidType(e.target.value)}
                  options={BID_TYPES.map((b) => ({
                    value: b.value,
                    label: locale === 'kn' ? b.kn : b.en,
                  }))}
                />
                <InputField
                  label={locale === 'kn' ? 'ಟೆಂಡರ್ / ಕೆಲಸದ ಶೀರ್ಷಿಕೆ' : 'Bid Title'}
                  value={bidTitle}
                  onChange={(e) => setBidTitle(e.target.value)}
                  placeholder={locale === 'kn' ? 'ಜಿ+2 ವಸತಿ ಟೆಂಡರ್' : 'G+2 Villa Shell Tender'}
                  required
                />
                <InputField
                  label={locale === 'kn' ? 'ಸಂಭಾವ್ಯ ಗ್ರಾಹಕ / ಕಂಪನಿ' : 'Prospect / Client Name'}
                  value={prospectName}
                  onChange={(e) => setProspectName(e.target.value)}
                  required
                />
                <InputField
                  label={locale === 'kn' ? 'ನಗರ' : 'City'}
                  value={bidCity}
                  onChange={(e) => setBidCity(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಸಲ್ಲಿಕೆ ಕೊನೆಯ ದಿನಾಂಕ' : 'Submission Deadline'}
                  type="date"
                  value={bidDeadline}
                  onChange={(e) => setBidDeadline(e.target.value)}
                />
                <SelectField
                  label={locale === 'kn' ? 'ದಾಖಲೆ ಟೆಂಪ್ಲೇಟ್' : 'Document Template'}
                  value={bidTemplateId}
                  onChange={(e) => setBidTemplateId(e.target.value)}
                  options={[
                    { value: '', label: locale === 'kn' ? 'ಡೀಫಾಲ್ಟ್ ಟೆಂಪ್ಲೇಟ್' : 'Auto / Default' },
                    ...templates.map((tpl) => ({ value: tpl.id, label: tpl.name })),
                  ]}
                />
              </div>
              <InputField
                label={locale === 'kn' ? 'ಕೆಲಸದ ಸಾರಾಂಶ' : 'Tender Scope Summary'}
                value={bidScope}
                onChange={(e) => setBidScope(e.target.value)}
                placeholder={
                  locale === 'kn'
                    ? 'ಫೌಂಡೇಶನ್, ಕಾಲಮ್ ಮತ್ತು ಸ್ಲ್ಯಾಬ್ ಕಾಂಕ್ರೀಟ್ ಕೆಲಸ'
                    : 'Excavation, PCC, footing, columns & roof slab'
                }
                required
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                <div className="sm:col-span-2">
                  <InputField
                    label={locale === 'kn' ? 'ಪ್ರಮುಖ ಐಟಂ' : 'Line Item'}
                    value={itemDesc}
                    onChange={(e) => setItemDesc(e.target.value)}
                    required
                  />
                </div>
                <SelectField
                  label={locale === 'kn' ? 'ಬಿಡ್ ಘಟಕ' : 'Bid Unit'}
                  value={itemUnit}
                  onChange={(e) => setItemUnit(e.target.value)}
                  options={MEASUREMENT_UNITS.map((u) => ({
                    value: u.value,
                    label: locale === 'kn' ? u.kn : u.en,
                  }))}
                />
                <InputField
                  label={locale === 'kn' ? 'ಬಿಡ್ ಪ್ರಮಾಣ' : 'Bid Qty'}
                  inputMode="decimal"
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                />
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="bid-unit-rate"
                    className="text-[15px] font-medium text-[var(--gh-ink)]"
                  >
                    {locale === 'kn' ? 'ಬಿಡ್ ದರ (' : 'Bid Unit Rate ('}
                    <span className="font-mono tabular-nums">₹</span>)
                  </label>
                  <input
                    id="bid-unit-rate"
                    inputMode="decimal"
                    value={itemRate}
                    onChange={(e) => setItemRate(e.target.value)}
                    className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="bid-est-cost"
                    className="text-[15px] font-medium text-[var(--gh-ink)]"
                  >
                    {locale === 'kn' ? 'ಖಾಸಗಿ ವೆಚ್ಚ (' : 'Est. Cost ('}
                    <span className="font-mono tabular-nums">₹</span>)
                  </label>
                  <input
                    id="bid-est-cost"
                    inputMode="decimal"
                    value={itemEstCost}
                    onChange={(e) => setItemEstCost(e.target.value)}
                    className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <InputField
                  label={locale === 'kn' ? 'ಸುರಕ್ಷತಾ ಮೀಸಲು (%)' : 'Contingency Reserve (%)'}
                  inputMode="decimal"
                  value={contingencyPct}
                  onChange={(e) => setContingencyPct(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ತೆರಿಗೆ (%)' : 'Tax (%)'}
                  inputMode="decimal"
                  value={taxPct}
                  onChange={(e) => setTaxPct(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಸಂಪರ್ಕ ಫೋನ್ (ಐಚ್ಛಿಕ)' : 'Prospect Phone (optional)'}
                  value={prospectPhone}
                  onChange={(e) => setProspectPhone(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                loading={busy}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'ಸ್ವತಂತ್ರ ಬಿಡ್ ಕರಡು ರಚಿಸಿ' : 'Save Standalone Bid Draft'}
              </Button>
            </form>
            </Drawer>
          </div>
        ) : null}
      </section>

      {/* 2. Document Studio & Reusable Business Templates */}
      <section className="gh-glass-strong rounded-[8px] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setStudioOpen((prev) => !prev)}
            aria-expanded={studioOpen}
            className="flex min-h-[44px] cursor-pointer flex-wrap items-center gap-2 text-left font-editorial text-xl font-semibold text-[var(--gh-ink)]"
          >
            <Palette className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? `ದಾಖಲೆ ಸ್ಟುಡಿಯೋ ಟೆಂಪ್ಲೇಟ್‌ಗಳು (${templates.length})`
                : `Document Studio Reusable Templates (${templates.length})`}
            </span>
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-[var(--gh-ink-muted)]">
              {locale === 'kn'
                ? 'ಲೆಟರ್‌ಹೆಡ್, GSTIN ಮತ್ತು ಪಾವತಿ ಷರತ್ತುಗಳು — ಹಳೆಯ ದಾಖಲೆಗಳು ಬದಲಾಗುವುದಿಲ್ಲ'
                : 'Letterhead, GSTIN & terms — historical documents remain snapshot-frozen'}
            </span>
            <Button
              type="button"
              variant="primary"
              onClick={() => setTemplateSheetOpen(true)}
            >
              {locale === 'kn' ? 'ಹೊಸ ಟೆಂಪ್ಲೇಟ್ ಸೇರಿಸಿ' : '+ New Template'}
            </Button>
          </div>
        </div>

        {studioOpen ? (
          <div className="mt-5 space-y-4">
            {templates.length > 0 ? (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {templates.map((tpl) => (
                  <li
                    key={tpl.id}
                    className="flex items-start justify-between gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3"
                  >
                    <div>
                      <p className="font-semibold text-[var(--gh-ink)]">
                        {tpl.name}{' '}
                        {tpl.isDefault ? (
                          <span className="ml-1 rounded bg-[var(--gh-accent)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--gh-ink)] uppercase">
                            {locale === 'kn' ? 'ಡೀಫಾಲ್ಟ್' : 'Default'}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-[var(--gh-ink-muted)]">
                        {tpl.businessDisplayName ?? ''} · {tpl.presetKey} · {tpl.accentHex}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            <Drawer
              open={templateSheetOpen}
              onClose={() => setTemplateSheetOpen(false)}
              title={locale === 'kn' ? 'ಟೆಂಪ್ಲೇಟ್ ಉಳಿಸಿ' : 'New Document Template'}
              closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
              size="lg"
            >
            <form
              onSubmit={(e) => void handleCreateTemplate(e)}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <InputField
                  label={locale === 'kn' ? 'ಟೆಂಪ್ಲೇಟ್ ಹೆಸರು' : 'Template Name'}
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  required
                />
                <InputField
                  label={locale === 'kn' ? 'ಲೆಟರ್‌ಹೆಡ್ ವ್ಯಾಪಾರ ಹೆಸರು' : 'Header Business Name'}
                  value={tplBusinessName}
                  onChange={(e) => setTplBusinessName(e.target.value)}
                  placeholder={locale === 'kn' ? 'ಕಾವೇರಿ ಬಿಲ್ಡರ್ಸ್' : 'Kaveri Builders'}
                  required
                />
                <SelectField
                  label={locale === 'kn' ? 'ದಾಖಲೆ ಪ್ರಕಾರ' : 'Applies To'}
                  value={tplDocType}
                  onChange={(e) =>
                    setTplDocType(
                      e.target.value as
                        'all' | 'quotation' | 'competitive_bid' | 'agreement' | 'payment_request',
                    )
                  }
                  options={[
                    { value: 'all', label: locale === 'kn' ? 'ಎಲ್ಲಾ ದಾಖಲೆಗಳು' : 'All Documents' },
                    { value: 'quotation', label: locale === 'kn' ? 'ಕೊಟೇಷನ್‌ಗಳು' : 'Quotations' },
                    {
                      value: 'competitive_bid',
                      label: locale === 'kn' ? 'ಸ್ಪರ್ಧಾತ್ಮಕ ಬಿಡ್‌ಗಳು' : 'Competitive Bids',
                    },
                    { value: 'agreement', label: locale === 'kn' ? 'ಒಪ್ಪಂದಗಳು' : 'Contracts' },
                  ]}
                />
                <SelectField
                  label={locale === 'kn' ? 'ವಿನ್ಯಾಸ ಶೈಲಿ' : 'Layout Preset'}
                  value={tplPreset}
                  onChange={(e) =>
                    setTplPreset(
                      e.target.value as
                        'imperial_noir_paper' | 'classic_ledger' | 'minimal_bilingual',
                    )
                  }
                  options={[
                    { value: 'imperial_noir_paper', label: 'Imperial Paper' },
                    { value: 'classic_ledger', label: 'Classic Ledger' },
                    { value: 'minimal_bilingual', label: 'Minimal Bilingual EN/KN' },
                  ]}
                />
                <InputField
                  label={locale === 'kn' ? 'ಬಣ್ಣದ ಕೋಡ್ (#Hex)' : 'Accent Color Hex'}
                  value={tplAccentHex}
                  onChange={(e) => setTplAccentHex(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'GSTIN (ಐಚ್ಛಿಕ)' : 'GSTIN (optional)'}
                  value={tplGstin}
                  onChange={(e) => setTplGstin(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <InputField
                  label={locale === 'kn' ? 'ಉಪಶೀರ್ಷಿಕೆ (ಇಂಗ್ಲಿಷ್)' : 'Header Tagline (EN)'}
                  value={tplTaglineEn}
                  onChange={(e) => setTplTaglineEn(e.target.value)}
                />
                <InputField
                  label={locale === 'kn' ? 'ಉಪಶೀರ್ಷಿಕೆ (ಕನ್ನಡ)' : 'Header Tagline (KN)'}
                  value={tplTaglineKn}
                  onChange={(e) => setTplTaglineKn(e.target.value)}
                />
              </div>
              <InputField
                label={locale === 'kn' ? 'ಡೀಫಾಲ್ಟ್ ಪಾವತಿ ಷರತ್ತುಗಳು' : 'Default Payment Terms'}
                value={tplPaymentTerms}
                onChange={(e) => setTplPaymentTerms(e.target.value)}
              />
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--gh-ink)]">
                  <input
                    type="checkbox"
                    checked={tplShowSig}
                    onChange={(e) => setTplShowSig(e.target.checked)}
                  />
                  <span>
                    {locale === 'kn'
                      ? 'ಪ್ರಿಂಟ್ ಸಹಿ ಲೇಬಲ್ ತೋರಿಸಿ (ವಿನ್ಯಾಸಕ್ಕಷ್ಟೇ)'
                      : 'Show Signature Label Block (Non-Binding Visual Only)'}
                  </span>
                </label>
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--gh-ink)]">
                  <input
                    type="checkbox"
                    checked={tplDefault}
                    onChange={(e) => setTplDefault(e.target.checked)}
                  />
                  <span>
                    {locale === 'kn'
                      ? 'ಈ ಪ್ರಕಾರದ ಹೊಸ ದಾಖಲೆಗಳಿಗೆ ಡೀಫಾಲ್ಟ್ ಆಗಿ ಹೊಂದಿಸಿ'
                      : 'Set as default template for new documents'}
                  </span>
                </label>
              </div>
              <Button type="submit" loading={busy}>
                {locale === 'kn' ? 'ಟೆಂಪ್ಲೇಟ್ ಉಳಿಸಿ' : 'Save Document Template'}
              </Button>
            </form>
            </Drawer>
          </div>
        ) : null}
      </section>
    </div>
  );
}
export type DocumentTemplateItem = z.infer<typeof templateSchema>;
export { templatesListSchema };
