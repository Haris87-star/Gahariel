import { useEffect, useState } from 'react';
import { Copy, Download, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { Button, SurfaceCard, useToast } from '@gahariel/ui';
import { PublicFooter, PublicHeader } from '../components/PublicSiteChrome.js';
import { buildQrMatrix } from '../lib/qrSvg.js';
import { usePreferences } from '../state/PreferencesContext.js';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const APK_SHA256 = '29AD71C19100D3CAD79CDA8F14A92D468D129911E40FA1963CFBD930B8BA8004';

export default function InstallGuidePage() {
  const { locale } = usePreferences();
  const { pushToast } = useToast();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const officialOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://gahariel.gahariel-api.workers.dev';
  const qr = buildQrMatrix(officialOrigin);
  const quiet = 2;
  const viewSize = qr.size + quiet * 2;

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  async function copyText(text: string, enTitle: string, knTitle: string) {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ title: enTitle, titleKn: knTitle, tone: 'verified' });
    } catch {
      pushToast({
        title: 'Unable to copy automatically',
        titleKn: 'ಸ್ವಯಂಚಾಲಿತವಾಗಿ ನಕಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        tone: 'attention',
      });
    }
  }

  async function handleInstallPwa() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      pushToast({
        title: 'Gahariel web app installed',
        titleKn: 'ಗಹಾರಿಯೆಲ್ ವೆಬ್ ಆ್ಯಪ್ ಸ್ಥಾಪಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
    }
  }

  return (
    <div className="min-h-screen bg-[var(--gh-bg)] text-[var(--gh-ink)]">
      <PublicHeader />

      <main className="nn-arch-grid mx-auto max-w-4xl space-y-6 px-4 py-12 sm:px-6">
        <SurfaceCard className="p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-1 h-6 w-6 shrink-0 text-[var(--gh-accent)]" />
            <div>
              <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn'
                  ? 'ಗಹಾರಿಯೆಲ್ ಆಂಡ್ರಾಯ್ಡ್ ಆ್ಯಪ್ ಡೌನ್‌ಲೋಡ್ (ಖಾಸಗಿ ಬೀಟಾ)'
                  : 'Gahariel Android App Download (Private Beta)'}
              </h1>
              <p className="mt-1 text-sm text-[var(--gh-ink-muted)]">
                {locale === 'kn'
                  ? 'Chrome ಅಥವಾ ಬ್ರೌಸರ್ ಅವಲಂಬನೆಯಿಲ್ಲದ ಸ್ವತಂತ್ರ Android ಆ್ಯಪ್ (v0.13.0-mobile-beta).'
                  : 'Standalone native Android application (v0.13.0-mobile-beta) — operates independently without Chrome.'}
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--gh-ink)]">
                com.gahariel.app · v0.13.0-mobile-beta (Build 1213)
              </span>
              <span className="rounded bg-[var(--gh-accent)] px-2.5 py-0.5 text-xs font-bold text-[var(--gh-bg)]">
                {locale === 'kn' ? 'ಖಾಸಗಿ ಬೀಟಾ' : 'Private Beta'}
              </span>
            </div>
            <p className="mt-2 text-xs text-[var(--gh-ink-soft)]">
              {locale === 'kn'
                ? 'ಬಿಡುಗಡೆ ದಿನಾಂಕ: 2026-12-25 · ಗಾತ್ರ: 56.3 MB (59,084,335 ಬೈಟ್ಸ್) · Android 7.0+ (Target API 35)'
                : 'Release Date: 2026-12-25 · Size: 56.3 MB (59,084,335 bytes) · Android 7.0+ (Target API 35)'}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="break-all font-mono text-[11px] text-[var(--gh-ink-soft)]">
                SHA-256: {APK_SHA256}
              </p>
              <Button
                type="button"
                size="md"
                variant="ghost"
                className="min-h-[44px]"
                onClick={() =>
                  void copyText(APK_SHA256, 'SHA-256 checksum copied', 'SHA-256 ಚೆಕ್‌ಸಮ್ ನಕಲಿಸಲಾಗಿದೆ')
                }
                leftIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'SHA-256 ನಕಲಿಸಿ' : 'Copy SHA-256'}
              </Button>
            </div>
            <p className="mt-2 text-xs text-[var(--gh-ink-soft)]">
              {locale === 'kn'
                ? 'ವಿತರಣೆ ಮತ್ತು ಪ್ರವೇಶ ನಿಯಮ: ಮೂಲ ಕೋಡ್ ರೆಪೊಸಿಟರಿ ಖಾಸಗಿಯಾಗಿ ಉಳಿಯುತ್ತದೆ. ಅನುಮೋದಿತ ಬೀಟಾ ಬಳಕೆದಾರರಿಗೆ ಮಾತ್ರ ಪ್ರತ್ಯೇಕ ಖಾಸಗಿ ಬೀಟಾ ಬಿಡುಗಡೆ ಮೂಲಕ APK ಹಂಚಲಾಗುತ್ತದೆ; ಸಾರ್ವಜನಿಕ ಪ್ಲೇ ಸ್ಟೋರ್ ಪ್ರಕಟಣೆ ಇನ್ನೂ ಆರಂಭವಾಗಿಲ್ಲ.'
                : 'Distribution & Access: Source code repository remains private. Signed APKs are distributed strictly to authorized beta testers via the dedicated private-beta release channel (no public Play Store launch yet).'}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--gh-ink)]">
                <Download className="h-4 w-4 text-[var(--gh-accent)]" />
                <span>
                  {locale === 'kn' ? 'ಸ್ಥಾಪನೆ ಮತ್ತು ನವೀಕರಣ ಹಂತಗಳು' : 'Installation & Upgrade Steps'}
                </span>
              </h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-[var(--gh-ink)]/90">
                <li>
                  {locale === 'kn'
                    ? 'ಅಧಿಕೃತ ಖಾಸಗಿ ಬೀಟಾ ಬಿಡುಗಡೆಯಿಂದ Gahariel.apk ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ ಮತ್ತು SHA-256 ಚೆಕ್‌ಸಮ್ ಪರಿಶೀಲಿಸಿ.'
                    : 'Download Gahariel.apk from the authorized private-beta release and verify the SHA-256 checksum above.'}
                </li>
                <li>
                  {locale === 'kn'
                    ? 'Android ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ "Install unknown apps" ಅನುಮತಿಸಿ ಮತ್ತು APK ಸ್ಥಾಪಿಸಿ (ಹಿಂದಿನ ಆವೃತ್ತಿಯಿದ್ದರೆ ನೇರವಾಗಿ ಅಪ್‌ಗ್ರೇಡ್ ಆಗುತ್ತದೆ).'
                    : 'Allow "Install unknown apps" when prompted and install Gahariel.apk (upgrades cleanly over prior com.gahariel.app builds).'}
                </li>
                <li>
                  {locale === 'kn'
                    ? 'ಸಾಧನದ ಪಾಸ್‌ಕೀ (ಬೆರಳಚ್ಚು / ಸ್ಕ್ರೀನ್-ಲಾಕ್) ಅಥವಾ 128-ಬಿಟ್ ರಿಕವರಿ ಕೋಡ್ ಬಳಸಿ ಲಾಗಿನ್ ಮಾಡಿ.'
                    : 'Sign in natively with your device passkey or account recovery code.'}
                </li>
              </ol>
              <p className="text-xs text-[var(--gh-ink-muted)]">
                {locale === 'kn'
                  ? 'ಬೆಂಬಲ ಮತ್ತು ಗೌಪ್ಯತೆ: ಆ್ಯಪ್ ಒಳಗೆ 12 ಕನ್ನಡ/ಇಂಗ್ಲಿಷ್ ಗೌಪ್ಯತಾ ನೀತಿಗಳು ಹಾಗೂ 30-ದಿನದ ಖಾತೆ ಅಳಿಸುವಿಕೆ ಸೌಲಭ್ಯ ಲಭ್ಯವಿದೆ.'
                  : 'Privacy & Support: 12 bilingual privacy policies and 30-day account deletion are built into the app.'}
              </p>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-medium text-[var(--gh-accent)]">
                <QrCode className="h-4 w-4" />
                <span>{locale === 'kn' ? 'ಅಧಿಕೃತ ಸ್ಥಾಪನೆ QR' : 'Official Install QR'}</span>
              </div>
              <svg
                role="img"
                aria-label={
                  locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ ಸ್ಥಾಪನೆ QR ಕೋಡ್' : 'Gahariel Official Install QR Code'
                }
                viewBox={`0 0 ${viewSize} ${viewSize}`}
                className="h-40 w-40 rounded bg-[#F1EDE6] p-2"
              >
                <rect width={viewSize} height={viewSize} fill="#F1EDE6" />
                {qr.modules.map((row, r) =>
                  row.map((cell, cIdx) =>
                    cell ? (
                      <rect
                        key={`${r}-${cIdx}`}
                        x={cIdx + quiet}
                        y={r + quiet}
                        width={1}
                        height={1}
                        fill="#1C1917"
                      />
                    ) : null,
                  ),
                )}
              </svg>
              <p className="mt-2 break-all text-center text-xs text-[var(--gh-ink-soft)]">{officialOrigin}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <Button
                  type="button"
                  size="md"
                  variant="secondary"
                  className="min-h-[48px]"
                  onClick={() =>
                    void copyText(
                      officialOrigin,
                      'Official install link copied',
                      'ಅಧಿಕೃತ ಸ್ಥಾಪನೆ ಲಿಂಕ್ ನಕಲಿಸಲಾಗಿದೆ',
                    )
                  }
                  leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'ಲಿಂಕ್ ನಕಲಿಸಿ' : 'Copy Install Link'}
                </Button>
                {installPrompt ? (
                  <span className="[&>button]:border-[#B3482C] [&>button]:bg-[#B3482C] [&>button]:text-[#FAF7F2] [&>button:hover]:bg-[#9A3C23]">
                    <Button
                      type="button"
                      size="md"
                      className="min-h-[48px]"
                      onClick={() => void handleInstallPwa()}
                      leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
                    >
                      {locale === 'kn' ? 'ಬ್ರೌಸರ್ ಆ್ಯಪ್ ಸ್ಥಾಪಿಸಿ' : 'Install Web App'}
                    </Button>
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-lg border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] p-4 text-xs text-[var(--gh-ink-muted)]">
            <p className="flex items-center gap-2 font-medium text-[var(--gh-ink)]">
              <ShieldCheck className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>
                {locale === 'kn'
                  ? 'ಸ್ಥಳೀಯ ಡೇಟಾ ಮತ್ತು ಹಂಚಿದ ಸಾಧನ ಸುರಕ್ಷತೆ'
                  : 'Local Draft Storage & Shared-Device Notice'}
              </span>
            </p>
            <p className="mt-1">
              {locale === 'kn'
                ? 'ಆಫ್‌ಲೈನ್ ಕರಡುಗಳು ಫೋನ್ ಬ್ರೌಸರ್ ಸಂಗ್ರಹಣೆಯಲ್ಲಿ ಉಳಿಯುತ್ತವೆ. ಬ್ರೌಸರ್ ಕ್ಯಾಶ್ ಅಳಿಸಿದರೆ ಸಿಂಕ್ ಆಗದ ಕರಡುಗಳು ಅಳಿಸಬಹುದು; ಹಂಚಿದ ಫೋನ್‌ನಲ್ಲಿ ಲಾಗ್‌ಔಟ್ ಮಾಡಿದಾಗ ಖಾಸಗಿ ಡೇಟಾ ಅಳಿಸಲಾಗುತ್ತದೆ.'
                : 'Offline drafts are stored in browser IndexedDB on this phone. Clearing browser storage may remove unsynced drafts, and logging out clears private workspace data.'}
            </p>
          </div>
        </SurfaceCard>
      </main>

      <PublicFooter showMissionBand={false} />
    </div>
  );
}
