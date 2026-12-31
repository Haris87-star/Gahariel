import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Megaphone,
  Plus,
  QrCode,
  Share2,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  Button,
  EmptyState,
  InputField,
  LoadingState,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { ProfileQrCard } from '../../components/ProfileQrCard.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId, parseRupeesToPaise } from '../../lib/moneyInput.js';
import { buildManualWhatsAppShareUrl, buildShareOriginUrl } from '../../lib/shareLinks.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const portfolioItemUiSchema = z.object({
  id: z.string().optional(),
  title: z.string(),
  category: z.string(),
  city: z.string(),
  summary: z.string(),
  completionYear: z.string().nullable().optional(),
  projectStatus: z.enum(['completed', 'ongoing']).optional(),
  originType: z.enum(['pre_nirmaan_contractor_reported', 'nirmaan_project']).optional(),
  verificationLabel: z.enum(['contractor_reported', 'nirmaan_recorded']).optional(),
  customerPublishConsent: z.boolean().optional(),
  isVisible: z.boolean().optional(),
});

const testimonialUiSchema = z.object({
  id: z.string().optional(),
  clientName: z.string(),
  city: z.string().nullable().optional(),
  quote: z.string(),
  consentConfirmed: z.boolean(),
});

const profileGetSchema = z.object({
  publicProfilesEnabled: z.boolean(),
  mediaUploadsEnabled: z.boolean().optional(),
  tenant: z
    .object({
      name: z.string(),
      slug: z.string(),
      city: z.string(),
      state: z.string(),
    })
    .nullable(),
  profile: z
    .object({
      id: z.string(),
      slug: z.string(),
      isPublished: z.boolean(),
      businessDisplayName: z.string(),
      descriptionEn: z.string(),
      descriptionKn: z.string().nullable(),
      services: z.array(z.string()),
      serviceAreas: z.array(z.string()),
      publicPhone: z.string().nullable(),
      publicEmail: z.string().nullable(),
      whatsappNumber: z.string().nullable(),
      languages: z.array(z.string()),
      operatingHours: z.string().nullable(),
      portfolioItems: z.array(portfolioItemUiSchema),
      testimonials: z.array(testimonialUiSchema).optional(),
      version: z.number(),
    })
    .nullable(),
});

const leadRowSchema = z.object({
  id: z.string(),
  source: z.string(),
  customerName: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  siteLocation: z.string().nullable(),
  scopeSummary: z.string(),
  workflowStatus: z.string(),
  preferredContactMethod: z.string(),
  requestedService: z.string().nullable(),
  budgetRangeLabel: z.string().nullable(),
  preferredStartPeriod: z.string().nullable(),
  followUpNotes: z.string().nullable(),
  customerId: z.string().nullable(),
  convertedProjectId: z.string().nullable(),
  quotationId: z.string().nullable(),
  version: z.number(),
  createdAt: z.string(),
});

const leadsListSchema = z.object({
  metrics: z.object({
    totalRecordedCount: z.number(),
    eligibleCount: z.number(),
    newCount: z.number(),
    followUpDueCount: z.number(),
    underDiscussionCount: z.number(),
    quotedCount: z.number(),
    convertedCount: z.number(),
    closedUnsuccessfulCount: z.number(),
    spamOrArchivedCount: z.number(),
    quotationLinkedCount: z.number(),
    conversionRateBps: z.number().nullable(),
  }),
  leads: z.array(leadRowSchema),
});

export default function ContractorLeadConnectPage() {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<z.infer<typeof profileGetSchema> | null>(null);
  const [leadsData, setLeadsData] = useState<z.infer<typeof leadsListSchema> | null>(null);

  // Public Profile Editor
  const [slug, setSlug] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [descriptionKn, setDescriptionKn] = useState('');
  const [servicesCsv, setServicesCsv] = useState('Residential New Build, Renovation');
  const [areasCsv, setAreasCsv] = useState('Bengaluru');
  const [publicPhone, setPublicPhone] = useState('');
  const [publicEmail, setPublicEmail] = useState('');
  const [portfolioItems, setPortfolioItems] = useState<
    Array<z.infer<typeof portfolioItemUiSchema>>
  >([]);
  const [newPfTitle, setNewPfTitle] = useState('');
  const [newPfCategory, setNewPfCategory] = useState('Residential');
  const [newPfCity, setNewPfCity] = useState('Bengaluru');
  const [newPfYear, setNewPfYear] = useState('2025');
  const [newPfStatus, setNewPfStatus] = useState<'completed' | 'ongoing'>('completed');
  const [newPfOrigin, setNewPfOrigin] = useState<
    'pre_nirmaan_contractor_reported' | 'nirmaan_project'
  >('pre_nirmaan_contractor_reported');
  const [newPfConsent, setNewPfConsent] = useState(true);
  const [newPfSummary, setNewPfSummary] = useState('');
  const [testimonials, setTestimonials] = useState<Array<z.infer<typeof testimonialUiSchema>>>([]);
  const [newTmName, setNewTmName] = useState('');
  const [newTmCity, setNewTmCity] = useState('Bengaluru');
  const [newTmQuote, setNewTmQuote] = useState('');
  const [newTmConsent, setNewTmConsent] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [profileInitDone, setProfileInitDone] = useState(false);

  // Lead Filters & Conversion
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [notesByLeadId, setNotesByLeadId] = useState<Record<string, string>>({});
  const [convertingLeadId, setConvertingLeadId] = useState<string | null>(null);

  async function refreshAll(nextStatus = statusFilter, nextQ = searchQ) {
    try {
      const qs = new URLSearchParams();
      if (nextStatus) qs.set('status', nextStatus);
      if (nextQ.trim()) qs.set('q', nextQ.trim());

      const [profRes, leadsRes] = await Promise.all([
        apiRequest('/api/v1/contractor/public-profile', profileGetSchema),
        apiRequest(`/api/v1/leads${qs.toString() ? `?${qs.toString()}` : ''}`, leadsListSchema),
      ]);
      setProfileData(profRes.data);
      setLeadsData(leadsRes.data);
      setError(null);

      const p = profRes.data.profile;
      if (!profileInitDone) {
        setProfileEditorOpen(!p || !p.isPublished);
        setProfileInitDone(true);
      }
      const ten = profRes.data.tenant;
      if (p) {
        setSlug(p.slug);
        setDisplayName(p.businessDisplayName);
        setDescriptionEn(p.descriptionEn);
        setDescriptionKn(p.descriptionKn ?? '');
        setServicesCsv(p.services.join(', '));
        setAreasCsv(p.serviceAreas.join(', '));
        setPublicPhone(p.publicPhone ?? '');
        setPublicEmail(p.publicEmail ?? '');
        setPortfolioItems(p.portfolioItems);
        setTestimonials(p.testimonials ?? []);
      } else if (ten) {
        setSlug(ten.slug);
        setDisplayName(ten.name);
        setAreasCsv(ten.city);
      }
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load LeadConnect workspace.',
          'ಲೀಡ್‌ಕನೆಕ್ಟ್ ವಿಭಾಗವನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => refreshAll());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    setSavingProfile(true);
    try {
      const services = servicesCsv
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      const serviceAreas = areasCsv
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      const nextPortfolio = [...portfolioItems];
      if (newPfTitle.trim().length >= 3 && newPfSummary.trim().length >= 5) {
        nextPortfolio.push({
          id: `pf_${createMutationId().slice(0, 8)}`,
          title: newPfTitle.trim(),
          category: newPfCategory.trim() || services[0] || 'Residential',
          city: newPfCity.trim() || serviceAreas[0] || 'Bengaluru',
          summary: newPfSummary.trim(),
          completionYear: newPfYear.trim() || null,
          projectStatus: newPfStatus,
          originType: newPfOrigin,
          verificationLabel:
            newPfOrigin === 'nirmaan_project' ? 'nirmaan_recorded' : 'contractor_reported',
          customerPublishConsent: newPfConsent,
          isVisible: true,
        });
      }
      const nextTestimonials = [...testimonials];
      if (newTmName.trim().length >= 2 && newTmQuote.trim().length >= 5 && newTmConsent) {
        nextTestimonials.push({
          id: `tm_${createMutationId().slice(0, 8)}`,
          clientName: newTmName.trim(),
          city: newTmCity.trim() || null,
          quote: newTmQuote.trim(),
          consentConfirmed: true,
        });
      }

      await apiRequest(
        '/api/v1/contractor/public-profile',
        z.object({
          id: z.string(),
          slug: z.string(),
          isPublished: z.boolean(),
          version: z.number(),
        }),
        {
          method: 'PUT',
          csrfToken,
          body: {
            slug: slug.trim(),
            businessDisplayName: displayName.trim(),
            descriptionEn: descriptionEn.trim(),
            descriptionKn: descriptionKn.trim() || null,
            services: services.length > 0 ? services : ['Civil Construction'],
            serviceAreas: serviceAreas.length > 0 ? serviceAreas : ['Bengaluru'],
            publicPhone: publicPhone.trim() || null,
            publicEmail: publicEmail.trim() || null,
            portfolioItems: nextPortfolio,
            testimonials: nextTestimonials,
            ...(profileData?.profile ? { expectedVersion: profileData.profile.version } : {}),
          },
        },
      );
      setNewPfTitle('');
      setNewPfSummary('');
      setNewTmName('');
      setNewTmQuote('');
      setNewTmConsent(false);
      pushToast({
        title: 'Public business draft saved',
        titleKn: 'ವ್ಯಾಪಾರ ಪುಟದ ಕರಡು ಉಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await refreshAll();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to save business profile.',
          'ವ್ಯಾಪಾರ ಪುಟವನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePublishToggle(action: 'publish' | 'unpublish') {
    try {
      await apiRequest(
        `/api/v1/contractor/public-profile/${action}`,
        z.object({ isPublished: z.boolean(), slug: z.string(), version: z.number() }),
        { method: 'POST', body: {}, csrfToken },
      );
      pushToast({
        title: action === 'publish' ? 'Business profile published' : 'Business profile unpublished',
        titleKn: action === 'publish' ? 'ವ್ಯಾಪಾರ ಪುಟವನ್ನು ಪ್ರಕಟಿಸಲಾಗಿದೆ' : 'ವ್ಯಾಪಾರ ಪುಟವನ್ನು ಮರೆಮಾಚಲಾಗಿದೆ',
        tone: action === 'publish' ? 'verified' : 'attention',
      });
      await refreshAll();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update publication status.',
          'ಪ್ರಕಟಣೆ ಸ್ಥಿತಿಯನ್ನು ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  async function handleUpdateLead(lead: z.infer<typeof leadRowSchema>, nextStatus: string) {
    try {
      await apiRequest(
        `/api/v1/leads/${lead.id}`,
        z.object({ leadId: z.string(), workflowStatus: z.string(), version: z.number() }),
        {
          method: 'PATCH',
          csrfToken,
          body: {
            expectedVersion: lead.version,
            workflowStatus: nextStatus,
            followUpNotes: notesByLeadId[lead.id] ?? lead.followUpNotes,
          },
        },
      );
      pushToast({
        title: 'Enquiry updated',
        titleKn: 'ವಿಚಾರಣೆ ವಿವರ ನವೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await refreshAll();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to update enquiry.', 'ವಿಚಾರಣೆ ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    }
  }

  async function handleConvertLead(lead: z.infer<typeof leadRowSchema>) {
    setConvertingLeadId(lead.id);
    try {
      const mutationId = createMutationId();
      await apiRequest(
        `/api/v1/leads/${lead.id}/convert`,
        z.object({
          leadId: z.string(),
          customerId: z.string().nullable(),
          projectId: z.string().nullable(),
          alreadyConverted: z.boolean(),
        }),
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: lead.version,
            createProject: true,
            projectName: `${lead.customerName} — ${lead.siteLocation ?? 'Site'}`,
            estimatedCostPaise: parseRupeesToPaise('0') ?? 0,
            clientMutationId: mutationId,
          },
        },
      );
      pushToast({
        title: 'Enquiry converted to customer & project',
        titleKn: 'ವಿಚಾರಣೆಯನ್ನು ಗ್ರಾಹಕ ಮತ್ತು ಸೈಟ್ ಆಗಿ ಬದಲಾಯಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await refreshAll();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to convert enquiry.',
          'ವಿಚಾರಣೆಯನ್ನು ಸೈಟ್ ಆಗಿ ಪರಿವರ್ತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setConvertingLeadId(null);
    }
  }

  const publicUrlPath = profileData?.profile ? `/b/${profileData.profile.slug}` : null;

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-8">
        <ContractorSubNav locale={locale} />

        <ContextualPageHeader
          eyebrow={`${activeMembership?.tenantName ?? ''} · LeadConnect`}
          title={locale === 'kn' ? 'ವ್ಯಾಪಾರ ಪುಟ ಮತ್ತು ಗ್ರಾಹಕ ವಿಚಾರಣೆಗಳು' : 'LeadConnect & Business Page'}
          subtitle={
            locale === 'kn'
              ? 'ನಿಮ್ಮ ನಿರ್ಮಾಣ ವ್ಯಾಪಾರದ ಸಾರ್ವಜನಿಕ ಪ್ರೊಫೈಲ್, ಕ್ಯೂಆರ್ ಕೋಡ್ ಮತ್ತು ಗ್ರಾಹಕ ವಿಚಾರಣೆಗಳು.'
              : 'Manage your public construction business profile, QR share card, and incoming homeowner leads.'
          }
          imageSrc="/images/construction-materials.jpg"
          actions={
            publicUrlPath && profileData?.profile?.isPublished ? (
              <div className="flex flex-wrap gap-2">
                <Link
                  to={publicUrlPath}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-glass-bg-strong)] px-3.5 py-2 text-sm font-semibold text-[var(--gh-accent)] hover:bg-[var(--gh-surface)]"
                >
                  <Globe className="h-4 w-4" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಸಾರ್ವಜನಿಕ ಪುಟ ನೋಡಿ' : 'View Live Page'}</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <a
                  href={buildManualWhatsAppShareUrl(
                    `${profileData.profile.businessDisplayName} — Construction Enquiry`,
                    publicUrlPath,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] bg-[var(--gh-accent)] px-3.5 py-2 text-sm font-bold text-[var(--gh-ink)] hover:bg-[#d3b68d]"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ವಾಟ್ಸಾಪ್ ಹಂಚಿ' : 'Share on WhatsApp'}</span>
                </a>
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={() => {
                    void navigator.clipboard.writeText(buildShareOriginUrl(publicUrlPath));
                    pushToast({
                      title: 'Public link copied',
                      titleKn: 'ಸಾರ್ವಜನಿಕ ಲಿಂಕ್ ನಕಲಿಸಲಾಗಿದೆ',
                      tone: 'verified',
                    });
                  }}
                  leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'ನಕಲಿಸಿ' : 'Copy'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setShowQrModal((prev) => !prev)}
                  leftIcon={<QrCode className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'QR ಕೋಡ್' : 'QR Code'}
                </Button>
              </div>
            ) : undefined
          }
        />

        {showQrModal && profileData?.profile?.isPublished && publicUrlPath ? (
          <SurfaceCard>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ನಿಮ್ಮ ವ್ಯಾಪಾರ ಪುಟದ QR ಕೋಡ್' : 'Shareable Business Profile QR'}
                </h2>
                <p className="text-sm text-[var(--gh-ink-soft)]">
                  {locale === 'kn'
                    ? 'ಹೊಸ ಗ್ರಾಹಕರು ತಮ್ಮ ಫೋನ್ ಕ್ಯಾಮೆರಾದಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ನಿಮ್ಮ ಪೋರ್ಟ್‌ಫೋಲಿಯೋ ನೋಡಬಹುದು.'
                    : 'Clients can scan this directly from your phone or WhatsApp screenshot to view published work and send enquiries.'}
                </p>
              </div>
              <ProfileQrCard
                url={buildShareOriginUrl(publicUrlPath)}
                businessName={profileData.profile.businessDisplayName}
                locale={locale}
              />
            </div>
          </SurfaceCard>
        ) : null}

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <>
            {/* Genuine Funnel Metrics (Strictly Recorded Tenant Rows) */}
            {leadsData ? (
              <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[var(--gh-hairline)] sm:grid-cols-5">
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಹೊಸದು' : 'New Enquiries'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                    {leadsData.metrics.newCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಚರ್ಚೆಯಲ್ಲಿ' : 'Under Discussion'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                    {leadsData.metrics.underDiscussionCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಕೊಟೇಷನ್ ಲಿಂಕ್' : 'Quoted'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                    {leadsData.metrics.quotationLinkedCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಪರಿವರ್ತಿತ' : 'Converted'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[#63c18c]">
                    {leadsData.metrics.convertedCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಪರಿವರ್ತನೆ ದರ' : 'Conversion Rate'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                    {leadsData.metrics.conversionRateBps !== null
                      ? `${(leadsData.metrics.conversionRateBps / 100).toFixed(1)}%`
                      : '—'}
                  </p>
                </div>
              </div>
            ) : null}

            {/* Lead Inbox */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ವಿಚಾರಣೆಗಳ ಪಟ್ಟಿ' : 'Enquiries Inbox'} (
                  {leadsData?.leads.length ?? 0})
                </h2>
                <div className="flex flex-wrap gap-2">
                  <InputField
                    label={locale === 'kn' ? 'ಹುಡುಕಿ' : 'Search enquiries'}
                    value={searchQ}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchQ(val);
                      void refreshAll(statusFilter, val);
                    }}
                  />
                  <SelectField
                    label={locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Filter status'}
                    value={statusFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setStatusFilter(val);
                      void refreshAll(val, searchQ);
                    }}
                    options={[
                      { value: '', label: locale === 'kn' ? 'ಎಲ್ಲಾ' : 'All' },
                      { value: 'new', label: humanizeStatus('new', locale).label },
                      { value: 'contacted', label: humanizeStatus('contacted', locale).label },
                      {
                        value: 'under_discussion',
                        label: humanizeStatus('under_discussion', locale).label,
                      },
                      { value: 'quoted', label: humanizeStatus('quoted', locale).label },
                      { value: 'converted', label: humanizeStatus('converted', locale).label },
                      {
                        value: 'closed_unsuccessful',
                        label: humanizeStatus('closed_unsuccessful', locale).label,
                      },
                      { value: 'spam', label: humanizeStatus('spam', locale).label },
                    ]}
                  />
                </div>
              </div>

              {!leadsData || leadsData.leads.length === 0 ? (
                <EmptyState
                  title={locale === 'kn' ? 'ಇನ್ನೂ ವಿಚಾರಣೆಗಳಿಲ್ಲ' : 'No enquiries yet'}
                  description={
                    locale === 'kn'
                      ? 'ನಿಮ್ಮ ಸಾರ್ವಜನಿಕ ವ್ಯಾಪಾರ ಪುಟ ಪ್ರಕಟಿಸಿದ ನಂತರ ಗ್ರಾಹಕರ ವಿಚಾರಣೆಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                      : 'Once your public business profile is published, incoming project enquiries appear here.'
                  }
                />
              ) : (
                <div className="space-y-4">
                  {leadsData.leads.map((lead) => {
                    const st = humanizeStatus(lead.workflowStatus, locale);
                    return (
                      <SurfaceCard key={lead.id}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                                {lead.customerName}
                              </h3>
                              <StatusIndicator tone={st.tone} label={st.label} />
                            </div>
                            <p className="text-sm text-[var(--gh-accent)]">
                              {lead.requestedService ?? 'Construction'} · {lead.siteLocation ?? ''}
                              {lead.budgetRangeLabel ? ` · ${lead.budgetRangeLabel}` : ''}
                            </p>
                            <p className="text-sm text-[var(--gh-ink-soft)]">{lead.scopeSummary}</p>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {lead.phone ?? ''} {lead.email ? `· ${lead.email}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {lead.convertedProjectId ? (
                              <Link
                                to={`/app/contractor/projects/${lead.convertedProjectId}`}
                                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[#63c18c] px-3 py-1.5 text-sm font-semibold text-[#63c18c]"
                              >
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                <span>{locale === 'kn' ? 'ಸೈಟ್ ತೆರೆಯಿರಿ' : 'Open Site'}</span>
                              </Link>
                            ) : (
                              <Button
                                type="button"
                                size="md"
                                loading={convertingLeadId === lead.id}
                                disabled={!isOnline}
                                onClick={() => void handleConvertLead(lead)}
                                leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                              >
                                {locale === 'kn'
                                  ? 'ಗ್ರಾಹಕ ಮತ್ತು ಸೈಟ್ ರಚಿಸಿ'
                                  : 'Convert to Customer & Site'}
                              </Button>
                            )}
                          </div>
                        </div>

                        {!lead.convertedProjectId ? (
                          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--gh-hairline)] pt-3 sm:grid-cols-3">
                            <div className="sm:col-span-2">
                              <InputField
                                label={locale === 'kn' ? 'ಫಾಲೋ-ಅಪ್ ಟಿಪ್ಪಣಿ' : 'Follow-up Note'}
                                value={notesByLeadId[lead.id] ?? lead.followUpNotes ?? ''}
                                onChange={(e) =>
                                  setNotesByLeadId((prev) => ({
                                    ...prev,
                                    [lead.id]: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <div className="flex items-end gap-2">
                              <SelectField
                                label={locale === 'kn' ? 'ಸ್ಥಿತಿ ಬದಲಿಸಿ' : 'Set Status'}
                                value={lead.workflowStatus}
                                onChange={(e) => void handleUpdateLead(lead, e.target.value)}
                                options={[
                                  { value: 'new', label: humanizeStatus('new', locale).label },
                                  {
                                    value: 'contacted',
                                    label: humanizeStatus('contacted', locale).label,
                                  },
                                  {
                                    value: 'under_discussion',
                                    label: humanizeStatus('under_discussion', locale).label,
                                  },
                                  {
                                    value: 'quoted',
                                    label: humanizeStatus('quoted', locale).label,
                                  },
                                  {
                                    value: 'closed_unsuccessful',
                                    label: humanizeStatus('closed_unsuccessful', locale).label,
                                  },
                                  { value: 'spam', label: humanizeStatus('spam', locale).label },
                                ]}
                              />
                            </div>
                          </div>
                        ) : null}
                      </SurfaceCard>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Configurable Public Business Profile (Explicit Publication Control) */}
            <details
              open={profileEditorOpen}
              onToggle={(e) => setProfileEditorOpen(e.currentTarget.open)}
              className="rounded-[8px] border border-[var(--gh-hairline)] bg-[#141518] p-5"
            >
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                <span className="inline-flex items-center gap-2">
                  <Megaphone className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
                  <span>
                    {locale === 'kn'
                      ? 'ಸಾರ್ವಜನಿಕ ವ್ಯಾಪಾರ ಪುಟ ಸೆಟಪ್'
                      : 'Public Business Profile Configuration'}
                  </span>
                </span>
                <StatusIndicator
                  tone={profileData?.profile?.isPublished ? 'verified' : 'neutral'}
                  label={
                    profileData?.profile?.isPublished
                      ? locale === 'kn'
                        ? 'ಪ್ರಕಟವಾಗಿದೆ'
                        : 'Published'
                      : locale === 'kn'
                        ? 'ಅಪ್ರಕಟಿತ (ಖಾಸಗಿ)'
                        : 'Unpublished Draft'
                  }
                />
              </summary>

              <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-5 space-y-4">
                <p className="text-sm text-[var(--gh-ink-soft)]">
                  {locale === 'kn'
                    ? 'ನೀವು ಒಪ್ಪಿ ಪ್ರಕಟಿಸುವ ಮಾಹಿತಿ ಮಾತ್ರ ಸಾರ್ವಜನಿಕವಾಗಿ ಕಾಣಿಸುತ್ತದೆ. ಗ್ರಾಹಕರ ಹೆಸರು, ವೆಚ್ಚ ಮತ್ತು ಕಾರ್ಮಿಕರ ವಿವರಗಳು ಎಂದಿಗೂ ಪ್ರಕಟವಾಗುವುದಿಲ್ಲ.'
                    : 'Only information you explicitly save and publish appears on /b/slug. Customer names, site addresses, wages, and financials are never published.'}
                </p>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <InputField
                    label={locale === 'kn' ? 'ಸಾರ್ವಜನಿಕ URL ಸ್ಲಗ್' : 'Public URL Slug'}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    required
                  />
                  <InputField
                    label={locale === 'kn' ? 'ವ್ಯಾಪಾರದ ಹೆಸರು' : 'Public Business Name'}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </div>

                <InputField
                  label={locale === 'kn' ? 'ವಿವರಣೆ (ಇಂಗ್ಲಿಷ್)' : 'Business Description (English)'}
                  value={descriptionEn}
                  onChange={(e) => setDescriptionEn(e.target.value)}
                  required
                />
                <InputField
                  label={
                    locale === 'kn'
                      ? 'ವಿವರಣೆ (ಕನ್ನಡ - ಐಚ್ಛಿಕ)'
                      : 'Business Description (Kannada - optional)'
                  }
                  value={descriptionKn}
                  onChange={(e) => setDescriptionKn(e.target.value)}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <InputField
                    label={
                      locale === 'kn' ? 'ಸೇವೆಗಳು (ಕಾಮಾದಿಂದ ಪ್ರತ್ಯೇಕಿಸಿ)' : 'Services (comma-separated)'
                    }
                    value={servicesCsv}
                    onChange={(e) => setServicesCsv(e.target.value)}
                    required
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಸೇವಾ ಪ್ರದೇಶಗಳು' : 'Service Areas (comma-separated)'}
                    value={areasCsv}
                    onChange={(e) => setAreasCsv(e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <InputField
                    label={
                      locale === 'kn' ? 'ಸಾರ್ವಜನಿಕ ಫೋನ್ (ಐಚ್ಛಿಕ)' : 'Approved Public Phone (optional)'
                    }
                    value={publicPhone}
                    onChange={(e) => setPublicPhone(e.target.value)}
                  />
                  <InputField
                    label={
                      locale === 'kn' ? 'ಸಾರ್ವಜನಿಕ ಇಮೇಲ್ (ಐಚ್ಛಿಕ)' : 'Approved Public Email (optional)'
                    }
                    type="email"
                    value={publicEmail}
                    onChange={(e) => setPublicEmail(e.target.value)}
                  />
                </div>

                <div className="space-y-4 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-editorial text-lg font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn'
                        ? `ಪೋರ್ಟ್‌ಫೋಲಿಯೋ ಕೆಲಸಗಳು (${portfolioItems.length})`
                        : `Portfolio Showcase Entries (${portfolioItems.length})`}
                    </h3>
                    <span className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn'
                        ? 'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಪ್ರಸ್ತುತ ನಿಷ್ಕ್ರಿಯ (ಸುರಕ್ಷಿತ ಸ್ಟೋರೇಜ್ ಬಾಕಿ)'
                        : 'Photo uploads deferred until secure storage + EXIF removal active'}
                    </span>
                  </div>

                  {portfolioItems.length > 0 ? (
                    <ul className="space-y-2">
                      {portfolioItems.map((item, idx) => (
                        <li
                          key={item.id ?? `${item.title}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-[var(--gh-ink)]">
                              {item.title}{' '}
                              {item.completionYear ? (
                                <span className="text-xs text-[var(--gh-accent)]">
                                  ({item.completionYear})
                                </span>
                              ) : null}
                            </p>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {item.category} · {item.city} ·{' '}
                              {humanizeStatus(item.projectStatus ?? 'completed', locale).label} ·{' '}
                              {
                                humanizeStatus(
                                  item.verificationLabel ?? 'contractor_reported',
                                  locale,
                                ).label
                              }
                            </p>
                            <p className="mt-1 text-xs text-[var(--gh-ink-soft)]">{item.summary}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 text-xs text-[var(--gh-ink)]">
                              <input
                                type="checkbox"
                                checked={item.customerPublishConsent !== false}
                                onChange={(e) =>
                                  setPortfolioItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx
                                        ? { ...row, customerPublishConsent: e.target.checked }
                                        : row,
                                    ),
                                  )
                                }
                              />
                              <span>{locale === 'kn' ? 'ಒಪ್ಪಿಗೆ' : 'Consent'}</span>
                            </label>
                            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 text-xs text-[var(--gh-ink)]">
                              <input
                                type="checkbox"
                                checked={item.isVisible !== false}
                                onChange={(e) =>
                                  setPortfolioItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, isVisible: e.target.checked } : row,
                                    ),
                                  )
                                }
                              />
                              <span>{locale === 'kn' ? 'ತೋರಿಸು' : 'Show'}</span>
                            </label>
                            <Button
                              type="button"
                              variant="ghost"
                              size="md"
                              onClick={() =>
                                setPortfolioItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                              }
                              aria-label="Remove portfolio item"
                            >
                              <Trash2 className="h-4 w-4 text-[#C68B3C]" aria-hidden="true" />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <InputField
                      label={locale === 'kn' ? 'ಹೊಸ ಕೆಲಸದ ಶೀರ್ಷಿಕೆ' : 'Add Work Example Title'}
                      value={newPfTitle}
                      onChange={(e) => setNewPfTitle(e.target.value)}
                      placeholder={locale === 'kn' ? 'ಬಸವನಗುಡಿ ಮನೆ ನಿರ್ಮಾಣ' : 'Basavanagudi Villa G+2'}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ವರ್ಗ' : 'Category'}
                      value={newPfCategory}
                      onChange={(e) => setNewPfCategory(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ನಗರ / ಪ್ರದೇಶ' : 'City / Area'}
                      value={newPfCity}
                      onChange={(e) => setNewPfCity(e.target.value)}
                    />
                    <SelectField
                      label={locale === 'kn' ? 'ಕೆಲಸದ ಸ್ಥಿತಿ' : 'Project Status'}
                      value={newPfStatus}
                      onChange={(e) =>
                        setNewPfStatus(e.target.value === 'ongoing' ? 'ongoing' : 'completed')
                      }
                      options={[
                        { value: 'completed', label: locale === 'kn' ? 'ಪೂರ್ಣಗೊಂಡಿದೆ' : 'Completed' },
                        { value: 'ongoing', label: locale === 'kn' ? 'ನಡೆಯುತ್ತಿದೆ' : 'Ongoing' },
                      ]}
                    />
                    <SelectField
                      label={locale === 'kn' ? 'ಮೂಲ ಮತ್ತು ದೃಢೀಕರಣ' : 'Record Origin'}
                      value={newPfOrigin}
                      onChange={(e) =>
                        setNewPfOrigin(
                          e.target.value === 'nirmaan_project'
                            ? 'nirmaan_project'
                            : 'pre_nirmaan_contractor_reported',
                        )
                      }
                      options={[
                        {
                          value: 'pre_nirmaan_contractor_reported',
                          label:
                            locale === 'kn'
                              ? 'ಹಿಂದಿನ ಕೆಲಸ (ಗುತ್ತಿಗೆದಾರರ ವರದಿ)'
                              : 'Pre-Gahariel (Contractor-Reported)',
                        },
                        {
                          value: 'nirmaan_project',
                          label:
                            locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ ಸೈಟ್ (ದಾಖಲಿತ)' : 'Gahariel Project (Recorded)',
                        },
                      ]}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಪೂರ್ಣ ವರ್ಷ' : 'Completion Year'}
                      value={newPfYear}
                      onChange={(e) => setNewPfYear(e.target.value)}
                    />
                  </div>
                  <InputField
                    label={
                      locale === 'kn'
                        ? 'ಕೆಲಸದ ಸಾರಾಂಶ (ಖಾಸಗಿ ವಿಳಾಸ ಬೇಡ)'
                        : 'Public Summary (no client address)'
                    }
                    value={newPfSummary}
                    onChange={(e) => setNewPfSummary(e.target.value)}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--gh-ink)]">
                      <input
                        type="checkbox"
                        checked={newPfConsent}
                        onChange={(e) => setNewPfConsent(e.target.checked)}
                      />
                      <span>
                        {locale === 'kn'
                          ? 'ಮನೆ ಮಾಲೀಕರ ಸಮ್ಮತಿ ಪಡೆದಿದ್ದೇನೆ (ಪ್ರಕಟಿಸಲು)'
                          : 'Homeowner publish consent confirmed'}
                      </span>
                    </label>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => {
                        if (newPfTitle.trim().length < 3 || newPfSummary.trim().length < 5) {
                          pushToast({
                            title: 'Enter work title & summary',
                            titleKn: 'ಕೆಲಸದ ಶೀರ್ಷಿಕೆ ಮತ್ತು ವಿವರ ನಮೂದಿಸಿ',
                            tone: 'attention',
                          });
                          return;
                        }
                        setPortfolioItems((prev) => [
                          ...prev,
                          {
                            id: `pf_${createMutationId().slice(0, 8)}`,
                            title: newPfTitle.trim(),
                            category: newPfCategory.trim() || 'Residential',
                            city: newPfCity.trim() || 'Bengaluru',
                            summary: newPfSummary.trim(),
                            completionYear: newPfYear.trim() || null,
                            projectStatus: newPfStatus,
                            originType: newPfOrigin,
                            verificationLabel:
                              newPfOrigin === 'nirmaan_project'
                                ? 'nirmaan_recorded'
                                : 'contractor_reported',
                            customerPublishConsent: newPfConsent,
                            isVisible: true,
                          },
                        ]);
                        setNewPfTitle('');
                        setNewPfSummary('');
                      }}
                    >
                      {locale === 'kn' ? 'ಪಟ್ಟಿಗೆ ಸೇರಿಸಿ' : 'Add Work Item'}
                    </Button>
                  </div>
                </div>

                {/* Consented Client Testimonials */}
                <div className="space-y-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-4">
                  <h3 className="font-editorial text-lg font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn'
                      ? `ಸಮ್ಮತಿಸಿದ ಗ್ರಾಹಕರ ಅಭಿಪ್ರಾಯಗಳು (${testimonials.length})`
                      : `Consented Client Testimonials (${testimonials.length})`}
                  </h3>
                  {testimonials.map((tm, idx) => (
                    <div
                      key={tm.id ?? `${tm.clientName}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-3 py-2 text-sm"
                    >
                      <p className="text-[var(--gh-ink-soft)]">
                        “{tm.quote}” — <strong className="text-[var(--gh-ink)]">{tm.clientName}</strong>
                        {tm.city ? ` (${tm.city})` : ''}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="md"
                        onClick={() =>
                          setTestimonials((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                        }
                        aria-label="Remove testimonial"
                      >
                        <Trash2 className="h-4 w-4 text-[#C68B3C]" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <InputField
                      label={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಹೆಸರು' : 'Client Name (Consented)'}
                      value={newTmName}
                      onChange={(e) => setNewTmName(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ನಗರ' : 'City'}
                      value={newTmCity}
                      onChange={(e) => setNewTmCity(e.target.value)}
                    />
                  </div>
                  <InputField
                    label={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಮಾತು' : 'Approved Testimonial Quote'}
                    value={newTmQuote}
                    onChange={(e) => setNewTmQuote(e.target.value)}
                  />
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--gh-ink)]">
                    <input
                      type="checkbox"
                      checked={newTmConsent}
                      onChange={(e) => setNewTmConsent(e.target.checked)}
                    />
                    <span>
                      {locale === 'kn'
                        ? 'ಈ ಅಭಿಪ್ರಾಯವನ್ನು ಪ್ರಕಟಿಸಲು ಗ್ರಾಹಕರ ಸ್ಪಷ್ಟ ಅನುಮತಿ ಇದೆ'
                        : 'Explicit customer permission granted to display this quote'}
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button type="submit" loading={savingProfile} disabled={!isOnline}>
                    {locale === 'kn' ? 'ವ್ಯಾಪಾರ ಪುಟದ ಕರಡು ಉಳಿಸಿ' : 'Save Business Profile Draft'}
                  </Button>
                  {profileData?.profile ? (
                    profileData.profile.isPublished ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!isOnline}
                        onClick={() => void handlePublishToggle('unpublish')}
                      >
                        {locale === 'kn' ? 'ಪ್ರಕಟಣೆ ಹಿಂಪಡೆಯಿರಿ' : 'Unpublish Profile'}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!isOnline}
                        onClick={() => void handlePublishToggle('publish')}
                      >
                        {locale === 'kn' ? 'ಸಾರ್ವಜನಿಕವಾಗಿ ಪ್ರಕಟಿಸಿ' : 'Publish Business Profile'}
                      </Button>
                    )
                  ) : null}
                </div>
              </form>
            </details>
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
