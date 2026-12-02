import { useState } from 'react';
import { Link } from 'react-router';
import {
  BrickWall,
  Camera,
  Hammer,
  IndianRupee,
  LayoutDashboard,
  Mic,
  Users,
  Volume2,
  Wallet,
} from 'lucide-react';
import {
  Button,
  ConfirmationControls,
  Dialog,
  StatusIndicator,
  SurfaceCard,
  useToast,
  type NavItem,
} from '@nirmaan/ui';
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
  ];

  const operationalActions = [
    {
      key: 'speak',
      icon: <Mic className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.speak,
    },
    {
      key: 'expenses',
      icon: <Wallet className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.expenses,
    },
    {
      key: 'payments',
      icon: <IndianRupee className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.payments,
    },
    {
      key: 'workers',
      icon: <Users className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.workers,
    },
    {
      key: 'materials',
      icon: <BrickWall className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.materials,
    },
    {
      key: 'work',
      icon: <Hammer className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.work,
    },
    {
      key: 'photos',
      icon: <Camera className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.photos,
    },
    {
      key: 'listenAccounts',
      icon: <Volume2 className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.listenAccounts,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/contractor-simple"
      roleLabel={t.shells.roles.contractorSimple}
      navItems={navItems}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,164,119,0.2)] pb-4">
          <div>
            <StatusIndicator tone="bronze" label={t.simplified.voicePlannedTag} />
            <h1 className="mt-2 font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.simplified.heading}
            </h1>
          </div>
          <Link
            to="/preview/contractor"
            className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(241,237,230,0.28)] bg-[#17181B] px-4 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
          >
            {t.shells.professionalSwitch}
          </Link>
        </div>

        {/* Prominent Centered Microphone Hero */}
        <div className="flex flex-col items-center justify-center rounded-[8px] border border-[#C6A477] bg-[#17181B] px-6 py-7 text-center">
          <button
            type="button"
            onClick={() => setVoiceModalOpen(true)}
            className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-full border-2 border-[#C6A477] bg-[#C6A477] text-[#101113] transition-transform hover:scale-[1.03]"
            aria-label={t.simplified.voiceButtonLabel}
          >
            <Mic className="h-9 w-9" aria-hidden="true" />
          </button>
          <p className="mt-3 text-xl font-bold text-[#F1EDE6]">{t.simplified.voiceButtonLabel}</p>
          <p className="mt-1 max-w-md text-sm text-[#b9babd]">{t.simplified.voiceButtonHint}</p>
        </div>

        {/* Compact Two-Column Operational Icon Grid (8 Recognizable Actions) */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {operationalActions.map((tile) => (
            <button
              key={tile.key}
              type="button"
              onClick={() => {
                if (tile.key === 'speak') {
                  setVoiceModalOpen(true);
                } else {
                  pushToast({
                    tone: 'info',
                    title: tile.title,
                    description:
                      locale === 'kn'
                        ? 'ಈ ವಿಭಾಗವು ಪೈಲಟ್ ನವೀಕರಣದಲ್ಲಿ ಸಕ್ರಿಯಗೊಳ್ಳುತ್ತದೆ.'
                        : 'Live data entry activates in upcoming business release.',
                  });
                }
              }}
              className="flex min-h-[96px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[8px] border border-[rgba(198,164,119,0.34)] bg-[#17181B] p-4 text-center transition-colors hover:border-[#C6A477] hover:bg-[#242528]"
            >
              <span>{tile.icon}</span>
              <span className="text-base font-bold text-[#F1EDE6] sm:text-lg">{tile.title}</span>
            </button>
          ))}
        </div>

        <SurfaceCard>
          <p className="mb-3 text-sm font-medium text-[#b9babd]">{t.simplified.spokenNavNote}</p>
          <ConfirmationControls
            confirmLabel={t.simplified.confirmLabel}
            cancelLabel={t.simplified.cancelLabel}
            onConfirm={() =>
              pushToast({
                tone: 'verified',
                title: t.simplified.confirmToastTitle,
              })
            }
            onCancel={() =>
              pushToast({
                tone: 'attention',
                title: t.simplified.cancelToastTitle,
              })
            }
          />
        </SurfaceCard>
      </div>

      <Dialog
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        title={t.simplified.voicePlannedDialogTitle}
        closeLabel={locale === 'kn' ? 'ಸರಿ' : 'Close'}
        footer={
          <Button size="accessible" onClick={() => setVoiceModalOpen(false)}>
            {locale === 'kn' ? 'ಸರಿ' : 'Close'}
          </Button>
        }
      >
        <p>{t.simplified.voicePlannedDialogBody}</p>
      </Dialog>
    </RoleShellLayout>
  );
}
