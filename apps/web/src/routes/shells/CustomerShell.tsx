import { GitBranch, Home, ReceiptIndianRupee, ShieldCheck, User } from 'lucide-react';
import {
  DataTable,
  MoneyAmount,
  ProgressIndicator,
  StatusIndicator,
  SurfaceCard,
  type NavItem,
} from '@gahariel/ui';
import {
  FICTIONAL_SCOPELOCK_ITEMS,
  FICTIONAL_SITES,
  type FictionalScopeLockPreview,
} from '../../data/previewFixtures.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { RoleShellLayout } from './RoleShellLayout.js';

export default function CustomerShell() {
  const { locale, t } = usePreferences();
  const sampleSite = FICTIONAL_SITES[0]!;
  const customerOutstandingPaise = sampleSite.revisedContractPaise - sampleSite.cashReceivedPaise;

  const navItems: NavItem[] = [
    {
      to: '/preview/customer',
      label: t.shells.overview,
      icon: <Home className="h-5 w-5" />,
      end: true,
    },
    {
      to: '/preview/customer#changes',
      label: t.shells.scopelock,
      icon: <GitBranch className="h-5 w-5" />,
    },
    {
      to: '/preview/customer#payments',
      label: t.shells.finance,
      icon: <ReceiptIndianRupee className="h-5 w-5" />,
    },
    {
      to: '/app/profile',
      label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
      icon: <User className="h-5 w-5" />,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/customer"
      roleLabel={t.shells.roles.customer}
      navItems={navItems}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <StatusIndicator
              tone="verified"
              label={
                locale === 'kn'
                  ? 'ಗ್ರಾಹಕ ಗೌಪ್ಯತೆ ಗಡಿ ಸಕ್ರಿಯ (ಲಾಭದ ಮಾಹಿತಿ ಮರೆಮಾಡಲಾಗಿದೆ)'
                  : 'Customer Privacy Boundary (Contractor Margins Excluded)'
              }
            />
            <h1 className="mt-2 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? sampleSite.nameKn : sampleSite.nameEn}
            </h1>
          </div>
          <ShieldCheck className="h-8 w-8 text-[var(--gh-accent)]" aria-hidden="true" />
        </div>

        {/* Customer-Safe Summary Only */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಅನುಮೋದಿತ ಒಪ್ಪಂದದ ಮೊತ್ತ (ಮಾದರಿ)' : 'Approved Contract Value (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[var(--gh-ink)]">
              <MoneyAmount paise={sampleSite.revisedContractPaise} />
            </p>
          </SurfaceCard>
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಪಾವತಿಸಿದ ಮೊತ್ತ (ಮಾದರಿ)' : 'Payments Made (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[#63c18c]">
              <MoneyAmount paise={sampleSite.cashReceivedPaise} />
            </p>
          </SurfaceCard>
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಉಳಿದ ಬಾಕಿ (ಮಾದರಿ)' : 'Balance Payable (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[var(--gh-accent)]">
              <MoneyAmount paise={customerOutstandingPaise} />
            </p>
          </SurfaceCard>
        </div>

        <SurfaceCard>
          <ProgressIndicator
            label={locale === 'kn' ? sampleSite.stageLabelKn : sampleSite.stageLabelEn}
            value={sampleSite.progressPct}
          />
          <p className="mt-3 text-sm text-[var(--gh-ink-muted)]">
            {locale === 'kn'
              ? 'ಗುತ್ತಿಗೆದಾರರ ಆಂತರಿಕ ವೆಚ್ಚಗಳು, ಲಾಭದ ಅಂತರ ಮತ್ತು ಕಾರ್ಮಿಕರ ಕೂಲಿ ಗ್ರಾಹಕರ API ಯಲ್ಲಿ ಎಂದಿಗೂ ಕಳುಹಿಸಲಾಗುವುದಿಲ್ಲ.'
              : 'Internal contractor cost rates, profit margins, and worker wages are physically excluded from customer DTOs.'}
          </p>
        </SurfaceCard>

        <DataTable<FictionalScopeLockPreview>
          caption={
            locale === 'kn'
              ? 'ಗ್ರಾಹಕ ಸ್ಕೋಪ್‌ಲಾಕ್ ಮಾದರಿ ಪರಿಶೀಲನೆ ಪಟ್ಟಿ'
              : 'Customer ScopeLock sample review table'
          }
          rowKey={(r) => r.crNumber}
          rows={FICTIONAL_SCOPELOCK_ITEMS}
          emptyLabel={locale === 'kn' ? 'ಬದಲಾವಣೆ ವಿನಂತಿಗಳಿಲ್ಲ' : 'No change requests'}
          columns={[
            {
              key: 'cr',
              header: locale === 'kn' ? 'ಬದಲಾವಣೆ #' : 'CR',
              render: (r) => <span className="font-mono">{r.crNumber}</span>,
            },
            {
              key: 'desc',
              header: locale === 'kn' ? 'ಕೆಲಸದ ಬದಲಾವಣೆ' : 'Scope Change',
              render: (r) => (locale === 'kn' ? r.titleKn : r.titleEn),
            },
            {
              key: 'state',
              header: locale === 'kn' ? 'ಹಂತ' : 'Status',
              render: (r) => {
                const st = humanizeStatus(r.state, locale);
                return <StatusIndicator tone={st.tone} label={st.label} />;
              },
            },
            {
              key: 'impact',
              header: locale === 'kn' ? 'ದರ ಬದಲಾವಣೆ' : 'Price Impact',
              align: 'right',
              render: (r) => <MoneyAmount paise={r.customerDeltaPaise} showSign />,
            },
          ]}
        />
      </div>
    </RoleShellLayout>
  );
}
