import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Activity, Building2, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  Button,
  DataTable,
  InputField,
  LoadingState,
  StatusIndicator,
  SurfaceCard,
  useToast,
  type NavItem,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { apiRequest, ClientApiError, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { humanizeRole, humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { FounderPhase9Controls } from './FounderPhase9Controls.js';

const adminOverviewSchema = z.object({
  registeredBusinesses: z.number(),
  activeBusinesses: z.number(),
  registeredUsers: z.number(),
  activeSessions: z.number(),
  totalAuditEvents: z.number(),
  databaseStatus: z.enum(['connected', 'error']),
  storageMode: z.string(),
  appVersion: z.string(),
  environment: z.string(),
});

const adminTenantSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  city: z.string(),
  state: z.string(),
  subscriptionTier: z.string(),
  status: z.string(),
  version: z.number(),
  memberCount: z.number(),
  createdAt: z.string(),
});

const adminUserSchema = z.object({
  id: z.string(),
  email: z.string().nullable(),
  displayName: z.string(),
  status: z.string(),
  isPlatformAdmin: z.boolean(),
  preferredLocale: z.string(),
  version: z.number(),
  passkeyCount: z.number(),
  createdAt: z.string(),
});

const adminAuditSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  actorUserId: z.string(),
  actorRole: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  createdAt: z.string(),
});

const supportSummarySchema = z.object({
  grantId: z.string(),
  scope: z.string(),
  expiresAt: z.string(),
  tenant: z
    .object({
      id: z.string(),
      name: z.string(),
      status: z.string(),
      city: z.string(),
    })
    .nullable(),
  projectCount: z.number(),
});

const reauthVerifySchema = z.object({ verified: z.boolean() }).passthrough();
const statusPatchSchema = z.object({ status: z.string(), version: z.number() }).passthrough();

/**
 * Refined destructive governance action: a soft crimson tinted-glass button
 * with crisp crimson border/text; it fills solid crimson only on hover.
 * The inactive "Reactivate" state keeps the standard secondary Button.
 */
const TINTED_DANGER_BUTTON_CLASSES = [
  'inline-flex min-h-[48px] min-w-[48px] cursor-pointer select-none items-center justify-center gap-2.5 rounded-[6px] border px-5 py-2.5 text-[15px] font-semibold transition-colors duration-150',
  'border-[color-mix(in_srgb,var(--gh-danger)_72%,var(--gh-ink))]',
  'bg-[color-mix(in_srgb,var(--gh-danger)_12%,var(--gh-surface))]',
  'text-[color-mix(in_srgb,var(--gh-danger)_72%,var(--gh-ink))]',
  'hover:border-[var(--gh-danger)]',
  'hover:bg-[var(--gh-danger)]',
  'hover:text-[var(--gh-surface)]',
].join(' ');

function SuspendToggleButton({
  isActive,
  suspendLabel,
  reactivateLabel,
  onToggle,
}: {
  isActive: boolean;
  suspendLabel: string;
  reactivateLabel: string;
  onToggle: () => void;
}) {
  if (isActive) {
    return (
      <button type="button" onClick={onToggle} className={TINTED_DANGER_BUTTON_CLASSES}>
        {suspendLabel}
      </button>
    );
  }
  return (
    <Button type="button" size="md" variant="secondary" onClick={onToggle}>
      {reactivateLabel}
    </Button>
  );
}

export default function FounderCommandCentrePage() {
  const { csrfToken, refreshAuth } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<z.infer<typeof adminOverviewSchema> | null>(null);
  const [tenants, setTenants] = useState<z.infer<typeof adminTenantSchema>[]>([]);
  const [users, setUsers] = useState<z.infer<typeof adminUserSchema>[]>([]);
  const [auditLogs, setAuditLogs] = useState<z.infer<typeof adminAuditSchema>[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [supportTenantId, setSupportTenantId] = useState('');
  const [supportSummary, setSupportSummary] = useState<z.infer<typeof supportSummarySchema> | null>(
    null,
  );
  const [supportError, setSupportError] = useState<string | null>(null);
  const [adminTab, setAdminTab] = useState<'tenants' | 'users' | 'governance' | 'audit'>('tenants');
  const [tenantSearch, setTenantSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');

  async function reloadAdminConsole() {
    setLoading(true);
    setLoadError(null);
    try {
      const [ov, tn, us, au] = await Promise.all([
        apiRequest('/api/v1/admin/overview', adminOverviewSchema),
        apiRequest('/api/v1/admin/tenants', z.object({ tenants: z.array(adminTenantSchema) })),
        apiRequest('/api/v1/admin/users', z.object({ users: z.array(adminUserSchema) })),
        apiRequest('/api/v1/admin/audit-logs', z.object({ auditLogs: z.array(adminAuditSchema) })),
      ]);
      setOverview(ov.data);
      setTenants(tn.data.tenants);
      setUsers(us.data.users);
      setAuditLogs(au.data.auditLogs);
    } catch (err) {
      setLoadError(
        localizeApiError(
          err,
          locale,
          'Unable to load Founder Command Centre.',
          'ಸ್ಥಾಪಕ ಆಡಳಿತ ಕೇಂದ್ರದ ಮಾಹಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest('/api/v1/admin/overview', adminOverviewSchema),
      apiRequest('/api/v1/admin/tenants', z.object({ tenants: z.array(adminTenantSchema) })),
      apiRequest('/api/v1/admin/users', z.object({ users: z.array(adminUserSchema) })),
      apiRequest('/api/v1/admin/audit-logs', z.object({ auditLogs: z.array(adminAuditSchema) })),
    ])
      .then(([ov, tn, us, au]) => {
        if (!active) return;
        setOverview(ov.data);
        setTenants(tn.data.tenants);
        setUsers(us.data.users);
        setAuditLogs(au.data.auditLogs);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(
          localizeApiError(
            err,
            locale,
            'Unable to load Founder Command Centre.',
            'ಸ್ಥಾಪಕ ಆಡಳಿತ ಕೇಂದ್ರದ ಮಾಹಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
          ),
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  async function performStepUpReauth(): Promise<void> {
    const opts = await apiRequest('/api/v1/auth/reauth/options', webauthnOptionsResponseSchema, {
      method: 'POST',
      body: {},
      csrfToken,
    });
    const assertion = await startAuthentication({
      optionsJSON: opts.data.options as unknown as PublicKeyCredentialRequestOptionsJSON,
    });
    await apiRequest('/api/v1/auth/reauth/verify', reauthVerifySchema, {
      method: 'POST',
      body: { challengeId: opts.data.challengeId, credential: assertion },
      csrfToken,
    });
    await refreshAuth();
  }

  async function handleToggleTenantStatus(tenant: z.infer<typeof adminTenantSchema>) {
    const nextStatus = tenant.status === 'active' ? 'suspended' : 'active';
    const body = {
      status: nextStatus,
      expectedVersion: tenant.version,
      reason: `Founder governance update: ${nextStatus}`,
    };

    try {
      try {
        await apiRequest(`/api/v1/admin/tenants/${tenant.id}/status`, statusPatchSchema, {
          method: 'PATCH',
          body,
          csrfToken,
        });
      } catch (err) {
        if (err instanceof ClientApiError && err.code === 'RECENT_AUTH_REQUIRED') {
          await performStepUpReauth();
          await apiRequest(`/api/v1/admin/tenants/${tenant.id}/status`, statusPatchSchema, {
            method: 'PATCH',
            body,
            csrfToken,
          });
        } else {
          throw err;
        }
      }
      pushToast({
        title:
          locale === 'kn' ? `${tenant.name} ಸಂಸ್ಥೆಯ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ` : `Tenant ${tenant.name} updated`,
        tone: 'verified',
      });
      await reloadAdminConsole();
    } catch (err) {
      pushToast({
        title: localizeApiError(
          err,
          locale,
          'Unable to update tenant status',
          'ಸಂಸ್ಥೆಯ ಸ್ಥಿತಿ ಬದಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  async function handleToggleUserStatus(target: z.infer<typeof adminUserSchema>) {
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    const body = {
      status: nextStatus,
      expectedVersion: target.version,
      reason: `Founder account moderation: ${nextStatus}`,
    };

    try {
      try {
        await apiRequest(`/api/v1/admin/users/${target.id}/status`, statusPatchSchema, {
          method: 'PATCH',
          body,
          csrfToken,
        });
      } catch (err) {
        if (err instanceof ClientApiError && err.code === 'RECENT_AUTH_REQUIRED') {
          await performStepUpReauth();
          await apiRequest(`/api/v1/admin/users/${target.id}/status`, statusPatchSchema, {
            method: 'PATCH',
            body,
            csrfToken,
          });
        } else {
          throw err;
        }
      }
      pushToast({
        title:
          locale === 'kn'
            ? `${target.displayName} ಬಳಕೆದಾರರ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ`
            : `User ${target.displayName} updated`,
        tone: 'verified',
      });
      await reloadAdminConsole();
    } catch (err) {
      pushToast({
        title: localizeApiError(
          err,
          locale,
          'Unable to update user status',
          'ಬಳಕೆದಾರರ ಸ್ಥಿತಿ ಬದಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  async function handleSupportSummary(event: FormEvent) {
    event.preventDefault();
    setSupportError(null);
    setSupportSummary(null);
    try {
      const res = await apiRequest(
        `/api/v1/admin/tenants/${encodeURIComponent(supportTenantId.trim())}/support-summary`,
        supportSummarySchema,
      );
      setSupportSummary(res.data);
    } catch (err) {
      setSupportError(
        localizeApiError(
          err,
          locale,
          'Support summary lookup failed.',
          'ಬೆಂಬಲ ಸಾರಾಂಶವನ್ನು ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    }
  }

  const isKn = locale === 'kn';

  const navItems: NavItem[] = [
    {
      to: '/app/admin',
      label: isKn ? 'ಆಡಳಿತ ಕೇಂದ್ರ' : 'Command Centre',
      icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
    {
      to: '/app/admin/system-status',
      label: isKn ? 'ಸಿಸ್ಟಮ್ ಪರಿಶೀಲನೆ' : 'System Check',
      icon: <Activity className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
    {
      to: '/app?manage=1',
      label: isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರಗಳು' : 'Workspaces',
      icon: <Building2 className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
  ];

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.admin} navItems={navItems}>
      <div className="space-y-8">
        <section className="gh-glass-strong rounded-[18px] border-l-4 border-l-[var(--gh-accent)] p-6 sm:p-8">
          <p className="text-xs font-semibold tracking-[0.18em] text-[var(--gh-accent)] uppercase">
            {isKn ? 'ವೇದಿಕೆ ಆಡಳಿತ ಮತ್ತು ಆರೋಗ್ಯ ಸ್ಥಿತಿ' : 'Platform Governance & Health'}
          </p>
          <h1 className="mt-2 font-editorial text-3xl font-semibold text-[var(--gh-ink)] sm:text-4xl">
            {t.shells.roles.admin}
          </h1>
          <p className="mt-2 max-w-3xl text-[var(--gh-ink-soft)]">
            {isKn
              ? 'ಡೇಟಾಬೇಸ್ ಸ್ಥಿತಿ, ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಗಳ ನಿಯಂತ್ರಣ, ಭದ್ರತಾ ಆಡಿಟ್ ದಾಖಲೆಗಳು ಮತ್ತು ಮಾಲೀಕರ ಅನುಮತಿ ಆಧಾರಿತ ಬೆಂಬಲ ವೀಕ್ಷಣೆ.'
              : 'Live database telemetry, tenant lifecycle controls, security audit trail, and owner-authorized support access.'}
          </p>
          <div className="mt-4">
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void reloadAdminConsole()}
            >
              {isKn ? 'ನವೀಕರಿಸಿ' : 'Refresh Telemetry'}
            </Button>
          </div>
        </section>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : loadError || !overview ? (
          <StatusIndicator tone="critical" label={loadError ?? t.statusPage.loadingLabel} />
        ) : (
          <>
            {/* Editorial Flat Hairline Metric Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="gh-glass rounded-[14px] px-4 py-4">
                <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                  {isKn ? 'ಸಂಸ್ಥೆಗಳು' : 'Businesses'}
                </p>
                <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[var(--gh-ink)]">
                  {overview.registeredBusinesses}
                </p>
              </div>
              <div className="gh-glass rounded-[14px] px-4 py-4">
                <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                  {isKn ? 'ಸಕ್ರಿಯ ಸಂಸ್ಥೆಗಳು' : 'Active Tenants'}
                </p>
                <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[var(--gh-ink)]">
                  {overview.activeBusinesses}
                </p>
              </div>
              <div className="gh-glass rounded-[14px] px-4 py-4">
                <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                  {isKn ? 'ಬಳಕೆದಾರರು' : 'Users'}
                </p>
                <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[var(--gh-ink)]">
                  {overview.registeredUsers}
                </p>
              </div>
              <div className="gh-glass rounded-[14px] px-4 py-4">
                <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                  {isKn ? 'ಸಕ್ರಿಯ ಸೆಷನ್‌ಗಳು' : 'Active Sessions'}
                </p>
                <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[var(--gh-ink)]">
                  {overview.activeSessions}
                </p>
              </div>
              <div className="gh-glass col-span-2 rounded-[14px] px-4 py-4 sm:col-span-1">
                <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                  {isKn ? 'ಆಡಿಟ್ ಘಟನೆಗಳು' : 'Audit Events'}
                </p>
                <p className="mt-1 font-editorial text-3xl font-semibold tabular-nums text-[var(--gh-ink)]">
                  {overview.totalAuditEvents}
                </p>
              </div>
            </div>

            <div className="gh-glass flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[10px] border-l-4 border-l-[var(--gh-accent)] px-4 py-3 text-sm font-medium text-[var(--gh-ink)]">
              <Activity className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
              <span>
                {isKn ? 'ಡೇಟಾಬೇಸ್:' : 'D1 Database:'}{' '}
                {overview.databaseStatus === 'connected'
                  ? t.statusPage.dbConnected
                  : t.statusPage.dbError}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isKn ? 'ಸಂಗ್ರಹಣೆ:' : 'Storage:'} {humanizeStatus(overview.storageMode, locale).label}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isKn ? 'ಆವೃತ್ತಿ:' : 'Build:'} {overview.appVersion}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isKn ? 'ಪರಿಸರ:' : 'Environment:'} {overview.environment}
              </span>
            </div>

            {/* Governance Command Tabs */}
            <div
              role="tablist"
              aria-label={isKn ? 'ಆಡಳಿತ ವಿಭಾಗಗಳು' : 'Founder governance sections'}
              className="flex gap-5 overflow-x-auto border-b border-[var(--gh-hairline)] pb-px"
            >
              {(
                [
                  {
                    id: 'tenants',
                    en: `Businesses (${tenants.length})`,
                    kn: `ಸಂಸ್ಥೆಗಳು (${tenants.length})`,
                  },
                  {
                    id: 'users',
                    en: `Users (${users.length})`,
                    kn: `ಬಳಕೆದಾರರು (${users.length})`,
                  },
                  {
                    id: 'governance',
                    en: 'Support & Controls',
                    kn: 'ಬೆಂಬಲ ಮತ್ತು ನಿಯಂತ್ರಣ',
                  },
                  {
                    id: 'audit',
                    en: `Audit Trail (${auditLogs.length})`,
                    kn: `ಆಡಿಟ್ ದಾಖಲೆ (${auditLogs.length})`,
                  },
                ] as const
              ).map((tab) => {
                const active = adminTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setAdminTab(tab.id)}
                    className={`min-h-[44px] shrink-0 cursor-pointer border-b-2 px-1 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'border-[var(--gh-accent)] text-[var(--gh-accent)]'
                        : 'border-transparent text-[var(--gh-ink-muted)] hover:text-[var(--gh-ink)]'
                    }`}
                  >
                    {isKn ? tab.kn : tab.en}
                  </button>
                );
              })}
            </div>

            {adminTab === 'tenants' ? (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    {isKn ? 'ನೋಂದಾಯಿತ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಗಳು' : 'Registered Construction Businesses'}
                  </h2>
                  {tenants.length > 3 ? (
                    <div className="w-full sm:w-64">
                      <InputField
                        label={isKn ? 'ಸಂಸ್ಥೆ ಹುಡುಕಿ' : 'Filter businesses'}
                        placeholder={isKn ? 'ಹೆಸರು ಅಥವಾ ನಗರ' : 'Name, city, or ID'}
                        value={tenantSearch}
                        onChange={(e) => setTenantSearch(e.target.value)}
                      />
                    </div>
                  ) : null}
                </div>
                <DataTable
                  caption={isKn ? 'ನೋಂದಾಯಿತ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಗಳು' : 'Platform Tenants'}
                  rows={tenants.filter((tn) => {
                    const q = tenantSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      tn.name.toLowerCase().includes(q) ||
                      tn.city.toLowerCase().includes(q) ||
                      tn.id.toLowerCase().includes(q)
                    );
                  })}
                  rowKey={(tn) => tn.id}
                  emptyLabel={isKn ? 'ಇನ್ನೂ ಯಾವುದೇ ಸಂಸ್ಥೆ ನೋಂದಾಯಿಸಿಲ್ಲ' : 'No businesses registered yet'}
                  columns={[
                    {
                      key: 'id',
                      header: isKn ? 'ಸಂಸ್ಥೆ ಐಡಿ' : 'Tenant ID',
                      render: (tn) => <span className="font-mono text-xs">{tn.id}</span>,
                    },
                    { key: 'name', header: isKn ? 'ಹೆಸರು' : 'Name', render: (tn) => tn.name },
                    { key: 'city', header: isKn ? 'ನಗರ' : 'City', render: (tn) => tn.city },
                    {
                      key: 'members',
                      header: isKn ? 'ಸದಸ್ಯರು' : 'Members',
                      render: (tn) => tn.memberCount,
                    },
                    {
                      key: 'status',
                      header: isKn ? 'ಸ್ಥಿತಿ' : 'Status',
                      render: (tn) => {
                        const s = humanizeStatus(tn.status, locale);
                        return (
                          <StatusIndicator tone={s.tone} label={`${s.label} (v${tn.version})`} />
                        );
                      },
                    },
                    {
                      key: 'action',
                      header: isKn ? 'ನಿರ್ವಹಣೆ' : 'Governance',
                      render: (tn) => (
                        <SuspendToggleButton
                          isActive={tn.status === 'active'}
                          suspendLabel={isKn ? 'ಸ್ಥಗಿತಗೊಳಿಸಿ' : 'Suspend'}
                          reactivateLabel={isKn ? 'ಪುನಃ ಸಕ್ರಿಯಗೊಳಿಸಿ' : 'Reactivate'}
                          onToggle={() => void handleToggleTenantStatus(tn)}
                        />
                      ),
                    },
                  ]}
                />
              </section>
            ) : null}

            {adminTab === 'users' ? (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    {isKn ? 'ವೇದಿಕೆ ಬಳಕೆದಾರರು' : 'Platform Users'}
                  </h2>
                  {users.length > 3 ? (
                    <div className="w-full sm:w-64">
                      <InputField
                        label={isKn ? 'ಬಳಕೆದಾರರನ್ನು ಹುಡುಕಿ' : 'Filter users'}
                        placeholder={isKn ? 'ಹೆಸರು ಅಥವಾ ಇಮೇಲ್' : 'Name or email'}
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                      />
                    </div>
                  ) : null}
                </div>
                <DataTable
                  caption={isKn ? 'ವೇದಿಕೆ ಬಳಕೆದಾರರು' : 'Platform Users'}
                  rows={users.filter((u) => {
                    const q = userSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      u.displayName.toLowerCase().includes(q) ||
                      (u.email ?? '').toLowerCase().includes(q)
                    );
                  })}
                  rowKey={(u) => u.id}
                  emptyLabel={isKn ? 'ಬಳಕೆದಾರರಿಲ್ಲ' : 'No users'}
                  columns={[
                    { key: 'name', header: isKn ? 'ಹೆಸರು' : 'Name', render: (u) => u.displayName },
                    {
                      key: 'email',
                      header: isKn ? 'ಇಮೇಲ್' : 'Email',
                      render: (u) => u.email ?? '—',
                    },
                    {
                      key: 'passkeys',
                      header: isKn ? 'ಪಾಸ್‌ಕೀಗಳು' : 'Passkeys',
                      render: (u) => u.passkeyCount,
                    },
                    {
                      key: 'role',
                      header: isKn ? 'ವ್ಯಾಪ್ತಿ' : 'Scope',
                      render: (u) =>
                        u.isPlatformAdmin
                          ? isKn
                            ? 'ಸ್ಥಾಪಕ ಆಡಳಿತ'
                            : 'Founder Admin'
                          : isKn
                            ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ಬಳಕೆದಾರ'
                            : 'Workspace User',
                    },
                    {
                      key: 'status',
                      header: isKn ? 'ಸ್ಥಿತಿ' : 'Status',
                      render: (u) => {
                        const s = humanizeStatus(u.status, locale);
                        return <StatusIndicator tone={s.tone} label={s.label} />;
                      },
                    },
                    {
                      key: 'action',
                      header: isKn ? 'ನಿಯಂತ್ರಣ' : 'Moderation',
                      render: (u) =>
                        u.isPlatformAdmin ? (
                          <span className="text-xs text-[var(--gh-ink-muted)]">
                            {isKn ? 'ಸಂರಕ್ಷಿತ' : 'Protected'}
                          </span>
                        ) : (
                          <SuspendToggleButton
                            isActive={u.status === 'active'}
                            suspendLabel={isKn ? 'ಸ್ಥಗಿತಗೊಳಿಸಿ' : 'Suspend'}
                            reactivateLabel={isKn ? 'ಪುನಃ ಸಕ್ರಿಯಗೊಳಿಸಿ' : 'Reactivate'}
                            onToggle={() => void handleToggleUserStatus(u)}
                          />
                        ),
                    },
                  ]}
                />
              </section>
            ) : null}

            {adminTab === 'governance' ? (
              <div className="space-y-6">
                <SurfaceCard elevated>
                  <div className="space-y-1">
                    <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                      {isKn ? 'ಸಂಸ್ಥೆಯ ಬೆಂಬಲ ಸಾರಾಂಶ ಪರಿಶೀಲನೆ' : 'Tenant Support Summary Inspection'}
                    </h2>
                    <p className="text-sm text-[var(--gh-ink-muted)]">
                      {isKn
                        ? 'ಸಂಸ್ಥೆಯ ಮಾಲೀಕರು ನೀಡಿದ ಸಕ್ರಿಯ ಅನುಮತಿ (Support Grant) ಅಗತ್ಯವಿದೆ. ಅನುಮತಿ ಇಲ್ಲದೆ ವೀಕ್ಷಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.'
                        : 'Requires an active tenant-owner authorization grant. Unlicensed tenant reads return HTTP 403.'}
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => void handleSupportSummary(e)}
                    className="space-y-4 pt-4"
                    noValidate
                  >
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="min-w-[260px] flex-1">
                        <InputField
                          label={isKn ? 'ಸಂಸ್ಥೆ ಐಡಿ (Tenant ID)' : 'Target Tenant ID'}
                          placeholder="ten_..."
                          value={supportTenantId}
                          onChange={(e) => setSupportTenantId(e.target.value)}
                          required
                        />
                      </div>
                      <Button type="submit" variant="secondary">
                        {isKn ? 'ಬೆಂಬಲ ಸಾರಾಂಶ ಪರಿಶೀಲಿಸಿ' : 'Inspect Support Summary'}
                      </Button>
                    </div>
                    {supportError ? (
                      <p role="alert" className="text-sm font-medium text-[var(--nn-status-critical)]">
                        {supportError}
                      </p>
                    ) : null}
                    {supportSummary ? (
                      <div className="rounded-[6px] border border-[var(--gh-sage)] bg-[var(--gh-surface)] p-4 text-sm text-[var(--gh-ink)]">
                        {isKn ? 'ಅನುಮತಿ' : 'Grant'}{' '}
                        <span className="font-mono">{supportSummary.grantId}</span> (
                        {supportSummary.scope}) · {supportSummary.tenant?.name} ·{' '}
                        {supportSummary.projectCount} {isKn ? 'ಸೈಟ್‌ಗಳು' : 'projects'}
                      </div>
                    ) : null}
                  </form>
                </SurfaceCard>

                <section className="space-y-3">
                  <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    {isKn ? 'ಸ್ಥಾಪಕರ ಪುಟ ಪ್ರಕಟಣೆ ನಿಯಂತ್ರಣ' : 'Founder & Vision Publication Controls'}
                  </h2>
                  <SurfaceCard>
                    <p className="text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                      {isKn
                        ? 'ಸ್ಥಾಪಕ ಹರೀಶ್ ಪಿ. ಅವರ ಜೀವನಚರಿತ್ರೆ ಮತ್ತು ಭಾವಚಿತ್ರವನ್ನು ಸ್ಪಷ್ಟ ಅನುಮೋದನೆಯ ನಂತರ ಮಾತ್ರ /about ಪುಟದಲ್ಲಿ ಪ್ರಕಟಿಸಿ.'
                        : 'Keep personal founder biography and portrait unpublished on /about until explicitly approved for publication.'}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-3">
                      <Link
                        to="/about"
                        className="gh-glass inline-flex min-h-[44px] items-center rounded-[6px] px-3.5 py-2 text-sm font-semibold text-[var(--gh-accent)] hover:bg-[var(--gh-bg-soft)]"
                      >
                        {isKn ? 'ಸ್ಥಾಪಕರ ಪುಟ ನೋಡಿ (/about)' : 'Preview /about Page'}
                      </Link>
                    </div>
                  </SurfaceCard>
                </section>

                <FounderPhase9Controls
                  onStepUpRequired={async () => {
                    await performStepUpReauth();
                    return true;
                  }}
                />
              </div>
            ) : null}

            {adminTab === 'audit' ? (
              <section className="space-y-3">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {isKn ? 'ಭದ್ರತೆ ಮತ್ತು ಆಡಳಿತ ಆಡಿಟ್ ದಾಖಲೆ' : 'Security & Governance Audit Trail'}
                </h2>
                <DataTable
                  caption={isKn ? 'ಆಡಿಟ್ ದಾಖಲೆಗಳು' : 'Audit Logs'}
                  rows={auditLogs}
                  rowKey={(a) => a.id}
                  emptyLabel={isKn ? 'ಇನ್ನೂ ಆಡಿಟ್ ದಾಖಲೆಗಳಿಲ್ಲ' : 'No audit logs yet'}
                  columns={[
                    {
                      key: 'action',
                      header: isKn ? 'ಕ್ರಿಯೆ' : 'Action',
                      render: (a) => <span className="font-mono text-xs">{a.action}</span>,
                    },
                    {
                      key: 'tenant',
                      header: isKn ? 'ಸಂಸ್ಥೆ' : 'Tenant',
                      render: (a) => <span className="font-mono text-xs">{a.tenantId}</span>,
                    },
                    {
                      key: 'actor',
                      header: isKn ? 'ಪಾತ್ರ' : 'Actor Role',
                      render: (a) => humanizeRole(a.actorRole, locale),
                    },
                    {
                      key: 'entity',
                      header: isKn ? 'ಘಟಕ' : 'Entity',
                      render: (a) => `${a.entityType}:${a.entityId.slice(0, 12)}`,
                    },
                    {
                      key: 'time',
                      header: isKn ? 'ಸಮಯ' : 'Timestamp',
                      render: (a) => formatIndiaDate(a.createdAt, locale),
                    },
                  ]}
                />
              </section>
            ) : null}
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
