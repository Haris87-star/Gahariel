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
      label: locale === 'kn' ? 'ಗ್ರಾಹಕರು' : 'Clients & Leads',
      icon: <Users className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/profitguard',
      label: locale === 'kn' ? 'ಹಣ-ಲಾಭ' : 'Money & Profit',
      icon: <IndianRupee className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/simple',
      label: locale === 'kn' ? 'ಸುಲಭ ಮೋಡ್' : 'Simple Mode',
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
    <details className="no-print border-b border-[rgba(198,164,119,0.2)] pb-3">
      <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-[6px] border border-[rgba(198,164,119,0.34)] bg-[#17181B] px-3.5 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]">
        <LayoutGrid className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
        <span>{locale === 'kn' ? 'ಎಲ್ಲಾ ವಿಭಾಗಗಳಿಗೆ ತೆರಳಿ' : 'All Contractor Modules'}</span>
      </summary>
      <nav
        aria-label={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ವಿಭಾಗಗಳು' : 'Contractor sections'}
        className="mt-3 flex flex-wrap gap-2"
      >
        {links.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-sm font-medium ${
                isActive
                  ? 'border-[#C6A477] bg-[#242528] text-[#F1EDE6]'
                  : 'border-[rgba(241,237,230,0.16)] bg-[#17181B] text-[#b9babd] hover:text-[#F1EDE6]'
              }`
            }
          >
            <span className="text-[#C6A477]">{item.icon}</span>
            <span>{locale === 'kn' ? item.kn : item.en}</span>
          </NavLink>
        ))}
      </nav>
    </details>
  );
}
