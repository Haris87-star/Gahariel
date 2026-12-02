import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  BrickWall,
  Building2,
  Camera,
  Check,
  Copy,
  Hammer,
  HardHat,
  IndianRupee,
  KeyRound,
  LayoutGrid,
  Mic,
  Plus,
  ShieldAlert,
  UserPlus,
  Users,
  Volume2,
  Wallet,
} from 'lucide-react';
import {
  Button,
  DataTable,
  Dialog,
  EmptyState,
  InputField,
  LoadingState,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
  type NavItem,
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest, ClientApiError } from '../../lib/apiClient.js';
import { humanizeRole, humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';

const projectRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  nameKn: z.string().nullable(),
  siteAddress: z.string(),
  city: z.string(),
  status: z.string(),
  estimatedCostPaise: z.number().optional(),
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

/** Exact integer string-to-paise parser: avoids JS floating-point math completely. */
function parseWholeRupeesToPaise(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  if (!/^\d{1,11}$/.test(cleaned)) return null;
  const paiseBig = BigInt(cleaned) * 100n;
  if (paiseBig > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(paiseBig);
}

export default function ContractorWorkspacePage({ simpleMode = false }: { simpleMode?: boolean }) {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<z.infer<typeof projectRowSchema>[]>([]);
  const [invitations, setInvitations] = useState<z.infer<typeof invitationRowSchema>[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);

  // Project creation form
  const [projCode, setProjCode] = useState('');
  const [projName, setProjName] = useState('');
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
    setLoading(true);
    setLoadError(null);
    try {
      const [projRes, invRes] = await Promise.all([
        apiRequest('/api/v1/projects', projectsListResponseSchema),
        apiRequest('/api/v1/tenants/invitations', invitationsListResponseSchema),
      ]);
      setProjects(projRes.data.projects);
      setInvitations(invRes.data.invitations);
    } catch (err) {
      setLoadError(
        err instanceof ClientApiError
          ? err.message
          : locale === 'kn'
            ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ಡೇಟಾ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
            : 'Unable to load business workspace data.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest('/api/v1/projects', projectsListResponseSchema),
      apiRequest('/api/v1/tenants/invitations', invitationsListResponseSchema),
    ])
      .then(([projRes, invRes]) => {
        if (!active) return;
        setProjects(projRes.data.projects);
        setInvitations(invRes.data.invitations);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(
          err instanceof ClientApiError
            ? err.message
            : locale === 'kn'
              ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ಡೇಟಾ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
              : 'Unable to load business workspace data.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  async function handleCreateProject(event: FormEvent) {
    event.preventDefault();
    setProjError(null);
    const paise = parseWholeRupeesToPaise(projEstimateRupees);
    if (paise === null) {
      setProjError(
        locale === 'kn'
          ? 'ಅಂದಾಜು ಮೊತ್ತವು ದಶಮಾಂಶವಿಲ್ಲದ ಪೂರ್ಣಾಂಕ ರೂಪಾಯಿಯಲ್ಲಿರಬೇಕು.'
          : 'Estimated budget must be a whole integer rupee amount.',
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
        title: locale === 'kn' ? 'ಸೈಟ್ ಸೇರಿಸಲಾಗಿದೆ' : 'Site registered',
        tone: 'verified',
      });
      await refreshWorkspaceData();
    } catch (err) {
      setProjError(err instanceof ClientApiError ? err.message : 'Unable to create site.');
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
      setInviteError(err instanceof ClientApiError ? err.message : 'Unable to create invitation.');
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
        title: err instanceof ClientApiError ? err.message : 'Unable to cancel invitation',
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
      pushToast({ title: 'Temporary support access granted', tone: 'verified' });
    } catch (err) {
      setSupportError(
        err instanceof ClientApiError ? err.message : 'Unable to grant support access.',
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
      pushToast({ title: 'Support access ended immediately', tone: 'verified' });
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to revoke access',
        tone: 'critical',
      });
    }
  }

  const navItems: NavItem[] = [
    {
      to: '/app/contractor',
      label: t.shells.overview,
      icon: <LayoutGrid className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
    {
      to: '/app/contractor/simple',
      label: t.shells.simplifiedSwitch,
      icon: <Mic className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app?manage=1',
      label: locale === 'kn' ? 'ಸಂಸ್ಥೆಗಳು' : 'Businesses',
      icon: <Building2 className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/security',
      label: locale === 'kn' ? 'ಭದ್ರತೆ' : 'Security',
      icon: <KeyRound className="h-5 w-5" aria-hidden="true" />,
    },
  ];

  if (simpleMode) {
    const simpleTiles = [
      {
        key: 'speak',
        label: t.simplified.actions.speak.title,
        icon: <Mic className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        key: 'expenses',
        label: t.simplified.actions.expenses.title,
        icon: <Wallet className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        key: 'payments',
        label: t.simplified.actions.payments.title,
        icon: <IndianRupee className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        key: 'workers',
        label: t.simplified.actions.workers.title,
        icon: <Users className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        key: 'materials',
        label: t.simplified.actions.materials.title,
        icon: <BrickWall className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        key: 'work',
        label: t.simplified.actions.work.title,
        icon: <Hammer className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        key: 'photos',
        label: t.simplified.actions.photos.title,
        icon: <Camera className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        key: 'listenAccounts',
        label: t.simplified.actions.listenAccounts.title,
        icon: <Volume2 className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
    ];

    return (
      <AuthenticatedShell roleLabel={t.shells.roles.contractorSimple} navItems={navItems}>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(198,164,119,0.2)] pb-4">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                {activeMembership?.tenantName ?? ''} · {projects.length}{' '}
                {locale === 'kn' ? 'ಸೈಟ್' : projects.length === 1 ? 'Site' : 'Sites'}
              </p>
              <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
                {t.simplified.heading}
              </h1>
            </div>
            <Link
              to="/app/contractor"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(198,164,119,0.45)] bg-[#17181B] px-4 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
            >
              {t.shells.professionalSwitch}
            </Link>
          </div>

          {/* Prominent Centered Microphone Control */}
          <div className="flex flex-col items-center justify-center rounded-[8px] border border-[#C6A477] bg-[#17181B] px-5 py-7 text-center">
            <button
              type="button"
              onClick={() => setVoiceModalOpen(true)}
              aria-label={t.simplified.voiceButtonLabel}
              className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-full border-2 border-[#C6A477] bg-[#C6A477] text-[#101113] transition-transform hover:scale-[1.03]"
            >
              <Mic className="h-9 w-9" aria-hidden="true" />
            </button>
            <p className="mt-3 text-xl font-bold text-[#F1EDE6]">{t.simplified.voiceButtonLabel}</p>
            <p className="mt-1 max-w-sm text-sm text-[#b9babd]">{t.simplified.voiceButtonHint}</p>
          </div>

          {/* Clean Two-Column Grid of 8 Operational Icons */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {simpleTiles.map((tile) => (
              <button
                key={tile.key}
                type="button"
                onClick={() => {
                  if (tile.key === 'speak') {
                    setVoiceModalOpen(true);
                  } else {
                    pushToast({
                      tone: 'info',
                      title: tile.label,
                      description:
                        locale === 'kn'
                          ? 'ಈ ಸೌಲಭ್ಯ ಮುಂದಿನ ನವೀಕರಣದಲ್ಲಿ ಸಕ್ರಿಯಗೊಳ್ಳುತ್ತದೆ.'
                          : 'This ledger section opens in an upcoming release.',
                    });
                  }
                }}
                className="flex min-h-[96px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[8px] border border-[rgba(198,164,119,0.3)] bg-[#17181B] p-4 text-center transition-colors hover:border-[#C6A477] hover:bg-[#242528]"
              >
                <span>{tile.icon}</span>
                <span className="text-base font-bold text-[#F1EDE6] sm:text-lg">{tile.label}</span>
              </button>
            ))}
          </div>
        </div>

        <Dialog
          open={voiceModalOpen}
          onClose={() => setVoiceModalOpen(false)}
          title={t.simplified.voicePlannedDialogTitle}
          closeLabel={locale === 'kn' ? 'ಸರಿ' : 'Close'}
          footer={
            <Button size="accessible" onClick={() => setVoiceModalOpen(false)}>
              {locale === 'kn' ? 'ಸರಿ' : 'Close'}
            </Button>
          }
        >
          <p>{t.simplified.voicePlannedDialogBody}</p>
        </Dialog>
      </AuthenticatedShell>
    );
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[rgba(198,164,119,0.22)] pb-5">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
              {activeMembership?.tenantName ?? 'Business Workspace'} ·{' '}
              {humanizeRole(activeMembership?.roleCode ?? '', locale)}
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
            {/* Calm Daily Responsibilities Strip (Real Data + Honest Pre-Ledger Readiness) */}
            <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[rgba(198,164,119,0.18)] sm:grid-cols-4">
              <div className="px-4 py-4">
                <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                  {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು' : 'Active Sites'}
                </p>
                <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[#F1EDE6]">
                  {projects.length}
                </p>
              </div>
              <div className="px-4 py-4">
                <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                  {locale === 'kn' ? 'ಬಾಕಿ ಒಪ್ಪಿಗೆಗಳು' : 'Customer Decisions'}
                </p>
                <p className="mt-1 text-sm text-[#929395]">
                  {locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ ವಿಭಾಗದಲ್ಲಿ ಸಕ್ರಿಯವಾಗುತ್ತದೆ' : 'Enabled with Work Changes'}
                </p>
              </div>
              <div className="border-t border-[rgba(198,164,119,0.18)] px-4 py-4 sm:border-t-0">
                <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                  {locale === 'kn' ? 'ಪಾವತಿ ಮತ್ತು ಖರ್ಚು' : 'Payments & Expenses'}
                </p>
                <p className="mt-1 text-sm text-[#929395]">
                  {locale === 'kn' ? 'ಲೆಕ್ಕಪತ್ರ ವಿಭಾಗದಲ್ಲಿ ಸಕ್ರಿಯವಾಗುತ್ತದೆ' : 'Enabled with Site Accounts'}
                </p>
              </div>
              <div className="border-t border-[rgba(198,164,119,0.18)] px-4 py-4 sm:border-t-0">
                <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
                  {locale === 'kn' ? 'ಕಾರ್ಮಿಕರು ಮತ್ತು ಸಾಮಗ್ರಿ' : 'Crew & Materials'}
                </p>
                <p className="mt-1 text-sm text-[#929395]">
                  {locale === 'kn' ? 'ದೈನಂದಿನ ಹಾಜರಾತಿ ಶೀಘ್ರದಲ್ಲಿ' : 'Daily rosters upcoming'}
                </p>
              </div>
            </div>

            <section aria-labelledby="projects-heading" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2
                  id="projects-heading"
                  className="font-editorial text-2xl font-semibold text-[#F1EDE6]"
                >
                  {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು' : 'Construction Sites'} ({projects.length})
                </h2>
              </div>

              {projects.length === 0 ? (
                <EmptyState
                  title={locale === 'kn' ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್ ಇಲ್ಲ' : 'No sites registered yet'}
                  description={
                    locale === 'kn'
                      ? 'ಮೊದಲ ನಿರ್ಮಾಣ ಸೈಟ್ ಅನ್ನು ಕೆಳಗೆ ಸೇರಿಸಿ.'
                      : 'Add your first construction site below to organize team invitations and homeowners.'
                  }
                />
              ) : (
                <DataTable
                  caption="Registered Tenant Sites"
                  rows={projects}
                  rowKey={(r) => r.id}
                  emptyLabel="No sites"
                  columns={[
                    {
                      key: 'code',
                      header: locale === 'kn' ? 'ಕೋಡ್' : 'Code',
                      render: (r) => <span className="font-mono">{r.code}</span>,
                    },
                    {
                      key: 'name',
                      header: locale === 'kn' ? 'ಸೈಟ್ ಹೆಸರು' : 'Site Name',
                      render: (r) => r.name,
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

              <SurfaceCard elevated>
                <div className="space-y-1">
                  <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                    {locale === 'kn' ? 'ಹೊಸ ಸೈಟ್ ಸೇರಿಸಿ' : 'Add Construction Site'}
                  </h3>
                  <p className="text-sm text-[#b9babd]">
                    {locale === 'kn'
                      ? 'ಅಂದಾಜು ಮೊತ್ತವನ್ನು ಪೂರ್ಣಾಂಕ ರೂಪಾಯಿಗಳಲ್ಲಿ ನಮೂದಿಸಿ.'
                      : 'Enter estimated budget in whole Indian Rupees.'}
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
                      placeholder="BLR-VILLA-01"
                      value={projCode}
                      onChange={(e) => setProjCode(e.target.value)}
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಸೈಟ್ ಹೆಸರು' : 'Site name'}
                      placeholder="Indiranagar Residence"
                      value={projName}
                      onChange={(e) => setProjName(e.target.value)}
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಅಂದಾಜು ಬಜೆಟ್ (₹)' : 'Estimated budget (₹)'}
                      inputMode="numeric"
                      placeholder="4500000"
                      value={projEstimateRupees}
                      onChange={(e) => setProjEstimateRupees(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <InputField
                      label={locale === 'kn' ? 'ಸೈಟ್ ವಿಳಾಸ' : 'Site address'}
                      placeholder="12th Main, HAL 2nd Stage"
                      value={projAddress}
                      onChange={(e) => setProjAddress(e.target.value)}
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ನಗರ' : 'City'}
                      value={projCity}
                      onChange={(e) => setProjCity(e.target.value)}
                    />
                  </div>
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
            </section>

            <section aria-labelledby="invitations-heading" className="space-y-4">
              <h2
                id="invitations-heading"
                className="font-editorial text-2xl font-semibold text-[#F1EDE6]"
              >
                {locale === 'kn' ? 'ತಂಡ ಮತ್ತು ಗ್ರಾಹಕರ ಆಹ್ವಾನಗಳು' : 'Team & Homeowner Invitations'}
              </h2>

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
                          ...projects.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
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
                        One-Time Invitation Link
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
                        {copiedInvite ? 'Copied' : 'Copy invite link'}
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
                      {invitations.length} {invitations.length === 1 ? 'record' : 'records'}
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
            </section>

            {activeMembership?.roleCode === 'contractor_owner' ? (
              <section aria-labelledby="support-grant-heading" className="space-y-4">
                <h2
                  id="support-grant-heading"
                  className="font-editorial text-2xl font-semibold text-[#F1EDE6]"
                >
                  {locale === 'kn' ? 'ತಾತ್ಕಾಲಿಕ ಬೆಂಬಲ ಅನುಮತಿ' : 'Time-Boxed Support Access'}
                </h2>
                <SurfaceCard elevated>
                  <div className="space-y-1">
                    <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                      Founder Diagnostic Authorization
                    </h3>
                    <p className="text-sm text-[#b9babd]">
                      Platform support cannot inspect business records unless you grant temporary
                      time-boxed access below.
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => void handleGrantSupport(e)}
                    className="space-y-4 pt-4"
                    noValidate
                  >
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <InputField
                        label="Founder Admin Email"
                        type="email"
                        value={supportAdminEmail}
                        onChange={(e) => setSupportAdminEmail(e.target.value)}
                        required
                      />
                      <SelectField
                        label="Access Scope"
                        value={supportScope}
                        onChange={(e) =>
                          setSupportScope(e.target.value as 'metadata_only' | 'diagnostic_read')
                        }
                        options={[
                          { value: 'metadata_only', label: 'Metadata Only (4 hours)' },
                          { value: 'diagnostic_read', label: 'Diagnostic Read (4 hours)' },
                        ]}
                      />
                    </div>
                    <InputField
                      label="Support Reason"
                      placeholder="Assist with site setup or workspace configuration"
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
                        Grant 4-Hour Support Access
                      </Button>
                      {activeGrantInfo ? (
                        <Button
                          type="button"
                          variant="danger"
                          onClick={() => void handleRevokeSupportGrant(activeGrantInfo.grantId)}
                        >
                          Revoke Active Grant ({activeGrantInfo.scope})
                        </Button>
                      ) : null}
                    </div>
                  </form>
                </SurfaceCard>
              </section>
            ) : null}
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
