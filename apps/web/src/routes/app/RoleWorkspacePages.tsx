import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FileText,
  Hammer,
  HardHat,
  Home,
  IndianRupee,
  Package,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  Button,
  DataTable,
  EmptyState,
  InputField,
  LoadingState,
  MoneyAmount,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { RoleWorkspaceBanner } from '../../components/ReferenceBDossier.js';
import { QuickSiteCameraModal } from '../../components/SiteCameraCapture.js';
import { apiRequest, clearApiCache } from '../../lib/apiClient.js';
import { EXPENSE_CATEGORIES, labelFromCatalog } from '../../lib/moneyInput.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { CHANGE_TYPES } from './ContractorScopeLockPage.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import {
  SupplierWorkspaceContent,
  SupervisorWorkspaceContent,
  WorkerWorkspaceContent,
} from './Phase6RoleWorkspaces.js';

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

const customerCrSchema = z.object({
  id: z.string(),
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

export function CustomerWorkspacePage() {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const { loading, projects, error } = useAssignedProjects(locale);
  const [customerCrs, setCustomerCrs] = useState<z.infer<typeof customerCrSchema>[]>([]);
  const [crComment, setCrComment] = useState('');
  const [actingCrId, setActingCrId] = useState<string | null>(null);

  async function refreshCustomerCrs() {
    try {
      const res = await apiRequest(
        '/api/v1/change-requests',
        z.object({ changeRequests: z.array(customerCrSchema) }),
      );
      setCustomerCrs(res.data.changeRequests);
    } catch {
      // Handled gracefully when no active change requests are shared yet
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => refreshCustomerCrs());
  }, []);

  async function handleCustomerDecision(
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
      await refreshCustomerCrs();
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

  const homeownerSections = [
    {
      icon: <Camera className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />,
      title: locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋಗಳು' : 'Project Photographs',
      note:
        locale === 'kn'
          ? 'ಗುತ್ತಿಗೆದಾರರು ಹಂಚಿಕೊಳ್ಳುವ ದಿನದ ಸೈಟ್ ಚಿತ್ರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
          : 'Site progress photographs shared by your builder will appear here.',
    },
    {
      icon: <CheckCircle2 className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />,
      title:
        locale === 'kn' ? 'ನಿರ್ಮಾಣ ಹಂತಗಳು ಮತ್ತು ಮುಂದಿನ ಕೆಲಸ' : 'Milestones, Progress & Upcoming Work',
      note:
        locale === 'kn'
          ? 'ಮುಗಿದ ಹಂತಗಳು ಹಾಗೂ ಮುಂದಿನ ವಾರದ ಚಟುವಟಿಕೆಗಳು.'
          : 'Completed stages and scheduled upcoming activities.',
    },
    {
      icon: <FileText className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />,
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
      icon: <IndianRupee className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />,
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
        <div className="border-b border-[var(--gh-hairline)] pb-5">
          <p className="text-xs font-semibold tracking-widest text-[var(--gh-accent)] uppercase">
            {activeMembership?.tenantName ?? ''}
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[var(--gh-ink)] sm:text-4xl">
            {locale === 'kn' ? 'ನಿಮ್ಮ ಮನೆ ನಿರ್ಮಾಣದ ಸಂಪೂರ್ಣ ನೋಟ' : 'Your Home Construction Dossier'}
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] text-[var(--gh-ink-soft)]">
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
                      <p className="font-mono text-xs text-[var(--gh-accent)]">{proj.code}</p>
                      <h2 className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                        {proj.name}
                      </h2>
                    </div>
                    <StatusIndicator tone={s.tone} label={s.label} />
                  </div>
                  <p className="mt-3 text-sm text-[var(--gh-ink-soft)]">
                    {proj.siteAddress}, {proj.city}
                  </p>
                </SurfaceCard>
              );
            })}
          </div>
        )}

        {/* Customer ScopeLock Work-Change Review & Approval Section */}
        <section className="space-y-4" aria-labelledby="customer-scopelock-heading">
          <h2
            id="customer-scopelock-heading"
            className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]"
          >
            {locale === 'kn'
              ? 'ಕೆಲಸದ ಬದಲಾವಣೆ ಪರಿಶೀಲನೆ (ಸ್ಕೋಪ್‌ಲಾಕ್)'
              : 'Work Change Approvals (ScopeLock)'}
          </h2>
          {customerCrs.length === 0 ? (
            <SurfaceCard>
              <p className="text-sm text-[var(--gh-ink-muted)]">
                {locale === 'kn'
                  ? 'ಪ್ರಸ್ತುತ ನಿಮ್ಮ ಅನುಮೋದನೆಗೆ ಯಾವುದೇ ಕೆಲಸದ ಬದಲಾವಣೆ ವಿನಂತಿಗಳಿಲ್ಲ.'
                  : 'No work change requests have been sent for your review yet.'}
              </p>
            </SurfaceCard>
          ) : (
            <div className="space-y-4">
              {customerCrs.map((cr) => {
                const st = humanizeStatus(cr.state, locale);
                const typeLabel =
                  CHANGE_TYPES.find((c) => c.value === cr.changeType)?.[locale] ?? cr.changeType;
                return (
                  <SurfaceCard key={cr.id} elevated={cr.state === 'contractor_approved'}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs text-[var(--gh-accent)]">
                          {cr.crNumber} · {typeLabel}
                        </p>
                        <h3 className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                          {cr.title}
                        </h3>
                        <p className="mt-1 text-sm text-[var(--gh-ink-soft)]">{cr.description}</p>
                      </div>
                      <div className="text-right">
                        <StatusIndicator tone={st.tone} label={st.label} />
                        <p className="mt-2 font-editorial text-2xl font-bold text-[var(--gh-ink)]">
                          <MoneyAmount paise={cr.netCustomerDeltaPaise} showSign />
                        </p>
                        <p className="text-xs text-[var(--gh-ink-muted)]">
                          {locale === 'kn'
                            ? `ಕಾಲಾವಧಿ ಬದಲಾವಣೆ: ${cr.scheduleImpactDays} ದಿನ`
                            : `Schedule impact: ${cr.scheduleImpactDays} days`}
                        </p>
                      </div>
                    </div>

                    {cr.recoverableMaterialCreditPaise > 0 || cr.nonRecoverableMaterialPaise > 0 ? (
                      <p className="mt-3 text-xs text-[var(--gh-ink-soft)]">
                        {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಮರುಪಡೆಯುವಿಕೆ ಕ್ರೆಡಿಟ್:' : 'Material recovery credit:'}{' '}
                        <MoneyAmount paise={cr.recoverableMaterialCreditPaise} /> ·{' '}
                        {locale === 'kn' ? 'ಮರುಪಡೆಯಲಾಗದ ಸಾಮಗ್ರಿ:' : 'Non-recoverable:'}{' '}
                        <MoneyAmount paise={cr.nonRecoverableMaterialPaise} />
                      </p>
                    ) : null}

                    {cr.state === 'contractor_approved' ? (
                      <div className="mt-4 space-y-3 border-t border-[var(--gh-hairline)] pt-4">
                        {!cr.isBaseVersionCurrent ? (
                          <StatusIndicator
                            tone="attention"
                            label={
                              locale === 'kn'
                                ? 'ಒಪ್ಪಂದ ಆವೃತ್ತಿ ನವೀಕರಿಸಲಾಗಿದೆ — ಗುತ್ತಿಗೆದಾರರು ರೀಬೇಸ್ ಮಾಡಿದ ನಂತರ ಅನುಮೋದಿಸಿ.'
                                : 'Agreement updated recently — ask your contractor to rebase before approval.'
                            }
                          />
                        ) : null}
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
                            loading={actingCrId === cr.id}
                            disabled={!isOnline || !cr.isBaseVersionCurrent}
                            onClick={() => void handleCustomerDecision(cr, 'customer_approved')}
                          >
                            {locale === 'kn' ? 'ಬದಲಾವಣೆಗೆ ಒಪ್ಪಿಗೆ ನೀಡಿ' : 'Approve Work Change'}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            loading={actingCrId === cr.id}
                            disabled={!isOnline}
                            onClick={() =>
                              void handleCustomerDecision(cr, 'clarification_requested')
                            }
                          >
                            {locale === 'kn' ? 'ಸ್ಪಷ್ಟನೆ ಕೇಳಿ' : 'Ask Clarification'}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            loading={actingCrId === cr.id}
                            disabled={!isOnline}
                            onClick={() => void handleCustomerDecision(cr, 'disputed')}
                          >
                            {locale === 'kn' ? 'ವಿವಾದ ದಾಖಲಿಸಿ' : 'Raise Dispute'}
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            loading={actingCrId === cr.id}
                            disabled={!isOnline}
                            onClick={() => void handleCustomerDecision(cr, 'rejected')}
                          >
                            {locale === 'kn' ? 'ನಿರಾಕರಿಸಿ' : 'Decline'}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </SurfaceCard>
                );
              })}
            </div>
          )}
        </section>

        {/* Homeowner Focus Priorities (Distinct From Contractor Accounting Console) */}
        <section className="divide-y divide-[rgba(198,164,119,0.16)] border-y border-[var(--gh-hairline)]">
          {homeownerSections.map((sec) => (
            <div key={sec.title} className="flex items-start gap-4 py-4">
              <div className="mt-0.5 shrink-0">{sec.icon}</div>
              <div>
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">{sec.title}</h2>
                <p className="mt-1 text-sm text-[var(--gh-ink-muted)]">{sec.note}</p>
              </div>
            </div>
          ))}
        </section>

        <div className="flex items-start gap-3 border-l-2 border-[var(--gh-accent)] pl-4 text-sm text-[var(--gh-ink-muted)]">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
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
  const { activeMembership, csrfToken } = useAuth();
  const { locale, t } = usePreferences();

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
        <RoleWorkspaceBanner
          eyebrow={activeMembership?.tenantName ?? t.shells.roles.worker}
          title={locale === 'kn' ? 'ಇಂದಿನ ಕೆಲಸ, ಶಿಫ್ಟ್ ಮತ್ತು ಕೂಲಿ' : 'My Shifts, Leave & Wages'}
          subtitle={
            locale === 'kn'
              ? 'ನಿಮ್ಮ ನಿಯೋಜಿತ ಸೈಟ್, ದೈನಂದಿನ ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ಪಾವತಿ ವಿವರಗಳು.'
              : 'Your assigned site schedule, daily attendance, and verified wage ledger.'
          }
          imageSrc="/images/sunlit/crew-inspection.webp"
        />

        <WorkerWorkspaceContent
          locale={locale}
          csrfToken={csrfToken}
          loadingLabel={t.statusPage.loadingLabel}
        />
      </div>
    </AuthenticatedShell>
  );
}

export function SupervisorWorkspacePage() {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const { loading, projects, error } = useAssignedProjects(locale);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraProjectId, setCameraProjectId] = useState<string | undefined>(undefined);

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
        <RoleWorkspaceBanner
          eyebrow={activeMembership?.tenantName ?? t.shells.roles.supervisor}
          title={locale === 'kn' ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಣೆ' : 'Field Site Supervision'}
          subtitle={
            locale === 'kn'
              ? 'ದೈನಂದಿನ ಪ್ರಗತಿ, ಸಾಮಗ್ರಿ ವಿನಂತಿ ಮತ್ತು ವಿತರಣೆ ದೃಢೀಕರಣ.'
              : 'Daily site reporting, material requisitions, and delivery verification.'
          }
          imageSrc="/images/sunlit/crew-inspection.webp"
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <>
            <SupervisorWorkspaceContent locale={locale} csrfToken={csrfToken} projects={projects} />

            <section className="space-y-3">
              <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಮೇಲ್ವಿಚಾರಣಾ ಸೈಟ್‌ಗಳು' : 'Supervised Projects'}
              </h2>
              <div className="space-y-2.5 md:hidden">
                {projects.length === 0 ? (
                  <p className="text-sm text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಯಾವುದೇ ನಿಯೋಜಿತ ಸೈಟ್ ಇಲ್ಲ' : 'No assigned sites'}
                  </p>
                ) : (
                  projects.map((p) => {
                    const s = humanizeStatus(p.status, locale);
                    return (
                      <div
                        key={p.id}
                        className="flex flex-col gap-2.5 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs text-[var(--gh-accent)]">{p.code}</p>
                            <p className="font-semibold text-[var(--gh-ink)]">{p.name}</p>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {p.siteAddress}, {p.city}
                            </p>
                          </div>
                          <StatusIndicator tone={s.tone} label={s.label} />
                        </div>
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="md"
                            variant="secondary"
                            leftIcon={
                              <Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                            }
                            onClick={() => {
                              setCameraProjectId(p.id);
                              setCameraModalOpen(true);
                            }}
                          >
                            {locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Take Site Photo'}
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <div className="hidden md:block">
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
                    {
                      key: 'name',
                      header: locale === 'kn' ? 'ಸೈಟ್' : 'Site',
                      render: (p) => p.name,
                    },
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
                    {
                      key: 'camera',
                      header: locale === 'kn' ? 'ಕ್ಯಾಮೆರಾ' : 'Photo',
                      align: 'right',
                      render: (p) => (
                        <Button
                          type="button"
                          size="md"
                          variant="secondary"
                          leftIcon={
                            <Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                          }
                          onClick={() => {
                            setCameraProjectId(p.id);
                            setCameraModalOpen(true);
                          }}
                        >
                          {locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Take Site Photo'}
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            </section>
          </>
        )}
      </div>
      <QuickSiteCameraModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        projects={projects.map((p) => ({ id: p.id, code: p.code, name: p.name }))}
        initialProjectId={cameraProjectId}
        defaultCategory="daily_progress"
        allowedCategories={['daily_progress', 'delivery_challan', 'expense_bill', 'site_cover']}
        csrfToken={csrfToken}
        locale={locale}
        onUploaded={() => {
          clearApiCache();
          pushToast({
            title: 'Site update photo uploaded',
            titleKn: 'ಸೈಟ್ ಪ್ರಗತಿ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ',
            tone: 'verified',
          });
        }}
      />
    </AuthenticatedShell>
  );
}

export function SupplierWorkspacePage() {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, t } = usePreferences();

  return (
    <AuthenticatedShell
      roleLabel={t.shells.roles.supplier}
      navItems={[
        {
          to: '/app/supplier',
          label: locale === 'kn' ? 'ಖರೀದಿ ಆದೇಶಗಳು' : 'Purchase Orders',
          icon: <Package className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <RoleWorkspaceBanner
          eyebrow={activeMembership?.tenantName ?? t.shells.roles.supplier}
          title={locale === 'kn' ? 'ಸರಬರಾಜು ಮತ್ತು ವಿತರಣೆ' : 'Supplier & Procurement Portal'}
          subtitle={
            locale === 'kn'
              ? 'ಖರೀದಿ ಆದೇಶಗಳು, ಚಲನ್ ರವಾನೆ ಮತ್ತು ವಿತರಣೆ ದಾಖಲೆಗಳು.'
              : 'Track purchase orders, submit delivery challans, and verify site receipts.'
          }
          imageSrc="/images/sunlit/materials-yard.webp"
        />

        <SupplierWorkspaceContent
          locale={locale}
          csrfToken={csrfToken}
          loadingLabel={t.statusPage.loadingLabel}
        />
      </div>
    </AuthenticatedShell>
  );
}

const accountantDashboardSchema = z.object({
  summary: z.object({
    agreedContractValuePaise: z.number(),
    paymentsReceivedPaise: z.number(),
    outstandingCustomerBalancePaise: z.number(),
    expensesIncurredPaise: z.number(),
    expensesPaidPaise: z.number(),
    expensesUnpaidPaise: z.number(),
    wagesEarnedPaise: z.number(),
    outstandingWagesPaise: z.number(),
    netOperatingCashMovementPaise: z.number(),
  }),
  sites: z.array(
    z.object({
      id: z.string(),
      outstandingCustomerBalancePaise: z.number(),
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
});

export function AccountantWorkspacePage() {
  const { activeMembership } = useAuth();
  const { locale, t } = usePreferences();
  const { loading, projects, error } = useAssignedProjects(locale);
  const [ledger, setLedger] = useState<z.infer<typeof accountantDashboardSchema> | null>(null);

  useEffect(() => {
    let active = true;
    void apiRequest('/api/v1/contractor/dashboard', accountantDashboardSchema)
      .then((res) => {
        if (active) setLedger(res.data);
      })
      .catch(() => {
        // Fallback to project budgets table if dashboard scope is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const siteBalanceMap = new Map(
    ledger?.sites.map((s) => [s.id, s.outstandingCustomerBalancePaise]) ?? [],
  );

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
        <RoleWorkspaceBanner
          eyebrow={activeMembership?.tenantName ?? t.shells.roles.accountant}
          title={locale === 'kn' ? 'ಲೆಕ್ಕಪತ್ರ ಮತ್ತು ಬಜೆಟ್ ನಿಯಂತ್ರಣ' : 'Accounting & Traceable Ledger'}
          subtitle={
            locale === 'kn'
              ? 'ಎಲ್ಲಾ ಮೊತ್ತಗಳನ್ನು ನಿಖರ ರೂಪಾಯಿ-ಪೈಸೆ ಲೆಕ್ಕದಲ್ಲಿ ಮತ್ತು ಸ್ಪಷ್ಟ ವೆಚ್ಚ-ಪಾವತಿ ದಾಖಲೆಗಳಲ್ಲಿ ಪರಿಶೀಲಿಸಿ.'
              : 'Traceable integer-paise register across project baselines, incurred expenses, wages, and verified receipts.'
          }
          imageSrc="/images/sunlit/materials-yard.webp"
        />

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <>
            {ledger ? (
              <div className="grid grid-cols-2 gap-px border border-[var(--gh-hairline)] bg-[rgba(198,164,119,0.16)] sm:grid-cols-3 lg:grid-cols-6">
                <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                  <p className="text-[11px] font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ' : 'Agreed Contracts'}
                  </p>
                  <MoneyAmount
                    paise={ledger.summary.agreedContractValuePaise}
                    className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]"
                  />
                </div>
                <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                  <p className="text-[11px] font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ದೃಢೀಕೃತ ಸ್ವೀಕೃತಿ' : 'Payments Received'}
                  </p>
                  <MoneyAmount
                    paise={ledger.summary.paymentsReceivedPaise}
                    className="mt-1 font-editorial text-xl font-bold text-[#1E6B47]"
                  />
                </div>
                <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                  <p className="text-[11px] font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ' : 'Customer Receivable'}
                  </p>
                  <MoneyAmount
                    paise={ledger.summary.outstandingCustomerBalancePaise}
                    className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]"
                  />
                </div>
                <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                  <p className="text-[11px] font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಒಟ್ಟು ಖರ್ಚು' : 'Expenses Incurred'}
                  </p>
                  <MoneyAmount
                    paise={ledger.summary.expensesIncurredPaise}
                    className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]"
                  />
                  <p className="text-[11px] text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಬಾಕಿ:' : 'Unpaid:'}{' '}
                    <MoneyAmount paise={ledger.summary.expensesUnpaidPaise} />
                  </p>
                </div>
                <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                  <p className="text-[11px] font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಬಾಕಿ ಕೂಲಿ' : 'Wages Payable'}
                  </p>
                  <MoneyAmount
                    paise={ledger.summary.outstandingWagesPaise}
                    className="mt-1 font-editorial text-xl font-bold text-[#8C5610]"
                  />
                </div>
                <div className="bg-[var(--gh-bg)] px-3.5 py-4">
                  <p className="text-[11px] font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ನಿವ್ವಳ ನಗದು ಚಲನೆ' : 'Net Cash Movement'}
                  </p>
                  <MoneyAmount
                    paise={ledger.summary.netOperatingCashMovementPaise}
                    showSign
                    className="mt-1 font-editorial text-xl font-bold text-[var(--gh-ink)]"
                  />
                </div>
              </div>
            ) : null}

            {/* Project Budgets — Mobile Cards + Desktop Table */}
            <section className="space-y-3">
              <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಯೋಜನಾ ಬಜೆಟ್ ಮತ್ತು ಬಾಕಿ' : 'Project Budgets & Receivables'}
              </h2>
              <div className="space-y-2.5 md:hidden">
                {projects.map((p) => {
                  const s = humanizeStatus(p.status, locale);
                  const bal = siteBalanceMap.get(p.id);
                  return (
                    <SurfaceCard key={p.id}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-xs text-[var(--gh-accent)]">{p.code}</p>
                          <p className="font-semibold text-[var(--gh-ink)]">{p.name}</p>
                        </div>
                        <StatusIndicator tone={s.tone} label={s.label} />
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-[var(--gh-hairline)] pt-2 text-xs">
                        <span className="text-[var(--gh-ink-muted)]">
                          {locale === 'kn' ? 'ಅಂದಾಜು:' : 'Baseline:'}{' '}
                          <strong className="text-[var(--gh-ink)]">
                            {typeof p.estimatedCostPaise === 'number' ? (
                              <MoneyAmount paise={p.estimatedCostPaise} />
                            ) : (
                              '—'
                            )}
                          </strong>
                        </span>
                        {typeof bal === 'number' ? (
                          <span className="text-[var(--gh-ink-muted)]">
                            {locale === 'kn' ? 'ಬಾಕಿ:' : 'Due:'}{' '}
                            <strong className="text-[var(--gh-ink)]">
                              <MoneyAmount paise={bal} />
                            </strong>
                          </span>
                        ) : null}
                      </div>
                    </SurfaceCard>
                  );
                })}
              </div>
              <div className="hidden md:block">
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
                    {
                      key: 'name',
                      header: locale === 'kn' ? 'ಸೈಟ್' : 'Project',
                      render: (p) => p.name,
                    },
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
                      key: 'due',
                      header: locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ' : 'Customer Balance',
                      align: 'right',
                      render: (p) => {
                        const bal = siteBalanceMap.get(p.id);
                        return typeof bal === 'number' ? <MoneyAmount paise={bal} /> : '—';
                      },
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
              </div>
            </section>

            {/* Traceable Recent Expenses & Payments */}
            {ledger ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <SurfaceCard>
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಇತ್ತೀಚಿನ ಖರ್ಚು ದಾಖಲೆಗಳು' : 'Recent Expense Entries'}
                  </h2>
                  {ledger.recentExpenses.length === 0 ? (
                    <p className="pt-3 text-sm text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಇನ್ನೂ ಖರ್ಚುಗಳನ್ನು ನಮೂದಿಸಿಲ್ಲ.' : 'No expenses recorded yet.'}
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-[var(--gh-hairline)] text-sm">
                      {ledger.recentExpenses.map((e) => (
                        <li key={e.id} className="flex items-start justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <p className="font-medium text-[var(--gh-ink)]">{e.description}</p>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {labelFromCatalog(EXPENSE_CATEGORIES, e.category, locale)} ·{' '}
                              {e.projectName ?? (locale === 'kn' ? 'ಸಾಮಾನ್ಯ' : 'Overhead')} ·{' '}
                              {formatIndiaDate(e.expenseDate, locale)}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <MoneyAmount
                              paise={e.totalPaise}
                              className="font-semibold text-[var(--gh-ink)]"
                            />
                            <p className="text-[11px] text-[var(--gh-ink-muted)]">
                              {humanizeStatus(e.paymentState, locale).label}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </SurfaceCard>

                <SurfaceCard>
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಇತ್ತೀಚಿನ ಪಾವತಿ ಸ್ವೀಕೃತಿಗಳು' : 'Recent Payment Receipts'}
                  </h2>
                  {ledger.recentPayments.length === 0 ? (
                    <p className="pt-3 text-sm text-[var(--gh-ink-muted)]">
                      {locale === 'kn' ? 'ಇನ್ನೂ ಪಾವತಿ ದಾಖಲೆಗಳಿಲ್ಲ.' : 'No payment receipts yet.'}
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-[var(--gh-hairline)] text-sm">
                      {ledger.recentPayments.map((pay) => {
                        const st = humanizeStatus(pay.status, locale);
                        return (
                          <li
                            key={pay.id}
                            className="flex items-start justify-between gap-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-[var(--gh-ink)]">{pay.projectName}</p>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {pay.method.toUpperCase()} ·{' '}
                                {formatIndiaDate(pay.receivedAt, locale)}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <MoneyAmount
                                paise={pay.amountPaise}
                                className="font-semibold text-[var(--gh-ink)]"
                              />
                              <div className="mt-0.5">
                                <StatusIndicator tone={st.tone} label={st.label} />
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </SurfaceCard>
              </div>
            ) : null}
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
