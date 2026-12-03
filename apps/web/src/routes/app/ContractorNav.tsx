import {
  FileSignature,
  FileSpreadsheet,
  GitBranch,
  HardHat,
  IndianRupee,
  KeyRound,
  Layers,
  LayoutGrid,
  Mic,
  ReceiptText,
  Users,
  Wallet,
} from 'lucide-react';
import { NavLink } from 'react-router';
import type { Locale } from '@nirmaan/schemas';
import type { NavItem } from '@nirmaan/ui';

export function useContractorNavItems(locale: Locale): NavItem[] {
  return [
    {
      to: '/app/contractor',
      label: locale === 'kn' ? 'ಮುಖಪುಟ' : 'Operations',
      icon: <LayoutGrid className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
    {
      to: '/app/contractor/customers',
      label: locale === 'kn' ? 'ಗ್ರಾಹಕರು' : 'Customers',
      icon: <Users className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/expenses',
      label: locale === 'kn' ? 'ಖರ್ಚು' : 'Expenses',
      icon: <Wallet className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/simple',
      label: locale === 'kn' ? 'ಸುಲಭ ಮೋಡ್' : 'Simple Mode',
      icon: <Mic className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/quotes',
      label: locale === 'kn' ? 'ಕೊಟೇಷನ್' : 'Quotations',
      icon: <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/contracts',
      label: locale === 'kn' ? 'ಒಪ್ಪಂದಗಳು' : 'Agreements',
      icon: <FileSignature className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/scopelock',
      label: locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ' : 'ScopeLock',
      icon: <GitBranch className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/profitguard',
      label: locale === 'kn' ? 'ಲಾಭ-ವೆಚ್ಚ' : 'ProfitGuard',
      icon: <Layers className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/payments',
      label: locale === 'kn' ? 'ಪಾವತಿಗಳು' : 'Payments',
      icon: <IndianRupee className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/labour',
      label: locale === 'kn' ? 'ಕಾರ್ಮಿಕರು' : 'Labour & Wages',
      icon: <HardHat className="h-5 w-5" aria-hidden="true" />,
    },
    {
      to: '/app/security',
      label: locale === 'kn' ? 'ಭದ್ರತೆ' : 'Security',
      icon: <KeyRound className="h-5 w-5" aria-hidden="true" />,
    },
  ];
}

export function ContractorSubNav({ locale }: { locale: Locale }) {
  const links = [
    {
      to: '/app/contractor',
      en: 'Overview',
      kn: 'ಮುಖಪುಟ',
      end: true,
      icon: <LayoutGrid className="h-4 w-4" aria-hidden="true" />,
    },
    {
      to: '/app/contractor/customers',
      en: 'Customers',
      kn: 'ಗ್ರಾಹಕರು',
      icon: <Users className="h-4 w-4" aria-hidden="true" />,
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
      kn: 'ಬದಲಾವಣೆಗಳು',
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
      en: 'Labour & Wages',
      kn: 'ಕಾರ್ಮಿಕರು',
      icon: <HardHat className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <nav
      aria-label={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ವಿಭಾಗಗಳು' : 'Contractor sections'}
      className="no-print flex flex-wrap gap-2 border-b border-[rgba(198,164,119,0.2)] pb-3 lg:hidden"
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
  );
}
