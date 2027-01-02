import { useEffect } from 'react';
import {
  FileSignature,
  FileSpreadsheet,
  GitBranch,
  HardHat,
  IndianRupee,
  Layers,
  LayoutGrid,
  Megaphone,
  Mic,
  ReceiptText,
  UserPlus,
  Users,
} from 'lucide-react';
import { NavLink } from 'react-router';
import type { Locale } from '@gahariel/schemas';
import type { NavItem } from '@gahariel/ui';
import { prefetchRoute, warmRoleRoutes } from '../../lib/routePrefetch.js';

/**
 * Simplicity-First Navigation:
 * Strictly 4 primary operational destinations shown cleanly in mobile bottom navigation
 * and desktop sidebar; detailed sub-modules live contextually inside each pillar.
 */
export function useContractorNavItems(locale: Locale): NavItem[] {
  return [
    {
      to: '/app/contractor',
      label: locale === 'kn' ? 'ಕಾರ್ಯಾಚರಣೆ' : 'Operations',
      icon: <LayoutGrid className="h-5 w-5" aria-hidden="true" />,
      end: true,
      onPrefetch: () => prefetchRoute('/app/contractor'),
    },
    {
      to: '/app/contractor/customers',
      label: locale === 'kn' ? 'ಗ್ರಾಹಕರು' : 'Clients',
      icon: <Users className="h-5 w-5" aria-hidden="true" />,
      onPrefetch: () => prefetchRoute('/app/contractor/customers'),
    },
    {
      to: '/app/contractor/profitguard',
      label: locale === 'kn' ? 'ಹಣ-ಲಾಭ' : 'Money',
      icon: <IndianRupee className="h-5 w-5" aria-hidden="true" />,
      onPrefetch: () => prefetchRoute('/app/contractor/profitguard'),
    },
    {
      to: '/app/contractor/simple',
      label: locale === 'kn' ? 'ಸುಲಭ ಮೋಡ್' : 'Simple',
      icon: <Mic className="h-5 w-5" aria-hidden="true" />,
      onPrefetch: () => prefetchRoute('/app/contractor/simple'),
    },
    {
      to: '/app/contractor/team',
      label: locale === 'kn' ? 'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ' : 'Team & Access',
      icon: <UserPlus className="h-5 w-5" aria-hidden="true" />,
      onPrefetch: () => prefetchRoute('/app/contractor/team'),
    },
  ];
}

export function ContractorSubNav({ locale }: { locale: Locale }) {
  useEffect(() => warmRoleRoutes('contractor'), []);

  const links = [
    {
      to: '/app/contractor',
      en: 'Sites',
      kn: 'ಸೈಟ್‌ಗಳು',
      end: true,
      icon: <LayoutGrid className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/quotes',
      en: 'Quotations',
      kn: 'ಕೊಟೇಷನ್',
      icon: <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/contracts',
      en: 'Agreements',
      kn: 'ಒಪ್ಪಂದಗಳು',
      icon: <FileSignature className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/scopelock',
      en: 'ScopeLock',
      kn: 'ಬದಲಾವಣೆ',
      icon: <GitBranch className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/profitguard',
      en: 'ProfitGuard',
      kn: 'ಲಾಭ-ವೆಚ್ಚ',
      icon: <Layers className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/expenses',
      en: 'Expenses',
      kn: 'ಖರ್ಚು',
      icon: <ReceiptText className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/payments',
      en: 'Payments',
      kn: 'ಪಾವತಿಗಳು',
      icon: <IndianRupee className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/labour',
      en: 'LabourTrack',
      kn: 'ಕಾರ್ಮಿಕರು',
      icon: <HardHat className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/leads',
      en: 'LeadConnect',
      kn: 'ವಿಚಾರಣೆ-ಪುಟ',
      icon: <Megaphone className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/team',
      en: 'Team & Access',
      kn: 'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ',
      icon: <UserPlus className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <>
    <div className="no-print border-b border-[var(--gh-hairline)] pb-3">
      <nav
        aria-label={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ವಿಭಾಗಗಳು' : 'Contractor sections'}
        className="flex flex-nowrap gap-2 overflow-x-auto py-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-visible"
      >
        {links.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            onMouseEnter={() => prefetchRoute(item.to)}
            onFocus={() => prefetchRoute(item.to)}
            className={({ isActive }) =>
              `inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-3 py-1.5 text-sm font-medium leading-relaxed ${
                isActive
                  ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                  : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
              }`
            }
          >
            <span className="text-current">{item.icon}</span>
            <span>{locale === 'kn' ? item.kn : item.en}</span>
          </NavLink>
        ))}
      </nav>
    </div>
    {/* In-flow full-width VoiceOS action (mobile) — never covers page text */}
    <NavLink
      to="/app/contractor/simple"
      onMouseEnter={() => prefetchRoute('/app/contractor/simple')}
      onFocus={() => prefetchRoute('/app/contractor/simple')}
      aria-label={locale === 'kn' ? 'ಹಜ್ರಿ ಮಾತಾಡಿ · EN / ಕನ್ನಡ' : 'Speak hazri · EN / ಕನ್ನಡ'}
      className="no-print mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[8px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23] lg:hidden"
    >
      <Mic className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span>{locale === 'kn' ? 'ಹಜ್ರಿ ಮಾತಾಡಿ · EN / ಕನ್ನಡ' : 'Speak hazri · EN / ಕನ್ನಡ'}</span>
    </NavLink>
    {/* Small unobtrusive mic FAB, clear of full text lines */}
    <NavLink
      to="/app/contractor/simple"
      onMouseEnter={() => prefetchRoute('/app/contractor/simple')}
      onFocus={() => prefetchRoute('/app/contractor/simple')}
      aria-label={locale === 'kn' ? 'ಹಜ್ರಿ ಮಾತಾಡಿ' : 'Speak hazri'}
      className="no-print fixed right-3 bottom-20 z-40 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#B3482C] text-[#FAF7F2] shadow-[0_10px_24px_rgba(179,72,44,0.35)] hover:bg-[#9A3C23] lg:hidden"
    >
      <Mic className="h-5 w-5 shrink-0" aria-hidden="true" />
    </NavLink>
    </>
  );
}
