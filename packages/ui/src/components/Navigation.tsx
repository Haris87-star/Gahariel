import { useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import { NavLink } from 'react-router';
import { NirmaanWordmark } from '../brand/NirmaanLogo.js';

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
    <aside className="hidden lg:flex lg:w-68 lg:shrink-0 lg:flex-col lg:border-r lg:border-[rgba(198,164,119,0.18)] lg:bg-[#101113]">
      <div className="border-b border-[rgba(198,164,119,0.16)] px-6 py-5">
        <NavLink to="/" className="inline-block rounded-[4px]">
          <NirmaanWordmark compact />
        </NavLink>
        <p className="mt-2.5 text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
          {roleLabel}
        </p>
      </div>
      <nav aria-label={navAriaLabel} className="flex flex-1 flex-col gap-1 p-4">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `flex min-h-[48px] items-center gap-3 rounded-[6px] px-4 py-2.5 text-[15px] font-medium transition-colors ${
                isActive
                  ? 'border-l-2 border-[#C6A477] bg-[#1D1E21] text-[#F1EDE6]'
                  : 'border-l-2 border-transparent text-[#b9babd] hover:bg-[#17181B] hover:text-[#F1EDE6]'
              }`
            }
          >
            <span className="shrink-0 text-[#C6A477]" aria-hidden="true">
              {item.icon}
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      {footerSlot ? (
        <div className="border-t border-[rgba(241,237,230,0.1)] px-5 py-4">{footerSlot}</div>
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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[rgba(198,164,119,0.28)] bg-[#101113]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden"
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
                    ? 'bg-[#242528] text-[#F1EDE6] ring-1 ring-[#C6A477]'
                    : 'text-[#b9babd] hover:text-[#F1EDE6]'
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
    <div className="flex min-h-screen bg-[#101113] text-[#F1EDE6]">
      <a href="#main-content" className="nn-skip-link">
        {skipToContentLabel}
      </a>
      <DesktopSidebar
        items={navItems}
        roleLabel={roleLabel}
        footerSlot={sidebarFooter}
        navAriaLabel={navAriaLabel}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[rgba(198,164,119,0.2)] bg-[#101113]/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
          <div className="flex min-h-[60px] items-center justify-between gap-2 px-3 py-2 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <NavLink to="/" className="shrink-0 rounded-[4px] lg:hidden">
                <NirmaanWordmark compact />
              </NavLink>
              <span className="hidden text-sm font-medium text-[#b9babd] lg:inline">
                {roleLabel}
              </span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2.5">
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
                  className="inline-flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-[rgba(198,164,119,0.34)] bg-[#17181B] px-3 text-sm font-medium text-[#F1EDE6] lg:hidden"
                >
                  {mobileMenuOpen ? (
                    <X className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />
                  ) : (
                    <Menu className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />
                  )}
                </button>
              ) : null}
            </div>
          </div>

          {mobileMenuOpen && headerActions ? (
            <div className="border-t border-[rgba(198,164,119,0.2)] bg-[#17181B] px-4 py-3 lg:hidden">
              <div className="flex flex-wrap items-center gap-2.5">{headerActions}</div>
            </div>
          ) : null}

          {banner ? (
            <div className="border-t border-[rgba(198,164,119,0.2)] bg-[#17181B] px-4 py-2 text-sm sm:px-6">
              {banner}
            </div>
          ) : null}
        </header>

        {/* Explicit bottom padding prevents fixed MobileBottomNav from obstructing scrollable content */}
        <main
          id="main-content"
          className="flex-1 px-4 pt-6 pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:px-6 lg:pt-8 lg:pb-12"
        >
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
        <MobileBottomNav items={navItems} navAriaLabel={navAriaLabel} />
      </div>
    </div>
  );
}
