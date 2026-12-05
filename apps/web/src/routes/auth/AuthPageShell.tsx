import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { WifiOff } from 'lucide-react';
import { ContrastToggle, LanguageSelector, NirmaanWordmark } from '@gahariel/ui';
import { usePreferences } from '../../state/PreferencesContext.js';

export interface AuthPageShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
}

export function AuthPageShell({
  title,
  subtitle,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
}: AuthPageShellProps) {
  const { locale, contrast, isOnline, setLocale, toggleContrast, t } = usePreferences();

  return (
    <div className="flex min-h-screen flex-col bg-[#101113] text-[#F1EDE6]">
      <a href="#main-content" className="nn-skip-link">
        {t.meta.skipToContent}
      </a>

      <header className="border-b border-[rgba(198,164,119,0.22)] bg-[#101113]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link to="/" className="rounded-[4px]" aria-label={t.meta.brandName}>
            <NirmaanWordmark compact />
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <LanguageSelector
              locale={locale}
              onChange={setLocale}
              label={t.meta.languageGroupLabel}
            />
            <ContrastToggle
              contrast={contrast}
              onToggle={toggleContrast}
              label={t.meta.highContrastLabel}
              activeLabel={t.meta.highContrastActiveLabel}
            />
          </div>
        </div>
        {!isOnline && (
          <div
            role="status"
            className="border-t border-[#C68B3C] bg-[#17181B] px-4 py-2 text-center text-sm text-[#f0b65a]"
          >
            <span className="inline-flex items-center gap-2">
              <WifiOff className="h-4 w-4" aria-hidden="true" />
              {locale === 'kn'
                ? 'ಆಫ್‌ಲೈನ್ ಸ್ಥಿತಿ: ದೃಢೀಕರಣ ಮತ್ತು ಪಾಸ್‌ಕೀ ಕ್ರಿಯೆಗಳಿಗೆ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ.'
                : 'Offline: internet connectivity is required for passkey sign-in and verification.'}
            </span>
          </div>
        )}
      </header>

      <main id="main-content" className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div className={`w-full ${maxWidthClass}`}>
          <section className="rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#242528] p-6 sm:p-8">
            <div className="border-b border-[rgba(241,237,230,0.12)] pb-5">
              <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F1EDE6]">
                {title}
              </h1>
              {subtitle ? (
                <p className="mt-2 text-[15px] leading-relaxed text-[#b9babd]">{subtitle}</p>
              ) : null}
            </div>
            <div className="mt-6">{children}</div>
          </section>
          {footer ? <div className="mt-5 text-center text-sm text-[#b9babd]">{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}
