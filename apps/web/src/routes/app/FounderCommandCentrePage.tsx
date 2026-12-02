import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Activity, Building2, ShieldCheck } from 'lucide-react';
import {
  Button,
  DataTable,
  InputField,
  LoadingState,
  StatusIndicator,
  SurfaceCard,
  useToast,
  type NavItem,
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest, ClientApiError, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';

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

export default function FounderCommandCentrePage() {
  const { csrfToken, refreshAuth } = useAuth();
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

  const loadAdminConsole = useCallback(async () => {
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
        err instanceof ClientApiError ? err.message : 'Unable to load Founder Command Centre.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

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
          err instanceof ClientApiError ? err.message : 'Unable to load Founder Command Centre.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
      pushToast({ title: `Tenant ${tenant.name} -> ${nextStatus}`, tone: 'verified' });
      await loadAdminConsole();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to update tenant status',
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
      pushToast({ title: `User ${target.displayName} -> ${nextStatus}`, tone: 'verified' });
      await loadAdminConsole();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to update user status',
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
        err instanceof ClientApiError
          ? `${err.code}: ${err.message}`
          : 'Support summary lookup failed.',
      );
    }
  }

  const navItems: NavItem[] = [
    {
      to: '/app/admin',
      label: 'Command Centre',
      icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
    {
      to: '/app?manage=1',
      label: 'Workspaces',
      icon: <Building2 className="h-5 w-5" aria-hidden="true" />,
    },
  ];

  return (
    <AuthenticatedShell roleLabel="Founder Command Centre" navItems={navItems}>
      <div className="space-y-8">
        <div className="border-b border-[rgba(198,164,119,0.28)] pb-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#C6A477]">
            Privileged Platform Governance
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#F1EDE6]">
            Founder Command Centre
          </h1>
          <p className="mt-2 text-[15px] text-[#b9babd]">
            Live Cloudflare D1 telemetry and audited platform administration. Zero fabricated
            metrics or unrestricted private tenant reads.
          </p>
        </div>

        {loading || !overview ? (
          <LoadingState label="Loading platform governance telemetry" />
        ) : loadError ? (
          <StatusIndicator tone="critical" label={loadError} />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <SurfaceCard elevated>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#C6A477]">
                  Businesses
                </p>
                <p className="text-xs text-[#929395]">Live D1 count</p>
                <p className="pt-2 font-display text-3xl font-semibold tabular-nums text-[#F1EDE6]">
                  {overview.registeredBusinesses}
                </p>
              </SurfaceCard>
              <SurfaceCard elevated>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#C6A477]">
                  Active Tenants
                </p>
                <p className="text-xs text-[#929395]">Live D1 count</p>
                <p className="pt-2 font-display text-3xl font-semibold tabular-nums text-[#F1EDE6]">
                  {overview.activeBusinesses}
                </p>
              </SurfaceCard>
              <SurfaceCard elevated>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#C6A477]">
                  Users
                </p>
                <p className="text-xs text-[#929395]">Live D1 count</p>
                <p className="pt-2 font-display text-3xl font-semibold tabular-nums text-[#F1EDE6]">
                  {overview.registeredUsers}
                </p>
              </SurfaceCard>
              <SurfaceCard elevated>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#C6A477]">
                  Active Sessions
                </p>
                <p className="text-xs text-[#929395]">Live D1 count</p>
                <p className="pt-2 font-display text-3xl font-semibold tabular-nums text-[#F1EDE6]">
                  {overview.activeSessions}
                </p>
              </SurfaceCard>
              <SurfaceCard elevated>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#C6A477]">
                  Audit Events
                </p>
                <p className="text-xs text-[#929395]">{overview.environment}</p>
                <p className="pt-2 font-display text-3xl font-semibold tabular-nums text-[#C6A477]">
                  {overview.totalAuditEvents}
                </p>
              </SurfaceCard>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[rgba(241,237,230,0.16)] bg-[#17181B] px-5 py-4 text-sm">
              <Activity className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
              <span>D1 Database: {overview.databaseStatus}</span>
              <span aria-hidden="true">·</span>
              <span>Storage Adapter: {overview.storageMode}</span>
              <span aria-hidden="true">·</span>
              <span>Build: {overview.appVersion}</span>
            </div>

            <section className="space-y-3">
              <h2 className="font-display text-2xl font-semibold text-[#F1EDE6]">
                Registered Construction Businesses
              </h2>
              <DataTable
                caption="Platform Tenants"
                rows={tenants}
                rowKey={(t) => t.id}
                emptyLabel="No businesses registered yet"
                columns={[
                  {
                    key: 'id',
                    header: 'Tenant ID',
                    render: (t) => <span className="font-mono text-xs">{t.id}</span>,
                  },
                  { key: 'name', header: 'Name', render: (t) => t.name },
                  { key: 'city', header: 'City', render: (t) => t.city },
                  { key: 'members', header: 'Members', render: (t) => t.memberCount },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (t) => (
                      <StatusIndicator
                        tone={t.status === 'active' ? 'verified' : 'critical'}
                        label={`${t.status} (v${t.version})`}
                      />
                    ),
                  },
                  {
                    key: 'action',
                    header: 'Governance',
                    render: (t) => (
                      <Button
                        type="button"
                        size="md"
                        variant={t.status === 'active' ? 'danger' : 'secondary'}
                        onClick={() => void handleToggleTenantStatus(t)}
                      >
                        {t.status === 'active' ? 'Suspend' : 'Reactivate'}
                      </Button>
                    ),
                  },
                ]}
              />
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-2xl font-semibold text-[#F1EDE6]">Platform Users</h2>
              <DataTable
                caption="Platform Users"
                rows={users}
                rowKey={(u) => u.id}
                emptyLabel="No users"
                columns={[
                  { key: 'name', header: 'Name', render: (u) => u.displayName },
                  { key: 'email', header: 'Email', render: (u) => u.email ?? '—' },
                  { key: 'passkeys', header: 'Passkeys', render: (u) => u.passkeyCount },
                  {
                    key: 'role',
                    header: 'Scope',
                    render: (u) => (u.isPlatformAdmin ? 'Founder Admin' : 'Workspace User'),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (u) => (
                      <StatusIndicator
                        tone={u.status === 'active' ? 'verified' : 'critical'}
                        label={u.status}
                      />
                    ),
                  },
                  {
                    key: 'action',
                    header: 'Moderation',
                    render: (u) =>
                      u.isPlatformAdmin ? (
                        <span className="text-xs text-[#929395]">Protected</span>
                      ) : (
                        <Button
                          type="button"
                          size="md"
                          variant={u.status === 'active' ? 'danger' : 'secondary'}
                          onClick={() => void handleToggleUserStatus(u)}
                        >
                          {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                        </Button>
                      ),
                  },
                ]}
              />
            </section>

            <SurfaceCard elevated>
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  Tenant Support Summary Inspection
                </h2>
                <p className="text-sm text-[#929395]">
                  Strictly gated by tenant-owner support_access_grants. Fails closed with 403
                  SUPPORT_GRANT_REQUIRED otherwise.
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
                      label="Target Tenant ID"
                      placeholder="ten_..."
                      value={supportTenantId}
                      onChange={(e) => setSupportTenantId(e.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" variant="secondary">
                    Inspect Support Summary
                  </Button>
                </div>
                {supportError ? (
                  <p role="alert" className="text-sm font-medium text-[#ff9393]">
                    {supportError}
                  </p>
                ) : null}
                {supportSummary ? (
                  <div className="rounded-[6px] border border-[#3D7A5A] bg-[#101113] p-4 text-sm text-[#F1EDE6]">
                    Grant <span className="font-mono">{supportSummary.grantId}</span> (
                    {supportSummary.scope}) · {supportSummary.tenant?.name} ·{' '}
                    {supportSummary.projectCount} projects
                  </div>
                ) : null}
              </form>
            </SurfaceCard>

            <section className="space-y-3">
              <h2 className="font-display text-2xl font-semibold text-[#F1EDE6]">
                Recent Security & Governance Audit Trail
              </h2>
              <DataTable
                caption="Audit Logs"
                rows={auditLogs}
                rowKey={(a) => a.id}
                emptyLabel="No audit logs yet"
                columns={[
                  {
                    key: 'action',
                    header: 'Action',
                    render: (a) => <span className="font-mono text-xs">{a.action}</span>,
                  },
                  {
                    key: 'tenant',
                    header: 'Tenant',
                    render: (a) => <span className="font-mono text-xs">{a.tenantId}</span>,
                  },
                  { key: 'actor', header: 'Actor Role', render: (a) => a.actorRole },
                  {
                    key: 'entity',
                    header: 'Entity',
                    render: (a) => `${a.entityType}:${a.entityId.slice(0, 12)}`,
                  },
                  {
                    key: 'time',
                    header: 'Timestamp',
                    render: (a) => new Date(a.createdAt).toLocaleString(),
                  },
                ]}
              />
            </section>

            <SurfaceCard>
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  Planned Founder Capabilities (Phases 3–11)
                </h2>
                <p className="text-sm text-[#929395]">
                  Explicitly unimplemented in Phase 2 — never mocked with placeholder charts.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 pt-4 text-sm text-[#b9babd] sm:grid-cols-2">
                <p>• Subscription tier pricing & trial billing controls</p>
                <p>• Hosting quota telemetry & automated D1 snapshot status</p>
                <p>• Feature flags & tenant cohort announcements</p>
                <p>• System maintenance banner & release governance</p>
              </div>
            </SurfaceCard>
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
