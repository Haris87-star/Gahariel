import { useEffect, useState, type ReactNode } from 'react';
import { Bell, Contrast, CreditCard, LogOut, Menu, Moon, Search, Sun, User, X } from 'lucide-react';
import { NavLink } from 'react-router';
import { GaharielWordmark } from '../brand/GaharielLogo.js';
import { CommandPalette, type CommandPaletteProps } from './CommandPalette.js';

export type { CommandPaletteItem, CommandPaletteProps } from './CommandPalette.js';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  onPrefetch?: () => void;
}

export function DesktopSidebar({
  items,
  roleLabel,
  footerSlot,
  navAriaLabel,
}: {
  items: readonly NavItem[];
  roleLabel: string;
  footerSlot?: ReactNode;
  navAriaLabel: string;
}) {
  return (
    <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-68 lg:shrink-0 lg:flex-col lg:overflow-hidden lg:border-r lg:border-[var(--gh-hairline)] lg:bg-[var(--gh-surface)]">
      <div className="shrink-0 border-b border-[var(--gh-hairline)] px-6 py-5">
        <NavLink to="/" className="inline-block rounded-[4px]">
          <GaharielWordmark compact />
        </NavLink>
        <p className="mt-2.5 text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
          {roleLabel}
        </p>
      </div>
      <nav
        aria-label={navAriaLabel}
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-4"
      >
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            onMouseEnter={item.onPrefetch}
            onFocus={item.onPrefetch}
            className={({ isActive }) =>
              `flex min-h-[48px] items-center gap-3 rounded-[6px] px-4 py-2.5 text-[15px] font-medium transition-colors ${
                isActive
                  ? 'border-l-2 border-[var(--gh-accent)] bg-[var(--gh-surface)] text-[var(--gh-ink)]'
                  : 'border-l-2 border-transparent text-[var(--gh-ink-soft)] hover:bg-[var(--gh-bg-soft)] hover:text-[var(--gh-ink)]'
              }`
            }
          >
            <span className="shrink-0 text-[var(--gh-accent)]" aria-hidden="true">
              {item.icon}
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      {footerSlot ? (
        <div className="mt-auto border-t border-[var(--gh-hairline)] px-5 py-4">{footerSlot}</div>
      ) : null}
    </aside>
  );
}

export function MobileBottomNav({
  items,
  navAriaLabel,
}: {
  items: readonly NavItem[];
  navAriaLabel: string;
}) {
  const visibleItems = items.slice(0, 4);
  const colsClass =
    visibleItems.length <= 1
      ? 'grid-cols-1'
      : visibleItems.length === 2
        ? 'grid-cols-2'
        : visibleItems.length === 3
          ? 'grid-cols-3'
          : 'grid-cols-4';

  return (
    <nav
      aria-label={navAriaLabel}
      data-testid="mobile-bottom-nav"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className={`mx-auto grid max-w-lg ${colsClass} gap-1 px-2 py-1.5`}>
        {visibleItems.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end ?? false}
              onMouseEnter={item.onPrefetch}
              onFocus={item.onPrefetch}
              className={({ isActive }) =>
                `flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-[6px] px-1 py-1.5 text-center text-[12px] font-medium ${
                  isActive
                    ? 'bg-[var(--gh-surface)] text-[var(--gh-ink)] ring-1 ring-[var(--gh-accent)]'
                    : 'text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
                }`
              }
            >
              <span aria-hidden="true">{item.icon}</span>
              <span className="max-w-full truncate">{item.label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export interface AppShellProps {
  skipToContentLabel: string;
  roleLabel: string;
  navItems: readonly NavItem[];
  navAriaLabel: string;
  persistentActions?: ReactNode;
  headerActions?: ReactNode;
  menuToggleLabel?: string;
  sidebarFooter?: ReactNode;
  banner?: ReactNode;
  /** ⌘K command palette wiring (items + locale/theme/contrast callbacks). */
  commandPalette?: Omit<CommandPaletteProps, 'open' | 'onClose'> | null;
  sunlitTheme?: 'day' | 'dusk';
  onToggleSunlitTheme?: () => void;
  highContrast?: boolean;
  onToggleContrast?: () => void;
  onSignOut?: () => void;
  children: ReactNode;
}

export function AppShell({
  skipToContentLabel,
  roleLabel,
  navItems,
  navAriaLabel,
  persistentActions,
  headerActions,
  menuToggleLabel = 'Menu',
  sidebarFooter,
  banner,
  commandPalette,
  sunlitTheme,
  onToggleSunlitTheme,
  highContrast,
  onToggleContrast,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!commandPalette) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandPalette]);

  return (
    <div className="relative flex min-h-screen bg-[var(--gh-bg)] text-[var(--gh-ink)]">
      {/* Persistent viewport-locked workspace atmosphere */}
      <div
        aria-hidden="true"
className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_90%_60%_at_82%_-10%,rgba(232,213,188,0.45)_0%,transparent_60%),radial-gradient(ellipse_70%_55%_at_78%_8%,rgba(194,87,58,0.09)_0%,transparent_62%),radial-gradient(ellipse_75%_60%_at_6%_96%,rgba(74,124,89,0.07)_0%,transparent_65%),linear-gradient(180deg,var(--gh-bg)_0%,var(--gh-bg-soft)_50%,var(--gh-bg)_100%)] [data-contrast=high]:bg-none"
      />
      <a href="#main-content" className="nn-skip-link">
        {skipToContentLabel}
      </a>
      <div className="relative z-20 hidden lg:block">
        <DesktopSidebar
          items={navItems}
          roleLabel={roleLabel}
          footerSlot={sidebarFooter}
          navAriaLabel={navAriaLabel}
        />
      </div>
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[var(--gh-hairline)] bg-[var(--gh-surface)] pt-[env(safe-area-inset-top)]">
          <div className="flex h-14 w-full flex-nowrap items-center justify-between gap-2 px-3 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:gap-4">
            {/* Zone 1 (left): wordmark on mobile; workspace switcher + role on desktop */}
            <div className="flex items-center gap-3 whitespace-nowrap max-lg:shrink-0 max-lg:overflow-visible lg:min-w-0">
              <NavLink to="/" className="shrink-0 rounded-[4px] lg:hidden">
                <GaharielWordmark compact />
              </NavLink>
              <span className="hidden shrink-0 text-sm font-medium whitespace-nowrap text-[var(--gh-ink-soft)] 2xl:inline">
                {roleLabel}
              </span>
              <div className="hidden min-w-0 items-center gap-2 lg:flex">{headerActions}</div>
            </div>

            {/* Zone 2 (center): frosted ⌘K pill */}
            {commandPalette ? (
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label={commandPalette.isKannada ? 'ಕಮಾಂಡ್ ಪ್ಯಾಲೆಟ್ ತೆರೆಯಿರಿ' : 'Open command palette'}
                className="hidden min-h-[40px] shrink-0 cursor-pointer items-center gap-3 rounded-full border border-[var(--gh-hairline)] bg-[var(--gh-bg)] py-1.5 pl-4 pr-2.5 text-sm whitespace-nowrap text-[var(--gh-ink-muted)] transition-colors hover:border-[var(--gh-accent)] hover:text-[var(--gh-ink)] lg:inline-flex"
              >
                <Search className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
                <span className="hidden pr-1 xl:inline">Speak or search in EN / ಕನ್ನಡ</span>
                <span className="pr-1 xl:hidden">Search</span>
                <kbd className="ml-1 shrink-0 rounded-full border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-2.5 py-1 font-mono text-[11px] leading-none text-[var(--gh-ink-soft)]">
                  ⌘K
                </kbd>
              </button>
            ) : (
              <span aria-hidden="true" />
            )}

            {/* Zone 3 (right): language pill, alerts, profile popover / icons */}
            <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5">
              {persistentActions}

              {onToggleSunlitTheme ? (
                <button
                  type="button"
                  onClick={onToggleSunlitTheme}
                  aria-label={sunlitTheme === 'dusk' ? 'Day' : 'Warm Dusk'}
                  aria-pressed={sunlitTheme === 'dusk'}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)] lg:hidden"
                >
                  {sunlitTheme === 'dusk' ? (
                    <Sun className="h-5 w-5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Moon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  )}
                </button>
              ) : null}

              <NavLink
                to="/app/notifications"
                aria-label="Alerts"
                className="hidden min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)] lg:inline-flex"
              >
                <Bell className="h-5 w-5 shrink-0" aria-hidden="true" />
              </NavLink>

              {/* Desktop profile popover */}
              <div className="relative hidden lg:block">
                <button
                  type="button"
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                  aria-label="Profile"
                  onClick={() => setProfileOpen((prev) => !prev)}
                  className="inline-flex min-h-[48px] min-w-[48px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                >
                  <User className="h-5 w-5 shrink-0" aria-hidden="true" />
                </button>
                {profileOpen ? (
                  <div
                    role="menu"
                    className="gh-glass-strong absolute top-full right-0 z-50 mt-2 w-60 rounded-[10px] p-2"
                  >
                    {onToggleSunlitTheme ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onToggleSunlitTheme();
                          setProfileOpen(false);
                        }}
                        className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                      >
                        {sunlitTheme === 'dusk' ? (
                          <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        {sunlitTheme === 'dusk' ? 'Day' : 'Warm Dusk'}
                      </button>
                    ) : null}
                    {onToggleContrast ? (
                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={Boolean(highContrast)}
                        onClick={() => {
                          onToggleContrast();
                          setProfileOpen(false);
                        }}
                        className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                      >
                        <Contrast className="h-4 w-4 shrink-0" aria-hidden="true" />
                        High Contrast{highContrast ? ' ✓' : ''}
                      </button>
                    ) : null}
                    <NavLink
                      to="/app/profile"
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-[6px] px-3 py-2 text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                    >
                      <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Profile &amp; Settings
                    </NavLink>
                    <NavLink
                      to="/app/billing"
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-[6px] px-3 py-2 text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                    >
                      <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Billing &amp; Trial
                    </NavLink>
                    {onSignOut ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileOpen(false);
                          onSignOut();
                        }}
                        className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                      >
                        <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Sign Out
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Mobile expandable preferences menu */}
              <button
                type="button"
                aria-expanded={mobileMenuOpen}
                aria-label={menuToggleLabel}
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)] lg:hidden"
              >
                {mobileMenuOpen ? (
                  <X className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
                ) : (
                  <User className="h-5 w-5 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {mobileMenuOpen ? (
            <>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileMenuOpen(false)}
                className="fixed inset-0 z-40 cursor-default bg-[rgba(28,23,20,0.32)] lg:hidden"
              />
              <div className="gh-glass-strong fixed inset-x-3 top-16 z-50 max-h-[70dvh] overflow-y-auto rounded-[12px] p-4 lg:hidden">
                <div className="mb-2 flex items-start justify-between gap-2">
                  {headerActions ? (
                    <div className="flex flex-wrap items-center gap-2.5">{headerActions}</div>
                  ) : (
                    <span className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                      {roleLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Close mobile menu"
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-1 flex flex-col gap-2 border-t border-[var(--gh-hairline)] pt-3">
                  {onToggleSunlitTheme ? (
                    <button
                      type="button"
                      onClick={onToggleSunlitTheme}
                      className="flex min-h-[48px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                    >
                      {sunlitTheme === 'dusk' ? (
                        <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      {sunlitTheme === 'dusk' ? 'Day' : 'Warm Dusk'}
                    </button>
                  ) : null}
                  {onToggleContrast ? (
                    <button
                      type="button"
                      aria-pressed={Boolean(highContrast)}
                      onClick={onToggleContrast}
                      className="flex min-h-[48px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                    >
                      <Contrast className="h-4 w-4 shrink-0" aria-hidden="true" />
                      High Contrast{highContrast ? ' ✓' : ''}
                    </button>
                  ) : null}
                  {navItems
                    .slice(4)
                    .filter((item) => item.to !== '/app/profile' && item.to !== '/app/admin/security')
                    .map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end ?? false}
                        onMouseEnter={item.onPrefetch}
                        onFocus={item.onPrefetch}
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex min-h-[48px] items-center gap-2.5 rounded-[6px] px-3 py-2 text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                      >
                        <span className="shrink-0 text-[var(--gh-accent)]" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </NavLink>
                    ))}
                  <NavLink
                    to="/app/profile"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[48px] items-center gap-2.5 rounded-[6px] px-3 py-2 text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                  >
                    <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Profile &amp; Settings
                  </NavLink>
                  <NavLink
                    to="/app/billing"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[48px] items-center gap-2.5 rounded-[6px] px-3 py-2 text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                  >
                    <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Billing &amp; Trial
                  </NavLink>
                  {onSignOut ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onSignOut();
                      }}
                      className="flex min-h-[48px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Sign Out
                    </button>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}

          {banner ? (
            <div className="border-t border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-4 py-2 text-sm sm:px-6">
              {banner}
            </div>
          ) : null}
        </header>

        {/* Explicit bottom padding prevents fixed MobileBottomNav from obstructing scrollable content */}
        <main
          id="main-content"
          className="relative flex-1 overflow-x-hidden px-4 pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6 lg:pt-8 lg:pb-12"
        >
          <div className="relative z-10 mx-auto max-w-6xl">{children}</div>
        </main>
        {commandPalette ? (
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            items={commandPalette.items}
            isKannada={commandPalette.isKannada}
            currentLocale={commandPalette.currentLocale}
            onSelectLocale={commandPalette.onSelectLocale}
            sunlitTheme={commandPalette.sunlitTheme}
            onToggleSunlitTheme={commandPalette.onToggleSunlitTheme}
            highContrast={commandPalette.highContrast}
            onToggleContrast={commandPalette.onToggleContrast}
          />
        ) : null}
        <MobileBottomNav items={navItems} navAriaLabel={navAriaLabel} />
      </div>
    </div>
  );
}
