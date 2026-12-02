import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  Building2,
  Camera,
  Check,
  Copy,
  FileSignature,
  FolderKanban,
  HardHat,
  KeyRound,
  LayoutGrid,
  Plus,
  ShieldAlert,
  UserPlus,
  Users,
  Wallet,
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
  type NavItem,
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest, ClientApiError } from '../../lib/apiClient.js';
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

  const loadWorkspaceData = useCallback(async () => {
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
  }, [locale]);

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
        title: locale === 'kn' ? 'ಯೋಜನೆ ರಚಿಸಲಾಗಿದೆ' : 'Project created',
        tone: 'verified',
      });
      await loadWorkspaceData();
    } catch (err) {
      setProjError(err instanceof ClientApiError ? err.message : 'Unable to create project.');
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
      await loadWorkspaceData();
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
      await loadWorkspaceData();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to revoke invitation',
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
      pushToast({ title: 'Time-boxed support access granted', tone: 'verified' });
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
      pushToast({ title: 'Support grant revoked immediately', tone: 'verified' });
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to revoke grant',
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
      icon: <HardHat className="h-5 w-5" aria-hidden="true" />,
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
    const simpleModules = [
      {
        title: locale === 'kn' ? 'ಸೈಟ್‌ಗಳು' : 'Sites',
        subtitle:
          locale === 'kn'
            ? `${projects.length} ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು`
            : `${projects.length} registered sites`,
        icon: <FolderKanban className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        title: t.simplified.actions.workers.title,
        subtitle: locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಪಟ್ಟಿ (ಹಂತ 4)' : 'Crew & Attendance (Phase 4)',
        icon: <Users className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        title: t.simplified.actions.expenses.title,
        subtitle: locale === 'kn' ? 'ಖರ್ಚು ದಾಖಲೆ (ಹಂತ 5)' : 'Expense Ledger (Phase 5)',
        icon: <Wallet className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        title: t.simplified.actions.changes.title,
        subtitle: locale === 'kn' ? 'ಸ್ಕೋಪ್ ಬದಲಾವಣೆ (ಹಂತ 3)' : 'ScopeLock Changes (Phase 3)',
        icon: <FileSignature className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
      {
        title: t.simplified.actions.photos.title,
        subtitle: locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋಗಳು (ಹಂತ 7)' : 'Site Photos (Phase 7)',
        icon: <Camera className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      },
    ];

    return (
      <AuthenticatedShell roleLabel={t.shells.roles.contractorSimple} navItems={navItems}>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,164,119,0.24)] pb-5">
            <div>
              <p className="text-sm font-medium text-[#C6A477]">
                {activeMembership?.tenantName ?? ''}
              </p>
              <h1 className="font-display text-3xl font-semibold text-[#F1EDE6]">
                {locale === 'kn' ? 'ಸರಳ ಸೈಟ್ ಕಾರ್ಯಾಚರಣೆ' : 'Simplified Site Mode'}
              </h1>
              <p className="mt-1 text-base text-[#b9babd]">
                {locale === 'kn'
                  ? 'ಸೈಟ್ ಕೆಲಸಗಳಿಗೆ ದೊಡ್ಡ ಐಕಾನ್‌ಗಳು ಮತ್ತು ಸುಲಭ ನ್ಯಾವಿಗೇಷನ್.'
                  : 'Large high-contrast navigation cards built for active construction sites.'}
              </p>
            </div>
            <Link
              to="/app/contractor"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[#C6A477] bg-[#242528] px-4 py-2.5 text-sm font-semibold text-[#F1EDE6]"
            >
              {t.shells.professionalSwitch}
            </Link>
          </div>

          <div className="rounded-[8px] border border-[#C68B3C] bg-[#17181B] p-4 text-sm text-[#F1EDE6]">
            {locale === 'kn'
              ? 'ಕನ್ನಡ ಧ್ವನಿ ಸಹಾಯಕ ಮತ್ತು ಪ್ರತ್ಯೇಕ ಲೆಡ್ಜರ್ ಕ್ರಿಯೆಗಳು ಮುಂದಿನ ಹಂತಗಳಲ್ಲಿ (ಹಂತ 3–8) ಸಕ್ರಿಯಗೊಳ್ಳುತ್ತವೆ. ಪ್ರಸ್ತುತ ಹಂತ 2 ರಲ್ಲಿ ಸೈಟ್ ರಚನೆ ಮತ್ತು ಆಹ್ವಾನಗಳು ಸಕ್ರಿಯವಾಗಿವೆ.'
              : 'Voice audio cues and field ledgers roll out in Phases 3–8. In Phase 2, site creation and authenticated workspace access are active.'}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {simpleModules.map((mod) => (
              <div
                key={mod.title}
                className="flex min-h-[96px] items-center gap-4 rounded-[8px] border border-[rgba(198,164,119,0.3)] bg-[#242528] p-5"
              >
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B]">
                  {mod.icon}
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-[#F1EDE6]">{mod.title}</h2>
                  <p className="text-sm text-[#b9babd]">{mod.subtitle}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </AuthenticatedShell>
    );
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[rgba(198,164,119,0.24)] pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#C6A477]">
              {activeMembership?.tenantName ?? 'Business Workspace'} · {activeMembership?.roleCode}
            </p>
            <h1 className="mt-1 font-display text-3xl font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ಕಾರ್ಯಾಚರಣೆ' : 'Contractor Operations'}
            </h1>
          </div>
          <Link
            to="/app/contractor/simple"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[#C6A477] bg-[#242528] px-4 py-2 text-sm font-semibold text-[#F1EDE6]"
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
            <section aria-labelledby="projects-heading" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2
                  id="projects-heading"
                  className="font-display text-2xl font-semibold text-[#F1EDE6]"
                >
                  {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಯೋಜನೆಗಳು' : 'Projects'} ({projects.length})
                </h2>
              </div>

              {projects.length === 0 ? (
                <EmptyState
                  title={locale === 'kn' ? 'ಇನ್ನೂ ಯಾವುದೇ ಯೋಜನೆ ಇಲ್ಲ' : 'No projects registered yet'}
                  description={
                    locale === 'kn'
                      ? 'ಮೊದಲ ನಿರ್ಮಾಣ ಸೈಟ್ ಅನ್ನು ಕೆಳಗೆ ಸೇರಿಸಿ.'
                      : 'Add your first construction project below to scope invitations and progress.'
                  }
                />
              ) : (
                <DataTable
                  caption="Registered Tenant Projects"
                  rows={projects}
                  rowKey={(r) => r.id}
                  emptyLabel="No projects"
                  columns={[
                    {
                      key: 'code',
                      header: 'Code',
                      render: (r) => <span className="font-mono">{r.code}</span>,
                    },
                    {
                      key: 'name',
                      header: locale === 'kn' ? 'ಯೋಜನೆ' : 'Project',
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
                      header: 'Status',
                      render: (r) => <StatusIndicator tone="bronze" label={r.status} />,
                    },
                  ]}
                />
              )}

              <SurfaceCard elevated>
                <div className="space-y-1">
                  <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                    {locale === 'kn' ? 'ಹೊಸ ಯೋಜನೆ ಸೇರಿಸಿ' : 'Create Project'}
                  </h3>
                  <p className="text-sm text-[#b9babd]">
                    {locale === 'kn'
                      ? 'ಹಣಕಾಸು ಅಂದಾಜನ್ನು ಪೂರ್ಣಾಂಕ ರೂಪಾಯಿಗಳಲ್ಲಿ ನಮೂದಿಸಿ (ಸರ್ವರ್‌ನಲ್ಲಿ ಪೈಸೆಯಾಗಿ ಉಳಿಸಲಾಗುತ್ತದೆ).'
                      : 'Enter estimated budget in whole INR (stored in exact integer paise).'}
                  </p>
                </div>
                <form
                  onSubmit={(e) => void handleCreateProject(e)}
                  className="space-y-4 pt-4"
                  noValidate
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <InputField
                      label={locale === 'kn' ? 'ಯೋಜನೆ ಕೋಡ್' : 'Project code'}
                      placeholder="BLR-VILLA-01"
                      value={projCode}
                      onChange={(e) => setProjCode(e.target.value)}
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಯೋಜನೆಯ ಹೆಸರು' : 'Project name'}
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
                    {locale === 'kn' ? 'ಯೋಜನೆ ಉಳಿಸಿ' : 'Save Project'}
                  </Button>
                </form>
              </SurfaceCard>
            </section>

            <section aria-labelledby="invitations-heading" className="space-y-4">
              <h2
                id="invitations-heading"
                className="font-display text-2xl font-semibold text-[#F1EDE6]"
              >
                {locale === 'kn' ? 'ತಂಡ ಮತ್ತು ಗ್ರಾಹಕರ ಆಹ್ವಾನಗಳು' : 'Team & Customer Invitations'}
              </h2>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <SurfaceCard elevated>
                  <div className="space-y-1">
                    <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                      {locale === 'kn' ? 'ಏಕ-ಬಳಕೆಯ ಆಹ್ವಾನ ರಚಿಸಿ' : 'Issue Single-Use Invitation'}
                    </h3>
                    <p className="text-sm text-[#b9babd]">
                      {locale === 'kn'
                        ? 'ಮನೆ ಮಾಲೀಕರು, ಕಾರ್ಮಿಕರು ಅಥವಾ ಎಂಜಿನಿಯರ್‌ಗಳಿಗೆ ಸುರಕ್ಷಿತ ಆಹ್ವಾನ ಲಿಂಕ್.'
                        : 'Invite customers, workers, supervisors, suppliers, or accountants.'}
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => void handleCreateInvitation(e)}
                    className="space-y-4 pt-4"
                    noValidate
                  >
                    <SelectField
                      label={locale === 'kn' ? 'ಪಾತ್ರ' : 'Assigned role'}
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value)}
                      options={[
                        { value: 'customer', label: 'Customer / Homeowner' },
                        { value: 'worker_subcontractor', label: 'Worker / Subcontractor' },
                        { value: 'supervisor_engineer', label: 'Supervisor / Site Engineer' },
                        { value: 'supplier', label: 'Supplier' },
                        { value: 'accountant', label: 'Accountant' },
                        { value: 'contractor_manager', label: 'Contractor Manager' },
                      ]}
                    />

                    {projects.length > 0 ? (
                      <SelectField
                        label={locale === 'kn' ? 'ಯೋಜನೆ (ಐಚ್ಛಿಕ)' : 'Scope to project (optional)'}
                        value={inviteProjectId}
                        onChange={(e) => setInviteProjectId(e.target.value)}
                        options={[
                          {
                            value: '',
                            label: locale === 'kn' ? 'ಯಾವುದೇ ನಿರ್ದಿಷ್ಟ ಯೋಜನೆ ಇಲ್ಲ' : 'No project binding',
                          },
                          ...projects.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
                        ]}
                      />
                    ) : null}

                    <InputField
                      label={
                        locale === 'kn' ? 'ಸ್ವೀಕರಿಸುವವರ ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Recipient name (optional)'
                      }
                      value={inviteRecipientName}
                      onChange={(e) => setInviteRecipientName(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ನಿರ್ದಿಷ್ಟ ಇಮೇಲ್ (ಐಚ್ಛಿಕ)' : 'Bind to email (optional)'}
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
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#C6A477]">
                        One-Time Invitation Link
                      </p>
                      <p className="break-all font-mono text-xs text-[#F1EDE6]">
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
                      {locale === 'kn' ? 'ಆಹ್ವಾನಗಳ ಇತಿಹಾಸ' : 'Issued Invitations'}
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
                        const status = inv.revoked_at
                          ? 'revoked'
                          : inv.accepted_at
                            ? 'accepted'
                            : 'pending';
                        return (
                          <li
                            key={inv.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#F1EDE6]">
                                {inv.recipient_name ?? inv.target_email ?? inv.role_code}
                              </p>
                              <p className="text-xs text-[#929395]">{inv.role_code}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusIndicator
                                tone={
                                  status === 'accepted'
                                    ? 'verified'
                                    : status === 'revoked'
                                      ? 'critical'
                                      : 'bronze'
                                }
                                label={status}
                              />
                              {status === 'pending' ? (
                                <Button
                                  type="button"
                                  size="md"
                                  variant="ghost"
                                  onClick={() => void handleRevokeInvitation(inv.id)}
                                >
                                  Revoke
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
                  className="font-display text-2xl font-semibold text-[#F1EDE6]"
                >
                  {locale === 'kn' ? 'ತಾತ್ಕಾಲಿಕ ಬೆಂಬಲ ಅನುಮತಿ' : 'Time-Boxed Support Access'}
                </h2>
                <SurfaceCard elevated>
                  <div className="space-y-1">
                    <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                      Founder Diagnostic Authorization
                    </h3>
                    <p className="text-sm text-[#b9babd]">
                      Platform admins cannot inspect business summaries without an explicit,
                      unexpired tenant owner grant.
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
                      placeholder="Investigate onboarding sync or project setup issue"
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
