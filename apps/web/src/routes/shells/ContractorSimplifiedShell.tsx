import { useState } from 'react';
import { Link } from 'react-router';
import {
  BrickWall,
  Camera,
  GitPullRequest,
  Hammer,
  IndianRupee,
  LayoutDashboard,
  Mic,
  Users,
} from 'lucide-react';
import {
  Button,
  ConfirmationControls,
  Dialog,
  StatusIndicator,
  SurfaceCard,
  VoiceControlButton,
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

  const quickTiles = [
    {
      key: 'expenses',
      icon: <IndianRupee className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.expenses,
    },
    {
      key: 'workers',
      icon: <Users className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.workers,
    },
    {
      key: 'materials',
      icon: <BrickWall className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.materials,
    },
    {
      key: 'work',
      icon: <Hammer className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.work,
    },
    {
      key: 'photos',
      icon: <Camera className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.photos,
    },
    {
      key: 'changes',
      icon: <GitPullRequest className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
      ...t.simplified.actions.changes,
    },
  ];

  return (
    <RoleShellLayout
      currentRolePath="/preview/contractor-simple"
      roleLabel={t.shells.roles.contractorSimple}
      navItems={navItems}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <StatusIndicator tone="bronze" label={t.simplified.voicePlannedTag} />
            <h1 className="mt-2 font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.simplified.heading}
            </h1>
            <p className="mt-1 text-base text-[#b9babd]">{t.simplified.subheading}</p>
          </div>
          <Link
            to="/preview/contractor"
            className="inline-flex min-h-[56px] items-center rounded-[8px] border border-[rgba(241,237,230,0.28)] bg-[#17181B] px-5 py-3 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
          >
            {t.shells.professionalSwitch}
          </Link>
        </div>

        {/* Oversized Kannada Microphone Entry (Honest Planned Phase 7 Status) */}
        <VoiceControlButton
          label={t.simplified.voiceButtonLabel}
          hint={t.simplified.voiceButtonHint}
          statusTag={t.simplified.voicePlannedTag}
          onPress={() => setVoiceModalOpen(true)}
        />

        {/* Large Recognizable Functional Action Tiles (>= 64px touch target, zero clipping on 360px) */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {quickTiles.map((tile) => (
            <button
              key={tile.key}
              type="button"
              onClick={() =>
                pushToast({
                  tone: 'info',
                  title: `${tile.title} (${tile.subtitle})`,
                  description:
                    locale === 'kn'
                      ? 'ಪೂರ್ಣ ದಾಖಲೆ ಕ್ರಿಯೆ ಮುಂದಿನ ಹಂತದಲ್ಲಿ ಸೇರುತ್ತದೆ.'
                      : 'Interactive persistence will be enabled in Phase 3+.',
                })
              }
              className="flex min-h-[84px] items-center gap-4 rounded-[10px] border-2 border-[rgba(198,164,119,0.38)] bg-[#17181B] p-4 text-left transition-colors hover:border-[#C6A477] hover:bg-[#242528] cursor-pointer sm:min-h-[120px] sm:flex-col sm:items-start sm:justify-between sm:p-5"
            >
              <span className="shrink-0">{tile.icon}</span>
              <div className="min-w-0">
                <p className="text-lg font-bold text-[#F1EDE6] leading-snug">{tile.title}</p>
                <p className="text-sm text-[#b9babd]">{tile.subtitle}</p>
              </div>
            </button>
          ))}
        </div>

        {/* Accessible Binary Confirmation Pattern Preview */}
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
        closeLabel={t.landing.authDialogClose}
        footer={
          <Button size="accessible" onClick={() => setVoiceModalOpen(false)}>
            {t.landing.authDialogClose}
          </Button>
        }
      >
        <p>{t.simplified.voicePlannedDialogBody}</p>
      </Dialog>
    </RoleShellLayout>
  );
}
