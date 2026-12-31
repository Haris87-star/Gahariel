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
  Users,
} from 'lucide-react';
import { NavLink } from 'react-router';
import type { Locale } from '@gahariel/schemas';
import type { NavItem } from '@gahariel/ui';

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
    },
    {
      to: '/app/contractor/customers',
      label: locale === 'kn' ? 'ಗ್ರಾಹಕರು' : 'Clients',
      icon: <Users className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/profitguard',
      label: locale === 'kn' ? 'ಹಣ-ಲಾಭ' : 'Money',
      icon: <IndianRupee className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/simple',
      label: locale === 'kn' ? 'ಸುಲಭ ಮೋಡ್' : 'Simple',
      icon: <Mic className="h-5 w-5" aria-hidden="true" />,
    },
  ];
}

export function ContractorSubNav({ locale }: { locale: Locale }) {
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
  ];

  return (
    <>
    <details className="no-print border-b border-[var(--gh-hairline)] pb-3">
      <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3.5 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]">
        <LayoutGrid className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
        <span>{locale === 'kn' ? 'ಎಲ್ಲಾ ವಿಭಾಗಗಳಿಗೆ ತೆರಳಿ' : 'All Contractor Modules'}</span>
      </summary>
      <nav
        aria-label={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ವಿಭಾಗಗಳು' : 'Contractor sections'}
        className="mt-3 flex flex-nowrap gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-visible md:pb-0"
      >
        {links.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-3 py-1.5 text-sm font-medium leading-relaxed ${
                isActive
                  ? 'border-[var(--gh-accent)] bg-[var(--gh-surface)] text-[var(--gh-ink)]'
                  : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
              }`
            }
          >
            <span className="text-[var(--gh-accent)]">{item.icon}</span>
            <span>{locale === 'kn' ? item.kn : item.en}</span>
          </NavLink>
        ))}
      </nav>
    </details>
    {/* Floating VoiceOS capsule — contractor mobile only, above the bottom nav */}
    <NavLink
      to="/app/contractor/simple"
      aria-label={locale === 'kn' ? 'ಹಜ್ರಿ ಮಾತಾಡಿ · EN / ಕನ್ನಡ' : 'Speak hazri · EN / ಕನ್ನಡ'}
      className="no-print fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#C2573A] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] shadow-[0_10px_24px_rgba(194,87,58,0.35)] hover:bg-[#A84429] lg:hidden"
    >
      <Mic className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span>{locale === 'kn' ? 'ಹಜ್ರಿ ಮಾತಾಡಿ · EN / ಕನ್ನಡ' : 'Speak hazri · EN / ಕನ್ನಡ'}</span>
    </NavLink>
    </>
  );
}
