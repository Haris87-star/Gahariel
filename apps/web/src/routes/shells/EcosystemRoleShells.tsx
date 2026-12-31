import {
  Activity,
  Calculator,
  CheckSquare,
  ClipboardList,
  HardHat,
  Package,
  ShieldAlert,
  Truck,
  User,
  Wallet,
} from 'lucide-react';
import { EmptyState, MoneyAmount, StatusIndicator, SurfaceCard, type NavItem } from '@gahariel/ui';
import { usePreferences } from '../../state/PreferencesContext.js';
import { RoleShellLayout } from './RoleShellLayout.js';

export function WorkerShell() {
  const { locale, t } = usePreferences();
  const navItems: NavItem[] = [
    {
      to: '/preview/worker',
      label: t.shells.overview,
      icon: <HardHat className="h-5 w-5" />,
      end: true,
    },
    { to: '/preview/worker#wages', label: t.shells.finance, icon: <Wallet className="h-5 w-5" /> },
    {
      to: '/app/profile',
      label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
      icon: <User className="h-5 w-5" />,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/worker"
      roleLabel={t.shells.roles.worker}
      navItems={navItems}
    >
      <div className="space-y-6">
        <StatusIndicator
          tone="bronze"
          label={
            locale === 'kn'
              ? 'ಕಾರ್ಮಿಕರ ಸ್ವಂತ ವಿವರ ಮಾತ್ರ · ಕಾಲ್ಪನಿಕ ಮಾದರಿ'
              : 'Own Wages & Tasks Only · Fictional Sample'
          }
        />
        <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
          {locale === 'kn' ? 'ನನ್ನ ಕೆಲಸ ಮತ್ತು ಕೂಲಿ (ಮಾದರಿ)' : 'My Tasks & Wage Ledger (Sample)'}
        </h1>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಈ ವಾರದ ಕೂಲಿ (ಕಾಲ್ಪನಿಕ)' : 'Accrued This Week (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[#63c18c]">
              <MoneyAmount paise={540_000} />
            </p>
          </SurfaceCard>
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ನಿಗದಿತ ಸೈಟ್' : 'Assigned Site'}
            </p>
            <p className="mt-2 text-lg font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? 'ಮಾದರಿ ನಿವಾಸ — ಇಂದಿರಾನಗರ' : 'Sample Residence — Indiranagar'}
            </p>
          </SurfaceCard>
        </div>
        <EmptyState
          title={
            locale === 'kn' ? 'ಹಂತ 6 ರಲ್ಲಿ ಪೂರ್ಣ ಕಾರ್ಯಗತ' : 'Full Worker Task & Audio Flow in Phase 6'
          }
          description={
            locale === 'kn'
              ? 'ಕಾರ್ಮಿಕರಿಗೆ ಅವರ ಸ್ವಂತ ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ಮಾತ್ರ ಕಾಣಿಸುತ್ತದೆ; ಇತರ ಕಾರ್ಮಿಕರ ವೇತನ ಗೌಪ್ಯವಾಗಿರುತ್ತದೆ.'
              : 'Workers view only their own tasks, attendance, and payouts; peer wages and contractor margins remain strictly isolated.'
          }
        />
      </div>
    </RoleShellLayout>
  );
}

export function SupervisorShell() {
  const { locale, t } = usePreferences();
  const navItems: NavItem[] = [
    {
      to: '/preview/supervisor',
      label: t.shells.overview,
      icon: <CheckSquare className="h-5 w-5" />,
      end: true,
    },
    {
      to: '/preview/supervisor#sites',
      label: t.shells.sites,
      icon: <ClipboardList className="h-5 w-5" />,
    },
    {
      to: '/app/profile',
      label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
      icon: <User className="h-5 w-5" />,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/supervisor"
      roleLabel={t.shells.roles.supervisor}
      navItems={navItems}
    >
      <div className="space-y-6">
        <StatusIndicator tone="bronze" label={t.shells.fictionalTag} />
        <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
          {t.shells.roles.supervisor}
        </h1>
        <SurfaceCard>
          <h2 className="text-lg font-semibold text-[var(--gh-ink)]">
            {locale === 'kn'
              ? 'ಮರೆಮಾಚಿದ ಕೆಲಸ ತಪಾಸಣೆ (HiddenWorks · ಹಂತ 8)'
              : 'Concealed Work & Dependency Verification (Phase 8)'}
          </h2>
          <p className="mt-2 text-[15px] text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ಪ್ಲಾಸ್ಟರಿಂಗ್‌ಗೆ ಮುನ್ನ ಪೈಪ್ ಮತ್ತು ಎಲೆಕ್ಟ್ರಿಕಲ್ ತಪಾಸಣೆ ದಾಖಲೆ ಹಾಗೂ ಎಂಜಿನಿಯರ್ ಅನುಮೋದನೆ ಇಲ್ಲಿ ನಡೆಯುತ್ತದೆ.'
              : 'Concealed plumbing/electrical inspection sign-offs and documented dependency overrides execute here without claiming structural engineering certification.'}
          </p>
        </SurfaceCard>
      </div>
    </RoleShellLayout>
  );
}

export function SupplierShell() {
  const { locale, t } = usePreferences();
  const navItems: NavItem[] = [
    {
      to: '/preview/supplier',
      label: t.shells.overview,
      icon: <Truck className="h-5 w-5" />,
      end: true,
    },
    {
      to: '/preview/supplier#orders',
      label: t.shells.sites,
      icon: <Package className="h-5 w-5" />,
    },
    {
      to: '/app/profile',
      label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
      icon: <User className="h-5 w-5" />,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/supplier"
      roleLabel={t.shells.roles.supplier}
      navItems={navItems}
    >
      <div className="space-y-6">
        <StatusIndicator tone="bronze" label={t.shells.fictionalTag} />
        <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
          {t.shells.roles.supplier}
        </h1>
        <EmptyState
          title={
            locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಖರೀದಿ ಆದೇಶಗಳು (ಹಂತ 6)' : 'Assigned Purchase Orders (Phase 6)'
          }
          description={
            locale === 'kn'
              ? 'ಪೂರೈಕೆದಾರರಿಗೆ ಕೇವಲ ಅವರಿಗೆ ನೀಡಿದ ಖರೀದಿ ಆದೇಶಗಳು, ಡೆಲಿವರಿ ಚಲನ್ ಮತ್ತು ಬಿಲ್ ಸ್ಥಿತಿ ಮಾತ್ರ ಕಾಣಿಸುತ್ತದೆ.'
              : 'Suppliers only access purchase orders addressed to them, delivery confirmations, and invoice payment status.'
          }
        />
      </div>
    </RoleShellLayout>
  );
}

export function AccountantShell() {
  const { locale, t } = usePreferences();
  const navItems: NavItem[] = [
    {
      to: '/preview/accountant',
      label: t.shells.overview,
      icon: <Calculator className="h-5 w-5" />,
      end: true,
    },
    {
      to: '/preview/accountant#ledger',
      label: t.shells.finance,
      icon: <Wallet className="h-5 w-5" />,
    },
    {
      to: '/app/profile',
      label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
      icon: <User className="h-5 w-5" />,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/accountant"
      roleLabel={t.shells.roles.accountant}
      navItems={navItems}
    >
      <div className="space-y-6">
        <StatusIndicator tone="bronze" label={t.shells.fictionalTag} />
        <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
          {t.shells.roles.accountant}
        </h1>
        <SurfaceCard>
          <h2 className="text-lg font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಲೆಕ್ಕಪರಿಶೋಧನೆ ಮತ್ತು ಸಮನ್ವಯ' : 'Authorized Reconciliation & TrustLedger'}
          </h2>
          <p className="mt-2 text-[15px] text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ದೃಢೀಕರಿಸಿದ ಖರ್ಚು, ಗ್ರಾಹಕರ ರಸೀದಿ ಮತ್ತು ಅಳಿಸಲಾಗದ ಆಡಿಟ್ ಇತಿಹಾಸವನ್ನು ಇಲ್ಲಿ ಪರಿಶೀಲಿಸಲಾಗುತ್ತದೆ.'
              : 'Read-only access to confirmed expenses, receipts, GST summaries, and append-only audit logs without altering contract terms.'}
          </p>
        </SurfaceCard>
      </div>
    </RoleShellLayout>
  );
}

export function PlatformAdminShell() {
  const { locale, t } = usePreferences();
  const navItems: NavItem[] = [
    {
      to: '/preview/admin',
      label: t.shells.overview,
      icon: <Activity className="h-5 w-5" />,
      end: true,
    },
    {
      to: '/app',
      label: t.nav.systemStatus,
      icon: <ShieldAlert className="h-5 w-5" />,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/admin"
      roleLabel={t.shells.roles.admin}
      navItems={navItems}
    >
      <div className="space-y-6">
        <StatusIndicator
          tone="attention"
          label={
            locale === 'kn'
              ? 'ಗೌಪ್ಯತೆ ನಿಯಮ: ಟೆನೆಂಟ್ ಹಣಕಾಸು ಪ್ರವೇಶ ನಿರ್ಬಂಧಿತ'
              : 'Zero Routine Financial Access Boundary'
          }
        />
        <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
          {t.shells.roles.admin}
        </h1>
        <SurfaceCard>
          <h2 className="text-lg font-semibold text-[var(--gh-ink)]">
            {locale === 'kn'
              ? 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಆರೋಗ್ಯ ಮತ್ತು ಅಧಿಕೃತ ಬೆಂಬಲ ಪ್ರವೇಶ'
              : 'Tenant Lifecycle & Audited Support Grants'}
          </h2>
          <p className="mt-2 text-[15px] text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ನಿರ್ವಾಹಕರಿಗೆ ಬಿಸಿನೆಸ್‌ಗಳ ಹಣಕಾಸು ದಾಖಲೆಗಳು ನೇರವಾಗಿ ಕಾಣಿಸುವುದಿಲ್ಲ. ತುರ್ತು ಸಹಾಯಕ್ಕೆ ಟೆನೆಂಟ್ ಮಾಲೀಕರ ಸಮಯ-ಮಿತಿ ಅನುಮತಿ ಕಡ್ಡಾಯ.'
              : 'Startup administrators view platform quotas, tenant status, and security telemetry only. Exceptional support reads require a time-boxed tenant owner support grant logged to TrustLedger.'}
          </p>
        </SurfaceCard>
      </div>
    </RoleShellLayout>
  );
}
