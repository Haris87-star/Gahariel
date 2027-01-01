import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Menu, X } from 'lucide-react';
import { ContrastToggle, GaharielMonogram, GaharielWordmark, LanguageSelector } from '@gahariel/ui';
import { isDevPreviewsEnabled } from '../config/devMode.js';
import { useAuth } from '../state/AuthContext.js';
import { usePreferences } from '../state/PreferencesContext.js';

export function PublicHeader() {
  const { contrast, isOnline, t, setLocale, locale, toggleContrast } = usePreferences();
  const { authenticated } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    {
      to: '/#blueprint-to-life',
      label: locale === 'kn' ? 'ಪರಿಹಾರಗಳು' : 'Solutions',
      isAnchor: true,
    },
    {
      to: '/#pillars',
      label: locale === 'kn' ? 'ಉತ್ಪನ್ನಗಳು' : 'Products',
      isAnchor: true,
    },
    {
      to: '/#faq',
      label: locale === 'kn' ? 'ಸಂಪನ್ಮೂಲಗಳು' : 'Resources',
      isAnchor: true,
    },
    {
      to: '/about',
      label: locale === 'kn' ? 'ಕಂಪನಿ' : 'Company',
      isAnchor: false,
    },
  ];

  return (
    <>
      {!isOnline ? (
        <div
          role="status"
          className="border-b border-[#8C5610] bg-[var(--gh-surface)] px-4 py-2 text-center text-sm font-medium text-[var(--gh-ink)]"
        >
          {t.meta.offlineHonestBanner}
        </div>
      ) : null}

      <header className="sticky top-0 z-40 border-b border-[var(--gh-hairline)] bg-[var(--gh-surface)] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-[68px] max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <Link to="/" className="shrink-0 rounded-[4px]">
            <GaharielWordmark compact />
          </Link>

          <nav
            aria-label={locale === 'kn' ? 'ಮುಖ್ಯ ನ್ಯಾವಿಗೇಷನ್' : 'Primary navigation'}
            className="hidden items-center gap-8 lg:flex"
          >
            {navLinks.map((item) =>
              item.isAnchor ? (
                <a
                  key={item.to}
                  href={item.to}
                  className="group relative inline-flex min-h-[44px] items-center text-[14px] font-medium text-[var(--gh-ink-soft)] transition-colors hover:text-[var(--gh-ink)]"
                >
                  <span>{item.label}</span>
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-2 h-px origin-left scale-x-0 bg-[var(--gh-accent)] transition-transform duration-200 group-hover:scale-x-100"
                  />
                </a>
              ) : (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group relative inline-flex min-h-[44px] items-center text-[14px] font-medium text-[var(--gh-ink-soft)] transition-colors hover:text-[var(--gh-ink)]"
                >
                  <span>{item.label}</span>
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-2 h-px origin-left scale-x-0 bg-[var(--gh-accent)] transition-transform duration-200 group-hover:scale-x-100"
                  />
                </Link>
              ),
            )}
          </nav>

          <div className="flex items-center gap-2 lg:gap-3">
            <LanguageSelector
              locale={locale}
              onChange={setLocale}
              label={t.meta.languageGroupLabel}
            />
            <div className="hidden items-center gap-2.5 lg:flex">
              <ContrastToggle
                contrast={contrast}
                onToggle={toggleContrast}
                label={t.meta.highContrastLabel}
                activeLabel={t.meta.highContrastActiveLabel}
              />
              {!authenticated ? (
                <Link
                  to="/login"
                  className="inline-flex min-h-[44px] items-center px-3 text-sm font-medium text-[var(--gh-ink-soft)] transition-colors hover:text-[var(--gh-ink)]"
                >
                  {t.auth.signIn}
                </Link>
              ) : null}
              <Link
                to={authenticated ? '/app' : '/register'}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--gh-accent)] px-5 py-2 text-sm font-bold text-[var(--gh-ink)] transition-colors hover:bg-[#d3b68d]"
              >
                <span>
                  {authenticated
                    ? t.auth.openWorkspace
                    : locale === 'kn'
                      ? 'ಪ್ರಾರಂಭಿಸಿ'
                      : 'Get Started'}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-label={locale === 'kn' ? 'ಮೆನು ತೆರೆಯಿರಿ' : 'Toggle menu'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] lg:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="border-t border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-4 py-4 text-[var(--gh-ink)] lg:hidden">
            <div className="flex flex-col gap-2">
              {navLinks.map((item) =>
                item.isAnchor ? (
                  <a
                    key={item.to}
                    href={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className="min-h-[44px] py-2 text-base font-medium text-[var(--gh-ink)]"
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className="min-h-[44px] py-2 text-base font-medium text-[var(--gh-ink)]"
                  >
                    {item.label}
                  </Link>
                ),
              )}
              <Link
                to="/install"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] py-2 text-base font-medium text-[var(--gh-ink)]"
              >
                {locale === 'kn' ? 'ಆಂಡ್ರಾಯ್ಡ್ ಆ್ಯಪ್' : 'Android App'}
              </Link>
              <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-[var(--gh-hairline)] pt-3">
                <ContrastToggle
                  contrast={contrast}
                  onToggle={toggleContrast}
                  label={t.meta.highContrastLabel}
                  activeLabel={t.meta.highContrastActiveLabel}
                />
                <Link
                  to={authenticated ? '/app' : '/login'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-[48px] items-center rounded-full border border-[var(--gh-accent)] px-5 py-2 text-sm font-semibold text-[var(--gh-ink)]"
                >
                  {authenticated ? t.auth.openWorkspace : t.auth.signIn}
                </Link>
              </div>
            </div>
          </div>
        ) : null}
      </header>
    </>
  );
}

export function PublicFooter({ showMissionBand = true }: { showMissionBand?: boolean }) {
  const { locale, t } = usePreferences();
  const devPreviews = isDevPreviewsEnabled();

  return (
    <>
      {showMissionBand ? (
        <section className="relative overflow-hidden border-t border-b border-[var(--gh-hairline)]">
          <img
            src="/images/sunlit/courtyard-living.webp"
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover object-left opacity-80"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(90deg,rgba(246,243,238,0.25)_0%,var(--gh-bg-soft)_45%,var(--gh-bg)_100%)]"
          />
          <div className="relative mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-4 py-16 sm:px-6 lg:flex-row lg:items-center lg:py-24">
            <div className="space-y-3 lg:ml-auto lg:max-w-lg">
              <p className="text-[11px] font-semibold tracking-[0.22em] text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಶಾಶ್ವತ ನಿರ್ಮಾಣ ಮೌಲ್ಯ' : 'ARCHITECTURAL CONTINUITY'}
              </p>
              <h2 className="font-editorial text-3xl font-semibold leading-[1.06] text-[var(--gh-ink)] sm:text-4xl lg:text-5xl">
                {locale === 'kn' ? (
                  <>
                    ಹೆಚ್ಚು ಬಲಿಷ್ಠ, <span className="text-[var(--gh-accent)]">ಸ್ಮಾರ್ಟ್ ನಾಳೆಗಾಗಿ ನಿರ್ಮಾಣ.</span>
                  </>
                ) : (
                  <>
                    Building a smarter, <span className="text-[var(--gh-accent)]">stronger tomorrow.</span>
                  </>
                )}
              </h2>
            </div>

            <div className="flex items-center gap-4 border-l border-[var(--gh-hairline-strong)] pl-6">
              <GaharielMonogram size={48} variant="bronze" aria-hidden="true" />
              <div>
                <p className="font-editorial text-2xl font-semibold tracking-[0.14em] text-[var(--gh-ink)]">
                  GAHARIEL
                </p>
                <p className="text-xs text-[var(--gh-accent)]">
                  {locale === 'kn'
                    ? 'ಉತ್ತಮ ನಿರ್ಮಾಣದ ಕಲೆ · ಬೆಂಗಳೂರು'
                    : 'The Intelligence Behind What the World Builds.'}
                </p>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <footer className="bg-[var(--gh-bg)] py-8">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6">
          <p className="text-xs text-[var(--gh-ink-soft)]">{t.landing.footerDisclaimer}</p>
          <div className="flex flex-wrap items-center gap-5 text-xs text-[var(--gh-ink-soft)]">
            <Link
              to="/about"
              className="min-h-[36px] inline-flex items-center hover:text-[var(--gh-accent)]"
            >
              {locale === 'kn' ? 'ಸ್ಥಾಪಕರು ಮತ್ತು ದೃಷ್ಟಿಕೋನ' : 'Founder & Vision'}
            </Link>
            <Link
              to="/install"
              className="min-h-[36px] inline-flex items-center hover:text-[var(--gh-accent)]"
            >
              {locale === 'kn' ? 'ಆಂಡ್ರಾಯ್ಡ್ ಆ್ಯಪ್' : 'Android App'}
            </Link>
            {devPreviews ? (
              <Link
                to="/preview/contractor"
                className="min-h-[36px] inline-flex items-center text-[var(--gh-accent)] hover:underline"
              >
                {t.nav.devPreviews}
              </Link>
            ) : null}
          </div>
        </div>
      </footer>
    </>
  );
}
