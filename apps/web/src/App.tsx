import { Component, lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { LazyMotion, MotionConfig } from 'motion/react';
import { LoadingState, ToastProvider } from '@gahariel/ui';
import { AuthProvider, useAuth } from './state/AuthContext.js';
import { PreferencesProvider, usePreferences } from './state/PreferencesContext.js';
import PublicLandingPage from './routes/PublicLandingPage.js';
import ProductionBlockedPage from './routes/shells/ProductionBlockedPage.js';
import { RequireAuth, RequirePlatformAdmin, RequireRole } from './routes/app/AppShellGuards.js';
import {
  isChunkLoadError,
  reloadOnStaleChunkOnce,
  routeLoaders,
} from './lib/routePrefetch.js';

const CONTRACTOR_ROLES = ['contractor_owner', 'contractor_manager', 'contractor_admin'] as const;
const BILLING_ROLES = ['contractor_owner', 'contractor_manager', 'contractor_admin', 'accountant'] as const;
const EXPORT_ROLES = [
  'contractor_owner',
  'contractor_manager',
  'contractor_admin',
  'accountant',
  'customer',
] as const;

const loadMotionFeatures = () => import('motion/react').then((mod) => mod.domAnimation);

// Statically gated at build time so Vite excludes dev preview shells & fixtures from production bundles
const DEV_PREVIEWS_BUNDLED =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_PREVIEWS === 'true';

// Route-level code splitting: heavy/role workspaces never load on landing startup
const SystemStatusPage = lazy(routeLoaders.systemStatus);
const PublicBusinessProfilePage = lazy(routeLoaders.publicBusinessProfile);
const FounderVisionPage = lazy(routeLoaders.founderVision);
const InstallGuidePage = lazy(routeLoaders.installGuide);

// Phase 2 Auth & Onboarding Routes
const LoginPage = lazy(routeLoaders.login);
const RegisterPage = lazy(routeLoaders.register);
const RecoverPage = lazy(routeLoaders.recover);
const FounderSetupPage = lazy(routeLoaders.founderSetup);
const InviteAcceptPage = lazy(routeLoaders.inviteAccept);
const AccessDeniedPage = lazy(() =>
  routeLoaders.securityPages().then((m) => ({ default: m.AccessDeniedPage })),
);
const SessionExpiredPage = lazy(() =>
  routeLoaders.securityPages().then((m) => ({ default: m.SessionExpiredPage })),
);

// Phase 2 Authenticated Role Workspaces & Isolated Founder Command Centre
const WorkspaceHubPage = lazy(routeLoaders.workspaceHub);
const ContractorWorkspacePage = lazy(routeLoaders.contractorWorkspace);
const ContractorCustomersPage = lazy(routeLoaders.contractorCustomers);
const ContractorTeamAccessPage = lazy(routeLoaders.contractorTeam);
const ContractorProjectDetailPage = lazy(routeLoaders.contractorProjectDetail);
const ContractorQuotesPage = lazy(() =>
  routeLoaders.contractorQuotesContracts().then((m) => ({
    default: m.ContractorQuotesPage,
  })),
);
const ContractorContractsPage = lazy(() =>
  routeLoaders.contractorQuotesContracts().then((m) => ({
    default: m.ContractorContractsPage,
  })),
);
const ContractorExpensesPage = lazy(() =>
  routeLoaders.contractorExpensesPayments().then((m) => ({
    default: m.ContractorExpensesPage,
  })),
);
const ContractorPaymentsPage = lazy(() =>
  routeLoaders.contractorExpensesPayments().then((m) => ({
    default: m.ContractorPaymentsPage,
  })),
);
const ContractorLabourPage = lazy(routeLoaders.contractorLabour);
const ContractorScopeLockPage = lazy(routeLoaders.contractorScopeLock);
const ContractorProfitGuardPage = lazy(routeLoaders.contractorProfitGuard);
const ProjectIntelligencePage = lazy(routeLoaders.projectIntelligence);
const BuildingPassportPage = lazy(routeLoaders.buildingPassport);
const ContractorLeadConnectPage = lazy(routeLoaders.contractorLeadConnect);
const NotificationsPage = lazy(routeLoaders.notifications);
const SecuritySettingsPage = lazy(routeLoaders.securitySettings);
const UserProfileSettingsPage = lazy(routeLoaders.userProfileSettings);

/** Passkeys & recovery codes are platform-admin only; normal users land on Profile & Settings. */
function SecuritySettingsRoute() {
  const { user } = useAuth();
  if (user?.isPlatformAdmin) {
    return <SecuritySettingsPage />;
  }
  return <Navigate to="/app/profile" replace />;
}
const CommercialPrivacyHubPage = lazy(routeLoaders.commercialPrivacyHub);
const DocumentExportCentrePage = lazy(routeLoaders.documentExportCentre);
const CustomerWorkspacePage = lazy(() =>
  routeLoaders.customerWorkspaces().then((m) => ({ default: m.CustomerHomePage })),
);
const CustomerProjectDetailPage = lazy(() =>
  routeLoaders.customerWorkspaces().then((m) => ({
    default: m.CustomerProjectDetailPage,
  })),
);
const CustomerPaymentsPage = lazy(() =>
  routeLoaders.customerWorkspaces().then((m) => ({
    default: m.CustomerPaymentsPage,
  })),
);
const VoiceOSPage = lazy(() =>
  routeLoaders.voiceOs().then((m) => ({ default: m.VoiceOSPage })),
);
const SaturdayAccountsPage = lazy(() =>
  routeLoaders.saturdayAccounts().then((m) => ({ default: m.SaturdayAccountsPage })),
);
const WorkerWorkspacePage = lazy(() =>
  routeLoaders.roleWorkspaces().then((m) => ({ default: m.WorkerWorkspacePage })),
);
const SupervisorWorkspacePage = lazy(() =>
  routeLoaders.roleWorkspaces().then((m) => ({
    default: m.SupervisorWorkspacePage,
  })),
);
const SupplierWorkspacePage = lazy(() =>
  routeLoaders.roleWorkspaces().then((m) => ({ default: m.SupplierWorkspacePage })),
);
const AccountantWorkspacePage = lazy(() =>
  routeLoaders.roleWorkspaces().then((m) => ({
    default: m.AccountantWorkspacePage,
  })),
);
const FounderCommandCentrePage = lazy(routeLoaders.founderCommandCentre);

// Development-only preview shells (strictly excluded from production bundles)
const ContractorShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() => import('./routes/shells/ContractorShell.js'))
  : ProductionBlockedPage;
const ContractorSimplifiedShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() => import('./routes/shells/ContractorSimplifiedShell.js'))
  : ProductionBlockedPage;
const CustomerShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() => import('./routes/shells/CustomerShell.js'))
  : ProductionBlockedPage;
const WorkerShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() =>
      import('./routes/shells/EcosystemRoleShells.js').then((m) => ({ default: m.WorkerShell })),
    )
  : ProductionBlockedPage;
const SupervisorShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() =>
      import('./routes/shells/EcosystemRoleShells.js').then((m) => ({
        default: m.SupervisorShell,
      })),
    )
  : ProductionBlockedPage;
const SupplierShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() =>
      import('./routes/shells/EcosystemRoleShells.js').then((m) => ({ default: m.SupplierShell })),
    )
  : ProductionBlockedPage;
const AccountantShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() =>
      import('./routes/shells/EcosystemRoleShells.js').then((m) => ({
        default: m.AccountantShell,
      })),
    )
  : ProductionBlockedPage;
const PlatformAdminShell = DEV_PREVIEWS_BUNDLED
  ? lazy(() =>
      import('./routes/shells/EcosystemRoleShells.js').then((m) => ({
        default: m.PlatformAdminShell,
      })),
    )
  : ProductionBlockedPage;

class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; isChunkError: boolean }
> {
  override state = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, isChunkError: isChunkLoadError(error) };
  }

  override componentDidCatch(error: unknown) {
    if (isChunkLoadError(error)) {
      reloadOnStaleChunkOnce();
    }
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--gh-bg)] p-6 text-[var(--gh-ink)]">
        <div className="w-full max-w-md rounded-[12px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-6 shadow-sm">
          <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
            Gahariel
          </p>
          <h1 className="mt-2 font-serif text-xl font-semibold text-[var(--gh-ink)]">
            {this.state.isChunkError
              ? 'A newer version is ready'
              : 'This page could not finish loading'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--gh-ink-soft)]">
            {this.state.isChunkError
              ? 'Gahariel updated in the background. Reload once to fetch the latest workspace bundle.'
              : 'Please reload the page to restore your workspace view cleanly.'}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[#B3482C] px-4 py-2 text-sm font-semibold text-[#FAF7F2] hover:bg-[#9A3C23]"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-4 py-2 text-sm font-medium text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
            >
              Go Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function RouteFallback() {
  const { t } = usePreferences();
  const location = useLocation();
  if (location.pathname.startsWith('/app')) {
    return (
      <div className="flex min-h-screen bg-[var(--gh-bg)] text-[var(--gh-ink)]">
        <aside className="hidden lg:flex lg:w-68 lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--gh-hairline)] lg:bg-[var(--gh-surface)] lg:p-6">
          <div className="h-6 w-28 animate-pulse rounded bg-[var(--gh-surface-strong)]" />
          <div className="mt-8 space-y-3">
            <div className="h-10 rounded-[6px] bg-[var(--gh-bg-soft)]" />
            <div className="h-10 rounded-[6px] bg-[var(--gh-bg-soft)]" />
            <div className="h-10 rounded-[6px] bg-[var(--gh-bg-soft)]" />
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="h-16 border-b border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-6" />
          <main className="mx-auto w-full max-w-6xl space-y-6 p-6">
            <LoadingState label={t.statusPage.loadingLabel} />
          </main>
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--gh-bg)] p-6">
      <div className="w-full max-w-md">
        <LoadingState label={t.statusPage.loadingLabel} />
      </div>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<PublicLandingPage />} />
        <Route path="/about" element={<FounderVisionPage />} />
        <Route path="/b/:tenantSlug" element={<PublicBusinessProfilePage />} />
        <Route path="/install" element={<InstallGuidePage />} />

        {/* Auth & Onboarding */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/founder-login" element={<LoginPage founderPortal />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/recover" element={<RecoverPage />} />
        <Route path="/founder-setup" element={<FounderSetupPage />} />
        <Route path="/invite/:token" element={<InviteAcceptPage />} />
        <Route path="/access-denied" element={<AccessDeniedPage />} />
        <Route path="/session-expired" element={<SessionExpiredPage />} />

        {/* Authenticated Workspaces */}
        <Route element={<RequireAuth />}>
          <Route path="/app" element={<WorkspaceHubPage />} />
          <Route path="/app/hub" element={<WorkspaceHubPage />} />
          <Route path="/app/notifications" element={<NotificationsPage />} />
          <Route path="/app/security" element={<SecuritySettingsRoute />} />
          <Route path="/app/profile" element={<UserProfileSettingsPage />} />

          <Route element={<RequireRole allowedRoles={CONTRACTOR_ROLES} />}>
            <Route path="/app/contractor" element={<ContractorWorkspacePage />} />
            <Route path="/app/contractor/simple" element={<ContractorWorkspacePage simpleMode />} />
            <Route path="/app/contractor/voice" element={<VoiceOSPage />} />
            <Route path="/app/contractor/accounts" element={<SaturdayAccountsPage />} />
            <Route path="/app/contractor/customers" element={<ContractorCustomersPage />} />
            <Route
              path="/app/contractor/customers/:customerId"
              element={<ContractorCustomersPage />}
            />
            <Route
              path="/app/contractor/projects/:projectId"
              element={<ContractorProjectDetailPage />}
            />
            <Route path="/app/contractor/quotes" element={<ContractorQuotesPage />} />
            <Route path="/app/contractor/quotes/:quoteId" element={<ContractorQuotesPage />} />
            <Route path="/app/contractor/contracts" element={<ContractorContractsPage />} />
            <Route
              path="/app/contractor/contracts/:contractId"
              element={<ContractorContractsPage />}
            />
            <Route path="/app/contractor/expenses" element={<ContractorExpensesPage />} />
            <Route path="/app/contractor/payments" element={<ContractorPaymentsPage />} />
            <Route path="/app/contractor/labour" element={<ContractorLabourPage />} />
            <Route path="/app/contractor/scopelock" element={<ContractorScopeLockPage />} />
            <Route path="/app/contractor/scopelock/:crId" element={<ContractorScopeLockPage />} />
            <Route
              path="/app/contractor/projects/:projectId/scopelock"
              element={<ContractorScopeLockPage />}
            />
            <Route path="/app/contractor/profitguard" element={<ContractorProfitGuardPage />} />
            <Route
              path="/app/contractor/projects/:projectId/profitguard"
              element={<ContractorProfitGuardPage />}
            />
            <Route
              path="/app/contractor/projects/:projectId/intelligence"
              element={<ProjectIntelligencePage />}
            />
            <Route
              path="/app/contractor/projects/:projectId/passport"
              element={<BuildingPassportPage />}
            />
            <Route path="/app/contractor/leads" element={<ContractorLeadConnectPage />} />
            <Route path="/app/contractor/team" element={<ContractorTeamAccessPage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={['customer']} />}>
            <Route path="/app/customer" element={<CustomerWorkspacePage />} />
            <Route path="/app/customer/projects" element={<CustomerProjectDetailPage />} />
            <Route
              path="/app/customer/projects/:projectId"
              element={<CustomerProjectDetailPage />}
            />
            <Route path="/app/customer/payments" element={<CustomerPaymentsPage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={['worker_subcontractor']} />}>
            <Route path="/app/worker" element={<WorkerWorkspacePage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={['supervisor_engineer']} />}>
            <Route path="/app/supervisor" element={<SupervisorWorkspacePage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={['supplier']} />}>
            <Route path="/app/supplier" element={<SupplierWorkspacePage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={['accountant']} />}>
            <Route path="/app/accountant" element={<AccountantWorkspacePage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={BILLING_ROLES} />}>
            <Route path="/app/commercial-privacy" element={<CommercialPrivacyHubPage />} />
            <Route path="/app/billing" element={<CommercialPrivacyHubPage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={EXPORT_ROLES} />}>
            <Route path="/app/exports" element={<DocumentExportCentrePage />} />
          </Route>
        </Route>

        {/* Isolated Founder Command Centre */}
        <Route element={<RequirePlatformAdmin />}>
          <Route path="/app/admin" element={<FounderCommandCentrePage />} />
          <Route path="/app/admin/security" element={<SecuritySettingsPage />} />
          <Route path="/app/admin/system-status" element={<SystemStatusPage />} />
          <Route path="/system-status" element={<SystemStatusPage />} />
        </Route>

        {/* Dev Previews (dev-only) */}
        <Route path="/preview/contractor" element={<ContractorShell />} />
        <Route path="/preview/contractor-simple" element={<ContractorSimplifiedShell />} />
        <Route path="/preview/customer" element={<CustomerShell />} />
        <Route path="/preview/worker" element={<WorkerShell />} />
        <Route path="/preview/supervisor" element={<SupervisorShell />} />
        <Route path="/preview/supplier" element={<SupplierShell />} />
        <Route path="/preview/accountant" element={<AccountantShell />} />
        <Route path="/preview/admin" element={<PlatformAdminShell />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

function LocalizedToastShell() {
  const { locale, t } = usePreferences();
  return (
    <ToastProvider dismissLabel={t.meta.dismissNotification} locale={locale}>
      <BrowserRouter>
        <RouteErrorBoundary>
          <AppRoutes />
        </RouteErrorBoundary>
      </BrowserRouter>
    </ToastProvider>
  );
}

export default function App() {
  return (
    <LazyMotion features={loadMotionFeatures}>
      <MotionConfig reducedMotion="user">
        <PreferencesProvider>
          <AuthProvider>
            <LocalizedToastShell />
          </AuthProvider>
        </PreferencesProvider>
      </MotionConfig>
    </LazyMotion>
  );
}
