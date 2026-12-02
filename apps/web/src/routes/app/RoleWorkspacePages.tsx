import { useEffect, useState } from 'react';
import { Hammer, HardHat, Home, Package, ShieldCheck, Wallet } from 'lucide-react';
import {
  DataTable,
  EmptyState,
  LoadingState,
  MoneyAmount,
  StatusIndicator,
  SurfaceCard,
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest, ClientApiError } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';

const projectSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  nameKn: z.string().nullable(),
  siteAddress: z.string(),
  city: z.string(),
  status: z.string(),
  estimatedCostPaise: z.number().optional(),
});

const projectsResponseSchema = z.object({
  projects: z.array(projectSchema),
});

function useAssignedProjects() {
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<z.infer<typeof projectSchema>[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void apiRequest('/api/v1/projects', projectsResponseSchema)
      .then((res) => {
        if (!active) return;
        setProjects(res.data.projects);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ClientApiError ? err.message : 'Unable to load assigned projects.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { loading, projects, error };
}

export function CustomerWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects();

  return (
    <AuthenticatedShell
      roleLabel={t.shells.roles.customer}
      navItems={[
        {
          to: '/app/customer',
          label: locale === 'kn' ? 'ನನ್ನ ಮನೆ' : 'My Home Project',
          icon: <Home className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <div className="border-b border-[rgba(198,164,119,0.24)] pb-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#C6A477]">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಮನೆ ಮಾಲೀಕರ ಪಾರದರ್ಶಕ ವೀಕ್ಷಣೆ' : 'Homeowner Project View'}
          </h1>
          <p className="mt-2 text-[15px] text-[#b9babd]">
            {locale === 'kn'
              ? 'ನಿಮ್ಮ ನಿರ್ಮಾಣ ಸೈಟ್ ವಿವರಗಳು ಮತ್ತು ಗೌಪ್ಯತೆ-ರಕ್ಷಿತ ಪ್ರವೇಶ.'
              : 'Your assigned home construction projects with strict homeowner privacy boundaries.'}
          </p>
        </div>

        <div className="flex items-start gap-3 rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4 text-sm text-[#b9babd]">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C6A477]" aria-hidden="true" />
          <span>
            {locale === 'kn'
              ? 'ಗುತ್ತಿಗೆದಾರರ ಆಂತರಿಕ ವೆಚ್ಚ, ಲಾಭಾಂಶ ಮತ್ತು ಕಾರ್ಮಿಕರ ವೇತನ ವಿವರಗಳನ್ನು ಗ್ರಾಹಕರ ಖಾತೆಗೆ ಸರ್ವರ್ ಹಂತದಲ್ಲೇ ತಡೆಹಿಡಿಯಲಾಗಿದೆ.'
              : 'Contractor internal costings, profit margins, and worker wages are excluded at the API DTO boundary for homeowner accounts.'}
          </span>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : projects.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಯಾವುದೇ ನಿಯೋಜಿತ ಸೈಟ್ ಇಲ್ಲ' : 'No projects assigned yet'}
            description={
              locale === 'kn'
                ? 'ನಿಮ್ಮ ಗುತ್ತಿಗೆದಾರರು ನಿಮ್ಮನ್ನು ಯೋಜನೆಗೆ ಸೇರಿಸಿದಾಗ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.'
                : 'Your contractor will assign your home project to this workspace.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {projects.map((proj) => (
              <SurfaceCard key={proj.id} elevated>
                <div className="space-y-1">
                  <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                    {proj.name}
                  </h2>
                  <p className="font-mono text-xs text-[#C6A477]">{proj.code}</p>
                </div>
                <div className="space-y-3 pt-3 text-sm text-[#b9babd]">
                  <p>
                    {proj.siteAddress}, {proj.city}
                  </p>
                  <StatusIndicator tone="bronze" label={proj.status} />
                </div>
              </SurfaceCard>
            ))}
          </div>
        )}
      </div>
    </AuthenticatedShell>
  );
}

export function WorkerWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects();

  return (
    <AuthenticatedShell
      roleLabel={t.shells.roles.worker}
      navItems={[
        {
          to: '/app/worker',
          label: locale === 'kn' ? 'ನನ್ನ ಕೆಲಸ' : 'My Work',
          icon: <Hammer className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <div className="border-b border-[rgba(198,164,119,0.24)] pb-5">
          <p className="text-sm font-medium text-[#C6A477]">{activeMembership?.tenantName ?? ''}</p>
          <h1 className="font-display text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಸೈಟ್ ಕಾರ್ಮಿಕರ ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'Site Worker View'}
          </h1>
          <p className="mt-1 text-base text-[#b9babd]">
            {locale === 'kn'
              ? 'ನಿಮ್ಮ ನಿಯೋಜಿತ ನಿರ್ಮಾಣ ಸೈಟ್ ವಿವರಗಳು.'
              : 'Assigned construction sites for daily attendance and tasks.'}
          </p>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : projects.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ನಿಯೋಜಿತ ಸೈಟ್ ಇಲ್ಲ' : 'No assigned sites'}
            description={
              locale === 'kn'
                ? 'ನಿಮ್ಮ ಮೇಲ್ವಿಚಾರಕರು ಸೈಟ್ ನಿಯೋಜಿಸಿದಾಗ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.'
                : 'Assigned job sites will appear here once your contractor assigns you.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {projects.map((p) => (
              <div
                key={p.id}
                className="flex min-h-[88px] flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[#C6A477] bg-[#242528] p-5"
              >
                <div>
                  <h2 className="text-xl font-semibold text-[#F1EDE6]">{p.name}</h2>
                  <p className="mt-1 text-base text-[#b9babd]">
                    {p.siteAddress}, {p.city}
                  </p>
                </div>
                <StatusIndicator tone="verified" label={p.status} />
              </div>
            ))}
          </div>
        )}
      </div>
    </AuthenticatedShell>
  );
}

export function SupervisorWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects();

  return (
    <AuthenticatedShell
      roleLabel={t.shells.roles.supervisor}
      navItems={[
        {
          to: '/app/supervisor',
          label: t.shells.sites,
          icon: <HardHat className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <div className="border-b border-[rgba(198,164,119,0.24)] pb-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#C6A477]">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಣೆ' : 'Site Supervision Workspace'}
          </h1>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <DataTable
            caption="Supervised Projects"
            rows={projects}
            rowKey={(p) => p.id}
            emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ನಿಯೋಜಿತ ಸೈಟ್ ಇಲ್ಲ' : 'No assigned sites'}
            columns={[
              {
                key: 'code',
                header: 'Code',
                render: (p) => <span className="font-mono">{p.code}</span>,
              },
              { key: 'name', header: 'Project', render: (p) => p.name },
              { key: 'addr', header: 'Site Address', render: (p) => `${p.siteAddress}, ${p.city}` },
              {
                key: 'status',
                header: 'Status',
                render: (p) => <StatusIndicator tone="bronze" label={p.status} />,
              },
            ]}
          />
        )}
      </div>
    </AuthenticatedShell>
  );
}

export function SupplierWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects();

  return (
    <AuthenticatedShell
      roleLabel={t.shells.roles.supplier}
      navItems={[
        {
          to: '/app/supplier',
          label: locale === 'kn' ? 'ವಿತರಣಾ ತಾಣಗಳು' : 'Delivery Sites',
          icon: <Package className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <div className="border-b border-[rgba(198,164,119,0.24)] pb-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#C6A477]">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಸರಬರಾಜು ಮತ್ತು ವಿತರಣೆ' : 'Supplier Delivery Portal'}
          </h1>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <DataTable
            caption="Delivery Destinations"
            rows={projects}
            rowKey={(p) => p.id}
            emptyLabel="No assigned delivery destinations"
            columns={[
              { key: 'name', header: 'Site', render: (p) => p.name },
              {
                key: 'addr',
                header: 'Delivery Address',
                render: (p) => `${p.siteAddress}, ${p.city}`,
              },
              {
                key: 'status',
                header: 'Site Status',
                render: (p) => <StatusIndicator tone="neutral" label={p.status} />,
              },
            ]}
          />
        )}
      </div>
    </AuthenticatedShell>
  );
}

export function AccountantWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects();

  return (
    <AuthenticatedShell
      roleLabel={t.shells.roles.accountant}
      navItems={[
        {
          to: '/app/accountant',
          label: t.shells.finance,
          icon: <Wallet className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <div className="border-b border-[rgba(198,164,119,0.24)] pb-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#C6A477]">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಲೆಕ್ಕಪತ್ರ ಮತ್ತು ಬಜೆಟ್ ನಿಯಂತ್ರಣ' : 'Accounting & Budget Register'}
          </h1>
          <p className="mt-2 text-[15px] text-[#b9babd]">
            {locale === 'kn'
              ? 'ಎಲ್ಲಾ ಮೊತ್ತಗಳನ್ನು ಪೂರ್ಣಾಂಕ ಪೈಸೆಯಲ್ಲಿ ಸಂಗ್ರಹಿಸಲಾಗಿದೆ. ವೆಚ್ಚ ಲೆಡ್ಜರ್ ಹಂತ 5 ರಲ್ಲಿ ಸಕ್ರಿಯಗೊಳ್ಳುತ್ತದೆ.'
              : 'Project budget baselines stored as exact integer paise. Double-entry expense posting begins in Phase 5.'}
          </p>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <DataTable
            caption="Project Budgets"
            rows={projects}
            rowKey={(p) => p.id}
            emptyLabel="No project budgets"
            columns={[
              {
                key: 'code',
                header: 'Code',
                render: (p) => <span className="font-mono">{p.code}</span>,
              },
              { key: 'name', header: 'Project', render: (p) => p.name },
              {
                key: 'estimate',
                header: 'Estimated Baseline',
                align: 'right',
                render: (p) =>
                  typeof p.estimatedCostPaise === 'number' ? (
                    <MoneyAmount paise={p.estimatedCostPaise} />
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (p) => <StatusIndicator tone="bronze" label={p.status} />,
              },
            ]}
          />
        )}
      </div>
    </AuthenticatedShell>
  );
}
