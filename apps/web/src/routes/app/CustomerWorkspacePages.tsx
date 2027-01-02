import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import {
  Bell,
  Building2,
  Camera,
  CheckCircle2,
  FileSignature,
  FileSpreadsheet,
  GitBranch,
  Home,
  IndianRupee,
  MessageSquare,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  InputField,
  LoadingState,
  MoneyAmount,
  ProgressIndicator,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
  type NavItem,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { ProgressRing, RoleWorkspaceBanner } from '../../components/ReferenceBDossier.js';
import { SiteMaterialRequestsCard } from '../../components/SiteMaterialRequestsCard.js';
import {
  formatIstCaptureTimestamp,
  SiteGeoBadge,
  SitePhotoLightbox,
  type SiteLightboxPhoto,
} from '../../components/SiteCameraCapture.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId, parseRupeesToPaise, todayIsoIst } from '../../lib/moneyInput.js';
import { prefetchRoute } from '../../lib/routePrefetch.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { CustomerLifecycleCard } from './ProjectLifecyclePanel.js';
import { CHANGE_TYPES } from './ContractorScopeLockPage.js';

export function useCustomerNavItems(locale: 'en' | 'kn'): NavItem[] {
  return [
    {
      to: '/app/customer',
      label: locale === 'kn' ? 'ನನ್ನ ಮನೆ' : 'My Home',
      icon: <Home className="h-5 w-5" aria-hidden="true" />,
      end: true,
      onPrefetch: () => prefetchRoute('/app/customer'),
    },
    {
      to: '/app/customer/projects',
      label: locale === 'kn' ? 'ಯೋಜನೆಗಳು' : 'My Projects',
      icon: <Building2 className="h-5 w-5" aria-hidden="true" />,
      onPrefetch: () => prefetchRoute('/app/customer/projects'),
    },
    {
      to: '/app/customer/payments',
      label: locale === 'kn' ? 'ಪಾವತಿಗಳು' : 'Payments',
      icon: <IndianRupee className="h-5 w-5" aria-hidden="true" />,
      onPrefetch: () => prefetchRoute('/app/customer/payments'),
    },
    {
      to: '/app/notifications',
      label: locale === 'kn' ? 'ಸೂಚನೆಗಳು' : 'Alerts',
      icon: <Bell className="h-5 w-5" aria-hidden="true" />,
      onPrefetch: () => prefetchRoute('/app/notifications'),
    },
  ];
}

const customerOverviewSchema = z.object({
  projects: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      nameKn: z.string().nullable(),
      businessName: z.string(),
      siteAddress: z.string(),
      city: z.string(),
      status: z.string(),
      agreedContractPaise: z.number().nullable(),
      confirmedPaymentsPaise: z.number(),
      pendingPaymentsPaise: z.number(),
      outstandingBalancePaise: z.number(),
      customerOverpaymentCreditPaise: z.number(),
      progressPercent: z.number(),
      hasMilestones: z.boolean(),
      coverPhotoUrl: z.string().nullable().optional(),
    }),
  ),
  pendingQuotations: z.array(
    z.object({
      id: z.string(),
      project_id: z.string(),
      project_name: z.string(),
      quote_number: z.string(),
      revision_number: z.number(),
      valid_until: z.string().nullable(),
      total_paise: z.number(),
      version: z.number(),
    }),
  ),
  issuedPaymentRequests: z.array(
    z.object({
      id: z.string(),
      project_id: z.string(),
      project_name: z.string(),
      invoice_number: z.string(),
      title: z.string(),
      total_paise: z.number(),
      due_date: z.string().nullable(),
      status: z.string(),
    }),
  ),
  recentUpdates: z.array(
    z.object({
      id: z.string(),
      project_id: z.string(),
      project_name: z.string(),
      update_date: z.string(),
      title: z.string(),
      work_completed: z.string(),
      current_activity: z.string(),
      status: z.string(),
    }),
  ),
  totals: z.object({
    revisedContractValuePaise: z.number(),
    confirmedPaymentsPaise: z.number(),
    pendingReportedPaymentsPaise: z.number(),
    outstandingBalancePaise: z.number(),
    customerOverpaymentCreditPaise: z.number(),
  }),
});

const customerCrSchema = z.object({
  id: z.string(),
  projectId: z.string().optional(),
  crNumber: z.string(),
  changeType: z.string(),
  title: z.string(),
  description: z.string(),
  state: z.string(),
  isBaseVersionCurrent: z.boolean(),
  netCustomerDeltaPaise: z.number(),
  completedWorkValuePaise: z.number(),
  recoverableMaterialCreditPaise: z.number(),
  nonRecoverableMaterialPaise: z.number(),
  taxDeltaPaise: z.number(),
  scheduleImpactDays: z.number(),
  version: z.number(),
});

const customerProjectDossierSchema = z.object({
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
    nameKn: z.string().nullable(),
    siteAddress: z.string(),
    city: z.string(),
    constructionCategory: z.string(),
    scopeSummary: z.string().nullable(),
    status: z.string(),
    startDate: z.string().nullable(),
    targetEndDate: z.string().nullable(),
    agreedContractPaise: z.number().nullable(),
    progressPercent: z.number(),
    hasMilestones: z.boolean(),
    coverPhotoUrl: z.string().nullable().optional(),
  }),
  milestones: z.array(
    z.object({
      id: z.string(),
      sort_order: z.number(),
      title: z.string(),
      title_kn: z.string().nullable(),
      weight_bps: z.number(),
      status: z.string(),
      target_date: z.string().nullable(),
      completed_at: z.string().nullable(),
    }),
  ),
  updates: z.array(
    z.object({
      id: z.string(),
      updateDate: z.string(),
      title: z.string(),
      workCompleted: z.string(),
      currentActivity: z.string(),
      upcomingWork: z.string().nullable(),
      delaysOrIssues: z.string().nullable(),
      decisionsRequired: z.string().nullable(),
      customerNotes: z.string().nullable(),
      plannedWorkQtyMilli: z.number().nullable().optional(),
      reportedCompletedQtyMilli: z.number().nullable().optional(),
      remainingWorkQtyMilli: z.number().nullable().optional(),
      qtyUnit: z.string().nullable().optional(),
      progressClaimKind: z.string().optional(),
      status: z.string(),
      publishedAt: z.string().nullable(),
    }),
  ),
  quotations: z.array(
    z.object({
      id: z.string(),
      quote_number: z.string(),
      revision_number: z.number(),
      status: z.string(),
      issue_date: z.string().nullable(),
      valid_until: z.string().nullable(),
      work_description: z.string().nullable(),
      subtotal_paise: z.number(),
      tax_paise: z.number(),
      total_paise: z.number(),
      terms_exclusions: z.string().nullable(),
      decision_note: z.string().nullable(),
      converted_contract_id: z.string().nullable(),
      version: z.number(),
    }),
  ),
  contracts: z.array(
    z.object({
      id: z.string(),
      contractNumber: z.string(),
      title: z.string().nullable(),
      scopeSummary: z.string().nullable(),
      materialResponsibility: z.string().nullable(),
      labourResponsibility: z.string().nullable(),
      exclusions: z.string().nullable(),
      agreedAmountPaise: z.number(),
      contractStage: z.string(),
      acceptanceProvenance: z.string(),
      startDate: z.string().nullable(),
      targetEndDate: z.string().nullable(),
      termsText: z.string().nullable(),
      currentVersionId: z.string().nullable(),
      version: z.number(),
    }),
  ),
  contractVersions: z.array(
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
  changeRequests: z.array(customerCrSchema),
  financialSummary: z.object({
    originalContractValuePaise: z.number(),
    implementedChangesDeltaPaise: z.number(),
    revisedContractValuePaise: z.number(),
    confirmedPaymentsPaise: z.number(),
    pendingReportedPaymentsPaise: z.number(),
    refundsPaise: z.number(),
    netPaymentsReceivedPaise: z.number(),
    outstandingBalancePaise: z.number(),
    customerOverpaymentCreditPaise: z.number(),
    proposedScopeLockCreditsPaise: z.number(),
    stageRequestsIssuedTotalPaise: z.number(),
    stageRequestsRemainingDuePaise: z.number(),
  }),
  paymentRequests: z.array(
    z.object({
      id: z.string(),
      invoiceNumber: z.string(),
      title: z.string(),
      description: z.string().nullable(),
      amountPaise: z.number(),
      taxPaise: z.number(),
      totalPaise: z.number(),
      allocatedPaidPaise: z.number(),
      remainingDuePaise: z.number(),
      dueDate: z.string().nullable(),
      status: z.string(),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      invoiceId: z.string().nullable(),
      direction: z.string(),
      paymentKind: z.string(),
      method: z.string(),
      referenceNo: z.string().nullable(),
      description: z.string().nullable(),
      status: z.string(),
      reportedByRole: z.string(),
      amountPaise: z.number(),
      receivedAt: z.string(),
    }),
  ),
  media: z.object({
    capabilities: z.object({
      mode: z.string(),
      cloud_persistence_enabled: z.boolean(),
      note: z.string(),
    }),
    items: z.array(z.unknown()),
  }),
  clarifications: z.array(
    z.object({
      id: z.string(),
      target_type: z.string(),
      target_id: z.string().nullable(),
      author_role: z.string(),
      author_name: z.string(),
      message_text: z.string(),
      created_at: z.string(),
    }),
  ),
});

export function CustomerHomePage() {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useCustomerNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<z.infer<typeof customerOverviewSchema> | null>(null);
  const [customerCrs, setCustomerCrs] = useState<z.infer<typeof customerCrSchema>[]>([]);
  const [crComment, setCrComment] = useState('');
  const [actingCrId, setActingCrId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<SiteLightboxPhoto | null>(null);

  async function refreshHome() {
    try {
      const [ovRes, crRes] = await Promise.all([
        apiRequest('/api/v1/customer/overview', customerOverviewSchema),
        apiRequest(
          '/api/v1/change-requests',
          z.object({ changeRequests: z.array(customerCrSchema) }),
        ).catch(() => ({ data: { changeRequests: [] } })),
      ]);
      setOverview(ovRes.data);
      setCustomerCrs(crRes.data.changeRequests);
      setError(null);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load your home workspace.',
          'ನಿಮ್ಮ ಮನೆ ನಿರ್ಮಾಣ ಮಾಹಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => refreshHome());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCustomerCrDecision(
    cr: z.infer<typeof customerCrSchema>,
    targetState: 'customer_approved' | 'clarification_requested' | 'disputed' | 'rejected',
  ) {
    setActingCrId(cr.id);
    try {
      await apiRequest(
        `/api/v1/change-requests/${cr.id}/transition`,
        z.object({ changeRequestId: z.string(), state: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            targetState,
            expectedVersion: cr.version,
            ...(targetState === 'customer_approved'
              ? { customerApprovalMode: 'in_app_customer_approved' }
              : {}),
            ...(crComment.trim() ? { comment: crComment.trim() } : {}),
          },
        },
      );
      setCrComment('');
      pushToast({
        title: humanizeStatus(targetState, 'en').label,
        titleKn: humanizeStatus(targetState, 'kn').label,
        tone: targetState === 'customer_approved' ? 'verified' : 'attention',
      });
      await refreshHome();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to submit homeowner response.',
          'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಯನ್ನು ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setActingCrId(null);
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.customer} navItems={navItems}>
      <div className="space-y-8">
        <RoleWorkspaceBanner
          eyebrow={activeMembership?.tenantName ?? t.shells.roles.customer}
          title={locale === 'kn' ? 'ನಿಮ್ಮ ಮನೆ ನಿರ್ಮಾಣದ ಸಂಪೂರ್ಣ ನೋಟ' : 'Your Home Construction Dossier'}
          subtitle={
            locale === 'kn'
              ? 'ಮನೆಯ ಪ್ರಗತಿ, ಕೊಟೇಷನ್, ಕೆಲಸದ ಬದಲಾವಣೆ ಒಪ್ಪಿಗೆಗಳು ಮತ್ತು ಪಾವತಿ ವಿವರಗಳನ್ನು ಇಲ್ಲಿ ಪಾರದರ್ಶಕವಾಗಿ ನೋಡಿ.'
              : 'Follow site progress, review quotations and work-change approvals, and track your payments cleanly.'
          }
          imageSrc="/images/sunlit/courtyard-living.webp"
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : !overview || overview.projects.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಇನ್ನೂ ಮನೆ ಸೈಟ್ ಜೋಡಿಸಿಲ್ಲ' : 'No home project assigned yet'}
            description={
              locale === 'kn'
                ? 'ನಿಮ್ಮ ಗುತ್ತಿಗೆದಾರರು ಸೈಟ್ ಜೋಡಿಸಿದ ತಕ್ಷಣ ವಿವರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                : 'Your builder will link your home project to this account shortly.'
            }
          />
        ) : (
          <>
            {/* Calm Homeowner Decision Strip — only shown when builder awaits homeowner action */}
            {overview.pendingQuotations.length > 0 ||
            overview.issuedPaymentRequests.length > 0 ||
            customerCrs.some(
              (c) => c.state === 'contractor_approved' || c.state === 'clarification_requested',
            ) ? (
              <section
                aria-label={locale === 'kn' ? 'ನಿಮ್ಮ ಗಮನಕ್ಕೆ' : 'Awaiting your review'}
                className="gh-glass-strong flex flex-wrap items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] px-4 py-3"
              >
                <span className="text-xs font-semibold tracking-[0.16em] text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ನಿಮ್ಮ ಪರಿಶೀಲನೆಗೆ:' : 'Awaiting your review:'}
                </span>
                {overview.pendingQuotations.length > 0 ? (
                  <Link
                    to={`/app/customer/projects/${overview.pendingQuotations[0]!.project_id}`}
                    className="inline-flex min-h-[38px] items-center rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    {overview.pendingQuotations.length}{' '}
                    {locale === 'kn' ? 'ಕೊಟೇಷನ್ ಬಾಕಿ' : 'quotation to review'}
                  </Link>
                ) : null}
                {customerCrs.filter(
                  (c) => c.state === 'contractor_approved' || c.state === 'clarification_requested',
                ).length > 0 ? (
                  <a
                    href="#customer-home-scopelock"
                    className="inline-flex min-h-[38px] items-center rounded-[4px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-3 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    {
                      customerCrs.filter(
                        (c) =>
                          c.state === 'contractor_approved' ||
                          c.state === 'clarification_requested',
                      ).length
                    }{' '}
                    {locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ ಅನುಮೋದನೆ' : 'work change decision'}
                  </a>
                ) : null}
                {overview.issuedPaymentRequests.length > 0 ? (
                  <Link
                    to="/app/customer/payments"
                    className="inline-flex min-h-[38px] items-center rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    {overview.issuedPaymentRequests.length}{' '}
                    {locale === 'kn' ? 'ಹಂತದ ಪಾವತಿ ವಿನಂತಿ' : 'stage payment request'}
                  </Link>
                ) : null}
              </section>
            ) : null}

            {/* Customer-Safe Financial Clarity Strip */}
            <div className="grid grid-cols-2 gap-px border border-[var(--gh-hairline)] bg-[rgba(198,164,119,0.16)] sm:grid-cols-4">
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ' : 'Agreed Contract'}
                </p>
                <p className="mt-1 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={overview.totals.revisedContractValuePaise} />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ದೃಢೀಕೃತ ಪಾವತಿ' : 'Confirmed Paid'}
                </p>
                <p className="mt-1 font-editorial text-2xl font-bold text-[#1E6B47]">
                  <MoneyAmount paise={overview.totals.confirmedPaymentsPaise} />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಪರಿಶೀಲನೆಯಲ್ಲಿ' : 'Pending Verification'}
                </p>
                <p className="mt-1 font-editorial text-2xl font-bold text-[#8C5610]">
                  <MoneyAmount paise={overview.totals.pendingReportedPaymentsPaise} />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಬಾಕಿ ಮೊತ್ತ' : 'Balance Due'}
                </p>
                <p className="mt-1 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={overview.totals.outstandingBalancePaise} />
                </p>
              </div>
            </div>

            {/* Active Assigned Home Projects */}
            <section className="space-y-4">
              <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ನಿಮ್ಮ ನಿರ್ಮಾಣ ಯೋಜನೆಗಳು' : 'Assigned Construction Projects'}
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {overview.projects.map((project) => {
                  const st = humanizeStatus(project.status, locale);
                  return (
                    <SurfaceCard key={project.id} elevated>
                      <div className="space-y-3">
                        {project.coverPhotoUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxPhoto({
                                url: project.coverPhotoUrl!,
                                caption:
                                  locale === 'kn' && project.nameKn ? project.nameKn : project.name,
                              })
                            }
                            aria-label={
                              locale === 'kn'
                                ? 'ಮುಖಪುಟ ಚಿತ್ರವನ್ನು ದೊಡ್ಡದಾಗಿ ನೋಡಿ'
                                : 'View full size project cover photo'
                            }
                            className="block w-full cursor-zoom-in overflow-hidden rounded-[6px] border border-[var(--gh-hairline)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)]"
                          >
                            <img
                              src={project.coverPhotoUrl}
                              alt={
                                locale === 'kn' && project.nameKn ? project.nameKn : project.name
                              }
                              loading="lazy"
                              decoding="async"
                              className="h-44 w-full object-cover transition-transform duration-200 hover:scale-[1.02]"
                            />
                          </button>
                        ) : null}
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs text-[var(--gh-accent)]">{project.code}</p>
                            <h3 className="mt-0.5 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                              {locale === 'kn' && project.nameKn ? project.nameKn : project.name}
                            </h3>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {project.siteAddress}, {project.city}
                            </p>
                          </div>
                          <StatusIndicator tone={st.tone} label={st.label} />
                        </div>

                        <ProgressRing
                          percent={project.progressPercent}
                          hasMilestones={project.hasMilestones}
                          locale={locale}
                          size={72}
                        />

                        <div className="flex flex-wrap gap-2 pt-2">
                          <Link
                            to={`/app/customer/projects/${project.id}`}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-bold text-[#FAF7F2] hover:bg-[#9A3C23]"
                          >
                            {locale === 'kn' ? 'ಸಂಪೂರ್ಣ ವಿವರ ತೆರೆಯಿರಿ' : 'Open Project Dossier'}
                          </Link>
                          <Link
                            to={`/app/customer/payments`}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline-strong)] px-3.5 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                          >
                            {locale === 'kn' ? 'ಪಾವತಿಗಳು' : 'Payments'}
                          </Link>
                        </div>
                      </div>
                    </SurfaceCard>
                  );
                })}
              </div>
            </section>

            {/* Quotations Awaiting Decision */}
            {overview.pendingQuotations.length > 0 ? (
              <section className="space-y-4">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn'
                    ? 'ನಿಮ್ಮ ಒಪ್ಪಿಗೆಗೆ ಕಾಯುತ್ತಿರುವ ಕೊಟೇಷನ್‌ಗಳು'
                    : 'Quotations Awaiting Review'}
                </h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {overview.pendingQuotations.map((q) => (
                    <SurfaceCard key={q.id} elevated>
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs text-[var(--gh-accent)]">
                            {q.quote_number} v{q.revision_number}
                          </p>
                          <p className="font-semibold text-[var(--gh-ink)]">{q.project_name}</p>
                          <p className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]">
                            <MoneyAmount paise={q.total_paise} />
                          </p>
                        </div>
                        <Link
                          to={`/app/customer/projects/${q.project_id}`}
                          className="inline-flex min-h-[44px] items-center rounded-[6px] border border-[var(--gh-accent)] px-3.5 py-2 text-sm font-semibold text-[var(--gh-accent)] hover:bg-[var(--gh-surface)]"
                        >
                          {locale === 'kn' ? 'ಪರಿಶೀಲಿಸಿ' : 'Review Quote'}
                        </Link>
                      </div>
                    </SurfaceCard>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Pending ScopeLock Work-Change Decisions */}
            {customerCrs.length > 0 ? (
              <section id="customer-home-scopelock" className="space-y-4">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಕೆಲಸದ ಬದಲಾವಣೆ ಅನುಮೋದನೆಗಳು' : 'ScopeLock Work Change Approvals'}
                </h2>
                <div className="space-y-4">
                  {customerCrs.map((cr) => {
                    const st = humanizeStatus(cr.state, locale);
                    const typeMeta = CHANGE_TYPES.find((c) => c.value === cr.changeType);
                    const canApprove =
                      cr.state === 'contractor_approved' || cr.state === 'clarification_requested';

                    return (
                      <SurfaceCard key={cr.id} elevated={canApprove}>
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-mono text-xs font-semibold text-[var(--gh-accent)]">
                              {cr.crNumber} · {typeMeta ? typeMeta[locale] : cr.changeType}
                            </p>
                            <StatusIndicator tone={st.tone} label={st.label} />
                          </div>
                          <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                            {cr.title}
                          </h3>
                          <p className="text-sm text-[var(--gh-ink-soft)]">{cr.description}</p>
                          <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3 sm:grid-cols-4">
                            <div>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {locale === 'kn' ? 'ಒಟ್ಟು ವ್ಯತ್ಯಾಸ' : 'Price Impact'}
                              </p>
                              <p className="font-editorial text-lg font-bold text-[var(--gh-ink)]">
                                <MoneyAmount paise={cr.netCustomerDeltaPaise} showSign />
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {locale === 'kn' ? 'ಮುಗಿದ ಕೆಲಸ' : 'Completed Work'}
                              </p>
                              <p className="font-semibold text-[var(--gh-ink)]">
                                <MoneyAmount paise={cr.completedWorkValuePaise} />
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {locale === 'kn' ? 'ಮರುಪಡೆಯುವ ಜಮಾ' : 'Material Credit'}
                              </p>
                              <p className="font-semibold text-[#1E6B47]">
                                <MoneyAmount paise={cr.recoverableMaterialCreditPaise} />
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {locale === 'kn' ? 'ದಿನಗಳ ವ್ಯತ್ಯಾಸ' : 'Schedule Impact'}
                              </p>
                              <p className="font-semibold text-[var(--gh-ink)]">
                                {cr.scheduleImpactDays > 0
                                  ? `+${cr.scheduleImpactDays}`
                                  : cr.scheduleImpactDays}{' '}
                                {locale === 'kn' ? 'ದಿನಗಳು' : 'days'}
                              </p>
                            </div>
                          </div>

                          {canApprove ? (
                            <div className="space-y-3 border-t border-[var(--gh-hairline)] pt-3">
                              <InputField
                                label={
                                  locale === 'kn'
                                    ? 'ನಿಮ್ಮ ಟಿಪ್ಪಣಿ / ಪ್ರಶ್ನೆ (ಐಚ್ಛಿಕ)'
                                    : 'Your Note / Question (optional)'
                                }
                                value={crComment}
                                onChange={(e) => setCrComment(e.target.value)}
                              />
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  size="accessible"
                                  loading={actingCrId === cr.id}
                                  disabled={!isOnline}
                                  onClick={() =>
                                    void handleCustomerCrDecision(cr, 'customer_approved')
                                  }
                                >
                                  {locale === 'kn' ? 'ಬದಲಾವಣೆಗೆ ಒಪ್ಪಿಗೆ ನೀಡಿ' : 'Approve Work Change'}
                                </Button>
                                <Button
                                  type="button"
                                  size="md"
                                  variant="secondary"
                                  disabled={!isOnline}
                                  onClick={() =>
                                    void handleCustomerCrDecision(cr, 'clarification_requested')
                                  }
                                >
                                  {locale === 'kn' ? 'ಸ್ಪಷ್ಟನೆ ಕೇಳಿ' : 'Ask Clarification'}
                                </Button>
                                <Button
                                  type="button"
                                  size="md"
                                  variant="danger"
                                  disabled={!isOnline}
                                  onClick={() => void handleCustomerCrDecision(cr, 'disputed')}
                                >
                                  {locale === 'kn' ? 'ಆಕ್ಷೇಪಿಸಿ' : 'Dispute'}
                                </Button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </SurfaceCard>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Recent Published Site Progress Updates */}
            {overview.recentUpdates.length > 0 ? (
              <section className="space-y-3">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಇತ್ತೀಚಿನ ಸೈಟ್ ಪ್ರಗತಿ ವರದಿಗಳು' : 'Latest Site Progress Updates'}
                </h2>
                <div className="space-y-3">
                  {overview.recentUpdates.map((upd) => (
                    <SurfaceCard key={upd.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                          {upd.project_name} · {formatIndiaDate(upd.update_date, locale)}
                        </p>
                        <StatusIndicator
                          tone="verified"
                          label={humanizeStatus(upd.status, locale).label}
                        />
                      </div>
                      <h3 className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                        {upd.title}
                      </h3>
                      <p className="mt-1 text-sm text-[var(--gh-ink-soft)]">{upd.work_completed}</p>
                    </SurfaceCard>
                  ))}
                </div>
              </section>
            ) : null}

            <div className="flex items-start gap-3 border-l-2 border-[var(--gh-accent)] pl-4 text-sm text-[var(--gh-ink-muted)]">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
              <span>
                {locale === 'kn'
                  ? 'ನಿಮ್ಮ ಮನೆಗೆ ಸಂಬಂಧಿಸಿದ ಪ್ರಗತಿ, ಒಪ್ಪಿಗೆ ಮತ್ತು ಪಾವತಿ ಮಾಹಿತಿ ಮಾತ್ರ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ. ಗುತ್ತಿಗೆದಾರರ ಆಂತರಿಕ ವೆಚ್ಚ ಗೌಪ್ಯವಾಗಿರುತ್ತದೆ.'
                  : 'Only records shared for your home appear here. Your builder’s internal vendor costs and crew wages remain private.'}
              </span>
            </div>
          </>
        )}
      </div>
      <SitePhotoLightbox
        photo={lightboxPhoto}
        locale={locale}
        onClose={() => setLightboxPhoto(null)}
      />
    </AuthenticatedShell>
  );
}

export function CustomerProjectDetailPage() {
  const { projectId: paramProjectId } = useParams();
  const { csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useCustomerNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [projectsList, setProjectsList] = useState<
    z.infer<typeof customerOverviewSchema>['projects']
  >([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(paramProjectId ?? '');
  const [dossier, setDossier] = useState<z.infer<typeof customerProjectDossierSchema> | null>(null);
  const [sitePhotos, setSitePhotos] = useState<
    Array<{
      id: string;
      url: string;
      category: string;
      caption?: string | null | undefined;
      width?: number | null | undefined;
      height?: number | null | undefined;
      sizeBytes?: number | undefined;
      uploadedByName?: string | null | undefined;
      latitude?: number | null | undefined;
      longitude?: number | null | undefined;
      geoAccuracyM?: number | null | undefined;
      geoLabel?: string | null | undefined;
      capturedAt?: string | null | undefined;
      voiceTranscriptLang?: string | null | undefined;
      createdAt: string;
    }>
  >([]);
  const [lightboxPhoto, setLightboxPhoto] = useState<SiteLightboxPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Forms: Quote Note / ScopeLock Request / Clarification
  const [quoteNoteById, setQuoteNoteById] = useState<Record<string, string>>({});
  const [clarificationText, setClarificationText] = useState('');
  const [crTitle, setCrTitle] = useState('');
  const [crType, setCrType] = useState<'add_work' | 'modify_spec' | 'modify_dimensions'>(
    'add_work',
  );
  const [crDesc, setCrDesc] = useState('');
  const [crAmountRupees, setCrAmountRupees] = useState('');
  const [crDrawerOpen, setCrDrawerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function loadProject(targetId?: string) {
    try {
      const ov = await apiRequest('/api/v1/customer/overview', customerOverviewSchema);
      setProjectsList(ov.data.projects);
      const effectiveId = targetId || selectedProjectId || ov.data.projects[0]?.id || '';
      setSelectedProjectId(effectiveId);
      if (effectiveId) {
        const [dos, mediaRes] = await Promise.all([
          apiRequest(
            `/api/v1/customer/projects/${effectiveId}`,
            customerProjectDossierSchema,
          ),
          apiRequest(
            `/api/v1/projects/${effectiveId}/media`,
            z.object({
              media: z.array(
                z.object({
                  id: z.string(),
                  url: z.string(),
                  category: z.string(),
                  caption: z.string().nullable().optional(),
                  width: z.number().nullable().optional(),
                  height: z.number().nullable().optional(),
                  sizeBytes: z.number().optional(),
                  uploadedByName: z.string().nullable().optional(),
                  latitude: z.number().nullable().optional(),
                  longitude: z.number().nullable().optional(),
                  geoAccuracyM: z.number().nullable().optional(),
                  geoLabel: z.string().nullable().optional(),
                  capturedAt: z.string().nullable().optional(),
                  voiceTranscriptLang: z.string().nullable().optional(),
                  createdAt: z.string(),
                }),
              ),
            }),
          ).catch(() => ({ data: { media: [] } })),
        ]);
        setDossier(dos.data);
        setSitePhotos(mediaRes.data.media.filter((m) => m.category === 'daily_progress'));
      } else {
        setDossier(null);
        setSitePhotos([]);
      }
      setError(null);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load project dossier.',
          'ಯೋಜನೆಯ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadProject(paramProjectId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramProjectId]);

  async function handleQuotationDecision(
    quoteId: string,
    version: number,
    decision: 'accept' | 'reject' | 'clarify',
  ) {
    const note = (quoteNoteById[quoteId] ?? '').trim();
    if ((decision === 'reject' || decision === 'clarify') && note.length < 4) {
      pushToast({
        title: 'Enter a short reason or question (at least 4 characters)',
        titleKn: 'ದಯವಿಟ್ಟು ಕನಿಷ್ಠ 4 ಅಕ್ಷರಗಳ ಕಾರಣ ಅಥವಾ ಪ್ರಶ್ನೆ ನಮೂದಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/quotations/${quoteId}/customer-decision`,
        z.object({ quotationId: z.string(), status: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            decision,
            expectedVersion: version,
            ...(note ? { note } : {}),
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title:
          decision === 'accept'
            ? 'Quotation accepted'
            : decision === 'reject'
              ? 'Quotation declined'
              : 'Clarification sent to contractor',
        titleKn:
          decision === 'accept'
            ? 'ಕೊಟೇಷನ್ ಒಪ್ಪಲಾಗಿದೆ'
            : decision === 'reject'
              ? 'ಕೊಟೇಷನ್ ನಿರಾಕರಿಸಲಾಗಿದೆ'
              : 'ಸ್ಪಷ್ಟನೆ ಗುತ್ತಿಗೆದಾರರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: decision === 'accept' ? 'verified' : 'attention',
      });
      await loadProject(selectedProjectId);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to submit quotation decision.',
          'ಕೊಟೇಷನ್ ನಿರ್ಧಾರವನ್ನು ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConvertQuoteToContract(quoteId: string) {
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/quotations/${quoteId}/convert-to-contract`,
        z.object({ contract: z.object({ id: z.string() }), alreadyConverted: z.boolean() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            finalizeImmediately: false,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: 'SmartContract draft generated for contractor sign-off',
        titleKn: 'ಒಪ್ಪಂದ ಕರಡು ಸಿದ್ಧವಾಗಿದೆ — ಗುತ್ತಿಗೆದಾರರ ಸಹಿಗೆ ಬಾಕಿ',
        tone: 'verified',
      });
      await loadProject(selectedProjectId);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to start agreement from quotation.',
          'ಕೊಟೇಷನ್‌ನಿಂದ ಒಪ್ಪಂದ ಪ್ರಾರಂಭಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAcceptIssuedContract(contractId: string) {
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/contracts/${contractId}/approve-v1`,
        z.object({ contractId: z.string(), contractStage: z.string() }),
        { method: 'POST', csrfToken, body: {} },
      );
      pushToast({
        title: 'Construction agreement v1 accepted',
        titleKn: 'ನಿರ್ಮಾಣ ಒಪ್ಪಂದ v1 ಒಪ್ಪಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadProject(selectedProjectId);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to accept agreement.', 'ಒಪ್ಪಂದವನ್ನು ಒಪ್ಪಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCustomerRequestChange(event: FormEvent) {
    event.preventDefault();
    if (!dossier) return;
    const revPaise = parseRupeesToPaise(crAmountRupees || '0') ?? 0;
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/projects/${dossier.project.id}/change-requests`,
        z.object({ changeRequest: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            changeType: crType,
            title: crTitle.trim(),
            description: crDesc.trim(),
            originalWorkValuePaise: 0,
            revisedWorkValuePaise: revPaise,
            scheduleImpactDays: 0,
            clientMutationId: createMutationId(),
          },
        },
      );
      setCrTitle('');
      setCrDesc('');
      setCrAmountRupees('');
      pushToast({
        title: 'Scope change request submitted to contractor',
        titleKn: 'ಕೆಲಸ ಬದಲಾವಣೆ ವಿನಂತಿಯನ್ನು ಗುತ್ತಿಗೆದಾರರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadProject(dossier.project.id);
      setCrDrawerOpen(false);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to create change request.',
          'ಬದಲಾವಣೆ ವಿನಂತಿ ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendClarification(event: FormEvent) {
    event.preventDefault();
    if (!dossier || clarificationText.trim().length < 2) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/projects/${dossier.project.id}/clarifications`,
        z.object({ clarification: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            targetType: 'general',
            messageText: clarificationText.trim(),
            clientMutationId: createMutationId(),
          },
        },
      );
      setClarificationText('');
      await loadProject(dossier.project.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to send message.', 'ಸಂದೇಶ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.customer} navItems={navItems}>
      <div className="space-y-8">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gh-hairline)] pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
              {dossier?.project.name ?? (locale === 'kn' ? 'ನನ್ನ ಯೋಜನೆ' : 'Project Dossier')}
            </h1>
            {projectsList.length > 1 ? (
              <SelectField
                label={locale === 'kn' ? 'ಯೋಜನೆ ಬದಲಿಸಿ' : 'Switch Project'}
                value={selectedProjectId}
                onChange={(e) => {
                  setSelectedProjectId(e.target.value);
                  void loadProject(e.target.value);
                }}
                options={projectsList.map((p) => ({ value: p.id, label: p.name }))}
              />
            ) : null}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => window.print()}
            leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ಮುದ್ರಿಸಿ / PDF' : 'Print / Save PDF'}
          </Button>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : !dossier ? (
          <EmptyState
            title={locale === 'kn' ? 'ಯಾವುದೇ ಯೋಜನೆ ಇಲ್ಲ' : 'No assigned project'}
            description={
              locale === 'kn'
                ? 'ಗುತ್ತಿಗೆದಾರರು ಸೈಟ್ ಹಂಚಿಕೊಂಡ ನಂತರ ವಿವರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                : 'Assigned project records appear here once linked.'
            }
          />
        ) : (
          <div className="print-sheet space-y-8">
            {/* Independent Contractor Business Header & Project Metadata */}
            <SurfaceCard>
              {dossier.project.coverPhotoUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxPhoto({
                      url: dossier.project.coverPhotoUrl!,
                      caption: dossier.project.name,
                    })
                  }
                  aria-label={
                    locale === 'kn'
                      ? 'ಮುಖಪುಟ ಚಿತ್ರವನ್ನು ದೊಡ್ಡದಾಗಿ ನೋಡಿ'
                      : 'View full size project cover photo'
                  }
                  className="mb-4 block w-full cursor-zoom-in overflow-hidden rounded-[6px] border border-[var(--gh-hairline)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)]"
                >
                  <img
                    src={dossier.project.coverPhotoUrl}
                    alt={dossier.project.name}
                    loading="lazy"
                    decoding="async"
                    className="h-52 w-full object-cover transition-transform duration-200 hover:scale-[1.02]"
                  />
                </button>
              ) : null}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸಂಸ್ಥೆ' : 'Contractor Business'}
                  </p>
                  <p className="mt-1 font-semibold text-[var(--gh-ink)]">
                    {dossier.business?.name ?? ''}
                  </p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {dossier.business?.city}, {dossier.business?.state}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ' : 'Current Agreed Contract'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                    <MoneyAmount paise={dossier.financialSummary.revisedContractValuePaise} />
                  </p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಬಾಕಿ:' : 'Balance Due:'}{' '}
                    <MoneyAmount paise={dossier.financialSummary.outstandingBalancePaise} />
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಪ್ರಗತಿ' : 'Recorded Progress'}
                  </p>
                  {dossier.project.hasMilestones ? (
                    <ProgressIndicator
                      label={locale === 'kn' ? 'ಹಂತಗಳು' : 'Milestones'}
                      value={dossier.project.progressPercent}
                    />
                  ) : (
                    <p className="mt-1 text-sm text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಹಂತಗಳು ಬಾಕಿ ಇವೆ' : 'Milestones pending'}
                    </p>
                  )}
                </div>
              </div>
              {dossier.project.scopeSummary ? (
                <p className="mt-4 border-t border-[var(--gh-hairline)] pt-3 text-sm text-[var(--gh-ink-soft)]">
                  {dossier.project.scopeSummary}
                </p>
              ) : null}
            </SurfaceCard>

            <CustomerLifecycleCard
              projectId={dossier.project.id}
              locale={locale}
              csrfToken={csrfToken}
              onChanged={() => loadProject(dossier.project.id)}
            />

            {/* Daily Site Progress Timeline + Honest Media Status */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಸೈಟ್ ಪ್ರಗತಿ ವರದಿಗಳು' : 'Published Site Progress'}
                </h2>
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--gh-ink-muted)]">
                  <Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                  <span>
                    {sitePhotos.length > 0
                      ? locale === 'kn'
                        ? `${sitePhotos.length} ಪ್ರಗತಿ ಫೋಟೋಗಳು ಲಭ್ಯ`
                        : `${sitePhotos.length} progress photos available`
                      : locale === 'kn'
                        ? 'ಇನ್ನೂ ಪ್ರಗತಿ ಫೋಟೋಗಳನ್ನು ಹಂಚಿಕೊಂಡಿಲ್ಲ'
                        : 'No site progress photos uploaded yet'}
                  </span>
                </span>
              </div>
              {sitePhotos.length > 0 ? (
                <div className="space-y-2.5">
                  <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಸೈಟ್ ಪ್ರಗತಿ ಫೋಟೋಗಳು' : 'Site Progress Photos'}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {sitePhotos.map((photo) => (
                      <div
                        key={photo.id}
                        className="overflow-hidden rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)]"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxPhoto({
                              url: photo.url,
                              caption: photo.caption,
                              uploadedByName: photo.uploadedByName,
                              createdAt: photo.createdAt,
                              width: photo.width,
                              height: photo.height,
                              sizeBytes: photo.sizeBytes,
                              latitude: photo.latitude,
                              longitude: photo.longitude,
                              geoAccuracyM: photo.geoAccuracyM,
                              geoLabel: photo.geoLabel,
                              capturedAt: photo.capturedAt,
                              voiceTranscriptLang: photo.voiceTranscriptLang,
                            })
                          }
                          aria-label={
                            photo.caption ??
                            (locale === 'kn' ? 'ಪ್ರಗತಿ ಫೋಟೋ ದೊಡ್ಡದಾಗಿ ನೋಡಿ' : 'Open progress photo')
                          }
                          className="block w-full cursor-zoom-in overflow-hidden bg-[var(--gh-bg)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)]"
                        >
                          <img
                            src={photo.url}
                            alt={
                              photo.caption ??
                              (locale === 'kn' ? 'ಸೈಟ್ ಪ್ರಗತಿ ಫೋಟೋ' : 'Site progress photo')
                            }
                            loading="lazy"
                            decoding="async"
                            className="h-44 w-full object-cover transition-transform duration-200 hover:scale-[1.02]"
                          />
                        </button>
                        <div className="space-y-1.5 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <SiteGeoBadge
                              latitude={photo.latitude}
                              longitude={photo.longitude}
                              geoAccuracyM={photo.geoAccuracyM}
                              locale={locale}
                            />
                            <span className="text-[11px] text-[var(--gh-ink-muted)]">
                              {formatIstCaptureTimestamp(
                                photo.capturedAt ?? photo.createdAt,
                                locale,
                              )}
                            </span>
                          </div>
                          {photo.caption ? (
                            <p className="text-sm font-medium text-[var(--gh-ink)]">
                              {photo.caption}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              {dossier.updates.length === 0 ? (
                <p className="text-sm text-[var(--gh-ink-muted)]">
                  {locale === 'kn'
                    ? 'ಗುತ್ತಿಗೆದಾರರು ಪ್ರಕಟಿಸುವ ಪ್ರತಿದಿನದ ಪ್ರಗತಿ ವರದಿಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                    : 'Published site progress reports from your builder appear here.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {dossier.updates.map((u) => (
                    <SurfaceCard key={u.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                          {formatIndiaDate(u.updateDate, locale)}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {u.progressClaimKind ? (
                            <StatusIndicator
                              tone={
                                u.progressClaimKind === 'supervisor_verified'
                                  ? 'verified'
                                  : 'neutral'
                              }
                              label={humanizeStatus(u.progressClaimKind, locale).label}
                            />
                          ) : null}
                          <StatusIndicator
                            tone="verified"
                            label={humanizeStatus(u.status, locale).label}
                          />
                        </div>
                      </div>
                      <h3 className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                        {u.title}
                      </h3>
                      <p className="mt-2 text-sm text-[var(--gh-ink)]">{u.workCompleted}</p>
                      {typeof u.plannedWorkQtyMilli === 'number' ||
                      typeof u.reportedCompletedQtyMilli === 'number' ? (
                        <p className="mt-1 text-xs text-[var(--gh-accent)] tabular-nums">
                          {locale === 'kn' ? 'ಪ್ರಮಾಣ:' : 'Work qty:'}{' '}
                          {typeof u.reportedCompletedQtyMilli === 'number'
                            ? (u.reportedCompletedQtyMilli / 1000).toFixed(1)
                            : '—'}{' '}
                          /{' '}
                          {typeof u.plannedWorkQtyMilli === 'number'
                            ? (u.plannedWorkQtyMilli / 1000).toFixed(1)
                            : '—'}{' '}
                          {u.qtyUnit ?? ''}
                          {typeof u.remainingWorkQtyMilli === 'number'
                            ? ` · ${locale === 'kn' ? 'ಬಾಕಿ:' : 'Remaining:'} ${(u.remainingWorkQtyMilli / 1000).toFixed(1)} ${u.qtyUnit ?? ''}`
                            : ''}
                        </p>
                      ) : null}
                      <p className="mt-1 text-sm text-[var(--gh-ink-soft)]">
                        {locale === 'kn' ? 'ಪ್ರಸ್ತುತ ಕೆಲಸ: ' : 'Ongoing: '}
                        {u.currentActivity}
                      </p>
                      {u.upcomingWork ? (
                        <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                          {locale === 'kn' ? 'ಮುಂದಿನ ಕೆಲಸ: ' : 'Next: '}
                          {u.upcomingWork}
                        </p>
                      ) : null}
                      {u.decisionsRequired ? (
                        <p className="mt-2 rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] p-2 text-xs text-[var(--gh-accent)]">
                          {locale === 'kn' ? 'ನಿಮ್ಮ ನಿರ್ಧಾರ ಅಗತ್ಯ: ' : 'Decision requested: '}
                          {u.decisionsRequired}
                        </p>
                      ) : null}
                    </SurfaceCard>
                  ))}
                </div>
              )}
            </section>

            {/* Quotations Review & Quote -> SmartContract v1 Conversion */}
            <section className="space-y-4">
              <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಕೊಟೇಷನ್‌ಗಳು ಮತ್ತು ಒಪ್ಪಂದ' : 'Quotations & Agreements'}
              </h2>
              {dossier.quotations.map((q) => {
                const st = humanizeStatus(q.status, locale);
                return (
                  <SurfaceCard key={q.id} elevated={q.status === 'sent'}>
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FileSpreadsheet className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                          <span className="font-mono text-sm font-semibold text-[var(--gh-ink)]">
                            {q.quote_number} (v{q.revision_number})
                          </span>
                        </div>
                        <StatusIndicator tone={st.tone} label={st.label} />
                      </div>
                      <p className="text-sm text-[var(--gh-ink-soft)]">{q.work_description}</p>
                      <p className="font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                        <MoneyAmount paise={q.total_paise} />
                      </p>
                      {q.valid_until ? (
                        <p className="text-xs text-[var(--gh-ink-muted)]">
                          {locale === 'kn' ? 'ಮಾನ್ಯತೆ ದಿನಾಂಕ:' : 'Valid until:'}{' '}
                          {formatIndiaDate(q.valid_until, locale)}
                        </p>
                      ) : null}

                      {q.status === 'sent' ? (
                        <div className="no-print space-y-3 border-t border-[var(--gh-hairline)] pt-3">
                          <InputField
                            label={
                              locale === 'kn'
                                ? 'ಟಿಪ್ಪಣಿ / ಸ್ಪಷ್ಟನೆ (ನಿರಾಕರಿಸಿದರೆ ಕಡ್ಡಾಯ)'
                                : 'Comment / Reason (required if declining)'
                            }
                            value={quoteNoteById[q.id] ?? ''}
                            onChange={(e) =>
                              setQuoteNoteById((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="accessible"
                              disabled={!isOnline || submitting}
                              onClick={() =>
                                void handleQuotationDecision(q.id, q.version, 'accept')
                              }
                            >
                              {locale === 'kn' ? 'ಕೊಟೇಷನ್ ಒಪ್ಪಿಕೊಳ್ಳಿ' : 'Accept Quotation'}
                            </Button>
                            <Button
                              type="button"
                              size="md"
                              variant="secondary"
                              disabled={!isOnline || submitting}
                              onClick={() =>
                                void handleQuotationDecision(q.id, q.version, 'clarify')
                              }
                            >
                              {locale === 'kn' ? 'ಸ್ಪಷ್ಟನೆ ಕೇಳಿ' : 'Ask Clarification'}
                            </Button>
                            <Button
                              type="button"
                              size="md"
                              variant="danger"
                              disabled={!isOnline || submitting}
                              onClick={() =>
                                void handleQuotationDecision(q.id, q.version, 'reject')
                              }
                            >
                              {locale === 'kn' ? 'ನಿರಾಕರಿಸಿ' : 'Decline Quotation'}
                            </Button>
                          </div>
                        </div>
                      ) : q.status === 'customer_approved' && !q.converted_contract_id ? (
                        <div className="no-print pt-2">
                          <Button
                            type="button"
                            size="md"
                            variant="secondary"
                            disabled={!isOnline || submitting}
                            onClick={() => void handleConvertQuoteToContract(q.id)}
                            leftIcon={<FileSignature className="h-4 w-4" aria-hidden="true" />}
                          >
                            {locale === 'kn'
                              ? 'SmartContract v1 ಒಪ್ಪಂದ ರಚಿಸಿ'
                              : 'Convert to SmartContract v1'}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </SurfaceCard>
                );
              })}

              {dossier.contracts.map((ct) => {
                const st = humanizeStatus(ct.contractStage, locale);
                return (
                  <SurfaceCard key={ct.id}>
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-xs text-[var(--gh-accent)]">{ct.contractNumber}</p>
                          <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                            {ct.title ?? 'Construction Agreement'}
                          </h3>
                        </div>
                        <StatusIndicator tone={st.tone} label={st.label} />
                      </div>
                      <p className="text-sm text-[var(--gh-ink-soft)]">{ct.scopeSummary}</p>
                      <p className="font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                        <MoneyAmount paise={ct.agreedAmountPaise} />
                      </p>
                      {ct.contractStage === 'issued' && ct.currentVersionId ? (
                        <Button
                          type="button"
                          size="accessible"
                          disabled={!isOnline || submitting}
                          onClick={() => void handleAcceptIssuedContract(ct.id)}
                          leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                        >
                          {locale === 'kn' ? 'ಒಪ್ಪಂದ v1 ಅನ್ನು ದೃಢೀಕರಿಸಿ' : 'Accept Agreement v1'}
                        </Button>
                      ) : null}
                      {dossier.contractVersions.length > 0 ? (
                        <div className="border-t border-[var(--gh-hairline)] pt-3 text-xs text-[var(--gh-ink-muted)]">
                          {dossier.contractVersions.map((v) => (
                            <p key={v.id}>
                              v{v.versionNumber} · <MoneyAmount paise={v.revisedValuePaise} /> · SHA{' '}
                              {v.contentSha256.slice(0, 12)}…
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </SurfaceCard>
                );
              })}
            </section>

            {/* Customer Request for Scope Change */}
            {dossier.contracts.some((ct) => ct.currentVersionId) ? (
              <>
                <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4">
                  <div className="flex items-center gap-2.5">
                    <GitBranch className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
                    <span className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn'
                        ? 'ಹೊಸ ಕೆಲಸ ಬದಲಾವಣೆ ವಿನಂತಿಸಿ (ScopeLock)'
                        : 'Request a Work Change (ScopeLock)'}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => setCrDrawerOpen(true)}
                  >
                    {locale === 'kn' ? '+ ಕೆಲಸ ಬದಲಾವಣೆ ವಿನಂತಿಸಿ' : '+ Request Work Change'}
                  </Button>
                </div>

                <Drawer
                  open={crDrawerOpen}
                  onClose={() => setCrDrawerOpen(false)}
                  title={
                    locale === 'kn'
                      ? 'ಹೊಸ ಕೆಲಸ ಬದಲಾವಣೆ ವಿನಂತಿಸಿ (ScopeLock)'
                      : 'Request a Work Change (ScopeLock)'
                  }
                  closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                  size="lg"
                >
                  <form
                    onSubmit={(e) => void handleCustomerRequestChange(e)}
                    className="space-y-4"
                  >
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <SelectField
                        label={locale === 'kn' ? 'ಬದಲಾವಣೆ ಪ್ರಕಾರ' : 'Change Type'}
                        value={crType}
                        onChange={(e) =>
                          setCrType(
                            e.target.value as 'add_work' | 'modify_spec' | 'modify_dimensions',
                          )
                        }
                        options={[
                          { value: 'add_work', label: locale === 'kn' ? 'ಹೊಸ ಕೆಲಸ' : 'Add Work' },
                          {
                            value: 'modify_spec',
                            label: locale === 'kn' ? 'ವಿನ್ಯಾಸ ಬದಲಾವಣೆ' : 'Modify Spec',
                          },
                          {
                            value: 'modify_dimensions',
                            label: locale === 'kn' ? 'ಅಳತೆ ಬದಲಾವಣೆ' : 'Modify Dimensions',
                          },
                        ]}
                      />
                      <InputField
                        label={
                          locale === 'kn' ? 'ಅಂದಾಜು ಮೊತ್ತ (₹ ಐಚ್ಛಿಕ)' : 'Estimated Value (₹ optional)'
                        }
                        value={crAmountRupees}
                        onChange={(e) => setCrAmountRupees(e.target.value)}
                      />
                    </div>
                    <InputField
                      label={locale === 'kn' ? 'ಶೀರ್ಷಿಕೆ' : 'Change Request Title'}
                      value={crTitle}
                      onChange={(e) => setCrTitle(e.target.value)}
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ವಿವರ' : 'Description'}
                      value={crDesc}
                      onChange={(e) => setCrDesc(e.target.value)}
                      required
                    />
                    <Button type="submit" disabled={!isOnline || submitting}>
                      {locale === 'kn' ? 'ವಿನಂತಿ ಸಲ್ಲಿಸಿ' : 'Submit Request'}
                    </Button>
                  </form>
                </Drawer>
              </>
            ) : null}

            {/* Homeowner Site Material Request */}
            <div className="no-print">
              <SiteMaterialRequestsCard
                projectId={dossier.project.id}
                mode="customer"
                csrfToken={csrfToken}
                locale={locale}
                isOnline={isOnline}
              />
            </div>

            {/* Clarifications Thread */}
            <section className="no-print space-y-4">
              <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಸೈಟ್ ಸಂದೇಶ ಮತ್ತು ಸ್ಪಷ್ಟನೆಗಳು' : 'Project Clarifications'}
              </h2>
              <SurfaceCard>
                <form
                  onSubmit={(e) => void handleSendClarification(e)}
                  className="flex flex-wrap items-end gap-3"
                >
                  <div className="min-w-[220px] flex-1">
                    <InputField
                      label={locale === 'kn' ? 'ಪ್ರಶ್ನೆ ಅಥವಾ ಸಂದೇಶ ಬರೆಯಿರಿ' : 'Ask a question'}
                      value={clarificationText}
                      onChange={(e) => setClarificationText(e.target.value)}
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={!isOnline || submitting}
                    leftIcon={<MessageSquare className="h-4 w-4" aria-hidden="true" />}
                  >
                    {locale === 'kn' ? 'ಕಳುಹಿಸಿ' : 'Send'}
                  </Button>
                </form>
                {dossier.clarifications.length > 0 ? (
                  <ul className="mt-4 divide-y divide-[var(--gh-hairline)]">
                    {dossier.clarifications.map((c) => (
                      <li key={c.id} className="py-2.5 text-sm">
                        <p className="text-xs font-semibold text-[var(--gh-accent)]">{c.author_name}</p>
                        <p className="text-[var(--gh-ink)]">{c.message_text}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </SurfaceCard>
            </section>
          </div>
        )}
      </div>
      <SitePhotoLightbox
        photo={lightboxPhoto}
        locale={locale}
        onClose={() => setLightboxPhoto(null)}
      />
    </AuthenticatedShell>
  );
}

export function CustomerPaymentsPage() {
  const { csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useCustomerNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [projectsList, setProjectsList] = useState<
    z.infer<typeof customerOverviewSchema>['projects']
  >([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [dossier, setDossier] = useState<z.infer<typeof customerProjectDossierSchema> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Report external payment form
  const [invoiceId, setInvoiceId] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [method, setMethod] = useState<'upi' | 'bank_transfer' | 'cheque' | 'cash'>('upi');
  const [referenceNo, setReferenceNo] = useState('');
  const [receivedAt, setReceivedAt] = useState(todayIsoIst());
  const [paymentDrawerOpen, setPaymentDrawerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function refreshPayments(targetId?: string) {
    try {
      const ov = await apiRequest('/api/v1/customer/overview', customerOverviewSchema);
      setProjectsList(ov.data.projects);
      const pid = targetId || selectedProjectId || ov.data.projects[0]?.id || '';
      setSelectedProjectId(pid);
      if (pid) {
        const dos = await apiRequest(
          `/api/v1/customer/projects/${pid}`,
          customerProjectDossierSchema,
        );
        setDossier(dos.data);
      } else {
        setDossier(null);
      }
      setError(null);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load payment records.',
          'ಪಾವತಿ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => refreshPayments());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleReportPayment(event: FormEvent) {
    event.preventDefault();
    if (!dossier) return;
    const paise = parseRupeesToPaise(amountRupees);
    if (!paise || paise <= 0) {
      pushToast({
        title: 'Enter a valid rupee amount',
        titleKn: 'ಸರಿಯಾದ ಪಾವತಿ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/customer/projects/${dossier.project.id}/payment-reports`,
        z.object({ payment: z.object({ id: z.string(), status: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            ...(invoiceId ? { invoiceId } : {}),
            paymentKind: 'progress',
            method,
            amountPaise: paise,
            receivedAt,
            ...(referenceNo.trim() ? { referenceNo: referenceNo.trim() } : {}),
            clientMutationId: createMutationId(),
          },
        },
      );
      setAmountRupees('');
      setReferenceNo('');
      pushToast({
        title: 'Payment reported — pending contractor verification',
        titleKn: 'ಪಾವತಿ ವರದಿ ಸಲ್ಲಿಸಲಾಗಿದೆ — ಗುತ್ತಿಗೆದಾರರ ಪರಿಶೀಲನೆಗೆ ಬಾಕಿ',
        tone: 'attention',
      });
      await refreshPayments(dossier.project.id);
      setPaymentDrawerOpen(false);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to submit payment report.',
          'ಪಾವತಿ ವರದಿ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.customer} navItems={navItems}>
      <div className="space-y-8">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gh-hairline)] pb-4">
          <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಪಾವತಿ ಪಾರದರ್ಶಕತೆ ಮತ್ತು ಬಿಲ್‌ಗಳು' : 'Customer Payments & Stage Requests'}
          </h1>
          <div className="flex flex-wrap gap-2">
            {projectsList.length > 1 ? (
              <SelectField
                label={locale === 'kn' ? 'ಸೈಟ್ ಆಯ್ಕೆ' : 'Project'}
                value={selectedProjectId}
                onChange={(e) => {
                  setSelectedProjectId(e.target.value);
                  void refreshPayments(e.target.value);
                }}
                options={projectsList.map((p) => ({ value: p.id, label: p.name }))}
              />
            ) : null}
            {dossier ? (
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => setPaymentDrawerOpen(true)}
              >
                {locale === 'kn' ? '+ ಪಾವತಿ ವರದಿ ಮಾಡಿ' : '+ Report Payment'}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => window.print()}
              leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಮುದ್ರಿಸಿ' : 'Print Summary'}
            </Button>
          </div>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : !dossier ? (
          <EmptyState
            title={locale === 'kn' ? 'ಯಾವುದೇ ಪಾವತಿ ಖಾತೆ ಇಲ್ಲ' : 'No assigned project'}
            description={
              locale === 'kn'
                ? 'ಸೈಟ್ ಜೋಡಿಸಿದ ನಂತರ ಪಾವತಿ ವಿವರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                : 'Payment ledgers appear once your builder links a project.'
            }
          />
        ) : (
          <div className="print-sheet space-y-8">
            <div className="grid grid-cols-2 gap-px border border-[var(--gh-hairline)] bg-[rgba(198,164,119,0.16)] sm:grid-cols-3 lg:grid-cols-6">
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಮೂಲ ಒಪ್ಪಂದ' : 'Original Agreement'}
                </p>
                <p className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={dossier.financialSummary.originalContractValuePaise} />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಒಪ್ಪಿದ ಬದಲಾವಣೆಗಳು' : 'Approved Changes'}
                </p>
                <p className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]">
                  <MoneyAmount
                    paise={dossier.financialSummary.implementedChangesDeltaPaise}
                    showSign
                  />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಪ್ರಸ್ತುತ ಒಟ್ಟು ಒಪ್ಪಂದ' : 'Revised Contract'}
                </p>
                <p className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={dossier.financialSummary.revisedContractValuePaise} />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ದೃಢೀಕೃತ ಪಾವತಿ' : 'Confirmed Paid'}
                </p>
                <p className="mt-1 font-editorial text-xl font-bold text-[#1E6B47]">
                  <MoneyAmount paise={dossier.financialSummary.confirmedPaymentsPaise} />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಪರಿಶೀಲನೆಯಲ್ಲಿರುವ ಪಾವತಿ' : 'Reported (Pending)'}
                </p>
                <p className="mt-1 font-editorial text-xl font-bold text-[#8C5610]">
                  <MoneyAmount paise={dossier.financialSummary.pendingReportedPaymentsPaise} />
                </p>
              </div>
              <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಬಾಕಿ ಮೊತ್ತ' : 'Balance Due'}
                </p>
                <p className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]">
                  <MoneyAmount paise={dossier.financialSummary.outstandingBalancePaise} />
                </p>
              </div>
            </div>

            {dossier.financialSummary.proposedScopeLockCreditsPaise > 0 ? (
              <div className="inline-flex flex-wrap items-center gap-2 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-3.5 py-2 text-sm text-[var(--gh-ink)]">
                <StatusIndicator
                  tone="bronze"
                  label={
                    locale === 'kn'
                      ? 'ಪ್ರಸ್ತಾವಿತ ScopeLock ಜಮಾ (ಇನ್ನೂ ಮರುಪಾವತಿಯಾಗಿಲ್ಲ):'
                      : 'Proposed ScopeLock credit (separate from refunds paid):'
                  }
                />
                <MoneyAmount
                  paise={dossier.financialSummary.proposedScopeLockCreditsPaise}
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
            ) : null}

            {/* Stage Payment Requests */}
            <section className="space-y-3">
              <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಹಂತವಾರು ಪಾವತಿ ವಿನಂತಿಗಳು' : 'Stage-Wise Payment Requests'}
              </h2>
              <p className="text-xs text-[var(--gh-ink-muted)]">
                {locale === 'kn'
                  ? 'ಹಂತದ ವಿನಂತಿಗಳು ಒಪ್ಪಿದ ಒಪ್ಪಂದದ ಭಾಗವಾಗಿರುತ್ತವೆ — ಒಟ್ಟು ಒಪ್ಪಂದ ಮೌಲ್ಯವನ್ನು ಹೆಚ್ಚಿಸುವುದಿಲ್ಲ.'
                  : 'Stage payment requests allocate portions of your agreed contract and do not increase your contract total.'}
              </p>
              {dossier.paymentRequests.length === 0 ? (
                <p className="text-sm text-[var(--gh-ink-muted)]">
                  {locale === 'kn'
                    ? 'ಇನ್ನೂ ಹಂತದ ಪಾವತಿ ವಿನಂತಿಗಳಿಲ್ಲ.'
                    : 'No stage payment requests issued yet.'}
                </p>
              ) : (
                <DataTable
                  caption={locale === 'kn' ? 'ಹಂತದ ಪಾವತಿ ವಿನಂತಿಗಳು' : 'Stage Payment Requests'}
                  rows={dossier.paymentRequests}
                  rowKey={(r) => r.id}
                  emptyLabel="—"
                  columns={[
                    {
                      key: 'num',
                      header: locale === 'kn' ? 'ಸಂಖ್ಯೆ' : 'Request #',
                      render: (r) => <span className="font-mono">{r.invoiceNumber}</span>,
                    },
                    {
                      key: 'title',
                      header: locale === 'kn' ? 'ಹಂತ' : 'Stage',
                      render: (r) => r.title,
                    },
                    {
                      key: 'total',
                      header: locale === 'kn' ? 'ವಿನಂತಿ' : 'Requested',
                      align: 'right',
                      render: (r) => <MoneyAmount paise={r.totalPaise} />,
                    },
                    {
                      key: 'rem',
                      header: locale === 'kn' ? 'ಬಾಕಿ' : 'Remaining',
                      align: 'right',
                      render: (r) => <MoneyAmount paise={r.remainingDuePaise} />,
                    },
                    {
                      key: 'status',
                      header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                      render: (r) => {
                        const s = humanizeStatus(r.status, locale);
                        return <StatusIndicator tone={s.tone} label={s.label} />;
                      },
                    },
                  ]}
                />
              )}
            </section>

            {/* Report External Payment (Pending Verification) Drawer */}
            <Drawer
              open={paymentDrawerOpen}
              onClose={() => setPaymentDrawerOpen(false)}
              title={
                locale === 'kn'
                  ? 'ನೀವು ಮಾಡಿದ ಪಾವತಿಯನ್ನು ವರದಿ ಮಾಡಿ'
                  : 'Report Completed Payment (UPI / Bank / Cheque)'
              }
              subtitle={
                locale === 'kn'
                  ? 'ವರದಿ ಮಾಡಿದ ಪಾವತಿಯನ್ನು ಗುತ್ತಿಗೆದಾರರು ಪರಿಶೀಲಿಸಿ ದೃಢೀಕರಿಸುವವರೆಗೆ ದೃಢೀಕೃತ ಹಣಕ್ಕೆ ಸೇರಿಸಲಾಗುವುದಿಲ್ಲ.'
                  : 'Reported payments remain Pending Verification until your contractor confirms receipt.'
              }
              closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
              size="lg"
            >
              <form onSubmit={(e) => void handleReportPayment(e)} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <InputField
                    label={locale === 'kn' ? 'ಪಾವತಿಸಿದ ಮೊತ್ತ (₹)' : 'Amount Paid (₹)'}
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    required
                  />
                  <SelectField
                    label={locale === 'kn' ? 'ವಿಧಾನ' : 'Method'}
                    value={method}
                    onChange={(e) =>
                      setMethod(e.target.value as 'upi' | 'bank_transfer' | 'cheque' | 'cash')
                    }
                    options={[
                      { value: 'upi', label: 'UPI' },
                      { value: 'bank_transfer', label: 'Bank Transfer' },
                      { value: 'cheque', label: 'Cheque' },
                      { value: 'cash', label: 'Cash' },
                    ]}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ದಿನಾಂಕ' : 'Payment Date'}
                    type="date"
                    value={receivedAt}
                    onChange={(e) => setReceivedAt(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <InputField
                    label={locale === 'kn' ? 'UTR / ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ' : 'UTR / Reference Number'}
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                  />
                  {dossier.paymentRequests.length > 0 ? (
                    <SelectField
                      label={
                        locale === 'kn' ? 'ಹಂತದ ವಿನಂತಿ (ಐಚ್ಛಿಕ)' : 'Against Stage Request (optional)'
                      }
                      value={invoiceId}
                      onChange={(e) => setInvoiceId(e.target.value)}
                      options={[
                        {
                          value: '',
                          label: locale === 'kn' ? 'ಸಾಮಾನ್ಯ ಪಾವತಿ' : 'General account payment',
                        },
                        ...dossier.paymentRequests.map((inv) => ({
                          value: inv.id,
                          label: `${inv.invoiceNumber} — ${inv.title}`,
                        })),
                      ]}
                    />
                  ) : null}
                </div>
                <Button type="submit" loading={submitting} disabled={!isOnline}>
                  {locale === 'kn' ? 'ಪಾವತಿ ವರದಿ ಕಳುಹಿಸಿ' : 'Report External Payment'}
                </Button>
              </form>
            </Drawer>

            {/* Payment Ledger */}
            <section className="space-y-3">
              <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಪಾವತಿ ಇತಿಹಾಸ' : 'Payment Ledger'}
              </h2>
              <DataTable
                caption={locale === 'kn' ? 'ಪಾವತಿ ಇತಿಹಾಸ' : 'Customer Payment History'}
                rows={dossier.payments}
                rowKey={(r) => r.id}
                emptyLabel={locale === 'kn' ? 'ಇನ್ನೂ ಪಾವತಿ ದಾಖಲೆಗಳಿಲ್ಲ' : 'No payment records yet'}
                columns={[
                  {
                    key: 'date',
                    header: locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date',
                    render: (r) => formatIndiaDate(r.receivedAt, locale),
                  },
                  {
                    key: 'method',
                    header: locale === 'kn' ? 'ವಿಧಾನ' : 'Method',
                    render: (r) =>
                      `${r.method.toUpperCase()}${r.referenceNo ? ` · ${r.referenceNo}` : ''}`,
                  },
                  {
                    key: 'amt',
                    header: locale === 'kn' ? 'ಮೊತ್ತ' : 'Amount',
                    align: 'right',
                    render: (r) => <MoneyAmount paise={r.amountPaise} />,
                  },
                  {
                    key: 'status',
                    header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                    render: (r) => {
                      const s = humanizeStatus(r.status, locale);
                      return <StatusIndicator tone={s.tone} label={s.label} />;
                    },
                  },
                ]}
              />
            </section>
          </div>
        )}
      </div>
    </AuthenticatedShell>
  );
}
