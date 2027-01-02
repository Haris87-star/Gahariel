import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Camera, Check, Copy, HardHat, Plus, ShieldAlert, UserPlus } from 'lucide-react';
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  FinancialFlowBar,
  InputField,
  LoadingState,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest, clearApiCache } from '../../lib/apiClient.js';
import {
  CONSTRUCTION_CATEGORIES,
  EXPENSE_CATEGORIES,
  labelFromCatalog,
  parseRupeesToPaise,
} from '../../lib/moneyInput.js';
import { humanizeRole, humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { TrialOnboardingCard } from '../../components/TrialOnboardingCard.js';
import {
  ConstructionStageTimeline,
  ProgressRing,
  RoleWorkspaceBanner,
  SiteBlueprintBackdrop,
} from '../../components/ReferenceBDossier.js';
import { QuickSiteCameraModal } from '../../components/SiteCameraCapture.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';
import { ContractorSimpleGuidedView } from './ContractorSimpleGuidedFlows.js';

const projectRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  nameKn: z.string().nullable(),
  customerId: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  siteAddress: z.string(),
  city: z.string(),
  constructionCategory: z.string().optional(),
  status: z.string(),
  estimatedCostPaise: z.number().optional(),
  agreedContractPaise: z.number().nullable().optional(),
});

const dashboardResponseSchema = z.object({
  todayDate: z.string(),
  summary: z.object({
    quotedAmountPaise: z.number(),
    agreedContractValuePaise: z.number(),
    paymentsReceivedPaise: z.number(),
    pendingPaymentsPaise: z.number(),
    outstandingCustomerBalancePaise: z.number(),
    customerOverpaymentCreditPaise: z.number(),
    expensesIncurredPaise: z.number(),
    expensesPaidPaise: z.number(),
    expensesUnpaidPaise: z.number(),
    wagesEarnedPaise: z.number(),
    wagesPaidPaise: z.number(),
    outstandingWagesPaise: z.number(),
    cashInflowPaise: z.number(),
    cashOutflowPaise: z.number(),
    netOperatingCashMovementPaise: z.number(),
  }),
  counts: z.object({
    activeSites: z.number(),
    totalSites: z.number(),
    activeCustomers: z.number(),
    activeWorkers: z.number(),
  }),
  todayAttendance: z.object({
    present: z.number(),
    halfDay: z.number(),
    absent: z.number(),
    accruedWagesPaise: z.number(),
  }),
  sites: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      city: z.string(),
      status: z.string(),
      customerName: z.string().nullable(),
      outstandingCustomerBalancePaise: z.number(),
      progressPercent: z.number(),
      hasMilestones: z.boolean(),
      coverPhotoUrl: z.string().nullable().optional(),
    }),
  ),
  recentExpenses: z.array(
    z.object({
      id: z.string(),
      projectName: z.string().nullable(),
      category: z.string(),
      description: z.string(),
      totalPaise: z.number(),
      expenseDate: z.string(),
      paymentState: z.string(),
      approvalStatus: z.string(),
    }),
  ),
  recentPayments: z.array(
    z.object({
      id: z.string(),
      projectName: z.string(),
      paymentKind: z.string(),
      method: z.string(),
      status: z.string(),
      amountPaise: z.number(),
      receivedAt: z.string(),
    }),
  ),
  recentQuotations: z.array(
    z.object({
      id: z.string(),
      projectName: z.string(),
      quoteNumber: z.string(),
      revisionNumber: z.number(),
      status: z.string(),
      totalPaise: z.number(),
    }),
  ),
  activeContracts: z.array(
    z.object({
      id: z.string(),
      projectName: z.string(),
      contractNumber: z.string(),
      title: z.string().nullable(),
      contractStage: z.string(),
      agreedAmountPaise: z.number(),
    }),
  ),
});

const customersMiniSchema = z.object({
  customers: z.array(z.object({ id: z.string(), displayName: z.string() })),
});

const workersMiniSchema = z.object({
  workers: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      tradeType: z.string(),
      dailyRatePaise: z.number(),
      wageSummary: z.object({ outstandingWagesPaise: z.number() }),
    }),
  ),
});

const projectsListResponseSchema = z.object({
  projects: z.array(projectRowSchema),
});

const createProjectResponseSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
});

const invitationRowSchema = z.object({
  id: z.string(),
  role_code: z.string(),
  project_id: z.string().nullable(),
  target_email: z.string().nullable(),
  recipient_name: z.string().nullable(),
  expires_at: z.string(),
  accepted_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
  created_at: z.string(),
});

const invitationsListResponseSchema = z.object({
  invitations: z.array(invitationRowSchema),
});

const dailyMonitoringSummarySchema = z.object({
  date: z.string(),
  totalActiveSites: z.number(),
  reportedSitesCount: z.number(),
  missingReportsCount: z.number(),
  sitesWithIssuesCount: z.number(),
  sites: z.array(
    z.object({
      projectId: z.string(),
      code: z.string(),
      name: z.string(),
      city: z.string(),
      hasReportToday: z.boolean(),
      workersPresentToday: z.number(),
      hasMaterialShortage: z.boolean(),
      hasEquipmentIssue: z.boolean(),
      hasDelayFlag: z.boolean(),
      latestUpdate: z
        .object({
          title: z.string(),
          progressClaimKind: z.string(),
          plannedWorkQtyMilli: z.number().nullable(),
          reportedCompletedQtyMilli: z.number().nullable(),
          remainingWorkQtyMilli: z.number().nullable(),
          qtyUnit: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
});

const createInvitationResponseSchema = z.object({
  id: z.string(),
  roleCode: z.string(),
  projectId: z.string().nullable(),
  targetEmail: z.string().nullable(),
  expiresAt: z.string(),
  invitePath: z.string(),
  inviteToken: z.string(),
});

const supportGrantResponseSchema = z.object({
  grantId: z.string(),
  expiresAt: z.string(),
  scope: z.string(),
});

const revokeResponseSchema = z.object({
  revoked: z.boolean(),
});

export default function ContractorWorkspacePage({ simpleMode = false }: { simpleMode?: boolean }) {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const isProjectManager = activeMembership?.roleCode === 'contractor_manager';
  const [loading, setLoading] = useState(true);
  const [commandTab, setCommandTab] = useState<'portfolio' | 'supervision' | 'ledger' | 'team'>(
    isProjectManager ? 'supervision' : 'portfolio',
  );
  const [projects, setProjects] = useState<z.infer<typeof projectRowSchema>[]>([]);
  const [dashboard, setDashboard] = useState<z.infer<typeof dashboardResponseSchema> | null>(null);
  const [customers, setCustomers] = useState<z.infer<typeof customersMiniSchema>['customers']>([]);
  const [workers, setWorkers] = useState<z.infer<typeof workersMiniSchema>['workers']>([]);
  const [invitations, setInvitations] = useState<z.infer<typeof invitationRowSchema>[]>([]);
  const [dailyMonitoring, setDailyMonitoring] = useState<z.infer<
    typeof dailyMonitoringSummarySchema
  > | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [siteFilter, setSiteFilter] = useState('');

  // Project creation form
  const [projCode, setProjCode] = useState('');
  const [projName, setProjName] = useState('');
  const [projCustomerId, setProjCustomerId] = useState('');
  const [projCategory, setProjCategory] = useState('residential_new');
  const [projAddress, setProjAddress] = useState('');
  const [projCity, setProjCity] = useState('Bengaluru');
  const [projEstimateRupees, setProjEstimateRupees] = useState('');
  const [creatingProj, setCreatingProj] = useState(false);
  const [projError, setProjError] = useState<string | null>(null);
  const [siteDrawerOpen, setSiteDrawerOpen] = useState(false);
  const [inviteDrawerOpen, setInviteDrawerOpen] = useState(false);
  const [supportDrawerOpen, setSupportDrawerOpen] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraProjectId, setCameraProjectId] = useState<string | undefined>(undefined);

  // Team/Customer Invitation form
  const [inviteRole, setInviteRole] = useState('customer');
  const [inviteProjectId, setInviteProjectId] = useState('');
  const [inviteRecipientName, setInviteRecipientName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Owner Support Grant form
  const [supportAdminEmail, setSupportAdminEmail] = useState('');
  const [supportScope, setSupportScope] = useState<'metadata_only' | 'diagnostic_read'>(
    'metadata_only',
  );
  const [supportReason, setSupportReason] = useState('');
  const [activeGrantInfo, setActiveGrantInfo] = useState<{
    grantId: string;
    expiresAt: string;
    scope: string;
  } | null>(null);
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [supportError, setSupportError] = useState<string | null>(null);

  async function refreshWorkspaceData() {
    try {
      const [projRes, invRes, dashRes, custRes, wrkRes, monRes] = await Promise.all([
        apiRequest('/api/v1/projects', projectsListResponseSchema),
        apiRequest('/api/v1/tenants/invitations', invitationsListResponseSchema),
        apiRequest('/api/v1/contractor/dashboard', dashboardResponseSchema).catch(() => null),
        apiRequest('/api/v1/customers', customersMiniSchema).catch(() => ({
          data: { customers: [] },
        })),
        apiRequest('/api/v1/workers', workersMiniSchema).catch(() => ({
          data: { workers: [] },
        })),
        apiRequest(
          '/api/v1/contractor/monitoring/daily-summary',
          dailyMonitoringSummarySchema,
        ).catch(() => null),
      ]);
      setLoadError(null);
      setProjects(projRes.data.projects);
      setInvitations(invRes.data.invitations);
      if (dashRes) setDashboard(dashRes.data);
      setCustomers(custRes.data.customers);
      setWorkers(wrkRes.data.workers);
      if (monRes) setDailyMonitoring(monRes.data);
    } catch (err) {
      setLoadError(
        localizeApiError(
          err,
          locale,
          'Unable to load business workspace data.',
          'ಕಾರ್ಯಕ್ಷೇತ್ರ ಡೇಟಾ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => refreshWorkspaceData());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreateProject(event: FormEvent) {
    event.preventDefault();
    setProjError(null);
    const trimmedName = projName.trim();
    if (trimmedName.length < 2) {
      setProjError(
        locale === 'kn'
          ? 'ಸೈಟ್ ಹೆಸರು ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳಷ್ಟಿರಬೇಕು.'
          : 'Site name is required (at least 2 characters).',
      );
      return;
    }

    const cleanedRupees = projEstimateRupees.trim().replace(/^(?:₹|rs\.?)\s*/i, '');
    const paise = parseRupeesToPaise(cleanedRupees);
    if (paise === null) {
      setProjError(
        locale === 'kn'
          ? 'ಅಂದಾಜು ಮೊತ್ತವು ಸರಿಯಾದ ರೂಪಾಯಿಯಲ್ಲಿರಬೇಕು.'
          : 'Estimated budget must be a valid non-negative rupee amount.',
      );
      return;
    }

    const trimmedCode = projCode.trim();
    const trimmedAddress = projAddress.trim();
    const trimmedCity = projCity.trim() || 'Bengaluru';

    setCreatingProj(true);
    try {
      await apiRequest('/api/v1/projects', createProjectResponseSchema, {
        method: 'POST',
        body: {
          ...(trimmedCode ? { code: trimmedCode } : {}),
          name: trimmedName,
          ...(projCustomerId.trim() ? { customerId: projCustomerId.trim() } : {}),
          constructionCategory: projCategory,
          ...(trimmedAddress ? { siteAddress: trimmedAddress } : {}),
          city: trimmedCity,
          estimatedCostPaise: paise,
        },
        csrfToken,
      });
      setProjCode('');
      setProjName('');
      setProjAddress('');
      setProjEstimateRupees('');
      pushToast({
        title: 'Site registered',
        titleKn: 'ಸೈಟ್ ಸೇರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await refreshWorkspaceData();
      setSiteDrawerOpen(false);
    } catch (err) {
      setProjError(
        localizeApiError(err, locale, 'Unable to create site.', 'ಸೈಟ್ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      );
    } finally {
      setCreatingProj(false);
    }
  }

  async function handleCreateInvitation(event: FormEvent) {
    event.preventDefault();
    setInviteError(null);
    setCreatingInvite(true);
    try {
      const res = await apiRequest('/api/v1/tenants/invitations', createInvitationResponseSchema, {
        method: 'POST',
        body: {
          roleCode: inviteRole,
          ...(inviteProjectId ? { projectId: inviteProjectId } : {}),
          ...(inviteRecipientName.trim() ? { recipientName: inviteRecipientName.trim() } : {}),
          ...(inviteEmail.trim() ? { targetEmail: inviteEmail.trim() } : {}),
          expiresInHours: 72,
        },
        csrfToken,
      });
      const absoluteInviteUrl = `${window.location.origin}${res.data.invitePath}`;
      setLatestInviteUrl(absoluteInviteUrl);
      setCopiedInvite(false);
      setInviteRecipientName('');
      setInviteEmail('');
      await refreshWorkspaceData();
      setInviteDrawerOpen(false);
    } catch (err) {
      setInviteError(
        localizeApiError(err, locale, 'Unable to create invitation.', 'ಆಹ್ವಾನ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      );
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleRevokeInvitation(id: string) {
    try {
      await apiRequest(`/api/v1/tenants/invitations/${id}/revoke`, revokeResponseSchema, {
        method: 'POST',
        body: {},
        csrfToken,
      });
      await refreshWorkspaceData();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to cancel invitation', 'ಆಹ್ವಾನ ರದ್ದುಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ'),
        tone: 'critical',
      });
    }
  }

  async function handleGrantSupport(event: FormEvent) {
    event.preventDefault();
    setSupportError(null);
    setSupportSubmitting(true);
    try {
      const res = await apiRequest('/api/v1/tenants/support-grants', supportGrantResponseSchema, {
        method: 'POST',
        body: {
          adminEmail: supportAdminEmail.trim(),
          scope: supportScope,
          reason: supportReason.trim(),
          expiresInHours: 4,
        },
        csrfToken,
      });
      setActiveGrantInfo(res.data);
      setSupportReason('');
      pushToast({
        title: 'Temporary support access granted',
        titleKn: 'ತಾತ್ಕಾಲಿಕ ಬೆಂಬಲ ಅನುಮತಿ ನೀಡಲಾಗಿದೆ',
        tone: 'verified',
      });
      setSupportDrawerOpen(false);
    } catch (err) {
      setSupportError(
        localizeApiError(
          err,
          locale,
          'Unable to grant support access.',
          'ಬೆಂಬಲ ಅನುಮತಿ ನೀಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSupportSubmitting(false);
    }
  }

  async function handleRevokeSupportGrant(grantId: string) {
    try {
      await apiRequest(`/api/v1/tenants/support-grants/${grantId}/revoke`, revokeResponseSchema, {
        method: 'POST',
        body: {},
        csrfToken,
      });
      setActiveGrantInfo(null);
      pushToast({
        title: 'Support access ended immediately',
        titleKn: 'ಬೆಂಬಲ ಅನುಮತಿ ತಕ್ಷಣವೇ ರದ್ದುಗೊಂಡಿದೆ',
        tone: 'verified',
      });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to revoke access', 'ಅನುಮತಿ ಹಿಂಪಡೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ'),
        tone: 'critical',
      });
    }
  }

  if (simpleMode) {
    const simpleSites =
      dashboard?.sites.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        city: s.city,
        outstandingCustomerBalancePaise: s.outstandingCustomerBalancePaise,
      })) ??
      projects.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        city: p.city,
      }));

    return (
      <ContractorSimpleGuidedView
        tenantName={activeMembership?.tenantName ?? ''}
        projects={simpleSites}
        workers={workers}
        summary={
          dashboard?.summary ?? {
            paymentsReceivedPaise: 0,
            expensesIncurredPaise: 0,
            outstandingWagesPaise: 0,
            outstandingCustomerBalancePaise: 0,
          }
        }
        onMutated={refreshWorkspaceData}
      />
    );
  }

  const filteredProjects = projects.filter((p) => {
    const q = siteFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.code.toLowerCase().includes(q) ||
      (p.customerName ?? '').toLowerCase().includes(q) ||
      p.city.toLowerCase().includes(q)
    );
  });

  const siteMetaMap = new Map(dashboard?.sites.map((s) => [s.id, s]) ?? []);

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-8">
        <ContractorSubNav locale={locale} />

        <RoleWorkspaceBanner
          eyebrow={`${
            activeMembership?.tenantName ??
            (locale === 'kn' ? 'ವ್ಯವಹಾರ ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'Business Workspace')
          } · ${humanizeRole(activeMembership?.roleCode ?? '', locale)}`}
          title={
            isProjectManager
              ? locale === 'kn'
                ? 'ಸೈಟ್ ಕಾರ್ಯಾಚರಣೆ ಮತ್ತು ಸಮನ್ವಯ'
                : 'Site Operations & Coordination'
              : locale === 'kn'
                ? 'ಕಾರ್ಯನಿರ್ವಾಹಕ ವ್ಯವಹಾರ ಕಮಾಂಡ್'
                : 'Executive Portfolio & Business Command'
          }
          subtitle={
            isProjectManager
              ? locale === 'kn'
                ? 'ದೈನಂದಿನ ಸೈಟ್ ವರದಿಗಳು, ಕಾರ್ಮಿಕರ ಹಾಜರಾತಿ, ಸಾಮಗ್ರಿ ಕೊರತೆ ಮತ್ತು ಕೆಲಸದ ಪ್ರಗತಿಯ ಸಮನ್ವಯ.'
                : 'Coordinate daily site reports, crew attendance, material bottlenecks, and milestone delivery.'
              : locale === 'kn'
                ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು, ದೈನಂದಿನ ಹಾಜರಾತಿ, ನಗದು ಹರಿವು ಮತ್ತು ಅನುಮೋದನೆಗಳ ಒಟ್ಟಾರೆ ನಿಯಂತ್ರಣ.'
                : 'Executive oversight across active sites, crew attendance, cash movement, and approvals.'
          }
          imageSrc={
            isProjectManager ? '/images/sunlit/crew-inspection.webp' : '/images/sunlit/site-construction.webp'
          }
          actions={
            <Link
              to="/app/contractor/simple"
              className="hidden min-h-[48px] items-center gap-2 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)] sm:inline-flex"
            >
              <HardHat className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
              <span>{t.shells.simplifiedSwitch}</span>
            </Link>
          }
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : loadError ? (
          <StatusIndicator tone="critical" label={loadError} />
        ) : (
          <>
            {!isProjectManager ? (
              <TrialOnboardingCard onActivated={() => void refreshWorkspaceData()} />
            ) : null}

            {/* Command Attention Strip — surfaces genuine pending operational actions */}
            {dashboard &&
            (dashboard.summary.outstandingWagesPaise > 0 ||
              dashboard.summary.outstandingCustomerBalancePaise > 0 ||
              (dashboard.counts.activeWorkers > 0 &&
                dashboard.todayAttendance.present + dashboard.todayAttendance.halfDay === 0)) ? (
              <section
                aria-label={locale === 'kn' ? 'ಗಮನಿಸಬೇಕಾದ ಕಾರ್ಯಗಳು' : 'Requires attention'}
                className="gh-glass flex flex-wrap items-center gap-2.5 rounded-[8px] px-4 py-3"
              >
                <span className="text-xs font-semibold tracking-[0.16em] text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಇಂದಿನ ಗಮನ:' : 'Attention:'}
                </span>
                {dashboard.counts.activeWorkers > 0 &&
                dashboard.todayAttendance.present + dashboard.todayAttendance.halfDay === 0 ? (
                  <Link
                    to="/app/contractor/labour"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] border border-[rgba(198,139,60,0.45)] bg-[var(--gh-surface)] px-3 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    <span>
                      {locale === 'kn'
                        ? `ಇಂದಿನ ಹಾಜರಾತಿ ಬಾಕಿ (${dashboard.counts.activeWorkers} ಕಾರ್ಮಿಕರು)`
                        : `Today's attendance not logged (${dashboard.counts.activeWorkers} workers)`}
                    </span>
                  </Link>
                ) : null}
                {dashboard.summary.outstandingWagesPaise > 0 ? (
                  <Link
                    to="/app/contractor/labour"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    <span>{locale === 'kn' ? 'ಬಾಕಿ ಕೂಲಿ:' : 'Wages due:'}</span>
                    <MoneyAmount paise={dashboard.summary.outstandingWagesPaise} />
                  </Link>
                ) : null}
                {dashboard.summary.outstandingCustomerBalancePaise > 0 ? (
                  <Link
                    to="/app/contractor/payments"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    <span>{locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ:' : 'Customer balance:'}</span>
                    <MoneyAmount paise={dashboard.summary.outstandingCustomerBalancePaise} />
                  </Link>
                ) : null}
              </section>
            ) : null}

            {/* Role-Differentiated Top Summary: Project Manager Coordination vs Executive Cash & Crew */}
            {isProjectManager && dashboard ? (
              <section
                aria-label={locale === 'kn' ? 'ಸೈಟ್ ಸಮನ್ವಯ ಸಾರಾಂಶ' : 'Site coordination summary'}
                className="space-y-4"
              >
                <div className="grid grid-cols-2 gap-px border border-[var(--gh-hairline)] bg-[rgba(198,164,119,0.16)] sm:grid-cols-4">
                  <div className="bg-[var(--gh-bg)] px-4 py-4">
                    <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                      {locale === 'kn' ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು' : 'Active Sites'}
                    </p>
                    <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[var(--gh-ink)]">
                      {dashboard.counts.activeSites}
                      <span className="ml-1 text-base font-normal text-[var(--gh-ink-muted)]">
                        / {dashboard.counts.totalSites}
                      </span>
                    </p>
                  </div>
                  <div className="bg-[var(--gh-bg)] px-4 py-4">
                    <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                      {locale === 'kn' ? 'ಇಂದಿನ ವರದಿಗಳು' : 'Reported Today'}
                    </p>
                    <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[var(--gh-ink)]">
                      {dailyMonitoring ? dailyMonitoring.reportedSitesCount : 0}
                      <span className="ml-1 text-base font-normal text-[var(--gh-ink-muted)]">
                        /{' '}
                        {dailyMonitoring
                          ? dailyMonitoring.totalActiveSites
                          : dashboard.counts.activeSites}
                      </span>
                    </p>
                  </div>
                  <div className="bg-[var(--gh-bg)] px-4 py-4">
                    <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                      {locale === 'kn' ? 'ಬಾಕಿ / ಸಮಸ್ಯೆಗಳು' : 'Missing / Issues'}
                    </p>
                    <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[#8C5610]">
                      {dailyMonitoring
                        ? dailyMonitoring.missingReportsCount + dailyMonitoring.sitesWithIssuesCount
                        : 0}
                    </p>
                  </div>
                  <div className="bg-[var(--gh-bg)] px-4 py-4">
                    <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                      {locale === 'kn' ? 'ಇಂದಿನ ಹಾಜರಾತಿ' : "Today's Crew"}
                    </p>
                    <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
                      {dashboard.todayAttendance.present} {locale === 'kn' ? 'ಪೂರ್ಣ' : 'full'} ·{' '}
                      {dashboard.todayAttendance.halfDay} {locale === 'kn' ? 'ಅರ್ಧ' : 'half'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <Link
                    to="/app/contractor/labour"
                    className="inline-flex min-h-[44px] items-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-4 py-2 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    {locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಹಾಜರಾತಿ' : 'Crew & Attendance'}
                  </Link>
                  <Link
                    to="/app/contractor/scopelock"
                    className="inline-flex min-h-[44px] items-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-4 py-2 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    {locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆಗಳು' : 'ScopeLock Changes'}
                  </Link>
                  <Link
                    to="/app/contractor/expenses"
                    className="inline-flex min-h-[44px] items-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-4 py-2 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    {locale === 'kn' ? 'ಸೈಟ್ ಖರ್ಚು' : 'Site Expenses'}
                  </Link>
                </div>
              </section>
            ) : dashboard ? (() => {
              const hasFinancialMovement =
                dashboard.summary.agreedContractValuePaise > 0 ||
                dashboard.summary.paymentsReceivedPaise > 0 ||
                dashboard.summary.expensesIncurredPaise > 0 ||
                dashboard.summary.wagesEarnedPaise > 0;
              return (
                <section
                  aria-label={
                    locale === 'kn' ? 'ವ್ಯವಹಾರದ ಹಣಕಾಸು ಸಾರಾಂಶ' : 'Business financial summary'
                  }
                  className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start"
                >
                  <div
                    className={
                      hasFinancialMovement ? 'space-y-4 lg:col-span-7' : 'space-y-4 lg:col-span-12'
                    }
                  >
                    <div
                      className={
                        hasFinancialMovement
                          ? 'grid grid-cols-2 gap-x-6 gap-y-5 border-y border-[var(--gh-hairline)] py-5 sm:grid-cols-3'
                          : 'grid grid-cols-2 gap-x-6 gap-y-5 border-y border-[var(--gh-hairline)] py-5 sm:grid-cols-3 lg:grid-cols-6'
                      }
                    >
                      <div>
                        <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                          {locale === 'kn' ? 'ಬಂದ ಹಣ' : 'Payments Received'}
                        </p>
                        <p className="mt-1 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
                          <MoneyAmount paise={dashboard.summary.paymentsReceivedPaise} />
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                          {locale === 'kn' ? 'ಖರ್ಚು' : 'Expenses Incurred'}
                        </p>
                        <p className="mt-1 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
                          <MoneyAmount paise={dashboard.summary.expensesIncurredPaise} />
                        </p>
                        <p className="text-xs text-[var(--gh-ink-muted)]">
                          {locale === 'kn' ? 'ಪಾವತಿಸಿದ್ದು:' : 'Paid:'}{' '}
                          <MoneyAmount paise={dashboard.summary.expensesPaidPaise} />
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                          {locale === 'kn' ? 'ಬಾಕಿ ಕೂಲಿ' : 'Wages Payable'}
                        </p>
                        <p className="mt-1 font-editorial text-3xl font-semibold text-[#8C5610]">
                          <MoneyAmount paise={dashboard.summary.outstandingWagesPaise} />
                        </p>
                        <p className="text-xs text-[var(--gh-ink-muted)]">
                          {locale === 'kn' ? 'ಗಳಿಸಿದ್ದು:' : 'Earned:'}{' '}
                          <MoneyAmount paise={dashboard.summary.wagesEarnedPaise} />
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                          {locale === 'kn' ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ' : 'Agreed Contracts'}
                        </p>
                        <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                          <MoneyAmount paise={dashboard.summary.agreedContractValuePaise} />
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                          {locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ' : 'Customer Balance'}
                        </p>
                        <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                          <MoneyAmount paise={dashboard.summary.outstandingCustomerBalancePaise} />
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                          {locale === 'kn' ? 'ಇಂದಿನ ಹಾಜರಾತಿ' : "Today's Crew"}
                        </p>
                        <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
                          {dashboard.todayAttendance.present} {locale === 'kn' ? 'ಪೂರ್ಣ' : 'full'} ·{' '}
                          {dashboard.todayAttendance.halfDay} {locale === 'kn' ? 'ಅರ್ಧ' : 'half'}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn'
                        ? 'ನಿವ್ವಳ ನಗದು ಚಲನೆ (ಒಳಹರಿವು − ಪಾವತಿಸಿದ ಖರ್ಚು − ಪಾವತಿಸಿದ ಕೂಲಿ): '
                        : 'Net operating cash movement (Inflow − Paid Expenses − Paid Wages): '}
                      <strong className="text-[var(--gh-ink)]">
                        <MoneyAmount
                          paise={dashboard.summary.netOperatingCashMovementPaise}
                          showSign
                        />
                      </strong>{' '}
                      {locale === 'kn'
                        ? '(ನಗದು ಸ್ಥಿತಿ ಮಾತ್ರ — ಪಾವತಿಸದ ವ್ಯಾಪಾರಿ ಬಾಕಿ ಮತ್ತು ಬಾಕಿ ಕೂಲಿ ಹೊರತುಪಡಿಸಿದೆ).'
                        : '(cash position only — excludes unpaid supplier liabilities and accrued unpaid wages).'}
                    </p>
                  </div>

                  {hasFinancialMovement ? (
                    <div className="lg:col-span-5">
                      <FinancialFlowBar
                        locale={locale}
                        agreedContractPaise={dashboard.summary.agreedContractValuePaise}
                        paymentsReceivedPaise={dashboard.summary.paymentsReceivedPaise}
                        expensesIncurredPaise={dashboard.summary.expensesIncurredPaise}
                        wagesEarnedPaise={dashboard.summary.wagesEarnedPaise}
                      />
                    </div>
                  ) : null}
                </section>
              );
            })() : null}

            {/* Architectural Underline Command Tabs */}
            <div
              role="tablist"
              aria-label={locale === 'kn' ? 'ಕಾರ್ಯಾಚರಣೆ ವಿಭಾಗಗಳು' : 'Workspace command tabs'}
              className="flex gap-5 overflow-x-auto border-b border-[var(--gh-hairline)] pb-px"
            >
              {(
                [
                  {
                    id: 'portfolio',
                    en: `Sites & Portfolio (${projects.length})`,
                    kn: `ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು (${projects.length})`,
                  },
                  {
                    id: 'supervision',
                    en: `Daily Supervision${
                      dailyMonitoring
                        ? ` (${dailyMonitoring.reportedSitesCount}/${dailyMonitoring.totalActiveSites})`
                        : ''
                    }`,
                    kn: `ದೈನಂದಿನ ಮೇಲ್ವಿಚಾರಣೆ${
                      dailyMonitoring
                        ? ` (${dailyMonitoring.reportedSitesCount}/${dailyMonitoring.totalActiveSites})`
                        : ''
                    }`,
                  },
                  {
                    id: 'ledger',
                    en: 'Recent Ledger & Quotes',
                    kn: 'ಇತ್ತೀಚಿನ ಖರ್ಚು ಮತ್ತು ಕೊಟೇಷನ್',
                  },
                  {
                    id: 'team',
                    en: `Team & Access (${invitations.length})`,
                    kn: `ತಂಡ ಮತ್ತು ಪ್ರವೇಶ (${invitations.length})`,
                  },
                ] as const
              ).map((tab) => {
                const active = commandTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCommandTab(tab.id)}
                    className={`min-h-[44px] shrink-0 cursor-pointer border-b-2 px-1 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'border-[var(--gh-accent)] text-[var(--gh-accent)]'
                        : 'border-transparent text-[var(--gh-ink-muted)] hover:text-[var(--gh-ink)]'
                    }`}
                  >
                    {locale === 'kn' ? tab.kn : tab.en}
                  </button>
                );
              })}
            </div>

            {commandTab === 'portfolio' ? (
              <>
                {dashboard && dashboard.sites.length > 0 ? (() => {
                  const featured = dashboard.sites[0]!;
                  const featuredStatus = humanizeStatus(featured.status, locale);
                  const showPortfolioTimeline = dashboard.sites.length > 1;
                  return (
                    <section
                      aria-label={locale === 'kn' ? 'ಪ್ರಮುಖ ಸಕ್ರಿಯ ಸೈಟ್' : 'Featured active site'}
                      className="grid grid-cols-1 gap-6 lg:grid-cols-12"
                    >
                      <div
                        className={`relative overflow-hidden rounded-[10px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-elevated)] p-5 shadow-[var(--gh-glass-shadow)] sm:p-6 ${
                          showPortfolioTimeline ? 'lg:col-span-7' : 'lg:col-span-12'
                        }`}
                      >
                        <SiteBlueprintBackdrop
                          photoUrl={featured.coverPhotoUrl}
                          alt={featured.name}
                          placeholderLabel={
                            locale === 'kn'
                              ? 'ಸೈಟ್ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಬಾಕಿ'
                              : 'Architectural blueprint view'
                          }
                        />
                        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-2 py-0.5 font-mono text-xs text-[var(--gh-accent)]">
                                {featured.code}
                              </span>
                              <StatusIndicator
                                tone={featuredStatus.tone}
                                label={featuredStatus.label}
                              />
                            </div>
                            <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                              {featured.name}
                            </h2>
                            <p className="text-sm text-[var(--gh-ink-soft)]">
                              {featured.city}
                              {featured.customerName ? ` · ${featured.customerName}` : ''}
                            </p>
                          </div>
                          <div
                            className={
                              featured.coverPhotoUrl
                                ? 'rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-3 sm:mr-[36%]'
                                : ''
                            }
                          >
                            <ProgressRing
                              percent={featured.progressPercent}
                              hasMilestones={featured.hasMilestones}
                              locale={locale}
                              size={76}
                            />
                          </div>
                        </div>
                        <div className="relative z-10 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gh-hairline)] pt-4">
                          <p className="text-xs text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ:' : 'Customer balance:'}{' '}
                            <strong className="text-[var(--gh-ink)]">
                              <MoneyAmount paise={featured.outstandingCustomerBalancePaise} />
                            </strong>
                          </p>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <Button
                              type="button"
                              size="md"
                              variant="secondary"
                              leftIcon={
                                <Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                              }
                              onClick={() => {
                                setCameraProjectId(featured.id);
                                setCameraModalOpen(true);
                              }}
                            >
                              {locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Snap Site Photo'}
                            </Button>
                            <Link
                              to={`/app/contractor/projects/${featured.id}`}
                              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#B3482C] px-4 py-1.5 text-xs font-bold text-[#FAF7F2] transition-colors hover:bg-[#9A3C23]"
                            >
                              {locale === 'kn' ? 'ಯೋಜನಾ ಕಡತ ತೆರೆಯಿರಿ' : 'Open Project Dossier'}
                            </Link>
                          </div>
                        </div>
                      </div>

                      {showPortfolioTimeline ? (
                        <SurfaceCard className="lg:col-span-5">
                          <h2 className="mb-3 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                            {locale === 'kn' ? 'ಸೈಟ್ ಪ್ರಗತಿ ಹಂತಗಳು' : 'Portfolio Progress'}
                          </h2>
                          <ConstructionStageTimeline
                            emptyLabel={
                              locale === 'kn' ? 'ಯಾವುದೇ ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳಿಲ್ಲ' : 'No active sites'
                            }
                            stages={dashboard.sites.slice(0, 4).map((s) => ({
                              id: s.id,
                              label: s.name,
                              status:
                                s.progressPercent >= 100
                                  ? 'completed'
                                  : s.progressPercent > 0 || s.status === 'active'
                                    ? 'in_progress'
                                    : 'pending',
                              meta: s.hasMilestones
                                ? `${s.city} · ${s.progressPercent}%`
                                : `${s.city} · ${locale === 'kn' ? 'ಹಂತಗಳು ಬಾಕಿ' : 'Milestones pending'}`,
                            }))}
                          />
                        </SurfaceCard>
                      ) : null}
                    </section>
                  );
                })() : null}

                {/* Construction Sites Section */}
                <section aria-labelledby="projects-heading" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2
                      id="projects-heading"
                      className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]"
                    >
                      {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು' : 'Construction Sites'} ({projects.length})
                    </h2>
                    <div className="flex flex-wrap items-center gap-3">
                      {projects.length > 1 ? (
                        <div className="w-full sm:w-64">
                          <InputField
                            label={locale === 'kn' ? 'ಸೈಟ್ ಹುಡುಕಿ' : 'Filter sites'}
                            placeholder={
                              locale === 'kn' ? 'ಕೋಡ್, ಹೆಸರು ಅಥವಾ ನಗರ' : 'Code, name, or city'
                            }
                            value={siteFilter}
                            onChange={(e) => setSiteFilter(e.target.value)}
                          />
                        </div>
                      ) : null}
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => {
                          setProjError(null);
                          setSiteDrawerOpen(true);
                        }}
                        leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                      >
                        {locale === 'kn' ? 'ಹೊಸ ಸೈಟ್' : 'New Site'}
                      </Button>
                    </div>
                  </div>

                  {filteredProjects.length === 0 ? (
                    <div className="space-y-3">
                      <EmptyState
                        title={locale === 'kn' ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್ ಇಲ್ಲ' : 'No sites registered yet'}
                        description={
                          locale === 'kn'
                            ? 'ಮೊದಲ ನಿರ್ಮಾಣ ಸೈಟ್ ಅನ್ನು ಸೇರಿಸಿ.'
                            : 'Add your first construction site to organize quotations, agreements, expenses, and crew attendance.'
                        }
                      />
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => {
                          setProjError(null);
                          setSiteDrawerOpen(true);
                        }}
                        leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                      >
                        {locale === 'kn' ? 'ಹೊಸ ಸೈಟ್' : 'New Site'}
                      </Button>
                    </div>
                  ) : (
                    <>
                      {/* Mobile stacked site rows — zero horizontal clipping at 390px */}
                      <div className="space-y-3 lg:hidden">
                        {filteredProjects.map((r) => {
                          const meta = siteMetaMap.get(r.id);
                          const s = humanizeStatus(r.status, locale);
                          return (
                            <div
                              key={r.id}
                              className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-mono text-xs text-[var(--gh-accent)]">{r.code}</p>
                                  <Link
                                    to={`/app/contractor/projects/${r.id}`}
                                    className="mt-0.5 block font-semibold break-words text-[var(--gh-ink)] underline-offset-4 hover:text-[var(--gh-accent)] hover:underline"
                                  >
                                    {r.name}
                                  </Link>
                                  <p className="mt-0.5 text-xs break-words text-[var(--gh-ink-soft)]">
                                    {r.siteAddress}, {r.city}
                                  </p>
                                </div>
                                <StatusIndicator tone={s.tone} label={s.label} className="shrink-0" />
                              </div>
                              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gh-hairline)] pt-2.5 text-xs">
                                <span className="text-[var(--gh-ink-soft)]">
                                  {locale === 'kn' ? 'ಅಂದಾಜು:' : 'Estimate:'}{' '}
                                  <span className="font-semibold text-[var(--gh-ink)]">
                                    {typeof r.estimatedCostPaise === 'number' ? (
                                      <MoneyAmount paise={r.estimatedCostPaise} />
                                    ) : (
                                      '—'
                                    )}
                                  </span>
                                </span>
                                <span className="text-[var(--gh-ink-soft)]">
                                  {locale === 'kn' ? 'ಪ್ರಗತಿ:' : 'Progress:'}{' '}
                                  <span className="font-semibold text-[var(--gh-ink)]">
                                    {meta?.hasMilestones ? `${meta.progressPercent}%` : '—'}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCameraProjectId(r.id);
                                    setCameraModalOpen(true);
                                  }}
                                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                                >
                                  <Camera
                                    className="h-3.5 w-3.5 text-[var(--gh-accent)]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋ' : 'Snap Site Photo'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="hidden lg:block">
                        <DataTable
                          caption={locale === 'kn' ? 'ನೋಂದಾಯಿತ ಸೈಟ್‌ಗಳು' : 'Registered Tenant Sites'}
                          rows={filteredProjects}
                          rowKey={(r) => r.id}
                          emptyLabel={locale === 'kn' ? 'ಸೈಟ್‌ಗಳಿಲ್ಲ' : 'No sites'}
                          columns={[
                            {
                              key: 'code',
                              header: locale === 'kn' ? 'ಕೋಡ್' : 'Code',
                              render: (r) => <span className="font-mono">{r.code}</span>,
                            },
                            {
                              key: 'name',
                              header: locale === 'kn' ? 'ಸೈಟ್ ಹೆಸರು' : 'Site Name',
                              render: (r) => (
                                <Link
                                  to={`/app/contractor/projects/${r.id}`}
                                  className="font-semibold text-[var(--gh-accent)] underline-offset-4 hover:underline"
                                >
                                  {r.name}
                                </Link>
                              ),
                            },
                            {
                              key: 'city',
                              header: locale === 'kn' ? 'ಸ್ಥಳ' : 'Location',
                              render: (r) => `${r.siteAddress}, ${r.city}`,
                            },
                            {
                              key: 'budget',
                              header: locale === 'kn' ? 'ಅಂದಾಜು ಮೊತ್ತ' : 'Estimate',
                              align: 'right',
                              render: (r) =>
                                typeof r.estimatedCostPaise === 'number' ? (
                                  <MoneyAmount paise={r.estimatedCostPaise} />
                                ) : (
                                  '—'
                                ),
                            },
                            {
                              key: 'progress',
                              header: locale === 'kn' ? 'ಪ್ರಗತಿ' : 'Progress',
                              align: 'right',
                              render: (r) => {
                                const meta = siteMetaMap.get(r.id);
                                return meta?.hasMilestones ? `${meta.progressPercent}%` : '—';
                              },
                            },
                            {
                              key: 'status',
                              header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                              render: (r) => {
                                const s = humanizeStatus(r.status, locale);
                                return <StatusIndicator tone={s.tone} label={s.label} />;
                              },
                            },
                            {
                              key: 'camera',
                              header: locale === 'kn' ? 'ಕ್ಯಾಮೆರಾ' : 'Camera',
                              align: 'right',
                              render: (r) => (
                                <button
                                  type="button"
                                  aria-label={
                                    locale === 'kn'
                                      ? `${r.name} ಫೋಟೋ ತೆಗೆಯಿರಿ`
                                      : `Snap photo for ${r.name}`
                                  }
                                  onClick={() => {
                                    setCameraProjectId(r.id);
                                    setCameraModalOpen(true);
                                  }}
                                  className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                                >
                                  <Camera
                                    className="h-3.5 w-3.5 text-[var(--gh-accent)]"
                                    aria-hidden="true"
                                  />
                                  <span>{locale === 'kn' ? 'ಫೋಟೋ' : 'Photo'}</span>
                                </button>
                              ),
                            },
                          ]}
                        />
                      </div>
                    </>
                  )}

                  <Drawer
                    open={siteDrawerOpen}
                    onClose={() => setSiteDrawerOpen(false)}
                    title={locale === 'kn' ? 'ಹೊಸ ಸೈಟ್ ಸೇರಿಸಿ' : 'Add Construction Site'}
                    subtitle={
                      locale === 'kn'
                        ? 'ಅಂದಾಜು ಮೊತ್ತವನ್ನು ರೂಪಾಯಿಗಳಲ್ಲಿ ನಮೂದಿಸಿ.'
                        : 'Enter estimated budget in Indian Rupees and link a directory customer if applicable.'
                    }
                    closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                    size="lg"
                  >
                    <form
                      onSubmit={(e) => void handleCreateProject(e)}
                      className="space-y-4"
                      noValidate
                    >
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <InputField
                          label={locale === 'kn' ? 'ಸೈಟ್ ಕೋಡ್ (ಐಚ್ಛಿಕ)' : 'Site code (optional)'}
                          placeholder={
                            locale === 'kn' ? 'ಖಾಲಿ ಬಿಟ್ಟರೆ ಸ್ವಯಂಚಾಲಿತ' : 'Auto-generated if blank'
                          }
                          value={projCode}
                          onChange={(e) => setProjCode(e.target.value)}
                        />
                        <InputField
                          label={locale === 'kn' ? 'ಸೈಟ್ ಹೆಸರು' : 'Site name'}
                          placeholder={
                            locale === 'kn' ? 'ಉದಾ: ಇಂದಿರಾನಗರ ಮನೆ' : 'Indiranagar Residence'
                          }
                          value={projName}
                          onChange={(e) => setProjName(e.target.value)}
                          required
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="proj-estimate-rupees"
                          className="text-[15px] font-medium text-[var(--gh-ink)]"
                        >
                          {locale === 'kn' ? 'ಅಂದಾಜು ಬಜೆಟ್ (' : 'Estimated budget ('}
                          <span className="font-mono tabular-nums">₹</span>)
                        </label>
                        <input
                          id="proj-estimate-rupees"
                          inputMode="decimal"
                          placeholder="4500000"
                          value={projEstimateRupees}
                          onChange={(e) => setProjEstimateRupees(e.target.value)}
                          className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                        />
                      </div>
                      <InputField
                        label={locale === 'kn' ? 'ಸೈಟ್ ವಿಳಾಸ (ಐಚ್ಛಿಕ)' : 'Site address (optional)'}
                        placeholder={
                          locale === 'kn'
                            ? '12ನೇ ಮುಖ್ಯ ರಸ್ತೆ, ಎಚ್‌ಎಎಲ್ 2ನೇ ಹಂತ'
                            : '12th Main, HAL 2nd Stage'
                        }
                        value={projAddress}
                        onChange={(e) => setProjAddress(e.target.value)}
                      />
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <InputField
                          label={locale === 'kn' ? 'ನಗರ' : 'City'}
                          value={projCity}
                          onChange={(e) => setProjCity(e.target.value)}
                        />
                        <SelectField
                          label={locale === 'kn' ? 'ಗ್ರಾಹಕರು (ಐಚ್ಛಿಕ)' : 'Customer (optional)'}
                          value={projCustomerId}
                          onChange={(e) => setProjCustomerId(e.target.value)}
                          options={[
                            {
                              value: '',
                              label: locale === 'kn' ? 'ಯಾರನ್ನೂ ಜೋಡಿಸಿಲ್ಲ' : 'None linked yet',
                            },
                            ...customers.map((c) => ({ value: c.id, label: c.displayName })),
                          ]}
                        />
                      </div>
                      <SelectField
                        label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ವರ್ಗ' : 'Construction category'}
                        value={projCategory}
                        onChange={(e) => setProjCategory(e.target.value)}
                        options={CONSTRUCTION_CATEGORIES.map((c) => ({
                          value: c.value,
                          label: c[locale],
                        }))}
                      />
                      {projError ? (
                        <p role="alert" className="text-sm font-medium text-[var(--gh-danger)]">
                          {projError}
                        </p>
                      ) : null}
                      <Button
                        type="submit"
                        loading={creatingProj}
                        disabled={!isOnline}
                        leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                      >
                        {locale === 'kn' ? 'ಸೈಟ್ ಉಳಿಸಿ' : 'Save Site'}
                      </Button>
                    </form>
                  </Drawer>
                </section>
              </>
            ) : null}

            {commandTab === 'supervision' ? (
              dailyMonitoring && dailyMonitoring.totalActiveSites > 0 ? (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn'
                        ? `ದೈನಂದಿನ ಸೈಟ್ ಮೇಲ್ವಿಚಾರಣೆ (${dailyMonitoring.reportedSitesCount}/${dailyMonitoring.totalActiveSites} ವರದಿಗಳು)`
                        : `Remote Daily Monitoring (${dailyMonitoring.reportedSitesCount}/${dailyMonitoring.totalActiveSites} Reported)`}
                    </h2>
                    {dailyMonitoring.missingReportsCount > 0 ? (
                      <StatusIndicator
                        tone="attention"
                        label={
                          locale === 'kn'
                            ? `${dailyMonitoring.missingReportsCount} ಸೈಟ್ ವರದಿ ಬಾಕಿ`
                            : `${dailyMonitoring.missingReportsCount} missing report`
                        }
                      />
                    ) : (
                      <StatusIndicator
                        tone="verified"
                        label={locale === 'kn' ? 'ಎಲ್ಲಾ ವರದಿ ಬಂದಿವೆ' : 'All sites reported'}
                      />
                    )}
                  </div>
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      dailyMonitoring.sites.length > 1 ? 'md:grid-cols-2' : ''
                    }`}
                  >
                    {dailyMonitoring.sites.map((site) => (
                      <SurfaceCard key={site.projectId}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Link
                            to={`/app/contractor/projects/${site.projectId}`}
                            className="font-semibold text-[var(--gh-accent)] hover:underline"
                          >
                            {site.name} ({site.code})
                          </Link>
                          <StatusIndicator
                            tone={site.hasReportToday ? 'verified' : 'attention'}
                            label={
                              site.hasReportToday
                                ? locale === 'kn'
                                  ? 'ಇಂದಿನ ವರದಿ ಇದೆ'
                                  : 'Reported today'
                                : locale === 'kn'
                                  ? 'ವರದಿ ಇಲ್ಲ'
                                  : 'No report today'
                            }
                          />
                        </div>
                        <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                          {site.city} · {locale === 'kn' ? 'ಇಂದಿನ ಕೆಲಸಗಾರರು:' : 'Crew present:'}{' '}
                          {site.workersPresentToday}
                        </p>
                        {site.latestUpdate ? (
                          <div className="mt-2 space-y-1 text-xs text-[var(--gh-ink-soft)]">
                            <p className="font-medium text-[var(--gh-ink)]">{site.latestUpdate.title}</p>
                            {typeof site.latestUpdate.plannedWorkQtyMilli === 'number' ? (
                              <p className="tabular-nums text-[var(--gh-accent)]">
                                {(site.latestUpdate.reportedCompletedQtyMilli ?? 0) / 1000} /{' '}
                                {site.latestUpdate.plannedWorkQtyMilli / 1000}{' '}
                                {site.latestUpdate.qtyUnit ?? ''} ·{' '}
                                {locale === 'kn' ? 'ಬಾಕಿ:' : 'Remaining:'}{' '}
                                {(site.latestUpdate.remainingWorkQtyMilli ?? 0) / 1000}{' '}
                                {site.latestUpdate.qtyUnit ?? ''}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        {site.hasMaterialShortage || site.hasEquipmentIssue ? (
                          <p className="mt-1 text-xs font-semibold text-[#8C5610]">
                            {site.hasMaterialShortage
                              ? locale === 'kn'
                                ? 'ಸಾಮಗ್ರಿ ಕೊರತೆ ವರದಿಯಾಗಿದೆ · '
                                : 'Material shortage reported · '
                              : ''}
                            {site.hasEquipmentIssue
                              ? locale === 'kn'
                                ? 'ಯಂತ್ರೋಪಕರಣ ಸಮಸ್ಯೆ'
                                : 'Equipment issue'
                              : ''}
                          </p>
                        ) : null}
                      </SurfaceCard>
                    ))}
                  </div>
                </section>
              ) : (
                <EmptyState
                  title={locale === 'kn' ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳಿಲ್ಲ' : 'No active sites to monitor'}
                  description={
                    locale === 'kn'
                      ? 'ಸೈಟ್ ಸೇರಿಸಿದ ನಂತರ ದೈನಂದಿನ ವರದಿಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                      : 'Daily supervision reports appear here once you have active construction sites.'
                  }
                />
              )
            ) : null}

            {/* Recent Activity Feeds */}
            {commandTab === 'ledger' && dashboard ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <SurfaceCard>
                  <div className="flex items-center justify-between">
                    <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn' ? 'ಇತ್ತೀಚಿನ ಖರ್ಚುಗಳು' : 'Recent Expenses'}
                    </h3>
                    <Link
                      to="/app/contractor/expenses"
                      className="text-xs text-[var(--gh-accent)] hover:underline"
                    >
                      {locale === 'kn' ? 'ಖರ್ಚು ಪಟ್ಟಿ ತೆರೆಯಿರಿ →' : 'Open Ledger →'}
                    </Link>
                  </div>
                  {dashboard.recentExpenses.length === 0 ? (
                    <p className="pt-3 text-sm text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಇನ್ನೂ ಖರ್ಚುಗಳನ್ನು ನಮೂದಿಸಿಲ್ಲ.' : 'No expenses posted yet.'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[rgba(241,237,230,0.08)] pt-2 text-sm">
                      {dashboard.recentExpenses.map((e) => (
                        <li key={e.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div>
                            <p className="font-medium text-[var(--gh-ink)]">{e.description}</p>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {labelFromCatalog(EXPENSE_CATEGORIES, e.category, locale)} ·{' '}
                              {e.projectName ?? (locale === 'kn' ? 'ಸಾಮಾನ್ಯ ವೆಚ್ಚ' : 'Overhead')} ·{' '}
                              {formatIndiaDate(e.expenseDate, locale)}
                            </p>
                          </div>
                          <span className="font-semibold tabular-nums text-[var(--gh-ink)]">
                            <MoneyAmount paise={e.totalPaise} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </SurfaceCard>

                <SurfaceCard>
                  <div className="flex items-center justify-between">
                    <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn'
                        ? 'ಇತ್ತೀಚಿನ ಕೊಟೇಷನ್ ಮತ್ತು ಒಪ್ಪಂದಗಳು'
                        : 'Recent Quotations & Agreements'}
                    </h3>
                    <Link
                      to="/app/contractor/quotes"
                      className="text-xs text-[var(--gh-accent)] hover:underline"
                    >
                      {locale === 'kn' ? 'ಕೊಟೇಷನ್ ತೆರೆಯಿರಿ →' : 'Open Quotes →'}
                    </Link>
                  </div>
                  {dashboard.recentQuotations.length === 0 &&
                  dashboard.activeContracts.length === 0 ? (
                    <p className="pt-3 text-sm text-[var(--gh-ink-muted)]">
                      {locale === 'kn'
                        ? 'ಇನ್ನೂ ಯಾವುದೇ ಕೊಟೇಷನ್ ಅಥವಾ ಒಪ್ಪಂದ ರಚಿಸಲಾಗಿಲ್ಲ.'
                        : 'No quotations or agreements created yet.'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[rgba(241,237,230,0.08)] pt-2 text-sm">
                      {dashboard.recentQuotations.map((q) => (
                        <li key={q.id} className="flex items-center justify-between gap-2 py-2.5">
                          <Link
                            to={`/app/contractor/quotes/${q.id}`}
                            className="font-medium text-[var(--gh-accent)] hover:underline"
                          >
                            {q.quoteNumber} v{q.revisionNumber} · {q.projectName}
                          </Link>
                          <MoneyAmount paise={q.totalPaise} />
                        </li>
                      ))}
                      {dashboard.activeContracts.map((ct) => (
                        <li key={ct.id} className="flex items-center justify-between gap-2 py-2.5">
                          <Link
                            to={`/app/contractor/contracts/${ct.id}`}
                            className="font-medium text-[var(--gh-ink)] hover:underline"
                          >
                            {ct.contractNumber} · {ct.title ?? ct.projectName}
                          </Link>
                          <MoneyAmount paise={ct.agreedAmountPaise} />
                        </li>
                      ))}
                    </ul>
                  )}
                </SurfaceCard>
              </div>
            ) : null}

            {/* Team, Homeowner Invitations & Support Access */}
            {commandTab === 'team' ? (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn' ? 'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ' : 'Team & Access'}
                    </h2>
                    <p className="text-sm text-[var(--gh-ink-soft)]">
                      {locale === 'kn'
                        ? 'ಮನೆ ಮಾಲೀಕರು, ಕಾರ್ಮಿಕರು ಅಥವಾ ಎಂಜಿನಿಯರ್‌ಗಳಿಗೆ ಸುರಕ್ಷಿತ ಆಹ್ವಾನ ಲಿಂಕ್.'
                        : 'Send a single-use link to homeowners, site workers, supervisors, suppliers, or accountants.'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => setInviteDrawerOpen(true)}
                    leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                  >
                    {locale === 'kn' ? 'ಸದಸ್ಯರನ್ನು ಆಹ್ವಾನಿಸಿ' : 'Invite Member'}
                  </Button>
                </div>

                {latestInviteUrl ? (
                  <div className="space-y-2 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-bg)] p-4">
                    <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                      {locale === 'kn' ? 'ಏಕ-ಬಳಕೆಯ ಆಹ್ವಾನ ಲಿಂಕ್' : 'One-Time Invitation Link'}
                    </p>
                    <p className="font-mono text-xs break-all text-[var(--gh-ink)]">
                      {latestInviteUrl}
                    </p>
                    <Button
                      type="button"
                      size="md"
                      variant="secondary"
                      onClick={() => {
                        void navigator.clipboard.writeText(latestInviteUrl);
                        setCopiedInvite(true);
                      }}
                      leftIcon={
                        copiedInvite ? (
                          <Check className="h-4 w-4 text-[#1E6B47]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-4 w-4" aria-hidden="true" />
                        )
                      }
                    >
                      {copiedInvite
                        ? locale === 'kn'
                          ? 'ನಕಲಿಸಲಾಗಿದೆ'
                          : 'Copied'
                        : locale === 'kn'
                          ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ನಕಲಿಸಿ'
                          : 'Copy invite link'}
                    </Button>
                  </div>
                ) : null}

                <Drawer
                  open={inviteDrawerOpen}
                  onClose={() => setInviteDrawerOpen(false)}
                  title={locale === 'kn' ? 'ಏಕ-ಬಳಕೆಯ ಆಹ್ವಾನ ರಚಿಸಿ' : 'Invite to Workspace'}
                  subtitle={
                    locale === 'kn'
                      ? 'ಮನೆ ಮಾಲೀಕರು, ಕಾರ್ಮಿಕರು ಅಥವಾ ಎಂಜಿನಿಯರ್‌ಗಳಿಗೆ ಸುರಕ್ಷಿತ ಆಹ್ವಾನ ಲಿಂಕ್.'
                      : 'Send a single-use link to homeowners, site workers, supervisors, suppliers, or accountants.'
                  }
                  closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                  size="md"
                >
                  <form
                    onSubmit={(e) => void handleCreateInvitation(e)}
                    className="space-y-4"
                    noValidate
                  >
                    <SelectField
                      label={locale === 'kn' ? 'ಪಾತ್ರ' : 'Role'}
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value)}
                      options={[
                        { value: 'customer', label: humanizeRole('customer', locale) },
                        {
                          value: 'worker_subcontractor',
                          label: humanizeRole('worker_subcontractor', locale),
                        },
                        {
                          value: 'supervisor_engineer',
                          label: humanizeRole('supervisor_engineer', locale),
                        },
                        { value: 'supplier', label: humanizeRole('supplier', locale) },
                        { value: 'accountant', label: humanizeRole('accountant', locale) },
                        {
                          value: 'contractor_manager',
                          label: humanizeRole('contractor_manager', locale),
                        },
                      ]}
                    />

                    {projects.length > 0 ? (
                      <SelectField
                        label={locale === 'kn' ? 'ಸೈಟ್ (ಐಚ್ಛಿಕ)' : 'Scope to site (optional)'}
                        value={inviteProjectId}
                        onChange={(e) => setInviteProjectId(e.target.value)}
                        options={[
                          {
                            value: '',
                            label: locale === 'kn' ? 'ಯಾವುದೇ ನಿರ್ದಿಷ್ಟ ಸೈಟ್ ಇಲ್ಲ' : 'No site binding',
                          },
                          ...projects.map((p) => ({
                            value: p.id,
                            label: `${p.code} — ${p.name}`,
                          })),
                        ]}
                      />
                    ) : null}

                    <InputField
                      label={locale === 'kn' ? 'ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Recipient name (optional)'}
                      value={inviteRecipientName}
                      onChange={(e) => setInviteRecipientName(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಇಮೇಲ್ (ಐಚ್ಛಿಕ)' : 'Bind to email (optional)'}
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                    />

                    {inviteError ? (
                      <p role="alert" className="text-sm font-medium text-[var(--gh-danger)]">
                        {inviteError}
                      </p>
                    ) : null}

                    <Button
                      type="submit"
                      loading={creatingInvite}
                      disabled={!isOnline}
                      leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                    >
                      {locale === 'kn' ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ರಚಿಸಿ' : 'Generate Invitation Link'}
                    </Button>
                  </form>
                </Drawer>

                <SurfaceCard>
                    <div className="space-y-1">
                      <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                        {locale === 'kn' ? 'ಆಹ್ವಾನಗಳ ಪಟ್ಟಿ' : 'Issued Invitations'}
                      </h3>
                      <p className="text-sm text-[var(--gh-ink-muted)]">
                        {invitations.length}{' '}
                        {locale === 'kn'
                          ? 'ದಾಖಲೆಗಳು'
                          : invitations.length === 1
                            ? 'record'
                            : 'records'}
                      </p>
                    </div>
                    {invitations.length === 0 ? (
                      <p className="pt-4 text-sm text-[var(--gh-ink-muted)]">
                        {locale === 'kn'
                          ? 'ಇನ್ನೂ ಯಾವುದೇ ಆಹ್ವಾನ ಕಳುಹಿಸಲಾಗಿಲ್ಲ.'
                          : 'No invitations issued yet.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-[var(--gh-hairline)] pt-4">
                        {invitations.map((inv) => {
                          const rawState = inv.revoked_at
                            ? 'revoked'
                            : inv.accepted_at
                              ? 'accepted'
                              : 'pending';
                          const statusInfo = humanizeStatus(rawState, locale);
                          return (
                            <li
                              key={inv.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[var(--gh-ink)]">
                                  {inv.recipient_name ??
                                    inv.target_email ??
                                    humanizeRole(inv.role_code, locale)}
                                </p>
                                <p className="text-xs text-[var(--gh-ink-muted)]">
                                  {humanizeRole(inv.role_code, locale)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <StatusIndicator tone={statusInfo.tone} label={statusInfo.label} />
                                {rawState === 'pending' ? (
                                  <Button
                                    type="button"
                                    size="md"
                                    variant="ghost"
                                    onClick={() => void handleRevokeInvitation(inv.id)}
                                  >
                                    {locale === 'kn' ? 'ರದ್ದು' : 'Revoke'}
                                  </Button>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </SurfaceCard>

                {activeMembership?.roleCode === 'contractor_owner' ? (
                  <>
                    <SurfaceCard elevated>
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                          <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                            {locale === 'kn'
                              ? 'ಸ್ಥಾಪಕ ತಾಂತ್ರಿಕ ಸಹಾಯ ಅನುಮತಿ'
                              : 'Founder Diagnostic Authorization'}
                          </h3>
                          <p className="text-sm text-[var(--gh-ink-soft)]">
                            {locale === 'kn'
                              ? 'ನೀವು ಕೆಳಗೆ ತಾತ್ಕಾಲಿಕ ಸಮಯ-ಸೀಮಿತ ಅನುಮತಿ ನೀಡದ ಹೊರತು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಂಡವು ನಿಮ್ಮ ವ್ಯವಹಾರದ ದಾಖಲೆಗಳನ್ನು ನೋಡಲು ಸಾಧ್ಯವಿಲ್ಲ.'
                              : 'Platform support cannot inspect business records unless you grant temporary time-boxed access below.'}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setSupportDrawerOpen(true)}
                            leftIcon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
                          >
                            {locale === 'kn' ? 'ಬೆಂಬಲ ಅನುಮತಿ ನೀಡಿ' : 'Grant Support Access'}
                          </Button>
                          {activeGrantInfo ? (
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => void handleRevokeSupportGrant(activeGrantInfo.grantId)}
                            >
                              {locale === 'kn'
                                ? `ಸಕ್ರಿಯ ಅನುಮತಿ ರದ್ದುಗೊಳಿಸಿ (${activeGrantInfo.scope})`
                                : `Revoke Active Grant (${activeGrantInfo.scope})`}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </SurfaceCard>

                    <Drawer
                      open={supportDrawerOpen}
                      onClose={() => setSupportDrawerOpen(false)}
                      title={
                        locale === 'kn'
                          ? 'ಸ್ಥಾಪಕ ತಾಂತ್ರಿಕ ಸಹಾಯ ಅನುಮತಿ'
                          : 'Founder Diagnostic Authorization'
                      }
                      subtitle={
                        locale === 'kn'
                          ? 'ನೀವು ಕೆಳಗೆ ತಾತ್ಕಾಲಿಕ ಸಮಯ-ಸೀಮಿತ ಅನುಮತಿ ನೀಡದ ಹೊರತು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಂಡವು ನಿಮ್ಮ ವ್ಯವಹಾರದ ದಾಖಲೆಗಳನ್ನು ನೋಡಲು ಸಾಧ್ಯವಿಲ್ಲ.'
                          : 'Platform support cannot inspect business records unless you grant temporary time-boxed access below.'
                      }
                      closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                      size="md"
                    >
                      <form
                        onSubmit={(e) => void handleGrantSupport(e)}
                        className="space-y-4"
                        noValidate
                      >
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <InputField
                            label={locale === 'kn' ? 'ಸ್ಥಾಪಕ ಅಡ್ಮಿನ್ ಇಮೇಲ್' : 'Founder Admin Email'}
                            type="email"
                            value={supportAdminEmail}
                            onChange={(e) => setSupportAdminEmail(e.target.value)}
                            required
                          />
                          <SelectField
                            label={locale === 'kn' ? 'ಪ್ರವೇಶ ವ್ಯಾಪ್ತಿ' : 'Access Scope'}
                            value={supportScope}
                            onChange={(e) =>
                              setSupportScope(e.target.value as 'metadata_only' | 'diagnostic_read')
                            }
                            options={[
                              {
                                value: 'metadata_only',
                                label:
                                  locale === 'kn'
                                    ? 'ಮೆಟಾಡೇಟಾ ಮಾತ್ರ (4 ಗಂಟೆ)'
                                    : 'Metadata Only (4 hours)',
                              },
                              {
                                value: 'diagnostic_read',
                                label:
                                  locale === 'kn'
                                    ? 'ಪರಿಶೀಲನಾ ಓದು (4 ಗಂಟೆ)'
                                    : 'Diagnostic Read (4 hours)',
                              },
                            ]}
                          />
                        </div>
                        <InputField
                          label={locale === 'kn' ? 'ಬೆಂಬಲ ಕಾರಣ' : 'Support Reason'}
                          placeholder={
                            locale === 'kn'
                              ? 'ಸೈಟ್ ಅಥವಾ ಕಾರ್ಯಕ್ಷೇತ್ರ ಸೆಟಪ್ ಸಹಾಯಕ್ಕಾಗಿ'
                              : 'Assist with site setup or workspace configuration'
                          }
                          value={supportReason}
                          onChange={(e) => setSupportReason(e.target.value)}
                          required
                        />
                        {supportError ? (
                          <p role="alert" className="text-sm font-medium text-[var(--gh-danger)]">
                            {supportError}
                          </p>
                        ) : null}
                        <Button
                          type="submit"
                          variant="secondary"
                          loading={supportSubmitting}
                          disabled={!isOnline}
                          leftIcon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
                        >
                          {locale === 'kn'
                            ? '4 ಗಂಟೆಯ ಬೆಂಬಲ ಅನುಮತಿ ನೀಡಿ'
                            : 'Grant 4-Hour Support Access'}
                        </Button>
                      </form>
                    </Drawer>
                  </>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
      <QuickSiteCameraModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        projects={projects.map((p) => ({ id: p.id, code: p.code, name: p.name }))}
        initialProjectId={cameraProjectId}
        defaultCategory="daily_progress"
        allowedCategories={['daily_progress', 'site_cover', 'expense_bill', 'delivery_challan']}
        csrfToken={csrfToken}
        locale={locale}
        onUploaded={() => {
          clearApiCache();
          pushToast({
            title: 'Site photo uploaded',
            titleKn: 'ಸೈಟ್ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ',
            tone: 'verified',
          });
          void refreshWorkspaceData();
        }}
      />
    </AuthenticatedShell>
  );
}
