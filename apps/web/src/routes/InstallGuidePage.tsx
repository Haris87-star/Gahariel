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
      : 'https://nirmaan-nexus-staging.nirmaan-api.workers.dev';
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
                {locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ ಆ್ಯಪ್ ಸ್ಥಾಪನೆ ಮಾರ್ಗದರ್ಶಿ' : 'Install Gahariel on Your Phone'}
              </h1>
              <p className="mt-1 text-sm text-[#929395]">
                {locale === 'kn'
                  ? 'ಗಹಾರಿಯೆಲ್ ಪ್ಲೇ ಸ್ಟೋರ್ ಇಲ್ಲದೆ ನೇರವಾಗಿ ಅಧಿಕೃತ ವೆಬ್ ವಿಳಾಸದಿಂದ ಸ್ಥಾಪಿಸಬಹುದಾದ PWA ಆಗಿದೆ.'
                  : 'Gahariel installs directly as a lightweight PWA from the official web origin with automatic cloud updates.'}
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#F1EDE6]">
                <Download className="h-4 w-4 text-[#C6A477]" />
                <span>{locale === 'kn' ? 'Android Chrome ಹಂತಗಳು' : 'Android (Chrome) Steps'}</span>
              </h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-[#F1EDE6]/90">
                <li>
                  {locale === 'kn'
                    ? `Chrome ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಅಧಿಕೃತ ವಿಳಾಸ ತೆರೆಯಿರಿ: ${officialOrigin}`
                    : `Open the official URL in Chrome: ${officialOrigin}`}
                </li>
                <li>
                  {locale === 'kn'
                    ? 'ಬಲ ಮೇಲ್ಭಾಗದಲ್ಲಿರುವ ಮೆನು (⋮) ಒತ್ತಿ "Add to Home screen" ಅಥವಾ "Install app" ಆಯ್ಕೆಮಾಡಿ.'
                    : 'Tap the browser menu (⋮) and choose "Install app" or "Add to Home screen".'}
                </li>
                <li>
                  {locale === 'kn'
                    ? 'ಲಾಗಿನ್ ಮಾಡಲು ನಿಮ್ಮ ಸಾಧನದ ಫಿಂಗರ್‌ಪ್ರಿಂಟ್ / ಸ್ಕ್ರೀನ್-ಲಾಕ್ ಪಾಸ್‌ಕೀ ಬಳಸಿ.'
                    : 'Sign in with your device fingerprint or screen-lock passkey.'}
                </li>
              </ol>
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
