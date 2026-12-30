import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { Bell, KeyRound, LogOut, ShieldCheck, WifiOff } from 'lucide-react';
import {
  AppShell,
  Button,
  ContrastToggle,
  LanguageSelector,
  LoadingState,
  SunlitThemeToggle,
  type NavItem,
} from '@gahariel/ui';
import { z } from 'zod';
import type { ContrastMode, Locale } from '@gahariel/schemas';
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

export function RequireAuth() {
  const { loading, authenticated, sessionExpired } = useAuth();
  const { t } = usePreferences();
  const location = useLocation();

  if (loading) {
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

  if (loading) {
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

export interface AuthenticatedShellProps {
  roleLabel: string;
  navItems: readonly NavItem[];
  children: ReactNode;
}

export function AuthenticatedShell({ roleLabel, navItems, children }: AuthenticatedShellProps) {
  const { user, activeMembership, memberships, csrfToken, refreshAuth, logout } = useAuth();
  const { locale, contrast, sunlitTheme, isOnline, setLocale, toggleContrast, toggleSunlitTheme, t } =
    usePreferences();
  const navigate = useNavigate();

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
    await apiRequest('/api/v1/workspaces/switch', switchWorkspaceResponseSchema, {
      method: 'POST',
      body: { tenantId },
      csrfToken,
    });
    clearApiCache();
    await refreshAuth();
    void navigate('/app');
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

  const securityNavItem: NavItem = {
    to: '/app/security',
    label: locale === 'kn' ? 'ಭದ್ರತೆ' : 'Security',
    icon: <KeyRound className="h-5 w-5" aria-hidden="true" />,
    end: true,
  };

  const fullNav = navItems.some((item) => item.to === '/app/security')
    ? navItems
    : [...navItems, securityNavItem];

  return (
    <AppShell
      skipToContentLabel={t.meta.skipToContent}
      roleLabel={roleLabel}
      navItems={fullNav}
      navAriaLabel={t.shells.navAriaLabel}
      menuToggleLabel={t.meta.menuToggleLabel}
      persistentActions={
        <>
          <LanguageSelector
            locale={locale}
            onChange={handleLocaleChange}
            label={t.meta.languageGroupLabel}
          />
          <SunlitThemeToggle
            theme={sunlitTheme}
            onToggle={toggleSunlitTheme}
            label={locale === 'kn' ? 'ಹಗಲು' : 'Day'}
            activeLabel={locale === 'kn' ? 'ಸಾಯಂಕಾಲ' : 'Warm Dusk'}
          />
        </>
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
            <label className="flex items-center gap-2 text-sm text-[var(--gh-ink-soft)]">
              <span className="sr-only">
                {locale === 'kn' ? 'ಸಂಸ್ಥೆಯನ್ನು ಬದಲಿಸಿ' : 'Switch workspace'}
              </span>
              <select
                aria-label={locale === 'kn' ? 'ಸಂಸ್ಥೆಯನ್ನು ಬದಲಿಸಿ' : 'Switch workspace'}
                value={activeMembership?.tenantId ?? ''}
                onChange={(e) => void handleWorkspaceSwitch(e.target.value)}
                className="min-h-[44px] rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg)] px-3 py-1.5 text-sm text-[var(--gh-ink)] backdrop-blur-md"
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
            <Link
              to="/app/admin"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-glass-bg)] px-3 py-1.5 text-sm font-medium text-[var(--gh-ink)] backdrop-blur-md"
            >
              <ShieldCheck className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
              <span>{t.shells.roles.admin}</span>
            </Link>
          ) : null}

          <Link
            to="/app/notifications"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg)] px-3 py-1.5 text-sm font-medium text-[var(--gh-ink)] backdrop-blur-md hover:border-[var(--gh-accent)]"
          >
            <Bell className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಸೂಚನೆಗಳು' : 'Alerts'}</span>
          </Link>

          <ContrastToggle
            contrast={contrast}
            onToggle={handleContrastToggle}
            label={t.meta.highContrastLabel}
            activeLabel={t.meta.highContrastActiveLabel}
          />
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => void handleSignOut()}
            leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
          >
            {t.auth.signOut}
          </Button>
        </>
      }
      sidebarFooter={
        <div className="space-y-1 text-xs text-[var(--gh-ink-soft)]">
          <p className="font-semibold text-[var(--gh-ink)]">{user?.displayName ?? ''}</p>
          <p className="truncate">{user?.email ?? ''}</p>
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
