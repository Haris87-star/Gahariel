import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  AppShell,
  ContrastToggle,
  LanguageSelector,
  StatusIndicator,
  type NavItem,
} from '@gahariel/ui';
import { isDevPreviewsEnabled } from '../../config/devMode.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import ProductionBlockedPage from './ProductionBlockedPage.js';

export interface RoleShellLayoutProps {
  currentRolePath: string;
  roleLabel: string;
  navItems: readonly NavItem[];
  children: ReactNode;
}

export function RoleShellLayout({
  currentRolePath,
  roleLabel,
  navItems,
  children,
}: RoleShellLayoutProps) {
  const { locale, contrast, isOnline, t, setLocale, toggleContrast } = usePreferences();
  const navigate = useNavigate();

  // Strict production build boundary: never render dev preview shells in production
  if (!isDevPreviewsEnabled()) {
    return <ProductionBlockedPage />;
  }

  const roleOptions = [
    { path: '/preview/contractor', label: t.shells.roles.contractor },
    { path: '/preview/contractor-simple', label: t.shells.roles.contractorSimple },
    { path: '/preview/customer', label: t.shells.roles.customer },
    { path: '/preview/worker', label: t.shells.roles.worker },
    { path: '/preview/supervisor', label: t.shells.roles.supervisor },
    { path: '/preview/supplier', label: t.shells.roles.supplier },
    { path: '/preview/accountant', label: t.shells.roles.accountant },
    { path: '/preview/admin', label: t.shells.roles.admin },
  ];

  return (
    <AppShell
      skipToContentLabel={t.meta.skipToContent}
      roleLabel={roleLabel}
      navItems={navItems}
      navAriaLabel={t.shells.navAriaLabel}
      menuToggleLabel={t.meta.menuToggleLabel}
      persistentActions={
        <LanguageSelector locale={locale} onChange={setLocale} label={t.meta.languageGroupLabel} />
      }
      banner={
        <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--gh-ink)]">
          <span className="font-medium text-[var(--gh-accent)]">{t.shells.devBanner}</span>
          <StatusIndicator
            tone={isOnline ? 'verified' : 'attention'}
            label={isOnline ? t.meta.onlineStatus : t.meta.offlineStatus}
          />
        </div>
      }
      headerActions={
        <>
          <label className="sr-only" htmlFor="dev-role-switcher">
            {t.shells.roleSwitcherLabel}
          </label>
          <select
            id="dev-role-switcher"
            aria-label={t.shells.roleSwitcherLabel}
            value={currentRolePath}
            onChange={(e) => {
              void navigate(e.target.value);
            }}
            className="min-h-[48px] w-full sm:w-auto rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3 py-2 text-sm font-semibold text-[var(--gh-ink)]"
          >
            {roleOptions.map((opt) => (
              <option key={opt.path} value={opt.path} className="bg-[var(--gh-surface)] text-[var(--gh-ink)]">
                {opt.label}
              </option>
            ))}
          </select>
          <ContrastToggle
            contrast={contrast}
            onToggle={toggleContrast}
            label={t.meta.highContrastLabel}
            activeLabel={t.meta.highContrastActiveLabel}
          />
        </>
      }
      sidebarFooter={
        <div className="text-xs text-[var(--gh-ink-muted)]">
          <p className="font-semibold text-[var(--gh-ink)]">{t.shells.fictionalTag}</p>
          <p className="mt-1">{t.meta.phaseBadge}</p>
        </div>
      }
    >
      {children}
    </AppShell>
  );
}
