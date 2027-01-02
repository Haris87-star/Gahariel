import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Hammer,
  KeyRound,
  MapPin,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import {
  CONSTRUCTION_TRADE_CATALOG,
  formatIndianPhoneDisplay,
  formatTradeLabel,
  normalizeStandardTradeCode,
  toWhatsAppDigits,
  type ConstructionTradeCode,
} from '@gahariel/schemas';
import {
  Button,
  Dialog,
  EmptyState,
  InputField,
  LoadingState,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeRole, humanizeStatus } from '../../i18n/statusLabels.js';
import {
  apiRequest,
  clearApiCache,
  getSessionInviteUrl,
  setSessionInviteUrl,
} from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import {
  buildInviteWhatsAppHref,
  InviteMemberDrawer,
  type CreatedInviteSummary,
} from '../../components/InviteMemberDrawer.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const workspaceMemberSchema = z.object({
  id: z.string(),
  userId: z.string(),
  displayName: z.string(),
  email: z.string().nullable(),
  phoneE164: z.string().nullable().optional(),
  roleCode: z.string(),
  status: z.string(),
  joinedAt: z.string(),
  tradeCode: z.string().nullable().optional(),
  tradeCustomLabel: z.string().nullable().optional(),
  assignedSites: z.array(
    z.object({
      membershipId: z.string(),
      projectId: z.string(),
      projectCode: z.string(),
      projectName: z.string(),
      projectRole: z.string(),
    }),
  ),
});

const workspaceMembersResponseSchema = z.object({
  members: z.array(workspaceMemberSchema),
});

const invitationRowSchema = z.object({
  id: z.string(),
  role_code: z.string(),
  project_id: z.string().nullable(),
  project_name: z.string().nullable().optional(),
  project_code: z.string().nullable().optional(),
  customer_id: z.string().nullable(),
  target_email: z.string().nullable(),
  target_phone_e164: z.string().nullable().optional(),
  recipient_name: z.string().nullable(),
  trade_code: z.string().nullable().optional(),
  trade_custom_label: z.string().nullable().optional(),
  expires_at: z.string(),
  accepted_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
  created_at: z.string(),
});

const invitationsListResponseSchema = z.object({
  invitations: z.array(invitationRowSchema),
});

const projectListResponseSchema = z.object({
  projects: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      status: z.string(),
    }),
  ),
});

const revokeResponseSchema = z.object({
  revoked: z.boolean(),
});

const reissueResponseSchema = z.object({
  id: z.string(),
  roleCode: z.string(),
  projectId: z.string().nullable().optional(),
  projectName: z.string().nullable().optional(),
  recipientName: z.string().nullable().optional(),
  targetEmail: z.string().nullable(),
  expiresAt: z.string(),
  invitePath: z.string(),
  inviteToken: z.string(),
});

export default function ContractorTeamAccessPage() {
  const { user, activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [members, setMembers] = useState<z.infer<typeof workspaceMemberSchema>[]>([]);
  const [invitations, setInvitations] = useState<z.infer<typeof invitationRowSchema>[]>([]);
  const [projects, setProjects] = useState<z.infer<typeof projectListResponseSchema>['projects']>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inviteDrawerOpen, setInviteDrawerOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);
  const [reissuingInviteId, setReissuingInviteId] = useState<string | null>(null);
  const [memberToRevoke, setMemberToRevoke] = useState<z.infer<
    typeof workspaceMemberSchema
  > | null>(null);
  const [revokingMember, setRevokingMember] = useState(false);
  const [assignMember, setAssignMember] = useState<z.infer<
    typeof workspaceMemberSchema
  > | null>(null);
  const [assignProjectId, setAssignProjectId] = useState('');
  const [assigningSite, setAssigningSite] = useState(false);
  const [tradeFilter, setTradeFilter] = useState<'all' | ConstructionTradeCode>('all');
  const [tradeMember, setTradeMember] = useState<z.infer<
    typeof workspaceMemberSchema
  > | null>(null);
  const [editTradeCode, setEditTradeCode] = useState<ConstructionTradeCode>('mason');
  const [editTradeCustomLabel, setEditTradeCustomLabel] = useState('');
  const [savingTrade, setSavingTrade] = useState(false);
  const [resetLinkModal, setResetLinkModal] = useState<{
    displayName: string;
    phoneE164: string | null;
    resetUrl: string;
    copied: boolean;
  } | null>(null);
  const [issuingResetForId, setIssuingResetForId] = useState<string | null>(null);

  const tenantId = activeMembership?.tenantId ?? '';
  const businessName = activeMembership?.tenantName ?? 'Gahariel';

  const loadTeamData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoadError(null);
      }
      try {
        const [memRes, invRes, projRes] = await Promise.all([
          apiRequest('/api/v1/workspaces/members', workspaceMembersResponseSchema),
          apiRequest('/api/v1/tenants/invitations', invitationsListResponseSchema),
          apiRequest('/api/v1/projects?limit=50', projectListResponseSchema),
        ]);
        setMembers(memRes.data.members);
        setInvitations(invRes.data.invitations);
        setProjects(projRes.data.projects);
      } catch (err) {
        if (!options?.silent) {
          const info = localizeApiErrorToast(
            err,
            'Unable to load Team & Access',
            'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ ಮಾಹಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
          );
          setLoadError(locale === 'kn' ? info.titleKn ?? info.title : info.title);
        }
      } finally {
        setLoading(false);
      }
    },
    [locale],
  );

  useEffect(() => {
    void loadTeamData();
  }, [loadTeamData]);

  function handleInviteCreated(_created: CreatedInviteSummary) {
    void loadTeamData({ silent: true });
  }

  async function handleCopyRowLink(invitationId: string, url: string) {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(url);
    setCopiedId(invitationId);
    window.setTimeout(() => {
      setCopiedId((current) => (current === invitationId ? null : current));
    }, 2500);
  }

  async function handleRevokeInvitation(invitationId: string) {
    setRevokingInviteId(invitationId);
    try {
      await apiRequest(`/api/v1/tenants/invitations/${invitationId}/revoke`, revokeResponseSchema, {
        method: 'POST',
        body: {},
        csrfToken,
      });
      clearApiCache();
      pushToast({
        title: 'Invitation revoked',
        titleKn: 'ಆಹ್ವಾನ ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadTeamData();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to revoke invitation',
          'ಆಹ್ವಾನ ರದ್ದುಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setRevokingInviteId(null);
    }
  }

  async function handleReissueInvitation(inv: z.infer<typeof invitationRowSchema>) {
    setReissuingInviteId(inv.id);
    try {
      const created = await apiRequest('/api/v1/tenants/invitations', reissueResponseSchema, {
        method: 'POST',
        body: {
          roleCode: inv.role_code,
          ...(inv.project_id ? { projectId: inv.project_id } : {}),
          ...(inv.customer_id ? { customerId: inv.customer_id } : {}),
          ...(inv.recipient_name ? { recipientName: inv.recipient_name } : {}),
          ...(inv.target_phone_e164 ? { targetPhone: inv.target_phone_e164 } : {}),
          ...(inv.target_email ? { targetEmail: inv.target_email } : {}),
          expiresInHours: 72,
        },
        csrfToken,
      });
      await apiRequest(`/api/v1/tenants/invitations/${inv.id}/revoke`, revokeResponseSchema, {
        method: 'POST',
        body: {},
        csrfToken,
      }).catch(() => undefined);

      clearApiCache();
      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : 'https://gahariel.gahariel-api.workers.dev';
      const inviteUrl = `${origin}${created.data.invitePath}`;
      if (tenantId) {
        setSessionInviteUrl(tenantId, created.data.id, inviteUrl);
      }
      pushToast({
        title: 'Fresh invite link ready to copy or share on WhatsApp',
        titleKn: 'ಹೊಸ ಆಹ್ವಾನ ಲಿಂಕ್ ನಕಲಿಸಲು ಅಥವಾ WhatsApp ಹಂಚಲು ಸಿದ್ಧವಾಗಿದೆ',
        tone: 'verified',
      });
      await loadTeamData();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to refresh invitation link',
          'ಹೊಸ ಆಹ್ವಾನ ಲಿಂಕ್ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setReissuingInviteId(null);
    }
  }

  async function handleConfirmRevokeMember() {
    if (!memberToRevoke) return;
    setRevokingMember(true);
    try {
      await apiRequest(
        `/api/v1/workspaces/members/${memberToRevoke.id}/revoke`,
        revokeResponseSchema,
        {
          method: 'POST',
          body: {},
          csrfToken,
        },
      );
      clearApiCache();
      pushToast({
        title: 'Team member access removed',
        titleKn: 'ತಂಡದ ಸದಸ್ಯರ ಪ್ರವೇಶ ತೆಗೆದುಹಾಕಲಾಗಿದೆ',
        tone: 'verified',
      });
      setMemberToRevoke(null);
      await loadTeamData();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to revoke member access',
          'ಸದಸ್ಯರ ಪ್ರವೇಶ ರದ್ದುಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setRevokingMember(false);
    }
  }

  function openAssignDialog(member: z.infer<typeof workspaceMemberSchema>) {
    setAssignMember(member);
    setAssignProjectId(projects[0]?.id ?? '');
  }

  function openTradeDialog(member: z.infer<typeof workspaceMemberSchema>) {
    setTradeMember(member);
    setEditTradeCode(normalizeStandardTradeCode(member.tradeCode) ?? 'helper');
    setEditTradeCustomLabel(member.tradeCustomLabel ?? '');
  }

  async function handleConfirmUpdateTrade() {
    if (!tradeMember) return;
    setSavingTrade(true);
    try {
      await apiRequest(
        `/api/v1/workspaces/members/${tradeMember.id}/trade`,
        z.object({ updated: z.boolean() }),
        {
          method: 'PATCH',
          body: {
            tradeCode: editTradeCode,
            tradeCustomLabel:
              editTradeCode === 'other' && editTradeCustomLabel.trim()
                ? editTradeCustomLabel.trim()
                : null,
          },
          csrfToken,
        },
      );
      clearApiCache();
      pushToast({
        title: 'Worker trade updated',
        titleKn: 'ಕಾರ್ಮಿಕರ ವೃತ್ತಿಯನ್ನು ನವೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setTradeMember(null);
      await loadTeamData({ silent: true });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update worker trade',
          'ಕಾರ್ಮಿಕರ ವೃತ್ತಿಯನ್ನು ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setSavingTrade(false);
    }
  }

  async function handleConfirmAssignSite() {
    if (!assignMember || !assignProjectId) return;
    setAssigningSite(true);
    try {
      await apiRequest(
        `/api/v1/workspaces/members/${assignMember.id}/assign-site`,
        z.object({ assigned: z.boolean(), projectName: z.string() }),
        {
          method: 'POST',
          body: { projectId: assignProjectId },
          csrfToken,
        },
      );
      clearApiCache();
      pushToast({
        title: 'Member linked to site',
        titleKn: 'ಸದಸ್ಯರನ್ನು ಸೈಟ್‌ಗೆ ಜೋಡಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setAssignMember(null);
      await loadTeamData();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to assign site',
          'ಸೈಟ್ ಜೋಡಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setAssigningSite(false);
    }
  }

  async function handleIssueResetLink(member: z.infer<typeof workspaceMemberSchema>) {
    setIssuingResetForId(member.id);
    try {
      const res = await apiRequest(
        `/api/v1/workspaces/members/${member.id}/reset-link`,
        z.object({
          resetPath: z.string(),
          resetToken: z.string(),
          expiresAt: z.string(),
          phoneE164: z.string().nullable(),
          displayName: z.string(),
        }),
        { method: 'POST', body: {}, csrfToken },
      );
      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : 'https://gahariel.gahariel-api.workers.dev';
      setResetLinkModal({
        displayName: res.data.displayName,
        phoneE164: res.data.phoneE164 ?? member.phoneE164 ?? null,
        resetUrl: `${origin}${res.data.resetPath}`,
        copied: false,
      });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to issue password reset link',
          'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setIssuingResetForId(null);
    }
  }

  const nowIso = new Date().toISOString();
  const activeMembers = members.filter((m) => m.status === 'active');
  const pendingInvitations = invitations.filter(
    (inv) => !inv.revoked_at && !inv.accepted_at && inv.expires_at > nowIso,
  );
  const pastInvitations = invitations.filter(
    (inv) => Boolean(inv.revoked_at || inv.accepted_at) || inv.expires_at <= nowIso,
  );
  const assignedSitesCount = new Set(
    activeMembers.flatMap((m) => m.assignedSites.map((s) => s.projectId)),
  ).size;
  const workerMembersPresent = members.some((m) => m.roleCode === 'worker_subcontractor');
  const filteredMembers =
    tradeFilter === 'all'
      ? members
      : members.filter(
          (m) =>
            m.roleCode === 'worker_subcontractor' &&
            normalizeStandardTradeCode(m.tradeCode ?? 'helper') === tradeFilter,
        );

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />

        {/* Sunlit Header */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--gh-hairline)] pb-5">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
              {businessName}
            </p>
            <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)] sm:text-4xl">
              {locale === 'kn' ? 'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ' : 'Team & Access'}
            </h1>
            <p className="max-w-2xl text-sm text-[var(--gh-ink-soft)]">
              {locale === 'kn'
                ? 'ಮೇಲ್ವಿಚಾರಕರು, ಮನೆ ಮಾಲೀಕರು, ಕಾರ್ಮಿಕರು ಮತ್ತು ಪೂರೈಕೆದಾರರನ್ನು ಸುರಕ್ಷಿತ ಲಿಂಕ್ ಮೂಲಕ ಸೈಟ್‌ಗೆ ಸೇರಿಸಿ.'
                : 'Invite site supervisors, homeowners, crew, suppliers, or managers with 1-tap role & site links.'}
            </p>
          </div>
          <Button
            type="button"
            variant="primary"
            size="accessible"
            disabled={!isOnline}
            leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            onClick={() => setInviteDrawerOpen(true)}
          >
            {locale === 'kn' ? '+ ಸದಸ್ಯರನ್ನು ಆಹ್ವಾನಿಸಿ' : '+ Invite Member'}
          </Button>
        </header>

        {/* Compact Team Telemetry Strip */}
        <div className="grid grid-cols-3 divide-x divide-[var(--gh-hairline)] rounded-[10px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]">
          <div className="px-4 py-3.5">
            <p className="text-xs font-semibold text-[var(--gh-ink-muted)] uppercase">
              {locale === 'kn' ? 'ಸಕ್ರಿಯ ತಂಡ' : 'Active Team'}
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
              {activeMembers.length}
            </p>
          </div>
          <div className="px-4 py-3.5">
            <p className="text-xs font-semibold text-[var(--gh-ink-muted)] uppercase">
              {locale === 'kn' ? 'ಬಾಕಿ ಆಹ್ವಾನಗಳು' : 'Pending Invites'}
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
              {pendingInvitations.length}
            </p>
          </div>
          <div className="px-4 py-3.5">
            <p className="text-xs font-semibold text-[var(--gh-ink-muted)] uppercase">
              {locale === 'kn' ? 'ಸಂಪರ್ಕಿತ ಸೈಟ್‌ಗಳು' : 'Sites Linked'}
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
              {assignedSitesCount}
            </p>
          </div>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : loadError ? (
          <SurfaceCard>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--gh-danger)]">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{loadError}</span>
              </div>
              <Button type="button" variant="secondary" onClick={() => void loadTeamData()}>
                {locale === 'kn' ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}
              </Button>
            </div>
          </SurfaceCard>
        ) : (
          <div className="space-y-6">
            {/* Section 1: Active Site Team */}
            <SurfaceCard elevated>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-hairline)] pb-4">
                <div className="flex items-center gap-2.5">
                  <Users className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
                  <div>
                    <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn' ? 'ಸಕ್ರಿಯ ತಂಡದ ಸದಸ್ಯರು' : 'Active Site Team'}
                    </h2>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn'
                        ? 'ಈಗಾಗಲೇ ನಿಮ್ಮ ವ್ಯಾಪಾರ ಮತ್ತು ಸೈಟ್ ಪ್ರವೇಶ ಹೊಂದಿರುವವರು'
                        : 'Accounts with verified access to this business or specific construction sites'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {workerMembersPresent ? (
                    <div className="flex items-center gap-2">
                      {tradeFilter !== 'all' ? (
                        <button
                          type="button"
                          onClick={() => setTradeFilter('all')}
                          className="min-h-[36px] cursor-pointer rounded-full border border-[#B3482C] bg-[#B3482C] px-3 py-1 text-xs font-semibold text-[#FAF7F2]"
                        >
                          {locale === 'kn' ? 'ಎಲ್ಲಾ ವೃತ್ತಿಗಳು ×' : 'All Trades ×'}
                        </button>
                      ) : null}
                      <select
                        aria-label={locale === 'kn' ? 'ಕೆಲಸದಿಂದ ಹುಡುಕಿ' : 'Filter by trade'}
                        value={tradeFilter}
                        onChange={(e) =>
                          setTradeFilter(e.target.value as 'all' | ConstructionTradeCode)
                        }
                        className="min-h-[38px] rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-2.5 py-1 text-xs font-medium text-[var(--gh-ink)]"
                      >
                        <option value="all">
                          {locale === 'kn' ? 'ಎಲ್ಲಾ ತಂಡ / ವೃತ್ತಿ' : 'All Trades & Roles'}
                        </option>
                        {CONSTRUCTION_TRADE_CATALOG.map((item) => (
                          <option key={item.value} value={item.value}>
                            {locale === 'kn' ? item.kn : item.en}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  <span className="font-mono text-xs tabular-nums text-[var(--gh-ink-muted)]">
                    {filteredMembers.length}{' '}
                    {locale === 'kn' ? 'ದಾಖಲೆಗಳು' : filteredMembers.length === 1 ? 'member' : 'members'}
                  </span>
                </div>
              </div>

              {members.length === 0 ? (
                <div className="pt-4">
                  <EmptyState
                    title={locale === 'kn' ? 'ಇನ್ನೂ ಸದಸ್ಯರಿಲ್ಲ' : 'No team members yet'}
                    description={
                      locale === 'kn'
                        ? 'ಮೇಲ್ವಿಚಾರಕರು, ಗ್ರಾಹಕರು ಅಥವಾ ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಲು "+ ಸದಸ್ಯರನ್ನು ಆಹ್ವಾನಿಸಿ" ಒತ್ತಿ.'
                        : 'Use "+ Invite Member" to share a role-scoped onboarding link.'
                    }
                  />
                </div>
              ) : filteredMembers.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm text-[var(--gh-ink-soft)]">
                  <span>
                    {locale === 'kn'
                      ? 'ಈ ವೃತ್ತಿಯ ಯಾವುದೇ ಸದಸ್ಯರು ಕಂಡುಬಂದಿಲ್ಲ.'
                      : 'No team members match this trade filter yet.'}
                  </span>
                  <Button type="button" size="md" variant="secondary" onClick={() => setTradeFilter('all')}>
                    {locale === 'kn' ? 'ಎಲ್ಲರನ್ನು ತೋರಿಸಿ' : 'Show All Team'}
                  </Button>
                </div>
              ) : (
                <div className="overflow-x-auto pt-3">
                  <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--gh-hairline)] text-xs font-semibold tracking-wider text-[var(--gh-ink-muted)] uppercase">
                        <th className="py-2.5 pr-4">{locale === 'kn' ? 'ಹೆಸರು' : 'Name'}</th>
                        <th className="py-2.5 pr-4">
                          {locale === 'kn' ? 'ಮೊಬೈಲ್ / ಇಮೇಲ್' : 'Contact'}
                        </th>
                        <th className="py-2.5 pr-4">{locale === 'kn' ? 'ಪಾತ್ರ' : 'Role'}</th>
                        <th className="py-2.5 pr-4">
                          {locale === 'kn' ? 'ಸಂಪರ್ಕಿತ ಸೈಟ್‌ಗಳು' : 'Assigned Site(s)'}
                        </th>
                        <th className="py-2.5 pr-4">{locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status'}</th>
                        <th className="py-2.5 text-right">{locale === 'kn' ? 'ಕ್ರಿಯೆ' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--gh-hairline)]">
                      {filteredMembers.map((m) => {
                        const statusInfo = humanizeStatus(m.status, locale);
                        const canRemove =
                          m.status === 'active' &&
                          m.roleCode !== 'contractor_owner' &&
                          m.userId !== user?.id;
                        const tradeBadgeText =
                          m.roleCode === 'worker_subcontractor'
                            ? formatTradeLabel(m.tradeCode ?? 'helper', m.tradeCustomLabel, locale)
                            : null;
                        return (
                          <tr key={m.id}>
                            <td className="py-3 pr-4 font-semibold text-[var(--gh-ink)]">
                              {m.displayName}
                              {m.userId === user?.id ? (
                                <span className="ml-2 text-xs font-normal text-[var(--gh-ink-muted)]">
                                  ({locale === 'kn' ? 'ನೀವು' : 'You'})
                                </span>
                              ) : null}
                            </td>
                            <td className="py-3 pr-4 text-[var(--gh-ink-soft)]">
                              {m.phoneE164
                                ? formatIndianPhoneDisplay(m.phoneE164)
                                : (m.email ?? (locale === 'kn' ? 'ಸಂಪರ್ಕ ಮಾಹಿತಿ ಇಲ್ಲ' : 'No contact'))}
                              {m.phoneE164 && m.email ? (
                                <span className="block text-xs text-[var(--gh-ink-muted)]">
                                  {m.email}
                                </span>
                              ) : null}
                            </td>
                            <td className="py-3 pr-4">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center rounded-[5px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--gh-ink)]">
                                  {humanizeRole(m.roleCode, locale)}
                                </span>
                                {tradeBadgeText ? (
                                  <span className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--gh-accent)]/50 bg-[var(--gh-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--gh-accent)]">
                                    <Hammer className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    {tradeBadgeText}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="py-3 pr-4">
                              {m.assignedSites.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {m.assignedSites.map((s) => (
                                    <span
                                      key={s.membershipId}
                                      className="inline-flex items-center rounded-[4px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] px-2 py-0.5 text-xs text-[var(--gh-ink-soft)]"
                                    >
                                      <span className="mr-1 font-mono text-[var(--gh-accent)]">
                                        {s.projectCode}
                                      </span>
                                      {s.projectName}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--gh-ink-muted)]">
                                  {m.roleCode === 'contractor_owner' ||
                                  m.roleCode === 'contractor_manager' ||
                                  m.roleCode === 'accountant'
                                    ? locale === 'kn'
                                      ? 'ಎಲ್ಲಾ ಸೈಟ್‌ಗಳು'
                                      : 'All business sites'
                                    : locale === 'kn'
                                      ? 'ನಿರ್ದಿಷ್ಟ ಸೈಟ್ ಇಲ್ಲ'
                                      : 'No site lock'}
                                </span>
                              )}
                            </td>
                            <td className="py-3 pr-4">
                              <StatusIndicator tone={statusInfo.tone} label={statusInfo.label} />
                            </td>
                            <td className="py-3 text-right">
                              {m.status === 'active' &&
                              m.roleCode !== 'contractor_owner' ? (
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {projects.length > 0 ? (
                                    <Button
                                      type="button"
                                      size="md"
                                      variant="secondary"
                                      leftIcon={<MapPin className="h-3.5 w-3.5" aria-hidden="true" />}
                                      onClick={() => openAssignDialog(m)}
                                    >
                                      {locale === 'kn' ? 'ಸೈಟ್ ಜೋಡಿಸಿ' : 'Assign Site'}
                                    </Button>
                                  ) : null}
                                  {m.roleCode === 'worker_subcontractor' ? (
                                    <Button
                                      type="button"
                                      size="md"
                                      variant="secondary"
                                      leftIcon={<Hammer className="h-3.5 w-3.5" aria-hidden="true" />}
                                      onClick={() => openTradeDialog(m)}
                                    >
                                      {locale === 'kn' ? 'ವೃತ್ತಿ' : 'Edit Trade'}
                                    </Button>
                                  ) : null}
                                  <Button
                                    type="button"
                                    size="md"
                                    variant="secondary"
                                    loading={issuingResetForId === m.id}
                                    leftIcon={<KeyRound className="h-3.5 w-3.5" aria-hidden="true" />}
                                    onClick={() => void handleIssueResetLink(m)}
                                  >
                                    {locale === 'kn' ? 'ಪಾಸ್‌ವರ್ಡ್ ಲಿಂಕ್' : 'Reset Link'}
                                  </Button>
                                  {canRemove ? (
                                    <Button
                                      type="button"
                                      size="md"
                                      variant="ghost"
                                      leftIcon={<UserX className="h-4 w-4" aria-hidden="true" />}
                                      onClick={() => setMemberToRevoke(m)}
                                    >
                                      {locale === 'kn' ? 'ರದ್ದು' : 'Remove'}
                                    </Button>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--gh-ink-muted)]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </SurfaceCard>

            {/* Section 2: Pending Invitations */}
            <SurfaceCard>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-hairline)] pb-4">
                <div>
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಬಾಕಿ ಇರುವ ಆಹ್ವಾನಗಳು' : 'Pending Invitations'}
                  </h2>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn'
                      ? 'ಇನ್ನೂ ಸ್ವೀಕರಿಸದ ಏಕ-ಬಳಕೆಯ ಆಹ್ವಾನ ಲಿಂಕ್‌ಗಳು'
                      : 'Active invite links awaiting sign-up or acceptance (single-use, 72-hour expiry)'}
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-[var(--gh-ink-muted)]">
                  {pendingInvitations.length}{' '}
                  {locale === 'kn'
                    ? 'ಬಾಕಿ'
                    : pendingInvitations.length === 1
                      ? 'pending'
                      : 'pending'}
                </span>
              </div>

              {pendingInvitations.length === 0 ? (
                <div className="pt-4">
                  <EmptyState
                    title={locale === 'kn' ? 'ಬಾಕಿ ಆಹ್ವಾನಗಳಿಲ್ಲ' : 'No pending invitations'}
                    description={
                      locale === 'kn'
                        ? 'ಹೊಸ ಸದಸ್ಯರಿಗೆ ಲಿಂಕ್ ಕಳುಹಿಸಲು "+ ಸದಸ್ಯರನ್ನು ಆಹ್ವಾನಿಸಿ" ಬಳಸಿ.'
                        : 'Click "+ Invite Member" above to issue a WhatsApp or email onboarding link.'
                    }
                    actionLabel={locale === 'kn' ? '+ ಸದಸ್ಯರನ್ನು ಆಹ್ವಾನಿಸಿ' : '+ Invite Member'}
                    onAction={() => setInviteDrawerOpen(true)}
                  />
                </div>
              ) : (
                <ul className="divide-y divide-[var(--gh-hairline)] pt-2">
                  {pendingInvitations.map((inv) => {
                    const sessionUrl = tenantId ? getSessionInviteUrl(tenantId, inv.id) : null;
                    const siteText = inv.project_name
                      ? `${inv.project_code ? `${inv.project_code} — ` : ''}${inv.project_name}`
                      : locale === 'kn'
                        ? 'ಕಂಪನಿ ಮಟ್ಟದ ಪ್ರವೇಶ'
                        : 'Company-wide';
                    return (
                      <li
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-4 py-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--gh-ink)]">
                              {inv.recipient_name ??
                                (inv.target_phone_e164
                                  ? formatIndianPhoneDisplay(inv.target_phone_e164)
                                  : inv.target_email) ??
                                (locale === 'kn' ? 'ಮುಕ್ತ ಆಹ್ವಾನ ಲಿಂಕ್' : 'Open Invite Link')}
                            </span>
                            <span className="inline-flex items-center rounded-[5px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--gh-accent)]">
                              {humanizeRole(inv.role_code, locale)}
                            </span>
                            {inv.role_code === 'worker_subcontractor' && inv.trade_code ? (
                              <span className="inline-flex items-center rounded-[5px] border border-[var(--gh-accent)]/45 bg-[var(--gh-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--gh-ink)]">
                                {formatTradeLabel(inv.trade_code, inv.trade_custom_label, locale)}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-[var(--gh-ink-soft)]">
                            {locale === 'kn' ? 'ಸೈಟ್:' : 'Site:'} {siteText}
                            {' · '}
                            {inv.target_phone_e164
                              ? formatIndianPhoneDisplay(inv.target_phone_e164)
                              : (inv.target_email ??
                                (locale === 'kn'
                                  ? 'ಮುಕ್ತ ಲಿಂಕ್ (ಯಾವುದೇ ಇಮೇಲ್/ಫೋನ್)'
                                  : 'Open link'))}
                            {' · '}
                            {locale === 'kn' ? 'ಮುಕ್ತಾಯ:' : 'Expires:'}{' '}
                            {formatIndiaDate(inv.expires_at, locale)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {sessionUrl ? (
                            <>
                              <Button
                                type="button"
                                size="md"
                                variant="secondary"
                                leftIcon={
                                  copiedId === inv.id ? (
                                    <Check
                                      className="h-4 w-4 text-[#1E6B47]"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Copy className="h-4 w-4" aria-hidden="true" />
                                  )
                                }
                                onClick={() => void handleCopyRowLink(inv.id, sessionUrl)}
                              >
                                {copiedId === inv.id
                                  ? locale === 'kn'
                                    ? 'ನಕಲಿಸಲಾಗಿದೆ'
                                    : 'Copied'
                                  : locale === 'kn'
                                    ? 'ಲಿಂಕ್ ನಕಲಿಸಿ'
                                    : 'Copy Link'}
                              </Button>
                              <a
                                href={buildInviteWhatsAppHref({
                                  businessName,
                                  roleCode: inv.role_code,
                                  tradeCode: inv.trade_code,
                                  tradeCustomLabel: inv.trade_custom_label,
                                  projectName: inv.project_name ?? null,
                                  targetPhone: inv.target_phone_e164 ?? null,
                                  inviteUrl: sessionUrl,
                                  locale,
                                })}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-[#B3482C] bg-[var(--gh-surface)] px-3.5 py-2 text-sm font-semibold text-[#B3482C] hover:bg-[var(--gh-bg-soft)]"
                              >
                                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                                <span>WhatsApp</span>
                              </a>
                            </>
                          ) : (
                            <Button
                              type="button"
                              size="md"
                              variant="secondary"
                              loading={reissuingInviteId === inv.id}
                              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                              onClick={() => void handleReissueInvitation(inv)}
                            >
                              {locale === 'kn' ? 'ಹೊಸ ಲಿಂಕ್ ರಚಿಸಿ' : 'Refresh Link'}
                            </Button>
                          )}

                          <Button
                            type="button"
                            size="md"
                            variant="danger"
                            loading={revokingInviteId === inv.id}
                            onClick={() => void handleRevokeInvitation(inv.id)}
                          >
                            {locale === 'kn' ? 'ರದ್ದು' : 'Revoke'}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {pastInvitations.length > 0 ? (
                <details className="mt-4 border-t border-[var(--gh-hairline)] pt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-[var(--gh-ink-muted)] hover:text-[var(--gh-ink)]">
                    {locale === 'kn'
                      ? `ಹಳೆಯ / ಸ್ವೀಕರಿಸಿದ ಆಹ್ವಾನಗಳು (${pastInvitations.length})`
                      : `Accepted, Expired & Cancelled History (${pastInvitations.length})`}
                  </summary>
                  <ul className="divide-y divide-[var(--gh-hairline)] pt-2">
                    {pastInvitations.map((inv) => {
                      const rawState = inv.revoked_at
                        ? 'revoked'
                        : inv.accepted_at
                          ? 'accepted'
                          : 'expired';
                      const statusInfo = humanizeStatus(rawState, locale);
                      return (
                        <li
                          key={inv.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-[var(--gh-ink)]">
                              {inv.recipient_name ??
                                inv.target_email ??
                                humanizeRole(inv.role_code, locale)}
                            </span>
                            <span className="ml-2 text-[var(--gh-ink-muted)]">
                              {humanizeRole(inv.role_code, locale)}
                              {inv.project_name ? ` · ${inv.project_name}` : ''}
                            </span>
                          </div>
                          <StatusIndicator tone={statusInfo.tone} label={statusInfo.label} />
                        </li>
                      );
                    })}
                  </ul>
                </details>
              ) : null}
            </SurfaceCard>
          </div>
        )}
      </div>

      <InviteMemberDrawer
        open={inviteDrawerOpen}
        onClose={() => setInviteDrawerOpen(false)}
        projects={projects}
        tenantId={tenantId}
        businessName={businessName}
        csrfToken={csrfToken}
        locale={locale}
        isOnline={isOnline}
        onInvited={handleInviteCreated}
      />

      <Dialog
        open={Boolean(resetLinkModal)}
        onClose={() => setResetLinkModal(null)}
        title={locale === 'kn' ? 'WhatsApp ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್' : 'WhatsApp Password Reset Link'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <Button type="button" variant="primary" onClick={() => setResetLinkModal(null)}>
            {locale === 'kn' ? 'ಮುಗಿದಿದೆ' : 'Done'}
          </Button>
        }
      >
        {resetLinkModal ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--gh-ink-soft)]">
              {locale === 'kn'
                ? `${resetLinkModal.displayName} ಅವರಿಗಾಗಿ 15 ನಿಮಿಷಗಳ ಏಕ-ಬಳಕೆಯ ಲಿಂಕ್ ಸಿದ್ಧವಾಗಿದೆ.`
                : `Single-use 15-minute reset link ready for ${resetLinkModal.displayName}.`}
            </p>
            <div className="rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] p-3">
              <p className="font-mono text-xs break-all text-[var(--gh-ink)] select-all">
                {resetLinkModal.resetUrl}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="secondary"
                leftIcon={
                  resetLinkModal.copied ? (
                    <Check className="h-4 w-4 text-[#1E6B47]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )
                }
                onClick={async () => {
                  if (typeof navigator === 'undefined' || !navigator.clipboard) return;
                  await navigator.clipboard.writeText(resetLinkModal.resetUrl);
                  setResetLinkModal((prev) => (prev ? { ...prev, copied: true } : prev));
                }}
              >
                {resetLinkModal.copied
                  ? locale === 'kn'
                    ? 'ನಕಲಿಸಲಾಗಿದೆ'
                    : 'Copied'
                  : locale === 'kn'
                    ? 'ಲಿಂಕ್ ನಕಲಿಸಿ'
                    : 'Copy Link'}
              </Button>
              <a
                href={(() => {
                  const text =
                    locale === 'kn'
                      ? `${businessName} - Gahariel ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ (15 ನಿಮಿಷ ಮಾನ್ಯ):\n${resetLinkModal.resetUrl}`
                      : `Reset your ${businessName} Gahariel password (valid for 15 minutes):\n${resetLinkModal.resetUrl}`;
                  const digits = resetLinkModal.phoneE164
                    ? toWhatsAppDigits(resetLinkModal.phoneE164)
                    : '';
                  return digits
                    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
                    : `https://wa.me/?text=${encodeURIComponent(text)}`;
                })()}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] bg-[#B3482C] px-4 py-2 text-sm font-semibold text-[#FAF7F2] hover:bg-[#9A3C23]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <span>{locale === 'kn' ? 'WhatsApp ಮೂಲಕ ಕಳುಹಿಸಿ' : 'Send on WhatsApp'}</span>
              </a>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(assignMember)}
        onClose={() => setAssignMember(null)}
        title={locale === 'kn' ? 'ಸೈಟ್‌ಗೆ ಜೋಡಿಸಿ' : 'Assign Member to Site'}
        closeLabel={locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={assigningSite}
              onClick={() => setAssignMember(null)}
            >
              {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={assigningSite}
              disabled={!assignProjectId}
              onClick={() => void handleConfirmAssignSite()}
            >
              {locale === 'kn' ? 'ಸೈಟ್ ಜೋಡಿಸಿ' : 'Assign to Site'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--gh-ink-soft)]">
            {assignMember
              ? locale === 'kn'
                ? `${assignMember.displayName} (${humanizeRole(assignMember.roleCode, locale)}) ಅವರಿಗೆ ಕೆಳಗಿನ ಸೈಟ್ ಪ್ರವೇಶ ನೀಡಿ.`
                : `Link ${assignMember.displayName} (${humanizeRole(assignMember.roleCode, locale)}) directly to an active construction site.`
              : ''}
          </p>
          <SelectField
            label={locale === 'kn' ? 'ಸೈಟ್ / ಯೋಜನೆ' : 'Site / Project'}
            value={assignProjectId}
            onChange={(e) => setAssignProjectId(e.target.value)}
            options={projects.map((p) => ({
              value: p.id,
              label: `${p.code} — ${p.name}`,
            }))}
          />
        </div>
      </Dialog>

      <Dialog
        open={Boolean(tradeMember)}
        onClose={() => setTradeMember(null)}
        title={locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ವೃತ್ತಿ ನವೀಕರಿಸಿ' : 'Update Worker Trade'}
        closeLabel={locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={savingTrade}
              onClick={() => setTradeMember(null)}
            >
              {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={savingTrade}
              onClick={() => void handleConfirmUpdateTrade()}
            >
              {locale === 'kn' ? 'ವೃತ್ತಿ ಉಳಿಸಿ' : 'Save Trade'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--gh-ink-soft)]">
            {tradeMember
              ? locale === 'kn'
                ? `${tradeMember.displayName} ಅವರ ಮುಖ್ಯ ನಿರ್ಮಾಣ ಕೆಲಸವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ.`
                : `Set the primary craft specialization for ${tradeMember.displayName}.`
              : ''}
          </p>
          <SelectField
            label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ವೃತ್ತಿ' : 'Trade / Craft Specialization'}
            value={editTradeCode}
            onChange={(e) => setEditTradeCode(e.target.value as ConstructionTradeCode)}
            options={CONSTRUCTION_TRADE_CATALOG.map((item) => ({
              value: item.value,
              label: locale === 'kn' ? item.kn : item.en,
            }))}
          />
          {editTradeCode === 'other' ? (
            <InputField
              label={locale === 'kn' ? 'ವಿಶೇಷ ಕೆಲಸದ ಹೆಸರು' : 'Custom Trade Label'}
              placeholder={
                locale === 'kn'
                  ? 'ಉದಾ. ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ / POP / ಗಾಜಿನ ಕೆಲಸ'
                  : 'e.g. Waterproofing / POP / Glass work'
              }
              value={editTradeCustomLabel}
              onChange={(e) => setEditTradeCustomLabel(e.target.value)}
            />
          ) : null}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(memberToRevoke)}
        onClose={() => setMemberToRevoke(null)}
        title={locale === 'kn' ? 'ಸದಸ್ಯರ ಪ್ರವೇಶ ತೆಗೆದುಹಾಕಬೇಕೇ?' : 'Remove Workspace Access?'}
        closeLabel={locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={revokingMember}
              onClick={() => setMemberToRevoke(null)}
            >
              {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={revokingMember}
              onClick={() => void handleConfirmRevokeMember()}
            >
              {locale === 'kn' ? 'ಪ್ರವೇಶ ರದ್ದುಗೊಳಿಸಿ' : 'Remove Access'}
            </Button>
          </>
        }
      >
        <p>
          {memberToRevoke
            ? locale === 'kn'
              ? `${memberToRevoke.displayName} ಅವರ ಸೈಟ್ ಮತ್ತು ವ್ಯಾಪಾರ ಪ್ರವೇಶವನ್ನು ತಕ್ಷಣ ರದ್ದುಗೊಳಿಸಲಾಗುತ್ತದೆ.`
              : `${memberToRevoke.displayName} (${humanizeRole(memberToRevoke.roleCode, locale)}) will immediately lose access to this workspace and all assigned sites.`
            : ''}
        </p>
      </Dialog>
    </AuthenticatedShell>
  );
}
