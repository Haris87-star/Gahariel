import { useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  ChevronDown,
  HardHat,
  IndianRupee,
  Menu,
  Mic,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { ContrastToggle, LanguageSelector, NirmaanMonogram, NirmaanWordmark } from '@nirmaan/ui';
import { isDevPreviewsEnabled } from '../config/devMode.js';
import { useAuth } from '../state/AuthContext.js';
import { usePreferences } from '../state/PreferencesContext.js';

/**
 * Original architectural section elevation SVG — first-party vector drawing
 * inspired by residential concrete/masonry blueprints on Imperial Black.
 */
function ArchitecturalElevationGraphic({ ariaLabel }: { ariaLabel: string }) {
  return (
    <svg
      viewBox="0 0 460 320"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={ariaLabel}
      className="h-auto w-full"
    >
      <rect
        x="1"
        y="1"
        width="458"
        height="318"
        rx="6"
        fill="#131417"
        stroke="#C6A477"
        strokeOpacity="0.28"
      />
      <line
        x1="36"
        y1="268"
        x2="424"
        y2="268"
        stroke="#F1EDE6"
        strokeOpacity="0.28"
        strokeWidth="1.5"
      />
      <line
        x1="36"
        y1="180"
        x2="424"
        y2="180"
        stroke="#C6A477"
        strokeOpacity="0.2"
        strokeDasharray="4 4"
      />
      <line
        x1="36"
        y1="98"
        x2="424"
        y2="98"
        stroke="#C6A477"
        strokeOpacity="0.2"
        strokeDasharray="4 4"
      />

      {/* Ground + Upper Architectural Volumes */}
      <rect
        x="86"
        y="108"
        width="170"
        height="160"
        stroke="#F1EDE6"
        strokeOpacity="0.82"
        strokeWidth="1.5"
      />
      <rect x="256" y="148" width="114" height="120" stroke="#C6A477" strokeWidth="1.5" />
      <rect
        x="74"
        y="98"
        width="194"
        height="10"
        fill="#242528"
        stroke="#C6A477"
        strokeWidth="1.2"
      />

      {/* Structural Openings */}
      <rect
        x="116"
        y="132"
        width="46"
        height="40"
        stroke="#C6A477"
        strokeOpacity="0.65"
        strokeWidth="1.2"
      />
      <rect
        x="180"
        y="132"
        width="46"
        height="40"
        stroke="#C6A477"
        strokeOpacity="0.65"
        strokeWidth="1.2"
      />
      <rect
        x="116"
        y="198"
        width="46"
        height="70"
        stroke="#F1EDE6"
        strokeOpacity="0.58"
        strokeWidth="1.2"
      />
      <rect
        x="284"
        y="176"
        width="58"
        height="92"
        stroke="#C6A477"
        strokeOpacity="0.72"
        strokeWidth="1.2"
      />

      {/* Vertical Datum Line */}
      <line
        x1="392"
        y1="74"
        x2="392"
        y2="268"
        stroke="#C6A477"
        strokeOpacity="0.4"
        strokeWidth="1"
      />
      <circle cx="392" cy="98" r="3" fill="#C6A477" />
      <circle cx="392" cy="180" r="3" fill="#C6A477" />
      <text
        x="314"
        y="88"
        fill="#C6A477"
        fontSize="11"
        fontFamily="Manrope, sans-serif"
        letterSpacing="1.6"
      >
        DATUM +9.45 M
      </text>
      <text
        x="86"
        y="294"
        fill="#929395"
        fontSize="10.5"
        fontFamily="Manrope, sans-serif"
        letterSpacing="1.4"
      >
        ELEVATION A-A · VERIFIED SITE LEDGER
      </text>
    </svg>
  );
}

export default function PublicLandingPage() {
  const { contrast, isOnline, t, setLocale, locale, toggleContrast } = usePreferences();
  const { authenticated } = useAuth();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const devPreviews = isDevPreviewsEnabled();

  return (
    <div className="min-h-screen bg-[#101113] text-[#F1EDE6]">
      <a href="#main-content" className="nn-skip-link">
        {t.meta.skipToContent}
      </a>

      {!isOnline ? (
        <div
          role="status"
          className="border-b border-[#C68B3C] bg-[#17181B] px-4 py-2 text-center text-sm font-medium text-[#F1EDE6]"
        >
          {t.meta.offlineHonestBanner}
        </div>
      ) : null}

      {/* Compact Architectural Header */}
      <header className="sticky top-0 z-30 border-b border-[rgba(198,164,119,0.2)] bg-[#101113]/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
        <div className="mx-auto flex min-h-[64px] max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
          <Link to="/" className="shrink-0 rounded-[4px]">
            <NirmaanWordmark compact />
          </Link>

          <nav
            aria-label={locale === 'kn' ? 'ಮುಖ್ಯ ನ್ಯಾವಿಗೇಷನ್' : 'Primary navigation'}
            className="hidden items-center gap-7 lg:flex"
          >
            <a
              href="#ecosystem"
              className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-[#b9babd] transition-colors hover:text-[#F1EDE6]"
            >
              {t.nav.ecosystem}
            </a>
            <a
              href="#scopelock"
              className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-[#b9babd] transition-colors hover:text-[#F1EDE6]"
            >
              {t.nav.scopelock}
            </a>
            <a
              href="#profitguard"
              className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-[#b9babd] transition-colors hover:text-[#F1EDE6]"
            >
              {t.nav.profitguard}
            </a>
            <a
              href="#faq"
              className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-[#b9babd] transition-colors hover:text-[#F1EDE6]"
            >
              {t.nav.faq}
            </a>
          </nav>

          {/* Right Controls: Single LanguageSelector shared cleanly across mobile & desktop */}
          <div className="flex items-center gap-1.5 lg:gap-2.5">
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
              <Link
                to={authenticated ? '/app' : '/login'}
                className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[#C6A477] bg-[#1C1D20] px-4 py-2 text-sm font-semibold text-[#F1EDE6] transition-colors hover:bg-[#242528]"
              >
                {authenticated ? t.auth.openWorkspace : t.auth.signIn}
              </Link>
            </div>
            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-label={locale === 'kn' ? 'ಮೆನು ತೆರೆಯಿರಿ' : 'Toggle menu'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center rounded-[6px] border border-[rgba(198,164,119,0.35)] bg-[#17181B] text-[#F1EDE6] lg:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5 text-[#C6A477]" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="border-t border-[rgba(198,164,119,0.2)] bg-[#151619] px-4 py-4 lg:hidden">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <ContrastToggle
                  contrast={contrast}
                  onToggle={toggleContrast}
                  label={t.meta.highContrastLabel}
                  activeLabel={t.meta.highContrastActiveLabel}
                />
                <Link
                  to={authenticated ? '/app' : '/login'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[#C6A477] bg-[#C6A477] px-4 py-2 text-sm font-bold text-[#101113]"
                >
                  {authenticated ? t.auth.openWorkspace : t.auth.signIn}
                </Link>
              </div>
              <div className="flex flex-wrap gap-4 border-t border-[rgba(241,237,230,0.1)] pt-3 text-sm text-[#b9babd]">
                <a href="#ecosystem" onClick={() => setMobileMenuOpen(false)}>
                  {t.nav.ecosystem}
                </a>
                <a href="#scopelock" onClick={() => setMobileMenuOpen(false)}>
                  {t.nav.scopelock}
                </a>
                <a href="#faq" onClick={() => setMobileMenuOpen(false)}>
                  {t.nav.faq}
                </a>
                <Link to="/system-status" onClick={() => setMobileMenuOpen(false)}>
                  {t.nav.systemStatus}
                </Link>
              </div>
            </div>
          </div>
        ) : null}
      </header>

      <main id="main-content">
        {/* Hero Section */}
        <section className="nn-arch-grid border-b border-[rgba(198,164,119,0.2)]">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:py-20">
            <div className="nn-hero-enter flex flex-col items-start gap-5 lg:col-span-7">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#C6A477] uppercase">
                {t.landing.eyebrow}
              </p>

              <h1 className="font-editorial text-4xl font-semibold leading-[1.1] tracking-tight text-[#F1EDE6] sm:text-5xl lg:text-6xl">
                {t.landing.heroTitle}
              </h1>

              <p className="max-w-2xl text-base leading-relaxed text-[#b9babd] sm:text-lg">
                {t.landing.heroSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Link
                  to={authenticated ? '/app' : '/register'}
                  className="inline-flex min-h-[54px] items-center gap-2.5 rounded-[6px] bg-[#C6A477] px-6 py-3 text-base font-bold text-[#101113] transition-colors hover:bg-[#d3b68d]"
                >
                  <span>{authenticated ? t.auth.openWorkspace : t.landing.heroPrimaryCta}</span>
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Link>

                {!authenticated ? (
                  <Link
                    to="/login"
                    className="inline-flex min-h-[54px] items-center gap-2 rounded-[6px] border border-[rgba(198,164,119,0.55)] bg-[#1A1B1E] px-6 py-3 text-base font-semibold text-[#F1EDE6] transition-colors hover:border-[#C6A477]"
                  >
                    <span>{t.auth.signIn}</span>
                  </Link>
                ) : null}
              </div>

              <p className="text-sm text-[#929395]">{t.landing.heroNote}</p>
            </div>

            <div className="lg:col-span-5">
              <div className="space-y-4">
                <ArchitecturalElevationGraphic
                  ariaLabel={
                    locale === 'kn'
                      ? 'ಮನೆ ಮತ್ತು ನಿರ್ಮಾಣ ನಕ್ಷೆಯ ವಿನ್ಯಾಸ ಚಿತ್ರ'
                      : 'Architectural residential elevation blueprint illustration'
                  }
                />
                <div className="border-l-2 border-[#C6A477] pl-4">
                  <p className="text-sm font-semibold text-[#F1EDE6]">
                    {t.landing.stageCalloutTitle}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-[#b9babd]">
                    {t.landing.stageCalloutBody}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Stakeholder Roles (Editorial Hairline Columns, No Box Clutter) */}
        <section id="ecosystem" className="border-b border-[rgba(241,237,230,0.1)] py-14 lg:py-18">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6] sm:text-4xl">
                {t.landing.pillarsTitle}
              </h2>
              <p className="mt-2.5 text-base text-[#b9babd]">{t.landing.pillarsSubtitle}</p>
            </div>

            <div className="mt-10 grid grid-cols-1 divide-y divide-[rgba(198,164,119,0.2)] border-y border-[rgba(198,164,119,0.2)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
              <article className="flex flex-col justify-between py-6 lg:pr-8">
                <div>
                  <HardHat className="h-6 w-6 text-[#C6A477]" aria-hidden="true" />
                  <h3 className="mt-4 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {t.landing.pillarContractorTitle}
                  </h3>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-[#b9babd]">
                    {t.landing.pillarContractorBody}
                  </p>
                </div>
                {devPreviews ? (
                  <div className="mt-5 flex flex-wrap gap-3">
                    <Link
                      to="/preview/contractor"
                      className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(198,164,119,0.5)] px-3.5 py-2 text-sm font-medium text-[#F1EDE6] hover:border-[#C6A477]"
                    >
                      {t.shells.roles.contractor}
                    </Link>
                    <Link
                      to="/preview/contractor-simple"
                      className="inline-flex min-h-[48px] items-center rounded-[6px] bg-[#C6A477] px-3.5 py-2 text-sm font-bold text-[#101113]"
                    >
                      {t.shells.simplifiedSwitch}
                    </Link>
                  </div>
                ) : null}
              </article>

              <article className="flex flex-col justify-between py-6 lg:px-8">
                <div>
                  <ShieldCheck className="h-6 w-6 text-[#C6A477]" aria-hidden="true" />
                  <h3 className="mt-4 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {t.landing.pillarCustomerTitle}
                  </h3>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-[#b9babd]">
                    {t.landing.pillarCustomerBody}
                  </p>
                </div>
                {devPreviews ? (
                  <Link
                    to="/preview/customer"
                    className="mt-5 inline-flex min-h-[48px] items-center text-sm font-semibold text-[#C6A477] hover:underline"
                  >
                    {t.shells.roles.customer} →
                  </Link>
                ) : null}
              </article>

              <article className="flex flex-col justify-between py-6 lg:pl-8">
                <div>
                  <Users className="h-6 w-6 text-[#C6A477]" aria-hidden="true" />
                  <h3 className="mt-4 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {t.landing.pillarWorkerTitle}
                  </h3>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-[#b9babd]">
                    {t.landing.pillarWorkerBody}
                  </p>
                </div>
                {devPreviews ? (
                  <Link
                    to="/preview/worker"
                    className="mt-5 inline-flex min-h-[48px] items-center text-sm font-semibold text-[#C6A477] hover:underline"
                  >
                    {t.shells.roles.worker} →
                  </Link>
                ) : null}
              </article>
            </div>
          </div>
        </section>

        {/* ScopeLock & ProfitGuard Editorial Split */}
        <section id="scopelock" className="border-b border-[rgba(241,237,230,0.1)] py-14 lg:py-18">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#C6A477] uppercase">
                {t.landing.scopelockBadge}
              </p>
              <h2 className="mt-3 font-editorial text-3xl font-semibold text-[#F1EDE6]">
                {t.landing.scopelockTitle}
              </h2>
              <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-[#b9babd]">
                {t.landing.scopelockBody}
              </p>

              <ol className="mt-6 space-y-3 border-l border-[rgba(198,164,119,0.38)] pl-5">
                {t.landing.scopelockSteps.map((step, idx) => (
                  <li key={step.title}>
                    <p className="text-[15px] font-semibold text-[#F1EDE6]">
                      <span className="mr-2 font-mono text-xs text-[#C6A477]">0{idx + 1}</span>
                      {step.title}
                    </p>
                    <p className="mt-0.5 text-sm text-[#929395]">{step.detail}</p>
                  </li>
                ))}
              </ol>
            </div>

            <div
              id="profitguard"
              className="rounded-[6px] border border-[rgba(198,164,119,0.28)] bg-[#151619] p-6 sm:p-7 lg:col-span-5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.2em] text-[#C6A477] uppercase">
                <IndianRupee className="h-4 w-4" aria-hidden="true" />
                <span>{t.landing.profitguardBadge}</span>
              </div>
              <h2 className="mt-3 font-editorial text-3xl font-semibold text-[#F1EDE6]">
                {t.landing.profitguardTitle}
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[#b9babd]">
                {t.landing.profitguardBody}
              </p>

              <ul className="mt-6 space-y-3 border-t border-[rgba(241,237,230,0.1)] pt-5">
                {t.landing.profitguardBuckets.map((bucket) => (
                  <li key={bucket} className="flex items-start gap-3 text-[15px] text-[#F1EDE6]">
                    <span
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C6A477]"
                      aria-hidden="true"
                    />
                    <span>{bucket}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Site-First Kannada Simplicity */}
        <section
          id="voiceos"
          className="border-b border-[rgba(241,237,230,0.1)] bg-[#141518] py-14"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 sm:px-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#C6A477] uppercase">
                {t.landing.voiceBadge}
              </p>
              <h2 className="mt-3 font-editorial text-3xl font-semibold text-[#F1EDE6] sm:text-4xl">
                {t.landing.voiceTitle}
              </h2>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#b9babd]">
                {t.landing.voiceBody}
              </p>
              <p className="mt-4 border-l-2 border-[#C6A477] pl-4 text-sm text-[#d4d2cc]">
                {t.landing.voiceHonestNote}
              </p>
            </div>
            <div className="flex flex-col items-start gap-4 lg:col-span-4 lg:items-end">
              <div className="flex h-20 w-20 items-center justify-center rounded-full border border-[#C6A477] bg-[#1C1D20] text-[#C6A477]">
                <Mic className="h-9 w-9" aria-hidden="true" />
              </div>
              {devPreviews ? (
                <Link
                  to="/preview/contractor-simple"
                  className="inline-flex min-h-[52px] items-center gap-2 rounded-[6px] bg-[#C6A477] px-5 py-2.5 text-base font-bold text-[#101113] hover:bg-[#d3b68d]"
                >
                  <span>{t.shells.simplifiedSwitch}</span>
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          </div>
        </section>

        {/* Focused Product Capabilities (4 Clear Pillars Replacing Dense 20-Card Grid) */}
        <section className="border-b border-[rgba(241,237,230,0.1)] py-14">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.landing.capabilitiesTitle}
            </h2>
            <p className="mt-2 text-base text-[#b9babd]">{t.landing.capabilitiesSubtitle}</p>

            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
              {t.landing.capabilities.map((cap, idx) => (
                <div key={cap.title} className="border-t border-[rgba(198,164,119,0.28)] pt-4">
                  <p className="font-mono text-xs text-[#C6A477]">0{idx + 1}</p>
                  <h3 className="mt-1.5 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {cap.title}
                  </h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-[#b9babd]">{cap.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-b border-[rgba(241,237,230,0.1)] py-14">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.landing.faqTitle}
            </h2>

            <div className="mt-6 divide-y divide-[rgba(241,237,230,0.12)] border-y border-[rgba(241,237,230,0.12)]">
              {t.landing.faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={faq.q} className="py-2">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-4 py-2 text-left text-base font-semibold text-[#F1EDE6] hover:text-[#C6A477]"
                    >
                      <span>{faq.q}</span>
                      <ChevronDown
                        className={`h-5 w-5 shrink-0 text-[#C6A477] transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isOpen ? (
                      <p className="pt-1 pb-3 text-[15px] leading-relaxed text-[#b9babd]">
                        {faq.a}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Calm Footer with Concise Release Disclosure */}
      <footer className="bg-[#101113] py-10">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 sm:px-6 md:flex-row md:items-center">
          <div className="flex items-start gap-4">
            <NirmaanMonogram size={40} variant="bronze" aria-hidden="true" />
            <div>
              <p className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                {t.meta.brandName} — {t.meta.tagline}
              </p>
              <p className="mt-1 text-sm text-[#C6A477]">{t.landing.footerOrigin}</p>
              <p className="mt-1 text-sm text-[#929395]">{t.landing.footerDisclaimer}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/about"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(241,237,230,0.2)] px-4 py-2 text-sm font-medium text-[#F1EDE6] hover:border-[#C6A477]"
            >
              {locale === 'kn' ? 'ಸ್ಥಾಪಕರು ಮತ್ತು ದೃಷ್ಟಿಕೋನ' : 'Founder & Vision'}
            </Link>
            <Link
              to="/system-status"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(241,237,230,0.2)] px-4 py-2 text-sm font-medium text-[#F1EDE6] hover:border-[#C6A477]"
            >
              {t.nav.systemStatus}
            </Link>
            {devPreviews ? (
              <Link
                to="/preview/contractor"
                className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[#C6A477] px-4 py-2 text-sm font-semibold text-[#C6A477] hover:bg-[#17181B]"
              >
                {t.nav.devPreviews}
              </Link>
            ) : null}
          </div>
        </div>
      </footer>
    </div>
  );
}
