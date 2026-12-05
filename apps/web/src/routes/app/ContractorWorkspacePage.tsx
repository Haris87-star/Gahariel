import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  Check,
  Copy,
  FileSpreadsheet,
  GitBranch,
  HardHat,
  Plus,
  ShieldAlert,
  UserPlus,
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
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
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

  const [loading, setLoading] = useState(true);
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
    const paise = parseRupeesToPaise(projEstimateRupees);
    if (paise === null) {
      setProjError(
        locale === 'kn'
          ? 'ಅಂದಾಜು ಮೊತ್ತವು ಸರಿಯಾದ ರೂಪಾಯಿಯಲ್ಲಿರಬೇಕು.'
          : 'Estimated budget must be a valid non-negative rupee amount.',
      );
      return;
    }

    setCreatingProj(true);
    try {
      await apiRequest('/api/v1/projects', createProjectResponseSchema, {
        method: 'POST',
        body: {
          code: projCode.trim(),
          name: projName.trim(),
          ...(projCustomerId ? { customerId: projCustomerId } : {}),
          constructionCategory: projCategory,
          siteAddress: projAddress.trim(),
          city: projCity.trim() || 'Bengaluru',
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

        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[rgba(198,164,119,0.22)] pb-5">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
              {activeMembership?.tenantName ??
                (locale === 'kn' ? 'ವ್ಯವಹಾರ ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'Business Workspace')}{' '}
              · {humanizeRole(activeMembership?.roleCode ?? '', locale)}
            </p>
            <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ಕಾರ್ಯಾಚರಣೆ' : 'Contractor Operations'}
            </h1>
          </div>
          <Link
            to="/app/contractor/simple"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[#C6A477] bg-[#1C1D20] px-4 py-2 text-sm font-semibold text-[#F1EDE6] hover:bg-[#242528]"
          >
            <HardHat className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
            <span>{t.shells.simplifiedSwitch}</span>
          </Link>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : loadError ? (
          <StatusIndicator tone="critical" label={loadError} />
        ) : (
          <>
            {/* Focused Contextual Shortcuts (Primary modules live cleanly inside ContractorSubNav / Mobile 4-nav) */}
            <div className="flex flex-wrap gap-2.5">
              <Link
                to="/app/contractor/quotes"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[rgba(198,164,119,0.35)] bg-[#17181B] px-3.5 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
              >
                <FileSpreadsheet className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                <span>{locale === 'kn' ? 'ಕೊಟೇಷನ್ ಮತ್ತು ಒಪ್ಪಂದ' : 'Quotes & Contracts'}</span>
              </Link>
              <Link
                to="/app/contractor/scopelock"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[rgba(198,164,119,0.35)] bg-[#17181B] px-3.5 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
              >
                <GitBranch className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                <span>{locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ' : 'ScopeLock'}</span>
              </Link>
              <Link
                to="/app/contractor/labour"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[rgba(198,164,119,0.35)] bg-[#17181B] px-3.5 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
              >
                <HardHat className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                <span>
                  {locale === 'kn' ? 'ಕಾರ್ಮಿಕರು' : 'LabourTrack'} (
                  {dashboard?.counts.activeWorkers ?? 0})
                </span>
              </Link>
              <Link
                to="/app/contractor/leads"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[rgba(198,164,119,0.35)] bg-[#17181B] px-3.5 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
              >
                <UserPlus className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                <span>{locale === 'kn' ? 'ವಿಚಾರಣೆ ಮತ್ತು ವ್ಯಾಪಾರ ಪುಟ' : 'LeadConnect & Profile'}</span>
              </Link>
            </div>

            {/* Genuine Persisted Financial Separation Strip */}
            {dashboard ? (
              <section
                aria-label={
                  locale === 'kn' ? 'ವ್ಯವಹಾರದ ಹಣಕಾಸು ಸಾರಾಂಶ' : 'Business financial summary'
                }
              >
                <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[rgba(198,164,119,0.18)] lg:grid-cols-6">
                  <div className="px-3 py-4">
                    <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                      {locale === 'kn' ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ' : 'Agreed Contracts'}
                    </p>
                    <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                      <MoneyAmount paise={dashboard.summary.agreedContractValuePaise} />
                    </p>
                  </div>
                  <div className="px-3 py-4">
                    <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                      {locale === 'kn' ? 'ಬಂದ ಹಣ' : 'Payments Received'}
                    </p>
                    <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                      <MoneyAmount paise={dashboard.summary.paymentsReceivedPaise} />
                    </p>
                  </div>
                  <div className="border-t border-[rgba(198,164,119,0.18)] px-3 py-4 lg:border-t-0">
                    <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                      {locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ' : 'Customer Balance'}
                    </p>
                    <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                      <MoneyAmount paise={dashboard.summary.outstandingCustomerBalancePaise} />
                    </p>
                  </div>
                  <div className="border-t border-[rgba(198,164,119,0.18)] px-3 py-4 lg:border-t-0">
                    <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                      {locale === 'kn' ? 'ಖರ್ಚು (ಪಾವತಿ/ಬಾಕಿ)' : 'Expenses Incurred'}
                    </p>
                    <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                      <MoneyAmount paise={dashboard.summary.expensesIncurredPaise} />
                    </p>
                    <p className="text-xs text-[#929395]">
                      {locale === 'kn' ? 'ಪಾವತಿಸಿದ್ದು:' : 'Paid:'}{' '}
                      <MoneyAmount paise={dashboard.summary.expensesPaidPaise} />
                    </p>
                  </div>
                  <div className="border-t border-[rgba(198,164,119,0.18)] px-3 py-4 lg:border-t-0">
                    <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                      {locale === 'kn' ? 'ಬಾಕಿ ಕೂಲಿ' : 'Wages Payable'}
                    </p>
                    <p className="mt-1 font-editorial text-2xl font-semibold text-[#C68B3C]">
                      <MoneyAmount paise={dashboard.summary.outstandingWagesPaise} />
                    </p>
                    <p className="text-xs text-[#929395]">
                      {locale === 'kn' ? 'ಗಳಿಸಿದ್ದು:' : 'Earned:'}{' '}
                      <MoneyAmount paise={dashboard.summary.wagesEarnedPaise} />
                    </p>
                  </div>
                  <div className="border-t border-[rgba(198,164,119,0.18)] px-3 py-4 lg:border-t-0">
                    <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                      {locale === 'kn' ? 'ಇಂದಿನ ಹಾಜರಾತಿ' : "Today's Crew"}
                    </p>
                    <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[#F1EDE6]">
                      {dashboard.todayAttendance.present} {locale === 'kn' ? 'ಪೂರ್ಣ' : 'full'} ·{' '}
                      {dashboard.todayAttendance.halfDay} {locale === 'kn' ? 'ಅರ್ಧ' : 'half'}
                    </p>
                    <p className="text-xs text-[#929395]">
                      <MoneyAmount paise={dashboard.todayAttendance.accruedWagesPaise} />{' '}
                      {locale === 'kn' ? 'ಸೇರಿದ ಕೂಲಿ' : 'accrued'}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-xs text-[#929395]">
                  {locale === 'kn'
                    ? 'ನಿವ್ವಳ ನಗದು ಚಲನೆ (ಒಳಹರಿವು − ಪಾವತಿಸಿದ ಖರ್ಚು − ಪಾವತಿಸಿದ ಕೂಲಿ): '
                    : 'Net operating cash movement (Inflow − Paid Expenses − Paid Wages): '}
                  <strong className="text-[#F1EDE6]">
                    <MoneyAmount paise={dashboard.summary.netOperatingCashMovementPaise} showSign />
                  </strong>{' '}
                  {locale === 'kn'
                    ? '(ನಗದು ಸ್ಥಿತಿ ಮಾತ್ರ — ಪಾವತಿಸದ ವ್ಯಾಪಾರಿ ಬಾಕಿ ಮತ್ತು ಬಾಕಿ ಕೂಲಿ ಹೊರತುಪಡಿಸಿದೆ).'
                    : '(cash position only — excludes unpaid supplier liabilities and accrued unpaid wages).'}
                </p>
              </section>
            ) : null}

            {/* Construction Sites Section */}
            <section aria-labelledby="projects-heading" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="projects-heading"
                  className="font-editorial text-2xl font-semibold text-[#F1EDE6]"
                >
                  {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು' : 'Construction Sites'} ({projects.length})
                </h2>
                {projects.length > 1 ? (
                  <div className="w-full sm:w-64">
                    <InputField
                      label={locale === 'kn' ? 'ಸೈಟ್ ಹುಡುಕಿ' : 'Filter sites'}
                      placeholder={locale === 'kn' ? 'ಕೋಡ್, ಹೆಸರು ಅಥವಾ ನಗರ' : 'Code, name, or city'}
                      value={siteFilter}
                      onChange={(e) => setSiteFilter(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>

              {filteredProjects.length === 0 ? (
                <EmptyState
                  title={locale === 'kn' ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್ ಇಲ್ಲ' : 'No sites registered yet'}
                  description={
                    locale === 'kn'
                      ? 'ಮೊದಲ ನಿರ್ಮಾಣ ಸೈಟ್ ಅನ್ನು ಕೆಳಗೆ ಸೇರಿಸಿ.'
                      : 'Add your first construction site below to organize quotations, agreements, expenses, and crew attendance.'
                  }
                />
              ) : (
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
                          className="font-semibold text-[#C6A477] underline-offset-4 hover:underline"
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
                  ]}
                />
              )}

              <details open={projects.length === 0}>
                <summary className="inline-flex min-h-[48px] cursor-pointer list-none items-center gap-2 rounded-[6px] border border-[#C6A477] bg-[#17181B] px-4 py-2 text-sm font-semibold text-[#F1EDE6] hover:bg-[#242528]">
                  <Plus className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಹೊಸ ಸೈಟ್ ಸೇರಿಸಿ' : 'Add Construction Site'}</span>
                </summary>
                <div className="mt-4">
                  <SurfaceCard elevated>
                    <div className="space-y-1">
                      <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                        {locale === 'kn' ? 'ಹೊಸ ಸೈಟ್ ಸೇರಿಸಿ' : 'Add Construction Site'}
                      </h3>
                      <p className="text-sm text-[#b9babd]">
                        {locale === 'kn'
                          ? 'ಅಂದಾಜು ಮೊತ್ತವನ್ನು ರೂಪಾಯಿಗಳಲ್ಲಿ ನಮೂದಿಸಿ.'
                          : 'Enter estimated budget in Indian Rupees and link a directory customer if applicable.'}
                      </p>
                    </div>
                    <form
                      onSubmit={(e) => void handleCreateProject(e)}
                      className="space-y-4 pt-4"
                      noValidate
                    >
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <InputField
                          label={locale === 'kn' ? 'ಸೈಟ್ ಕೋಡ್' : 'Site code'}
                          placeholder={locale === 'kn' ? 'ಉದಾ: BLR-VILLA-01' : 'BLR-VILLA-01'}
                          value={projCode}
                          onChange={(e) => setProjCode(e.target.value)}
                          required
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
                        <InputField
                          label={locale === 'kn' ? 'ಅಂದಾಜು ಬಜೆಟ್ (₹)' : 'Estimated budget (₹)'}
                          inputMode="decimal"
                          placeholder="4500000"
                          value={projEstimateRupees}
                          onChange={(e) => setProjEstimateRupees(e.target.value)}
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                        <div className="sm:col-span-2">
                          <InputField
                            label={locale === 'kn' ? 'ಸೈಟ್ ವಿಳಾಸ' : 'Site address'}
                            placeholder={
                              locale === 'kn'
                                ? '12ನೇ ಮುಖ್ಯ ರಸ್ತೆ, ಎಚ್‌ಎಎಲ್ 2ನೇ ಹಂತ'
                                : '12th Main, HAL 2nd Stage'
                            }
                            value={projAddress}
                            onChange={(e) => setProjAddress(e.target.value)}
                            required
                          />
                        </div>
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
                        <p role="alert" className="text-sm font-medium text-[#ff9393]">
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
                  </SurfaceCard>
                </div>
              </details>
            </section>

            {dailyMonitoring && dailyMonitoring.totalActiveSites > 0 ? (
              <details className="rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#141518] p-5">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-editorial text-xl font-semibold text-[#F1EDE6]">
                  <span>
                    {locale === 'kn'
                      ? `ದೈನಂದಿನ ಸೈಟ್ ಮೇಲ್ವಿಚಾರಣೆ (${dailyMonitoring.reportedSitesCount}/${dailyMonitoring.totalActiveSites} ವರದಿಗಳು)`
                      : `Remote Daily Monitoring (${dailyMonitoring.reportedSitesCount}/${dailyMonitoring.totalActiveSites} Reported)`}
                  </span>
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
                </summary>
                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {dailyMonitoring.sites.map((site) => (
                    <SurfaceCard key={site.projectId}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link
                          to={`/app/contractor/projects/${site.projectId}`}
                          className="font-semibold text-[#C6A477] hover:underline"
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
                      <p className="mt-1 text-xs text-[#929395]">
                        {site.city} · {locale === 'kn' ? 'ಇಂದಿನ ಕೆಲಸಗಾರರು:' : 'Crew present:'}{' '}
                        {site.workersPresentToday}
                      </p>
                      {site.latestUpdate ? (
                        <div className="mt-2 space-y-1 text-xs text-[#d4d2cc]">
                          <p className="font-medium text-[#F1EDE6]">{site.latestUpdate.title}</p>
                          {typeof site.latestUpdate.plannedWorkQtyMilli === 'number' ? (
                            <p className="tabular-nums text-[#C6A477]">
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
                        <p className="mt-1 text-xs font-semibold text-[#C68B3C]">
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
              </details>
            ) : null}

            {/* Recent Activity Feeds (Progressive Disclosure) */}
            {dashboard ? (
              <details className="rounded-[8px] border border-[rgba(198,164,119,0.22)] bg-[#141518] p-4">
                <summary className="cursor-pointer font-editorial text-xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn'
                    ? 'ಇತ್ತೀಚಿನ ಖರ್ಚು, ಕೊಟೇಷನ್ ಮತ್ತು ಒಪ್ಪಂದಗಳು'
                    : 'Recent Expenses, Quotations & Agreements'}
                </summary>
                <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <SurfaceCard>
                    <div className="flex items-center justify-between">
                      <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                        {locale === 'kn' ? 'ಇತ್ತೀಚಿನ ಖರ್ಚುಗಳು' : 'Recent Expenses'}
                      </h3>
                      <Link
                        to="/app/contractor/expenses"
                        className="text-xs text-[#C6A477] hover:underline"
                      >
                        {locale === 'kn' ? 'ಖರ್ಚು ಪಟ್ಟಿ ತೆರೆಯಿರಿ →' : 'Open Ledger →'}
                      </Link>
                    </div>
                    {dashboard.recentExpenses.length === 0 ? (
                      <p className="pt-3 text-sm text-[#929395]">
                        {locale === 'kn' ? 'ಇನ್ನೂ ಖರ್ಚುಗಳನ್ನು ನಮೂದಿಸಿಲ್ಲ.' : 'No expenses posted yet.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-[rgba(241,237,230,0.08)] pt-2 text-sm">
                        {dashboard.recentExpenses.map((e) => (
                          <li key={e.id} className="flex items-center justify-between gap-2 py-2.5">
                            <div>
                              <p className="font-medium text-[#F1EDE6]">{e.description}</p>
                              <p className="text-xs text-[#929395]">
                                {labelFromCatalog(EXPENSE_CATEGORIES, e.category, locale)} ·{' '}
                                {e.projectName ?? (locale === 'kn' ? 'ಸಾಮಾನ್ಯ ವೆಚ್ಚ' : 'Overhead')} ·{' '}
                                {formatIndiaDate(e.expenseDate, locale)}
                              </p>
                            </div>
                            <span className="font-semibold tabular-nums text-[#F1EDE6]">
                              <MoneyAmount paise={e.totalPaise} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </SurfaceCard>

                  <SurfaceCard>
                    <div className="flex items-center justify-between">
                      <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                        {locale === 'kn'
                          ? 'ಇತ್ತೀಚಿನ ಕೊಟೇಷನ್ ಮತ್ತು ಒಪ್ಪಂದಗಳು'
                          : 'Recent Quotations & Agreements'}
                      </h3>
                      <Link
                        to="/app/contractor/quotes"
                        className="text-xs text-[#C6A477] hover:underline"
                      >
                        {locale === 'kn' ? 'ಕೊಟೇಷನ್ ತೆರೆಯಿರಿ →' : 'Open Quotes →'}
                      </Link>
                    </div>
                    {dashboard.recentQuotations.length === 0 &&
                    dashboard.activeContracts.length === 0 ? (
                      <p className="pt-3 text-sm text-[#929395]">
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
                              className="font-medium text-[#C6A477] hover:underline"
                            >
                              {q.quoteNumber} v{q.revisionNumber} · {q.projectName}
                            </Link>
                            <MoneyAmount paise={q.totalPaise} />
                          </li>
                        ))}
                        {dashboard.activeContracts.map((ct) => (
                          <li
                            key={ct.id}
                            className="flex items-center justify-between gap-2 py-2.5"
                          >
                            <Link
                              to={`/app/contractor/contracts/${ct.id}`}
                              className="font-medium text-[#F1EDE6] hover:underline"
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
              </details>
            ) : null}

            {/* Preserved Phase 2 Team & Homeowner Invitations (Progressive Disclosure) */}
            <details className="rounded-[8px] border border-[rgba(198,164,119,0.22)] bg-[#141518] p-4">
              <summary className="cursor-pointer font-editorial text-2xl font-semibold text-[#F1EDE6]">
                {locale === 'kn' ? 'ತಂಡ ಮತ್ತು ಗ್ರಾಹಕರ ಆಹ್ವಾನಗಳು' : 'Team & Homeowner Invitations'} (
                {invitations.length})
              </summary>
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <SurfaceCard elevated>
                    <div className="space-y-1">
                      <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                        {locale === 'kn' ? 'ಏಕ-ಬಳಕೆಯ ಆಹ್ವಾನ ರಚಿಸಿ' : 'Invite to Workspace'}
                      </h3>
                      <p className="text-sm text-[#b9babd]">
                        {locale === 'kn'
                          ? 'ಮನೆ ಮಾಲೀಕರು, ಕಾರ್ಮಿಕರು ಅಥವಾ ಎಂಜಿನಿಯರ್‌ಗಳಿಗೆ ಸುರಕ್ಷಿತ ಆಹ್ವಾನ ಲಿಂಕ್.'
                          : 'Send a single-use link to homeowners, site workers, supervisors, suppliers, or accountants.'}
                      </p>
                    </div>
                    <form
                      onSubmit={(e) => void handleCreateInvitation(e)}
                      className="space-y-4 pt-4"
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
                        <p role="alert" className="text-sm font-medium text-[#ff9393]">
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

                    {latestInviteUrl ? (
                      <div className="mt-4 space-y-2 rounded-[6px] border border-[#C6A477] bg-[#101113] p-4">
                        <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                          {locale === 'kn' ? 'ಏಕ-ಬಳಕೆಯ ಆಹ್ವಾನ ಲಿಂಕ್' : 'One-Time Invitation Link'}
                        </p>
                        <p className="font-mono text-xs break-all text-[#F1EDE6]">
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
                              <Check className="h-4 w-4 text-[#63c18c]" aria-hidden="true" />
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
                  </SurfaceCard>

                  <SurfaceCard>
                    <div className="space-y-1">
                      <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                        {locale === 'kn' ? 'ಆಹ್ವಾನಗಳ ಪಟ್ಟಿ' : 'Issued Invitations'}
                      </h3>
                      <p className="text-sm text-[#929395]">
                        {invitations.length}{' '}
                        {locale === 'kn'
                          ? 'ದಾಖಲೆಗಳು'
                          : invitations.length === 1
                            ? 'record'
                            : 'records'}
                      </p>
                    </div>
                    {invitations.length === 0 ? (
                      <p className="pt-4 text-sm text-[#929395]">
                        {locale === 'kn'
                          ? 'ಇನ್ನೂ ಯಾವುದೇ ಆಹ್ವಾನ ಕಳುಹಿಸಲಾಗಿಲ್ಲ.'
                          : 'No invitations issued yet.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-[rgba(241,237,230,0.1)] pt-4">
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
                                <p className="text-sm font-semibold text-[#F1EDE6]">
                                  {inv.recipient_name ??
                                    inv.target_email ??
                                    humanizeRole(inv.role_code, locale)}
                                </p>
                                <p className="text-xs text-[#929395]">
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
                </div>
              </div>
            </details>

            {activeMembership?.roleCode === 'contractor_owner' ? (
              <details className="rounded-[8px] border border-[rgba(198,164,119,0.22)] bg-[#141518] p-4">
                <summary className="cursor-pointer font-editorial text-xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ತಾತ್ಕಾಲಿಕ ಬೆಂಬಲ ಅನುಮತಿ' : 'Time-Boxed Support Access'}
                </summary>
                <div className="mt-4">
                  <SurfaceCard elevated>
                    <div className="space-y-1">
                      <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                        {locale === 'kn'
                          ? 'ಸ್ಥಾಪಕ ತಾಂತ್ರಿಕ ಸಹಾಯ ಅನುಮತಿ'
                          : 'Founder Diagnostic Authorization'}
                      </h3>
                      <p className="text-sm text-[#b9babd]">
                        {locale === 'kn'
                          ? 'ನೀವು ಕೆಳಗೆ ತಾತ್ಕಾಲಿಕ ಸಮಯ-ಸೀಮಿತ ಅನುಮತಿ ನೀಡದ ಹೊರತು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಂಡವು ನಿಮ್ಮ ವ್ಯವಹಾರದ ದಾಖಲೆಗಳನ್ನು ನೋಡಲು ಸಾಧ್ಯವಿಲ್ಲ.'
                          : 'Platform support cannot inspect business records unless you grant temporary time-boxed access below.'}
                      </p>
                    </div>
                    <form
                      onSubmit={(e) => void handleGrantSupport(e)}
                      className="space-y-4 pt-4"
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
                        <p role="alert" className="text-sm font-medium text-[#ff9393]">
                          {supportError}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-3">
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
                    </form>
                  </SurfaceCard>
                </div>
              </details>
            ) : null}
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
