import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { LazyMotion, MotionConfig } from 'motion/react';
import { LoadingState, ToastProvider } from '@gahariel/ui';
import { AuthProvider, useAuth } from './state/AuthContext.js';
import { PreferencesProvider, usePreferences } from './state/PreferencesContext.js';
import PublicLandingPage from './routes/PublicLandingPage.js';
import ProductionBlockedPage from './routes/shells/ProductionBlockedPage.js';
import { RequireAuth, RequirePlatformAdmin, RequireRole } from './routes/app/AppShellGuards.js';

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
const SystemStatusPage = lazy(() => import('./routes/SystemStatusPage.js'));
const PublicBusinessProfilePage = lazy(() => import('./routes/PublicBusinessProfilePage.js'));
const FounderVisionPage = lazy(() => import('./routes/FounderVisionPage.js'));
const InstallGuidePage = lazy(() => import('./routes/InstallGuidePage.js'));

// Phase 2 Auth & Onboarding Routes
const LoginPage = lazy(() => import('./routes/auth/LoginPage.js'));
const RegisterPage = lazy(() => import('./routes/auth/RegisterPage.js'));
const RecoverPage = lazy(() => import('./routes/auth/RecoverPage.js'));
const FounderSetupPage = lazy(() => import('./routes/auth/FounderSetupPage.js'));
const InviteAcceptPage = lazy(() => import('./routes/auth/InviteAcceptPage.js'));
const AccessDeniedPage = lazy(() =>
  import('./routes/auth/SecurityPages.js').then((m) => ({ default: m.AccessDeniedPage })),
);
const SessionExpiredPage = lazy(() =>
  import('./routes/auth/SecurityPages.js').then((m) => ({ default: m.SessionExpiredPage })),
);

// Phase 2 Authenticated Role Workspaces & Isolated Founder Command Centre
const WorkspaceHubPage = lazy(() => import('./routes/app/WorkspaceHubPage.js'));
const ContractorWorkspacePage = lazy(() => import('./routes/app/ContractorWorkspacePage.js'));
const ContractorCustomersPage = lazy(() => import('./routes/app/ContractorCustomersPage.js'));
const ContractorProjectDetailPage = lazy(
  () => import('./routes/app/ContractorProjectDetailPage.js'),
);
const ContractorQuotesPage = lazy(() =>
  import('./routes/app/ContractorQuotesContractsPage.js').then((m) => ({
    default: m.ContractorQuotesPage,
  })),
);
const ContractorContractsPage = lazy(() =>
  import('./routes/app/ContractorQuotesContractsPage.js').then((m) => ({
    default: m.ContractorContractsPage,
  })),
);
const ContractorExpensesPage = lazy(() =>
  import('./routes/app/ContractorExpensesPaymentsPage.js').then((m) => ({
    default: m.ContractorExpensesPage,
  })),
);
const ContractorPaymentsPage = lazy(() =>
  import('./routes/app/ContractorExpensesPaymentsPage.js').then((m) => ({
    default: m.ContractorPaymentsPage,
  })),
);
const ContractorLabourPage = lazy(() => import('./routes/app/ContractorLabourPage.js'));
const ContractorScopeLockPage = lazy(() => import('./routes/app/ContractorScopeLockPage.js'));
const ContractorProfitGuardPage = lazy(() => import('./routes/app/ContractorProfitGuardPage.js'));
const ProjectIntelligencePage = lazy(() => import('./routes/app/ProjectIntelligencePage.js'));
const BuildingPassportPage = lazy(() => import('./routes/app/BuildingPassportPage.js'));
const ContractorLeadConnectPage = lazy(() => import('./routes/app/ContractorLeadConnectPage.js'));
const NotificationsPage = lazy(() => import('./routes/app/NotificationsPage.js'));
const SecuritySettingsPage = lazy(() => import('./routes/app/SecuritySettingsPage.js'));
const UserProfileSettingsPage = lazy(() => import('./routes/app/UserProfileSettingsPage.js'));

/** Passkeys & recovery codes are platform-admin only; normal users land on Profile & Settings. */
function SecuritySettingsRoute() {
  const { user } = useAuth();
  if (user?.isPlatformAdmin) {
    return <SecuritySettingsPage />;
  }
  return <Navigate to="/app/profile" replace />;
}
const CommercialPrivacyHubPage = lazy(() => import('./routes/app/CommercialPrivacyHubPage.js'));
const DocumentExportCentrePage = lazy(() => import('./routes/app/DocumentExportCentrePage.js'));
const CustomerWorkspacePage = lazy(() =>
  import('./routes/app/CustomerWorkspacePages.js').then((m) => ({ default: m.CustomerHomePage })),
);
const CustomerProjectDetailPage = lazy(() =>
  import('./routes/app/CustomerWorkspacePages.js').then((m) => ({
    default: m.CustomerProjectDetailPage,
  })),
);
const CustomerPaymentsPage = lazy(() =>
  import('./routes/app/CustomerWorkspacePages.js').then((m) => ({
    default: m.CustomerPaymentsPage,
  })),
);
const VoiceOSPage = lazy(() =>
  import('./routes/app/VoiceOSPage.js').then((m) => ({ default: m.VoiceOSPage })),
);
const SaturdayAccountsPage = lazy(() =>
  import('./routes/app/SaturdayAccountsPage.js').then((m) => ({ default: m.SaturdayAccountsPage })),
);
const WorkerWorkspacePage = lazy(() =>
  import('./routes/app/RoleWorkspacePages.js').then((m) => ({ default: m.WorkerWorkspacePage })),
);
const SupervisorWorkspacePage = lazy(() =>
  import('./routes/app/RoleWorkspacePages.js').then((m) => ({
    default: m.SupervisorWorkspacePage,
  })),
);
const SupplierWorkspacePage = lazy(() =>
  import('./routes/app/RoleWorkspacePages.js').then((m) => ({ default: m.SupplierWorkspacePage })),
);
const AccountantWorkspacePage = lazy(() =>
  import('./routes/app/RoleWorkspacePages.js').then((m) => ({
    default: m.AccountantWorkspacePage,
  })),
);
const FounderCommandCentrePage = lazy(() => import('./routes/app/FounderCommandCentrePage.js'));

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

function RouteFallback() {
  const { t } = usePreferences();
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
        <AppRoutes />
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
