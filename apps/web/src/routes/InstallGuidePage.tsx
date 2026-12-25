import { Link } from 'react-router';
import { ArrowLeft, Download, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { SurfaceCard } from '@gahariel/ui';
import { buildQrMatrix } from '../lib/qrSvg.js';
import { usePreferences } from '../state/PreferencesContext.js';

export default function InstallGuidePage() {
  const { locale, setLocale } = usePreferences();
  const officialOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://gahariel.gahariel-api.workers.dev';
  const qr = buildQrMatrix(officialOrigin);
  const quiet = 2;
  const viewSize = qr.size + quiet * 2;

  return (
    <div className="min-h-screen bg-[#101113] px-4 py-8 text-[#F1EDE6]">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#242528] bg-[#242528]/60 px-4 py-2 text-sm text-[#F1EDE6] hover:border-[#C6A477]"
          >
            <ArrowLeft className="h-4 w-4 text-[#C6A477]" />
            <span>{locale === 'kn' ? 'ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ' : 'Back to Home'}</span>
          </Link>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void setLocale('en')}
              className={`min-h-[48px] rounded-lg border px-4 text-sm font-medium ${
                locale === 'en'
                  ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                  : 'border-[#242528] text-[#F1EDE6]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => void setLocale('kn')}
              className={`min-h-[48px] rounded-lg border px-4 text-sm font-medium ${
                locale === 'kn'
                  ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                  : 'border-[#242528] text-[#F1EDE6]'
              }`}
            >
              ಕನ್ನಡ
            </button>
          </div>
        </div>

        <SurfaceCard className="p-6">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-1 h-6 w-6 shrink-0 text-[#C6A477]" />
            <div>
              <h1 className="font-serif text-2xl font-semibold text-[#F1EDE6]">
                {locale === 'kn'
                  ? 'ಗಹಾರಿಯೆಲ್ ಆಂಡ್ರಾಯ್ಡ್ ಆ್ಯಪ್ ಡೌನ್‌ಲೋಡ್ (ಖಾಸಗಿ ಬೀಟಾ)'
                  : 'Gahariel Android App Download (Private Beta)'}
              </h1>
              <p className="mt-1 text-sm text-[#929395]">
                {locale === 'kn'
                  ? 'Chrome ಅಥವಾ ಬ್ರೌಸರ್ ಅವಲಂಬನೆಯಿಲ್ಲದ ಸ್ವತಂತ್ರ Android ಆ್ಯಪ್ (v0.12.10-mobile-beta).'
                  : 'Standalone native Android application (v0.12.10-mobile-beta) — operates independently without Chrome.'}
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-[rgba(198,164,119,0.35)] bg-[#101113] p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#F1EDE6]">
                com.gahariel.app · v0.12.10-mobile-beta (Build 1210)
              </span>
              <span className="rounded bg-[#C6A477] px-2.5 py-0.5 text-xs font-bold text-[#101113]">
                {locale === 'kn' ? 'ಖಾಸಗಿ ಬೀಟಾ' : 'Private Beta'}
              </span>
            </div>
            <p className="mt-2 text-xs text-[#d4d2cc]">
              {locale === 'kn'
                ? 'ಬಿಡುಗಡೆ ದಿನಾಂಕ: 2026-12-25 · ಗಾತ್ರ: 56.3 MB (59,050,975 ಬೈಟ್ಸ್) · Android 7.0+ (Target API 35)'
                : 'Release Date: 2026-12-25 · Size: 56.3 MB (59,050,975 bytes) · Android 7.0+ (Target API 35)'}
            </p>
            <p className="mt-1 break-all font-mono text-[11px] text-[#929395]">
              SHA-256: 40DAF9112F488A7F0EE315E0878D47A17EC859FB680F620914226D8E7B9C24A5
            </p>
            <p className="mt-2 text-xs text-[#929395]">
              {locale === 'kn'
                ? 'ವಿತರಣೆ ಮತ್ತು ಪ್ರವೇಶ ನಿಯಮ: ಮೂಲ ಕೋಡ್ ರೆಪೊಸಿಟರಿ ಖಾಸಗಿಯಾಗಿ ಉಳಿಯುತ್ತದೆ. ಅನುಮೋದಿತ ಪೈಲಟ್ ಬಳಕೆದಾರರಿಗೆ ಮಾತ್ರ ಪ್ರತ್ಯೇಕ ಖಾಸಗಿ ಬೀಟಾ ಬಿಡುಗಡೆ ಮೂಲಕ APK ಹಂಚಲಾಗುತ್ತದೆ; ಸಾರ್ವಜನಿಕ ಪ್ಲೇ ಸ್ಟೋರ್ ಪ್ರಕಟಣೆ ಇನ್ನೂ ಆರಂಭವಾಗಿಲ್ಲ.'
                : 'Distribution & Access: Source code repository remains private. Signed APKs are distributed strictly to authorized pilot testers via the dedicated private-beta release channel (no public Play Store launch yet).'}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#F1EDE6]">
                <Download className="h-4 w-4 text-[#C6A477]" />
                <span>
                  {locale === 'kn' ? 'ಸ್ಥಾಪನೆ ಮತ್ತು ನವೀಕರಣ ಹಂತಗಳು' : 'Installation & Upgrade Steps'}
                </span>
              </h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-[#F1EDE6]/90">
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
                    : 'Sign in natively with your device passkey (Android Credential Manager) or 128-bit recovery code.'}
                </li>
              </ol>
              <p className="text-xs text-[#929395]">
                {locale === 'kn'
                  ? 'ಬೆಂಬಲ ಮತ್ತು ಗೌಪ್ಯತೆ: ಆ್ಯಪ್ ಒಳಗೆ 12 ಕನ್ನಡ/ಇಂಗ್ಲಿಷ್ ಗೌಪ್ಯತಾ ನೀತಿಗಳು ಹಾಗೂ 30-ದಿನದ ಖಾತೆ ಅಳಿಸುವಿಕೆ ಸೌಲಭ್ಯ ಲಭ್ಯವಿದೆ.'
                  : 'Privacy & Support: 12 bilingual privacy policies and 30-day account deletion are built into the app.'}
              </p>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border border-[#242528] bg-[#101113] p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-medium text-[#C6A477]">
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
                        fill="#101113"
                      />
                    ) : null,
                  ),
                )}
              </svg>
              <p className="mt-2 break-all text-center text-xs text-[#929395]">{officialOrigin}</p>
            </div>
          </div>

          <div className="mt-6 rounded-lg border border-[#242528] bg-[#101113]/70 p-4 text-xs text-[#929395]">
            <p className="flex items-center gap-2 font-medium text-[#F1EDE6]">
              <ShieldCheck className="h-4 w-4 text-[#C6A477]" />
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
      </div>
    </div>
  );
}
