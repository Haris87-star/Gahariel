import { useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import { NavLink } from 'react-router';
import { GaharielWordmark } from '../brand/GaharielLogo.js';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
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
    <aside className="hidden backdrop-blur-md lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-68 lg:shrink-0 lg:flex-col lg:overflow-hidden lg:border-r lg:border-[var(--gh-hairline)] lg:bg-[var(--gh-glass-bg-strong)]">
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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className={`mx-auto grid max-w-lg ${colsClass} gap-1 px-2 py-1.5`}>
        {visibleItems.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end ?? false}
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
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
        <header className="sticky top-0 z-30 border-b border-[var(--gh-hairline)] bg-[var(--gh-glass-bg-strong)] backdrop-blur-[18px] pt-[env(safe-area-inset-top)]">
          <div className="flex h-14 flex-nowrap items-center justify-between gap-1.5 px-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <NavLink to="/" className="shrink-0 rounded-[4px] lg:hidden">
                <GaharielWordmark compact />
              </NavLink>
              <span className="hidden text-sm font-medium text-[var(--gh-ink-soft)] lg:inline">
                {roleLabel}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              {persistentActions}

              {/* Desktop inline secondary actions */}
              <div className="hidden flex-wrap items-center justify-end gap-2 lg:flex">
                {headerActions}
              </div>

              {/* Mobile expandable preferences menu */}
              {headerActions ? (
                <button
                  type="button"
                  aria-expanded={mobileMenuOpen}
                  aria-label={menuToggleLabel}
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  className="inline-flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3 text-sm font-medium text-[var(--gh-ink)] lg:hidden"
                >
                  {mobileMenuOpen ? (
                    <X className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
                  ) : (
                    <Menu className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
                  )}
                </button>
              ) : null}
            </div>
          </div>

          {mobileMenuOpen && headerActions ? (
            <div className="border-t border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-4 py-3 lg:hidden">
              <div className="flex flex-wrap items-center gap-2.5">{headerActions}</div>
            </div>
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
          className="relative flex-1 overflow-x-hidden px-4 pt-6 pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:px-6 lg:pt-8 lg:pb-12"
        >
          <div className="relative z-10 mx-auto max-w-6xl">{children}</div>
        </main>
        <MobileBottomNav items={navItems} navAriaLabel={navAriaLabel} />
      </div>
    </div>
  );
}
