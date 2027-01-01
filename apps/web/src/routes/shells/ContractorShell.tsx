import { useState } from 'react';
import { Link } from 'react-router';
import {
  Building2,
  ClipboardCheck,
  GitBranch,
  LayoutDashboard,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import {
  Button,
  DataTable,
  Drawer,
  InputField,
  MoneyAmount,
  ProgressIndicator,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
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

export default function ContractorShell() {
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sampleTitle, setSampleTitle] = useState('');
  const [sampleCategory, setSampleCategory] = useState('material');

  const navItems: NavItem[] = [
    {
      to: '/preview/contractor',
      label: t.shells.overview,
      icon: <LayoutDashboard className="h-5 w-5" />,
      end: true,
    },
    {
      to: '/preview/contractor-simple',
      label: t.shells.simplifiedSwitch,
      icon: <SlidersHorizontal className="h-5 w-5" />,
    },
    {
      to: '/preview/customer',
      label: t.shells.roles.customer,
      icon: <ClipboardCheck className="h-5 w-5" />,
    },
    {
      to: '/app/profile',
      label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
      icon: <User className="h-5 w-5" />,
    },
  ];

  const primarySite = FICTIONAL_SITES[0]!;
  const outstandingPaise = primarySite.revisedContractPaise - primarySite.cashReceivedPaise;

  return (
    <RoleShellLayout
      currentRolePath="/preview/contractor"
      roleLabel={t.shells.roles.contractor}
      navItems={navItems}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusIndicator tone="bronze" label={t.shells.fictionalTag} />
              <span className="text-sm text-[var(--gh-ink-muted)]">{primarySite.code}</span>
            </div>
            <h1 className="mt-2 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? primarySite.nameKn : primarySite.nameEn}
            </h1>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              to="/preview/contractor-simple"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
            >
              {t.shells.simplifiedSwitch}
            </Link>
            <span className="[&>button]:border-[#B3482C] [&>button]:bg-[#B3482C] [&>button]:text-[#FAF7F2] [&>button:hover]:bg-[#9A3C23]">
              <Button onClick={() => setDrawerOpen(true)}>
                {locale === 'kn' ? 'ಫಾರ್ಮ್ ಪೂರ್ವವೀಕ್ಷಣೆ' : 'Preview Draft Drawer'}
              </Button>
            </span>
          </div>
        </div>

        {/* Separated Financial Buckets (Never blended) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಪರಿಷ್ಕೃತ ಒಪ್ಪಂದ (ಕಾಲ್ಪನಿಕ)' : 'Revised Contract (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[var(--gh-ink)]">
              <MoneyAmount paise={primarySite.revisedContractPaise} />
            </p>
          </SurfaceCard>
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಸ್ವೀಕರಿಸಿದ ಹಣ (ಕಾಲ್ಪನಿಕ)' : 'Cash Received (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[#63c18c]">
              <MoneyAmount paise={primarySite.cashReceivedPaise} />
            </p>
          </SurfaceCard>
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ದೃಢೀಕರಿಸಿದ ಖರ್ಚು (ಕಾಲ್ಪನಿಕ)' : 'Actual Expenses (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[var(--gh-ink)]">
              <MoneyAmount paise={primarySite.actualExpensePaise} />
            </p>
          </SurfaceCard>
          <SurfaceCard>
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಗ್ರಾಹಕರಿಂದ ಬಾಕಿ (ಕಾಲ್ಪನಿಕ)' : 'Customer Balance (Sample)'}
            </p>
            <p className="mt-2 text-2xl text-[var(--gh-accent)]">
              <MoneyAmount paise={outstandingPaise} />
            </p>
          </SurfaceCard>
        </div>

        {/* Active Fictional Sites */}
        <SurfaceCard>
          <div className="flex items-center gap-2.5 border-b border-[var(--gh-hairline)] pb-3">
            <Building2 className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? 'ಮಾದರಿ ಸೈಟ್‌ಗಳು (ಕಾಲ್ಪನಿಕ)' : 'Active Site Previews (Fictional)'}
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {FICTIONAL_SITES.map((site) => (
              <div
                key={site.id}
                className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--gh-accent)]">{site.code}</span>
                  <span className="text-xs text-[var(--gh-ink-muted)]">{site.locality}</span>
                </div>
                <p className="mt-1.5 text-base font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? site.nameKn : site.nameEn}
                </p>
                <p className="mt-1 text-sm text-[var(--gh-ink-soft)]">
                  {locale === 'kn' ? site.stageLabelKn : site.stageLabelEn}
                </p>
                <div className="mt-4">
                  <ProgressIndicator
                    label={locale === 'kn' ? 'ಮಾದರಿ ಪ್ರಗತಿ' : 'Sample Milestone Progress'}
                    value={site.progressPct}
                  />
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>

        {/* ScopeLock Preview Table */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
              {locale === 'kn'
                ? 'ಸ್ಕೋಪ್‌ಲಾಕ್ ಬದಲಾವಣೆ ಮಾದರಿ (ಹಂತ 4 ರಲ್ಲಿ ಕಾರ್ಯಗತ)'
                : 'ScopeLock Preview Ledger (Implemented in Phase 4)'}
            </h2>
          </div>
          <DataTable<FictionalScopeLockPreview>
            caption={
              locale === 'kn' ? 'ಸ್ಕೋಪ್‌ಲಾಕ್ ಕಾಲ್ಪನಿಕ ಮಾದರಿ ಪಟ್ಟಿ' : 'ScopeLock fictional sample table'
            }
            rowKey={(r) => r.crNumber}
            rows={FICTIONAL_SCOPELOCK_ITEMS}
            emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ಮಾದರಿಗಳಿಲ್ಲ' : 'No sample items'}
            columns={[
              {
                key: 'cr',
                header: locale === 'kn' ? 'ಬದಲಾವಣೆ #' : 'CR',
                render: (r) => <span className="font-mono">{r.crNumber}</span>,
              },
              {
                key: 'title',
                header: locale === 'kn' ? 'ವಿವರಣೆ' : 'Description',
                render: (r) => (locale === 'kn' ? r.titleKn : r.titleEn),
              },
              {
                key: 'state',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'State',
                render: (r) => {
                  const st = humanizeStatus(r.state, locale);
                  return (
                    <StatusIndicator
                      tone={r.state === 'implemented' ? 'verified' : st.tone}
                      label={st.label}
                    />
                  );
                },
              },
              {
                key: 'delta',
                header: locale === 'kn' ? 'ಮೊತ್ತ ಬದಲಾವಣೆ' : 'Customer Delta',
                align: 'right',
                render: (r) => <MoneyAmount paise={r.customerDeltaPaise} showSign />,
              },
            ]}
          />
        </div>
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={locale === 'kn' ? 'UI ಫಾರ್ಮ್ ಪೂರ್ವವೀಕ್ಷಣೆ (ಸೇವ್ ಆಗುವುದಿಲ್ಲ)' : 'Design System Form Preview'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              {locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
            </Button>
            <Button
              onClick={() => {
                setDrawerOpen(false);
                pushToast({
                  tone: 'info',
                  title:
                    locale === 'kn'
                      ? 'ಹಂತ 1 UI ಪೂರ್ವವೀಕ್ಷಣೆ — ಡೇಟಾಬೇಸ್ ಉಳಿಸುವಿಕೆ ಹಂತ 3 ರಲ್ಲಿ'
                      : 'Phase 1 UI preview only — database saving begins in Phase 3',
                });
              }}
            >
              {locale === 'kn' ? 'ಪರೀಕ್ಷಿಸಿ' : 'Test Interaction'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ಇದು ಕೇವಲ ವಿನ್ಯಾಸ ವ್ಯವಸ್ಥೆಯ ಇನ್‌ಪುಟ್ ಪರೀಕ್ಷೆ. ಯಾವುದೇ ಖರ್ಚು ಉಳಿಸಲಾಗುವುದಿಲ್ಲ.'
              : 'Component accessibility preview only. No records are persisted in Phase 1.'}
          </p>
          <InputField
            label={locale === 'kn' ? 'ಮಾದರಿ ವಿವರ' : 'Sample Description'}
            placeholder={locale === 'kn' ? 'ಉದಾ: ಸಿಮೆಂಟ್ ಚೀಲ' : 'e.g., Cement bags'}
            value={sampleTitle}
            onChange={(e) => setSampleTitle(e.target.value)}
          />
          <SelectField
            label={locale === 'kn' ? 'ವರ್ಗ' : 'Category'}
            value={sampleCategory}
            onChange={(e) => setSampleCategory(e.target.value)}
            options={[
              { value: 'material', label: locale === 'kn' ? 'ಸಾಮಗ್ರಿ' : 'Material' },
              { value: 'labour', label: locale === 'kn' ? 'ಕಾರ್ಮಿಕ ಕೂಲಿ' : 'Labour' },
              { value: 'transport', label: locale === 'kn' ? 'ಸಾಗಣೆ' : 'Transport' },
            ]}
          />
        </div>
      </Drawer>
    </RoleShellLayout>
  );
}
