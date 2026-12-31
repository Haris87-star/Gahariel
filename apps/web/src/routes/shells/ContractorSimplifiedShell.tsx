import { useState } from 'react';
import { Link } from 'react-router';
import { Building2, HardHat, IndianRupee, LayoutDashboard, Mic, User, Users } from 'lucide-react';
import {
  Button,
  ConfirmationControls,
  Dialog,
  StatusIndicator,
  SurfaceCard,
  useToast,
  type NavItem,
} from '@gahariel/ui';
import { usePreferences } from '../../state/PreferencesContext.js';
import { RoleShellLayout } from './RoleShellLayout.js';

export default function ContractorSimplifiedShell() {
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);

  const navItems: NavItem[] = [
    {
      to: '/preview/contractor-simple',
      label: t.shells.simplifiedSwitch,
      icon: <Mic className="h-5 w-5" />,
      end: true,
    },
    {
      to: '/preview/contractor',
      label: t.shells.professionalSwitch,
      icon: <LayoutDashboard className="h-5 w-5" />,
    },
    {
      to: '/app/profile',
      label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
      icon: <User className="h-5 w-5" />,
    },
  ];

  const categories = [
    {
      key: 'projects',
      icon: <Building2 className="h-8 w-8 text-[var(--gh-accent)]" aria-hidden="true" />,
      title: locale === 'kn' ? 'ಯೋಜನೆಗಳು' : 'Projects',
    },
    {
      key: 'workers',
      icon: <HardHat className="h-8 w-8 text-[var(--gh-accent)]" aria-hidden="true" />,
      title: t.simplified.actions.workers.title,
    },
    {
      key: 'money',
      icon: <IndianRupee className="h-8 w-8 text-[var(--gh-accent)]" aria-hidden="true" />,
      title: locale === 'kn' ? 'ಹಣ ಮತ್ತು ಖರ್ಚು' : 'Money',
    },
    {
      key: 'customers',
      icon: <Users className="h-8 w-8 text-[var(--gh-accent)]" aria-hidden="true" />,
      title: locale === 'kn' ? 'ಗ್ರಾಹಕರು' : 'Customers',
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/contractor-simple"
      roleLabel={t.shells.roles.contractorSimple}
      navItems={navItems}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--gh-hairline)] pb-4">
          <div>
            <StatusIndicator tone="bronze" label={t.simplified.voicePlannedTag} />
            <h1 className="mt-2 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
              {t.simplified.heading}
            </h1>
          </div>
          <Link
            to="/preview/contractor"
            className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            {t.shells.professionalSwitch}
          </Link>
        </div>

        {/* Prominent Centered Microphone Hero */}
        <div className="flex flex-col items-center justify-center rounded-[8px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-6 py-7 text-center">
          <button
            type="button"
            onClick={() => setVoiceModalOpen(true)}
            className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-full border-2 border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)] transition-transform hover:scale-[1.03]"
            aria-label={t.simplified.voiceButtonLabel}
          >
            <Mic className="h-9 w-9" aria-hidden="true" />
          </button>
          <p className="mt-3 text-xl font-bold text-[var(--gh-ink)]">{t.simplified.voiceButtonLabel}</p>
          <p className="mt-1 max-w-md text-sm text-[var(--gh-ink-soft)]">{t.simplified.voiceButtonHint}</p>
        </div>

        {/* Four Primary Operational Categories */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {categories.map((tile) => (
            <button
              key={tile.key}
              type="button"
              onClick={() =>
                pushToast({
                  tone: 'info',
                  title: tile.title,
                  description:
                    locale === 'kn'
                      ? 'ಈ ವಿಭಾಗದ ಲೈವ್ ಡೇಟಾ ಸೈನ್ ಇನ್ ಮಾಡಿದ ನಂತರ ಲಭ್ಯವಿರುತ್ತದೆ.'
                      : 'Live category actions activate once signed in.',
                })
              }
              className="flex min-h-[112px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-4 text-center transition-colors hover:border-[var(--gh-accent)] hover:bg-[var(--gh-bg-soft)]"
            >
              <span>{tile.icon}</span>
              <span className="text-base font-bold text-[var(--gh-ink)] sm:text-lg">{tile.title}</span>
            </button>
          ))}
        </div>

        <SurfaceCard>
          <p className="mb-3 text-sm font-medium text-[var(--gh-ink-soft)]">{t.simplified.spokenNavNote}</p>
          <ConfirmationControls
            confirmLabel={t.simplified.confirmLabel}
            cancelLabel={t.simplified.cancelLabel}
            onConfirm={() =>
              pushToast({
                tone: 'verified',
                title: t.simplified.confirmToastTitle,
                titleKn: 'ಉಳಿಸುವ ದೃಢೀಕರಣ ಪರೀಕ್ಷಿಸಲಾಗಿದೆ',
              })
            }
            onCancel={() =>
              pushToast({
                tone: 'attention',
                title: t.simplified.cancelToastTitle,
                titleKn: 'ತಿದ್ದುಪಡಿ ಕ್ರಿಯೆ ಪರೀಕ್ಷಿಸಲಾಗಿದೆ',
              })
            }
          />
        </SurfaceCard>
      </div>

      <Dialog
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        title={t.simplified.voicePlannedDialogTitle}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <Button size="accessible" onClick={() => setVoiceModalOpen(false)}>
            {locale === 'kn' ? 'ಸರಿ' : 'Understood'}
          </Button>
        }
      >
        <p className="text-base leading-relaxed text-[var(--gh-ink)]">
          {t.simplified.voicePlannedDialogBody}
        </p>
      </Dialog>
    </RoleShellLayout>
  );
}
