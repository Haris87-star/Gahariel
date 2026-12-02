import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react';
import { LoadingState, ToastProvider } from '@nirmaan/ui';
import { PreferencesProvider, usePreferences } from './state/PreferencesContext.js';
import PublicLandingPage from './routes/PublicLandingPage.js';

// Route-level code splitting: heavy/role workspaces never load on landing startup
const SystemStatusPage = lazy(() => import('./routes/SystemStatusPage.js'));
const ContractorShell = lazy(() => import('./routes/shells/ContractorShell.js'));
const ContractorSimplifiedShell = lazy(
  () => import('./routes/shells/ContractorSimplifiedShell.js'),
);
const CustomerShell = lazy(() => import('./routes/shells/CustomerShell.js'));
const WorkerShell = lazy(() =>
  import('./routes/shells/EcosystemRoleShells.js').then((m) => ({ default: m.WorkerShell })),
);
const SupervisorShell = lazy(() =>
  import('./routes/shells/EcosystemRoleShells.js').then((m) => ({ default: m.SupervisorShell })),
);
const SupplierShell = lazy(() =>
  import('./routes/shells/EcosystemRoleShells.js').then((m) => ({ default: m.SupplierShell })),
);
const AccountantShell = lazy(() =>
  import('./routes/shells/EcosystemRoleShells.js').then((m) => ({ default: m.AccountantShell })),
);
const PlatformAdminShell = lazy(() =>
  import('./routes/shells/EcosystemRoleShells.js').then((m) => ({ default: m.PlatformAdminShell })),
);

function RouteFallback() {
  const { t } = usePreferences();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#101113] p-6">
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
        <Route path="/system-status" element={<SystemStatusPage />} />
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

export default function App() {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <PreferencesProvider>
          <ToastProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </ToastProvider>
        </PreferencesProvider>
      </MotionConfig>
    </LazyMotion>
  );
}
