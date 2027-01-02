import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { Building2, KeyRound, ShieldCheck, User, WifiOff } from 'lucide-react';
import {
  AppShell,
  LanguageSelector,
  LoadingState,
  type AppShellProps,
  type NavItem,
} from '@gahariel/ui';

type CommandPaletteItem = NonNullable<AppShellProps['commandPalette']>['items'][number];
import { z } from 'zod';
import { formatIndianPhoneDisplay, type ContrastMode, type Locale } from '@gahariel/schemas';
import { apiRequest, clearApiCache } from '../../lib/apiClient.js';
import { listPendingOutboxMutations } from '../../lib/offlineOutbox.js';
import { humanizeRole } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AccessDeniedPage } from '../auth/SecurityPages.js';

const switchWorkspaceResponseSchema = z.object({
  activeMembership: z.object({
    tenantId: z.string(),
    tenantName: z.string(),
    roleCode: z.string(),
  }),
});

const preferencesUpdateResponseSchema = z.object({
  updated: z.boolean(),
});

export function routeForRole(roleCode: string | undefined): string {
  switch (roleCode) {
    case 'contractor_owner':
    case 'contractor_manager':
    case 'contractor_admin':
      return '/app/contractor';
    case 'customer':
      return '/app/customer';
    case 'worker_subcontractor':
      return '/app/worker';
    case 'supervisor_engineer':
      return '/app/supervisor';
    case 'supplier':
      return '/app/supplier';
    case 'accountant':
      return '/app/accountant';
    default:
      return '/app?manage=1';
  }
}

export function RequireAuth() {
  const { loading, authenticated, sessionExpired } = useAuth();
  const { t } = usePreferences();
  const location = useLocation();

  if (loading && !authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--gh-bg)] p-6">
        <LoadingState label={t.statusPage.loadingLabel} />
      </div>
    );
  }

  if (sessionExpired) {
    return <Navigate to="/session-expired" replace />;
  }

  if (!authenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <Outlet />;
}

export function RequirePlatformAdmin() {
  const { loading, authenticated, sessionExpired, user } = useAuth();
  const { t } = usePreferences();
  const location = useLocation();

  if (loading && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--gh-bg)] p-6">
        <LoadingState label={t.statusPage.loadingLabel} />
      </div>
    );
  }

  if (sessionExpired) {
    return <Navigate to="/session-expired" replace />;
  }

  if (!authenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (!user?.isPlatformAdmin) {
    return <AccessDeniedPage />;
  }

  return <Outlet />;
}

export function RequireRole({ allowedRoles }: { allowedRoles: readonly string[] }) {
  const { loading, authenticated, sessionExpired, user, activeMembership } = useAuth();
  const { t } = usePreferences();
  const location = useLocation();

  if (loading && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--gh-bg)] p-6">
        <LoadingState label={t.statusPage.loadingLabel} />
      </div>
    );
  }

  if (sessionExpired) {
    return <Navigate to="/session-expired" replace />;
  }

  if (!authenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (!activeMembership || !allowedRoles.includes(activeMembership.roleCode)) {
    const fallbackTarget = activeMembership
      ? routeForRole(activeMembership.roleCode)
      : user?.isPlatformAdmin
        ? '/app/admin'
        : '/app';
    return <Navigate to={fallbackTarget} replace />;
  }

  return <Outlet />;
}

export interface AuthenticatedShellProps {
  roleLabel: string;
  navItems: readonly NavItem[];
  children: ReactNode;
}

export function buildCommandPaletteItems(
  roleCode: string | undefined,
  isPlatformAdmin: boolean | undefined,
  isOnAdminRoute: boolean,
  locale: Locale,
): CommandPaletteItem[] {
  const isKn = locale === 'kn';
  const adminItems: CommandPaletteItem[] = isPlatformAdmin
    ? [
        {
          label: isKn ? 'ಸ್ಥಾಪಕ ಆಡಳಿತ ಕೇಂದ್ರ' : 'Founder Command Centre',
          to: '/app/admin',
        },
        {
          label: isKn ? 'ಸಿಸ್ಟಮ್ ಪರಿಶೀಲನೆ' : 'System Check',
          to: '/app/admin/system-status',
        },
        {
          label: isKn ? 'ಭದ್ರತೆ ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Security Settings',
          to: '/app/admin/security',
        },
        {
          label: isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರಗಳು' : 'Workspaces',
          to: '/app?manage=1',
        },
      ]
    : [];

  let roleItems: CommandPaletteItem[];

  if (isOnAdminRoute && isPlatformAdmin) {
    roleItems = [];
  } else {
    switch (roleCode) {
      case 'customer':
        roleItems = [
          { label: isKn ? 'ನನ್ನ ಮನೆ' : 'My Home', to: '/app/customer' },
          { label: isKn ? 'ಯೋಜನೆಗಳು' : 'My Projects', to: '/app/customer/projects' },
          { label: isKn ? 'ಪಾವತಿಗಳು' : 'Payments', to: '/app/customer/payments' },
          { label: isKn ? 'ಸೂಚನೆಗಳು' : 'Alerts', to: '/app/notifications' },
          {
            label: isKn ? 'ದಾಖಲೆ ಮತ್ತು ರಫ್ತು ಕೇಂದ್ರ' : 'Document & Export Centre',
            to: '/app/exports',
          },
          {
            label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            to: '/app/profile',
          },
        ];
        break;
      case 'supervisor_engineer':
        roleItems = [
          { label: isKn ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಣೆ' : 'Site Supervision', to: '/app/supervisor' },
          { label: isKn ? 'ಸೂಚನೆಗಳು' : 'Alerts', to: '/app/notifications' },
          {
            label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            to: '/app/profile',
          },
        ];
        break;
      case 'worker_subcontractor':
        roleItems = [
          { label: isKn ? 'ನನ್ನ ಕೆಲಸ ಮತ್ತು ಕೂಲಿ' : 'My Work & Wages', to: '/app/worker' },
          { label: isKn ? 'ಸೂಚನೆಗಳು' : 'Alerts', to: '/app/notifications' },
          {
            label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            to: '/app/profile',
          },
        ];
        break;
      case 'supplier':
        roleItems = [
          { label: isKn ? 'ಖರೀದಿ ಆದೇಶಗಳು' : 'Purchase Orders', to: '/app/supplier' },
          { label: isKn ? 'ಸೂಚನೆಗಳು' : 'Alerts', to: '/app/notifications' },
          {
            label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            to: '/app/profile',
          },
        ];
        break;
      case 'accountant':
        roleItems = [
          { label: isKn ? 'ಲೆಕ್ಕಪತ್ರ ಮತ್ತು ಬಜೆಟ್' : 'Accounting & Ledger', to: '/app/accountant' },
          {
            label: isKn ? 'ದಾಖಲೆ ಮತ್ತು ರಫ್ತು ಕೇಂದ್ರ' : 'Document & Export Centre',
            to: '/app/exports',
          },
          { label: isKn ? 'ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಯೋಜನೆ' : 'Billing & Plan', to: '/app/billing' },
          { label: isKn ? 'ಸೂಚನೆಗಳು' : 'Alerts', to: '/app/notifications' },
          {
            label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            to: '/app/profile',
          },
        ];
        break;
      case 'contractor_owner':
      case 'contractor_manager':
      case 'contractor_admin':
        roleItems = [
          { label: isKn ? 'ಸೈಟ್‌ಗಳು' : 'Sites', to: '/app/contractor' },
          { label: isKn ? 'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ' : 'Team & Access', to: '/app/contractor/team' },
          { label: isKn ? 'ಕೊಟೇಷನ್‌ಗಳು' : 'Quotations', to: '/app/contractor/quotes' },
          { label: isKn ? 'ಒಪ್ಪಂದಗಳು' : 'Agreements', to: '/app/contractor/contracts' },
          { label: 'ScopeLock', to: '/app/contractor/scopelock' },
          { label: 'ProfitGuard', to: '/app/contractor/profitguard' },
          { label: isKn ? 'ಖರ್ಚುಗಳು' : 'Expenses', to: '/app/contractor/expenses' },
          { label: isKn ? 'ಪಾವತಿಗಳು' : 'Payments', to: '/app/contractor/payments' },
          { label: isKn ? 'ಕಾರ್ಮಿಕರು' : 'LabourTrack', to: '/app/contractor/labour' },
          { label: isKn ? 'ವಿಚಾರಣೆ-ಪುಟ' : 'LeadConnect', to: '/app/contractor/leads' },
          {
            label: isKn ? 'ಸರಳ ಧ್ವನಿ ಮೋಡ್' : 'Simple Voice Mode',
            hint: 'VoiceOS',
            to: '/app/contractor/simple',
          },
          { label: 'VoiceOS', to: '/app/contractor/voice' },
          { label: isKn ? 'ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಪ್ರಯೋಗ' : 'Billing & Trial', to: '/app/billing' },
          {
            label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            to: '/app/profile',
          },
          { label: isKn ? 'ಸೂಚನೆಗಳು' : 'Alerts', to: '/app/notifications' },
        ];
        break;
      default:
        roleItems = [
          { label: isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರಗಳು' : 'Workspaces', to: '/app?manage=1' },
          { label: isKn ? 'ಸೂಚನೆಗಳು' : 'Alerts', to: '/app/notifications' },
          {
            label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            to: '/app/profile',
          },
        ];
    }
  }

  const combined = isOnAdminRoute ? [...adminItems, ...roleItems] : [...roleItems, ...adminItems];
  const seen = new Set<string>();
  return combined.filter((item) => {
    if (seen.has(item.to)) return false;
    seen.add(item.to);
    return true;
  });
}

export function AuthenticatedShell({ roleLabel, navItems, children }: AuthenticatedShellProps) {
  const { user, activeMembership, memberships, csrfToken, refreshAuth, logout } = useAuth();
  const { locale, contrast, sunlitTheme, isOnline, setLocale, toggleContrast, toggleSunlitTheme, t } =
    usePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const isOnAdminRoute =
    location.pathname === '/app/admin' ||
    location.pathname.startsWith('/app/admin/') ||
    location.pathname === '/system-status';

  async function syncServerPreferences(nextLocale?: Locale, nextContrast?: ContrastMode) {
    if (!csrfToken || !isOnline) return;
    await apiRequest('/api/v1/auth/preferences', preferencesUpdateResponseSchema, {
      method: 'PATCH',
      body: {
        ...(nextLocale ? { preferredLocale: nextLocale } : {}),
        ...(nextContrast !== undefined ? { highContrastPref: nextContrast === 'high' } : {}),
      },
      csrfToken,
    }).catch(() => undefined);
  }

  function handleLocaleChange(next: Locale) {
    setLocale(next);
    void syncServerPreferences(next, undefined);
  }

  function handleContrastToggle() {
    const next: ContrastMode = contrast === 'high' ? 'standard' : 'high';
    toggleContrast();
    void syncServerPreferences(undefined, next);
  }

  async function handleWorkspaceSwitch(tenantId: string) {
    if (!tenantId || tenantId === activeMembership?.tenantId) return;
    const res = await apiRequest('/api/v1/workspaces/switch', switchWorkspaceResponseSchema, {
      method: 'POST',
      body: { tenantId },
      csrfToken,
    });
    clearApiCache();
    await refreshAuth();
    void navigate(routeForRole(res.data.activeMembership.roleCode));
  }

  async function handleSignOut() {
    if (user?.id && activeMembership?.tenantId) {
      const pending = await listPendingOutboxMutations(user.id, activeMembership.tenantId).catch(
        () => [],
      );
      if (pending.length > 0) {
        const confirmed = window.confirm(
          locale === 'kn'
            ? `ನಿಮ್ಮಲ್ಲಿ ${pending.length} ಸಿಂಕ್ ಆಗದ ಆಫ್‌ಲೈನ್ ಡ್ರಾಫ್ಟ್(ಗಳು) ಇವೆ. ಸೈನ್ ಔಟ್ ಮಾಡಿದರೆ ಗೌಪ್ಯತೆಗಾಗಿ ಅವು ಈ ಸಾಧನದಿಂದ ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಲ್ಪಡುತ್ತವೆ. ಆದರೂ ಸೈನ್ ಔಟ್ ಮಾಡಬೇಕೇ?`
            : `You have ${pending.length} unsynchronized offline draft(s). Signing out will permanently erase unsynced local drafts on this device for privacy. Sign out anyway?`,
        );
        if (!confirmed) return;
      }
    }
    await logout();
    void navigate('/login', { replace: true });
  }

  const profileNavItem: NavItem = {
    to: '/app/profile',
    label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
    icon: <User className="h-5 w-5" aria-hidden="true" />,
    end: true,
  };

  const securityNavItem: NavItem = {
    to: '/app/admin/security',
    label: locale === 'kn' ? 'ಭದ್ರತೆ' : 'Security',
    icon: <KeyRound className="h-5 w-5" aria-hidden="true" />,
    end: true,
  };

  // Normal users: Profile & Settings only. Security (passkeys/recovery) is
  // injected for platform admins exclusively, at the gated admin route.
  const fullNav = [
    ...navItems.filter((item) => item.to !== '/app/security'),
    ...(navItems.some((item) => item.to === '/app/profile') ? [] : [profileNavItem]),
    ...(user?.isPlatformAdmin && !navItems.some((item) => item.to === '/app/admin/security')
      ? [securityNavItem]
      : []),
  ];

  return (
    <AppShell
      skipToContentLabel={t.meta.skipToContent}
      roleLabel={roleLabel}
      navItems={fullNav}
      navAriaLabel={t.shells.navAriaLabel}
      menuToggleLabel={t.meta.menuToggleLabel}
      sunlitTheme={sunlitTheme}
      onToggleSunlitTheme={toggleSunlitTheme}
      highContrast={contrast === 'high'}
      onToggleContrast={handleContrastToggle}
      onSignOut={() => void handleSignOut()}
      commandPalette={{
        items: buildCommandPaletteItems(
          activeMembership?.roleCode,
          user?.isPlatformAdmin,
          isOnAdminRoute,
          locale,
        ),
        isKannada: locale === 'kn',
        currentLocale: locale,
        onSelectLocale: handleLocaleChange,
        sunlitTheme,
        onToggleSunlitTheme: toggleSunlitTheme,
        highContrast: contrast === 'high',
        onToggleContrast: handleContrastToggle,
      }}
      persistentActions={
        <LanguageSelector
          locale={locale}
          onChange={handleLocaleChange}
          label={t.meta.languageGroupLabel}
        />
      }
      banner={
        !isOnline ? (
          <div className="flex items-center gap-2 text-[var(--gh-ink)]">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? 'ಆಫ್‌ಲೈನ್ ಮೋಡ್: ಬದಲಾವಣೆಗಳನ್ನು ಕಳುಹಿಸಲು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ.'
                : 'Offline mode: online connectivity is required for server-verified changes.'}
            </span>
          </div>
        ) : null
      }
      headerActions={
        <>
          {memberships.length > 0 ? (
            <label className="flex min-w-0 shrink-0 items-center gap-2 text-sm text-[var(--gh-ink-soft)]">
              <span className="sr-only">
                {locale === 'kn' ? 'ಸಂಸ್ಥೆಯನ್ನು ಬದಲಿಸಿ' : 'Switch workspace'}
              </span>
              <select
                aria-label={locale === 'kn' ? 'ಸಂಸ್ಥೆಯನ್ನು ಬದಲಿಸಿ' : 'Switch workspace'}
                value={activeMembership?.tenantId ?? ''}
                onChange={(e) => void handleWorkspaceSwitch(e.target.value)}
                className="min-h-[40px] min-w-[9.5rem] max-w-[13rem] shrink-0 truncate rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-2.5 py-1.5 text-xs text-[var(--gh-ink)] xl:text-sm"
              >
                {memberships.map((m) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.tenantName} ({humanizeRole(m.roleCode, locale)})
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {user?.isPlatformAdmin ? (
            isOnAdminRoute && activeMembership ? (
              <Link
                to={routeForRole(activeMembership.roleCode)}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--gh-ink)] hover:border-[var(--gh-accent)] xl:px-3 xl:text-sm"
              >
                <Building2 className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
                <span>{locale === 'kn' ? 'ವ್ಯವಹಾರ ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'Open Workspace'}</span>
              </Link>
            ) : (
              <Link
                to="/app/admin"
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--gh-ink)] xl:px-3 xl:text-sm"
              >
                <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
                <span>{t.shells.roles.admin}</span>
              </Link>
            )
          ) : null}
        </>
      }
      sidebarFooter={
        <div className="space-y-1 text-xs text-[var(--gh-ink-soft)]">
          <p className="font-semibold text-[var(--gh-ink)]">{user?.displayName ?? ''}</p>
          <p className="truncate">
            {user?.email ??
              (user?.phoneE164 ? formatIndianPhoneDisplay(user.phoneE164) : '')}
          </p>
          {activeMembership ? (
            <p className="pt-1 text-[var(--gh-accent)]">{activeMembership.tenantName}</p>
          ) : null}
        </div>
      }
    >
      {children}
    </AppShell>
  );
}
