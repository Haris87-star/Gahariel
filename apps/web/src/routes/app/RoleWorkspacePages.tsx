import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FileText,
  Hammer,
  HardHat,
  Home,
  IndianRupee,
  Mic,
  Package,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  DataTable,
  EmptyState,
  LoadingState,
  MoneyAmount,
  StatusIndicator,
  SurfaceCard,
} from '@nirmaan/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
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

function useAssignedProjects(locale: 'kn' | 'en') {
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
        setError(
          localizeApiError(
            err,
            locale,
            'Unable to load assigned projects.',
            'ನಿಯೋಜಿತ ಸೈಟ್‌ಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
          ),
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  return { loading, projects, error };
}

export function CustomerWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects(locale);

  const homeownerSections = [
    {
      icon: <Camera className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />,
      title: locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋಗಳು' : 'Project Photographs',
      note:
        locale === 'kn'
          ? 'ಗುತ್ತಿಗೆದಾರರು ಹಂಚಿಕೊಳ್ಳುವ ದಿನದ ಸೈಟ್ ಚಿತ್ರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
          : 'Site progress photographs shared by your builder will appear here.',
    },
    {
      icon: <CheckCircle2 className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />,
      title:
        locale === 'kn' ? 'ನಿರ್ಮಾಣ ಹಂತಗಳು ಮತ್ತು ಮುಂದಿನ ಕೆಲಸ' : 'Milestones, Progress & Upcoming Work',
      note:
        locale === 'kn'
          ? 'ಮುಗಿದ ಹಂತಗಳು ಹಾಗೂ ಮುಂದಿನ ವಾರದ ಚಟುವಟಿಕೆಗಳು.'
          : 'Completed stages and scheduled upcoming activities.',
    },
    {
      icon: <FileText className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />,
      title:
        locale === 'kn'
          ? 'ಬಾಕಿ ಮತ್ತು ಒಪ್ಪಿದ ಕೆಲಸ ಬದಲಾವಣೆಗಳು'
          : 'Pending Decisions & Approved Work Changes',
      note:
        locale === 'kn'
          ? 'ದರ ಹಾಗೂ ಅಳತೆ ಬದಲಾವಣೆಗಳಿಗೆ ನಿಮ್ಮ ಅನುಮೋದನೆ ಅಗತ್ಯ.'
          : 'Review any change request carefully before approving new terms.',
    },
    {
      icon: <IndianRupee className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />,
      title:
        locale === 'kn'
          ? 'ಪಾವತಿ ಪಾರದರ್ಶಕತೆ ಮತ್ತು ದಾಖಲೆಗಳು'
          : 'Payment Clarity, Documents & Building Passport',
      note:
        locale === 'kn'
          ? 'ಒಪ್ಪಂದದ ಮೊತ್ತ, ಪಾವತಿಸಿದ ಹಣ ಮತ್ತು ಮನೆಯ ದಾಖಲೆಗಳು.'
          : 'Agreed payments, digital receipts, warranties, and handover dossier.',
    },
  ];

  return (
    <AuthenticatedShell
      roleLabel={t.shells.roles.customer}
      navItems={[
        {
          to: '/app/customer',
          label: locale === 'kn' ? 'ನನ್ನ ಮನೆ' : 'My Home',
          icon: <Home className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-8">
        <div className="border-b border-[rgba(198,164,119,0.22)] pb-5">
          <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6] sm:text-4xl">
            {locale === 'kn' ? 'ನಿಮ್ಮ ಮನೆ ನಿರ್ಮಾಣದ ಸಂಪೂರ್ಣ ನೋಟ' : 'Your Home Construction Dossier'}
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] text-[#b9babd]">
            {locale === 'kn'
              ? 'ಮನೆಯ ಪ್ರಗತಿ, ಕೆಲಸದ ಬದಲಾವಣೆ ಒಪ್ಪಿಗೆಗಳು ಮತ್ತು ಪಾವತಿ ವಿವರಗಳನ್ನು ಇಲ್ಲಿ ಪಾರದರ್ಶಕವಾಗಿ ನೋಡಿ.'
              : 'Follow site progress, review work-change approvals, and track your payments cleanly.'}
          </p>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : projects.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಇನ್ನೂ ಮನೆ ಸೈಟ್ ಜೋಡಿಸಿಲ್ಲ' : 'No home project assigned yet'}
            description={
              locale === 'kn'
                ? 'ನಿಮ್ಮ ಗುತ್ತಿಗೆದಾರರು ಸೈಟ್ ಜೋಡಿಸಿದ ತಕ್ಷಣ ವಿವರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                : 'Your builder will link your home project to this account shortly.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {projects.map((proj) => {
              const s = humanizeStatus(proj.status, locale);
              return (
                <SurfaceCard key={proj.id} elevated>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-[#C6A477]">{proj.code}</p>
                      <h2 className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                        {proj.name}
                      </h2>
                    </div>
                    <StatusIndicator tone={s.tone} label={s.label} />
                  </div>
                  <p className="mt-3 text-sm text-[#b9babd]">
                    {proj.siteAddress}, {proj.city}
                  </p>
                </SurfaceCard>
              );
            })}
          </div>
        )}

        {/* Homeowner Focus Priorities (Distinct From Contractor Accounting Console) */}
        <section className="divide-y divide-[rgba(198,164,119,0.16)] border-y border-[rgba(198,164,119,0.16)]">
          {homeownerSections.map((sec) => (
            <div key={sec.title} className="flex items-start gap-4 py-4">
              <div className="mt-0.5 shrink-0">{sec.icon}</div>
              <div>
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">{sec.title}</h2>
                <p className="mt-1 text-sm text-[#929395]">{sec.note}</p>
              </div>
            </div>
          ))}
        </section>

        <div className="flex items-start gap-3 border-l-2 border-[#C6A477] pl-4 text-sm text-[#929395]">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C6A477]" aria-hidden="true" />
          <span>
            {locale === 'kn'
              ? 'ನಿಮ್ಮ ಮನೆಗೆ ಸಂಬಂಧಿಸಿದ ಪ್ರಗತಿ, ಒಪ್ಪಿಗೆ ಮತ್ತು ಪಾವತಿ ಮಾಹಿತಿ ಮಾತ್ರ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ. ಗುತ್ತಿಗೆದಾರರ ಆಂತರಿಕ ಖರ್ಚು ಗೌಪ್ಯವಾಗಿರುತ್ತದೆ.'
              : 'Only records shared for your home appear here. Your builder’s internal vendor purchases remain private.'}
          </span>
        </div>
      </div>
    </AuthenticatedShell>
  );
}

export function WorkerWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects(locale);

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
        <div className="border-b border-[rgba(198,164,119,0.22)] pb-4">
          <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಇಂದಿನ ಕೆಲಸ ಮತ್ತು ಹಾಜರಾತಿ' : 'Assigned Site & Wages'}
          </h1>
        </div>

        {/* Large Mobile-First Operational Focus Tiles */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-h-[80px] items-center gap-3 rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4">
            <Mic className="h-6 w-6 shrink-0 text-[#C6A477]" aria-hidden="true" />
            <span className="text-sm font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ಸೂಚನೆ ಕೇಳಿ' : 'Spoken instructions'}
            </span>
          </div>
          <div className="flex min-h-[80px] items-center gap-3 rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4">
            <IndianRupee className="h-6 w-6 shrink-0 text-[#C6A477]" aria-hidden="true" />
            <span className="text-sm font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ನನ್ನ ಕೂಲಿ' : 'My wage balance'}
            </span>
          </div>
          <div className="flex min-h-[80px] items-center gap-3 rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4">
            <Package className="h-6 w-6 shrink-0 text-[#C6A477]" aria-hidden="true" />
            <span className="text-sm font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಕೇಳಿ' : 'Material request'}
            </span>
          </div>
          <div className="flex min-h-[80px] items-center gap-3 rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4">
            <Camera className="h-6 w-6 shrink-0 text-[#C6A477]" aria-hidden="true" />
            <span className="text-sm font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ಕೆಲಸದ ಫೋಟೋ' : 'Photo updates'}
            </span>
          </div>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : projects.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ನಿಯೋಜಿತ ಸೈಟ್ ಇಲ್ಲ' : 'No assigned sites yet'}
            description={
              locale === 'kn'
                ? 'ನಿಮ್ಮ ಮೇಲ್ವಿಚಾರಕರು ಸೈಟ್ ನಿಯೋಜಿಸಿದಾಗ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.'
                : 'Assigned job sites will appear here once your contractor links your account.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {projects.map((p) => {
              const s = humanizeStatus(p.status, locale);
              return (
                <div
                  key={p.id}
                  className="flex min-h-[88px] flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[#C6A477] bg-[#17181B] p-5"
                >
                  <div>
                    <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                      {p.name}
                    </h2>
                    <p className="mt-1 text-base text-[#b9babd]">
                      {p.siteAddress}, {p.city}
                    </p>
                  </div>
                  <StatusIndicator tone={s.tone} label={s.label} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AuthenticatedShell>
  );
}

export function SupervisorWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects(locale);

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
        <div className="border-b border-[rgba(198,164,119,0.22)] pb-5">
          <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಣೆ' : 'Site Supervision'}
          </h1>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ಮೇಲ್ವಿಚಾರಣಾ ಸೈಟ್‌ಗಳು' : 'Supervised Projects'}
            rows={projects}
            rowKey={(p) => p.id}
            emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ನಿಯೋಜಿತ ಸೈಟ್ ಇಲ್ಲ' : 'No assigned sites'}
            columns={[
              {
                key: 'code',
                header: locale === 'kn' ? 'ಕೋಡ್' : 'Code',
                render: (p) => <span className="font-mono">{p.code}</span>,
              },
              { key: 'name', header: locale === 'kn' ? 'ಸೈಟ್' : 'Site', render: (p) => p.name },
              {
                key: 'addr',
                header: locale === 'kn' ? 'ಸ್ಥಳ' : 'Location',
                render: (p) => `${p.siteAddress}, ${p.city}`,
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (p) => {
                  const s = humanizeStatus(p.status, locale);
                  return <StatusIndicator tone={s.tone} label={s.label} />;
                },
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
  const { loading, projects, error } = useAssignedProjects(locale);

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
        <div className="border-b border-[rgba(198,164,119,0.22)] pb-5">
          <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಸರಬರಾಜು ಮತ್ತು ವಿತರಣೆ' : 'Supplier Delivery Portal'}
          </h1>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ವಿತರಣಾ ತಾಣಗಳು' : 'Delivery Destinations'}
            rows={projects}
            rowKey={(p) => p.id}
            emptyLabel={
              locale === 'kn' ? 'ನಿಯೋಜಿತ ವಿತರಣಾ ತಾಣಗಳಿಲ್ಲ' : 'No assigned delivery destinations'
            }
            columns={[
              { key: 'name', header: locale === 'kn' ? 'ಸೈಟ್' : 'Site', render: (p) => p.name },
              {
                key: 'addr',
                header: locale === 'kn' ? 'ವಿತರಣಾ ವಿಳಾಸ' : 'Delivery Address',
                render: (p) => `${p.siteAddress}, ${p.city}`,
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸೈಟ್ ಸ್ಥಿತಿ' : 'Site Status',
                render: (p) => {
                  const s = humanizeStatus(p.status, locale);
                  return <StatusIndicator tone={s.tone} label={s.label} />;
                },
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
  const { loading, projects, error } = useAssignedProjects(locale);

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
        <div className="border-b border-[rgba(198,164,119,0.22)] pb-5">
          <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಲೆಕ್ಕಪತ್ರ ಮತ್ತು ಬಜೆಟ್ ನಿಯಂತ್ರಣ' : 'Accounting & Budget Register'}
          </h1>
          <p className="mt-2 text-[15px] text-[#b9babd]">
            {locale === 'kn'
              ? 'ಎಲ್ಲಾ ಮೊತ್ತಗಳನ್ನು ನಿಖರ ರೂಪಾಯಿ ಲೆಕ್ಕದಲ್ಲಿ ದಾಖಲಿಸಲಾಗಿದೆ.'
              : 'All figures compute strictly in exact paise without rounding drift.'}
          </p>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ಯೋಜನಾ ಬಜೆಟ್' : 'Project Budgets'}
            rows={projects}
            rowKey={(p) => p.id}
            emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ಯೋಜನಾ ಬಜೆಟ್ ಇಲ್ಲ' : 'No project budgets'}
            columns={[
              {
                key: 'code',
                header: locale === 'kn' ? 'ಕೋಡ್' : 'Code',
                render: (p) => <span className="font-mono">{p.code}</span>,
              },
              { key: 'name', header: locale === 'kn' ? 'ಸೈಟ್' : 'Project', render: (p) => p.name },
              {
                key: 'estimate',
                header: locale === 'kn' ? 'ಅಂದಾಜು ವೆಚ್ಚ' : 'Estimated Baseline',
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
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (p) => {
                  const s = humanizeStatus(p.status, locale);
                  return <StatusIndicator tone={s.tone} label={s.label} />;
                },
              },
            ]}
          />
        )}
      </div>
    </AuthenticatedShell>
  );
}
