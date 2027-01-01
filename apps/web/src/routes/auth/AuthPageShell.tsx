import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ShieldCheck, WifiOff } from 'lucide-react';
import {
  ArchitecturalReveal,
  ContrastToggle,
  GaharielWordmark,
  LanguageSelector,
} from '@gahariel/ui';
import { usePreferences } from '../../state/PreferencesContext.js';

export type AuthShellPurpose = 'login' | 'register' | 'recover' | 'utility';

export interface AuthPageShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
  variant?: 'centered' | 'cinematic';
  purpose?: AuthShellPurpose;
}

export function AuthPageShell({
  title,
  subtitle,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
  variant = 'centered',
  purpose,
}: AuthPageShellProps) {
  const { locale, contrast, isOnline, setLocale, toggleContrast, t } = usePreferences();
  const isKn = locale === 'kn';

  const resolvedPurpose: AuthShellPurpose =
    purpose ?? (variant === 'cinematic' ? 'login' : 'utility');

  const cardClasses = 'gh-glass-strong rounded-[12px] p-6 sm:p-9';

  return (
    <div className="flex min-h-screen flex-col bg-[var(--gh-bg)] text-[var(--gh-ink)]">
      <a href="#main-content" className="nn-skip-link">
        {t.meta.skipToContent}
      </a>

      <header className="sticky top-0 z-30 border-b border-[var(--gh-hairline)] bg-[var(--gh-surface)] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link to="/" className="rounded-[4px]" aria-label={t.meta.brandName}>
            <GaharielWordmark compact />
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
            className="border-t border-[#8C5610] bg-[var(--gh-surface)] px-4 py-2 text-center text-sm text-[var(--gh-ink)]"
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

      <main
        id="main-content"
        className="relative flex flex-1 items-center overflow-hidden bg-[var(--gh-bg)]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,var(--gh-bg)_0%,var(--gh-bg-soft)_55%,var(--gh-bg)_100%)]"
        >
          <img
            src="/images/sunlit/blueprint-desk.webp"
            alt=""
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover opacity-45 [data-contrast=high]:opacity-25"
          />
          <div className="absolute inset-0 bg-[linear-gradient(105deg,color-mix(in_srgb,var(--gh-bg)_90%,transparent)_0%,color-mix(in_srgb,var(--gh-bg)_72%,transparent)_55%,color-mix(in_srgb,var(--gh-bg)_45%,transparent)_100%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_78%_18%,rgba(194,87,58,0.14)_0%,transparent_60%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_50%_40%_at_12%_85%,rgba(47,93,70,0.10)_0%,transparent_60%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_85%_0%,rgba(232,213,188,0.45)_0%,transparent_60%)]" />
        </div>

        {resolvedPurpose === 'login' ? (
          <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:py-16">
            {/* Confident Sign-In Editorial Anchor */}
            <aside className="hidden space-y-6 lg:col-span-6 lg:block">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold tracking-[0.22em] text-[var(--gh-accent)] uppercase">
                  {isKn ? 'ನಿರ್ಮಾಣ ಬುದ್ಧಿಮತ್ತೆ ವೇದಿಕೆ' : 'CONSTRUCTION INTELLIGENCE'}
                </span>
                <span className="h-px w-12 bg-[rgba(198,164,119,0.5)]" aria-hidden="true" />
              </div>
              <h2 className="font-editorial text-5xl font-semibold leading-[1.02] text-[var(--gh-ink)] xl:text-6xl">
                {isKn ? (
                  <>
                    ಯೋಜಿಸಿ. ನಿರ್ಮಿಸಿ. <span className="text-[var(--gh-accent)]">ಬೆಳೆಯಿರಿ.</span>
                  </>
                ) : (
                  <>
                    Plan. Build. <span className="text-[var(--gh-accent)]">Grow.</span>
                  </>
                )}
              </h2>
              <p className="max-w-md text-base leading-relaxed text-[var(--gh-ink-soft)]">
                {isKn
                  ? 'ಪ್ರತಿ ಸೈಟ್, ಕಾರ್ಮಿಕರ ಹಾಜರಾತಿ, ಸಾಮಗ್ರಿ ವೆಚ್ಚ ಮತ್ತು ಗ್ರಾಹಕ ಒಪ್ಪಂದವನ್ನು ಒಂದೇ ವಿಶ್ವಾಸಾರ್ಹ ಕಾರ್ಯಕ್ಷೇತ್ರದಲ್ಲಿ ನಿರ್ವಹಿಸಿ.'
                  : 'Every active site, crew ledger, scope agreement, and rupee tracked in one unified operating workspace.'}
              </p>
            </aside>

            <div className="flex justify-center lg:col-span-6 lg:justify-end">
              <ArchitecturalReveal className={`w-full ${maxWidthClass}`}>
                <p className="mb-3 text-center text-[11px] font-semibold tracking-[0.22em] text-[var(--gh-accent)] uppercase lg:hidden">
                  {isKn ? 'ನಿರ್ಮಾಣ ಬುದ್ಧಿಮತ್ತೆ ವೇದಿಕೆ' : 'CONSTRUCTION INTELLIGENCE'}
                </p>
                <section className={cardClasses}>
                  <div className="border-b border-[var(--gh-hairline)] pb-5">
                    <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--gh-ink)] sm:text-4xl">
                      {title}
                    </h1>
                    {subtitle ? (
                      <p className="mt-2 text-[15px] leading-relaxed text-[var(--gh-ink-soft)]">{subtitle}</p>
                    ) : null}
                  </div>
                  <div className="mt-6">{children}</div>
                </section>
                {footer ? (
                  <div className="mt-6 text-center text-sm text-[var(--gh-ink-soft)]">{footer}</div>
                ) : null}
              </ArchitecturalReveal>
            </div>
          </div>
        ) : resolvedPurpose === 'register' ? (
          <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:py-14">
            {/* Welcoming Business Onboarding Composition */}
            <aside className="hidden space-y-7 lg:col-span-5 lg:block">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold tracking-[0.22em] text-[var(--gh-accent)] uppercase">
                  {isKn ? 'ಹೊಸ ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'NEW WORKSPACE'}
                </span>
                <span className="h-px w-12 bg-[rgba(198,164,119,0.5)]" aria-hidden="true" />
              </div>
              <h2 className="font-editorial text-4xl font-semibold leading-[1.06] text-[var(--gh-ink)] xl:text-5xl">
                {isKn ? (
                  <>
                    ನಕ್ಷೆಯಿಂದ <span className="text-[var(--gh-accent)]">ಹಸ್ತಾಂತರದವರೆಗೆ</span> ಒಂದೇ ವ್ಯವಸ್ಥೆ.
                  </>
                ) : (
                  <>
                    Built from <span className="text-[var(--gh-accent)]">blueprint to handover.</span>
                  </>
                )}
              </h2>
              <ul className="space-y-4 border-l border-[var(--gh-hairline)] pl-5 text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                <li>
                  <span className="block font-semibold text-[var(--gh-ink)]">
                    {isKn ? 'ಸೈಟ್ ಮತ್ತು ಸ್ಕೋಪ್‌ಲಾಕ್' : 'Sites & ScopeLock'}
                  </span>
                  {isKn
                    ? 'ಬದಲಾವಣೆ ಆದೇಶಗಳು ಮತ್ತು ಅನುಮೋದನೆಗಳನ್ನು ಪಾರದರ್ಶಕವಾಗಿ ದಾಖಲಿಸಿ.'
                    : 'Document change orders and client approvals before work begins.'}
                </li>
                <li>
                  <span className="block font-semibold text-[var(--gh-ink)]">
                    {isKn ? 'ಕಾರ್ಮಿಕರು ಮತ್ತು ಶನಿವಾರದ ಲೆಕ್ಕ' : 'Crew & Saturday Accounts'}
                  </span>
                  {isKn
                    ? 'ದೈನಂದಿನ ಹಾಜರಾತಿ ಮತ್ತು ಪೈಸೆ-ನಿಖರ ವಾರದ ಪಾವತಿ ಲೆಕ್ಕ.'
                    : 'Daily site attendance paired with exact paise weekly settlements.'}
                </li>
                <li>
                  <span className="block font-semibold text-[var(--gh-ink)]">
                    {isKn ? 'ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್ ವಾಯ್ಸ್‌ಓಎಸ್' : 'Kannada & English VoiceOS'}
                  </span>
                  {isKn
                    ? 'ಸೈಟ್‌ನಿಂದಲೇ ಮಾತನಾಡಿ ಹಾಜರಾತಿ ಮತ್ತು ವೆಚ್ಚ ದಾಖಲಿಸಿ.'
                    : 'Record field updates naturally in Kannada or English.'}
                </li>
              </ul>
            </aside>

            <div className="flex justify-center lg:col-span-7 lg:justify-end">
              <ArchitecturalReveal className={`w-full ${maxWidthClass}`}>
                <p className="mb-3 text-center text-[11px] font-semibold tracking-[0.22em] text-[var(--gh-accent)] uppercase lg:hidden">
                  {isKn ? 'ಹೊಸ ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'NEW WORKSPACE'}
                </p>
                <section className={cardClasses}>
                  <div className="border-b border-[var(--gh-hairline)] pb-5">
                    <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--gh-ink)] sm:text-4xl">
                      {title}
                    </h1>
                    {subtitle ? (
                      <p className="mt-2 text-[15px] leading-relaxed text-[var(--gh-ink-soft)]">{subtitle}</p>
                    ) : null}
                  </div>
                  <div className="mt-6">{children}</div>
                </section>
                {footer ? (
                  <div className="mt-6 text-center text-sm text-[var(--gh-ink-soft)]">{footer}</div>
                ) : null}
              </ArchitecturalReveal>
            </div>
          </div>
        ) : (
          /* Focused, Reassuring Recovery & Utility Composition */
          <div className="relative z-10 mx-auto flex w-full max-w-7xl justify-center px-4 py-10 sm:px-6 lg:py-16">
            <ArchitecturalReveal className={`w-full ${maxWidthClass}`}>
              {resolvedPurpose === 'recover' ? (
                <div className="mb-4 flex items-center justify-center gap-2 text-xs font-semibold tracking-[0.2em] text-[var(--gh-accent)] uppercase">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>{isKn ? 'ಸುರಕ್ಷಿತ ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ' : 'SECURE ACCOUNT RECOVERY'}</span>
                </div>
              ) : null}
              <section className={cardClasses}>
                <div className="border-b border-[var(--gh-hairline)] pb-5">
                  <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--gh-ink)] sm:text-4xl">
                    {title}
                  </h1>
                  {subtitle ? (
                    <p className="mt-2 text-[15px] leading-relaxed text-[var(--gh-ink-soft)]">{subtitle}</p>
                  ) : null}
                </div>
                <div className="mt-6">{children}</div>
              </section>
              {footer ? (
                <div className="mt-6 text-center text-sm text-[var(--gh-ink-soft)]">{footer}</div>
              ) : null}
            </ArchitecturalReveal>
          </div>
        )}
      </main>
    </div>
  );
}
