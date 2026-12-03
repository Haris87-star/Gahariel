import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { CheckCircle2, Copy, ExternalLink, Globe, Megaphone, Share2, UserPlus } from 'lucide-react';
import {
  Button,
  EmptyState,
  InputField,
  LoadingState,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@nirmaan/ui';
import { z } from 'zod';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId, parseRupeesToPaise } from '../../lib/moneyInput.js';
import { buildManualWhatsAppShareUrl, buildShareOriginUrl } from '../../lib/shareLinks.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const profileGetSchema = z.object({
  publicProfilesEnabled: z.boolean(),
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
      portfolioItems: z.array(
        z.object({
          title: z.string(),
          category: z.string(),
          city: z.string(),
          summary: z.string(),
        }),
      ),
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
  const [portfolioTitle, setPortfolioTitle] = useState('');
  const [portfolioSummary, setPortfolioSummary] = useState('');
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
        if (p.portfolioItems[0]) {
          setPortfolioTitle(p.portfolioItems[0].title);
          setPortfolioSummary(p.portfolioItems[0].summary);
        }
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
      const portfolioItems =
        portfolioTitle.trim() && portfolioSummary.trim()
          ? [
              {
                title: portfolioTitle.trim(),
                category: services[0] ?? 'Civil Construction',
                city: serviceAreas[0] ?? 'Bengaluru',
                summary: portfolioSummary.trim(),
              },
            ]
          : [];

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
            portfolioItems,
            ...(profileData?.profile ? { expectedVersion: profileData.profile.version } : {}),
          },
        },
      );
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

        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,164,119,0.22)] pb-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
              {activeMembership?.tenantName ?? ''} · LeadConnect
            </p>
            <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ವ್ಯಾಪಾರ ಪುಟ ಮತ್ತು ಗ್ರಾಹಕ ವಿಚಾರಣೆಗಳು' : 'LeadConnect & Business Page'}
            </h1>
          </div>
          {publicUrlPath && profileData?.profile?.isPublished ? (
            <div className="flex flex-wrap gap-2">
              <Link
                to={publicUrlPath}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[#C6A477] px-3.5 py-2 text-sm font-semibold text-[#C6A477] hover:bg-[#17181B]"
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
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[rgba(198,164,119,0.4)] bg-[#17181B] px-3.5 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
              >
                <Share2 className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                <span>{locale === 'kn' ? 'WhatsApp ಹಂಚಿ' : 'WhatsApp Share'}</span>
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
            </div>
          ) : null}
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <>
            {/* Genuine Funnel Metrics (Strictly Recorded Tenant Rows) */}
            {leadsData ? (
              <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[rgba(198,164,119,0.18)] sm:grid-cols-5">
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[#C6A477] uppercase">
                    {locale === 'kn' ? 'ಹೊಸದು' : 'New Enquiries'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[#F1EDE6]">
                    {leadsData.metrics.newCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[#C6A477] uppercase">
                    {locale === 'kn' ? 'ಚರ್ಚೆಯಲ್ಲಿ' : 'Under Discussion'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[#F1EDE6]">
                    {leadsData.metrics.underDiscussionCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[#C6A477] uppercase">
                    {locale === 'kn' ? 'ಕೊಟೇಷನ್ ಲಿಂಕ್' : 'Quoted'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[#F1EDE6]">
                    {leadsData.metrics.quotationLinkedCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[#C6A477] uppercase">
                    {locale === 'kn' ? 'ಪರಿವರ್ತಿತ' : 'Converted'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[#63c18c]">
                    {leadsData.metrics.convertedCount}
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[#C6A477] uppercase">
                    {locale === 'kn' ? 'ಪರಿವರ್ತನೆ ದರ' : 'Conversion Rate'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[#F1EDE6]">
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
                <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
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
                              <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                                {lead.customerName}
                              </h3>
                              <StatusIndicator tone={st.tone} label={st.label} />
                            </div>
                            <p className="text-sm text-[#C6A477]">
                              {lead.requestedService ?? 'Construction'} · {lead.siteLocation ?? ''}
                              {lead.budgetRangeLabel ? ` · ${lead.budgetRangeLabel}` : ''}
                            </p>
                            <p className="text-sm text-[#d4d2cc]">{lead.scopeSummary}</p>
                            <p className="text-xs text-[#929395]">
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
                          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[rgba(241,237,230,0.1)] pt-3 sm:grid-cols-3">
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
              className="rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#141518] p-5"
            >
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                <span className="inline-flex items-center gap-2">
                  <Megaphone className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />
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
                <p className="text-sm text-[#b9babd]">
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

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <InputField
                    label={
                      locale === 'kn' ? 'ಕೆಲಸದ ಉದಾಹರಣೆ ಶೀರ್ಷಿಕೆ (ಐಚ್ಛಿಕ)' : 'Work Example Title (optional)'
                    }
                    value={portfolioTitle}
                    onChange={(e) => setPortfolioTitle(e.target.value)}
                  />
                  <InputField
                    label={
                      locale === 'kn' ? 'ಕೆಲಸದ ಉದಾಹರಣೆ ವಿವರ (ಐಚ್ಛಿಕ)' : 'Work Example Summary (optional)'
                    }
                    value={portfolioSummary}
                    onChange={(e) => setPortfolioSummary(e.target.value)}
                  />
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
