import { useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  ChevronDown,
  HardHat,
  IndianRupee,
  Mic,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  ContrastToggle,
  LanguageSelector,
  NirmaanMonogram,
  NirmaanWordmark,
  StatusIndicator,
} from '@nirmaan/ui';
import { isDevPreviewsEnabled } from '../config/devMode.js';
import { ECOSYSTEM_MODULES_MATRIX, SCOPELOCK_FSM_STATES } from '../data/productCatalog.js';
import { useAuth } from '../state/AuthContext.js';
import { usePreferences } from '../state/PreferencesContext.js';

/**
 * Original architectural blueprint elevation SVG — replaces stock photography
 * while staying 100% vector, lightweight, and licensed as first-party project art.
 */
function ArchitecturalElevationGraphic() {
  return (
    <svg
      viewBox="0 0 460 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Architectural elevation wireframe illustration"
      className="h-auto w-full"
    >
      <rect
        x="1"
        y="1"
        width="458"
        height="358"
        rx="8"
        fill="#17181B"
        stroke="#C6A477"
        strokeOpacity="0.35"
      />
      {/* Datum grid lines */}
      <line
        x1="36"
        y1="300"
        x2="424"
        y2="300"
        stroke="#F1EDE6"
        strokeOpacity="0.3"
        strokeWidth="1.5"
      />
      <line
        x1="36"
        y1="220"
        x2="424"
        y2="220"
        stroke="#C6A477"
        strokeOpacity="0.22"
        strokeDasharray="4 4"
      />
      <line
        x1="36"
        y1="140"
        x2="424"
        y2="140"
        stroke="#C6A477"
        strokeOpacity="0.22"
        strokeDasharray="4 4"
      />
      <line
        x1="36"
        y1="68"
        x2="424"
        y2="68"
        stroke="#C6A477"
        strokeOpacity="0.18"
        strokeDasharray="4 4"
      />

      {/* Main structural frame */}
      <rect x="86" y="76" width="212" height="224" stroke="#F1EDE6" strokeWidth="2" />
      <rect x="298" y="140" width="94" height="160" stroke="#C6A477" strokeWidth="2" />
      {/* Cantilevered terrace slab */}
      <rect x="64" y="64" width="256" height="12" fill="#C6A477" fillOpacity="0.9" />
      <rect x="284" y="132" width="120" height="8" fill="#C6A477" fillOpacity="0.7" />

      {/* Columns & structural bays */}
      <line
        x1="156"
        y1="76"
        x2="156"
        y2="300"
        stroke="#C6A477"
        strokeWidth="1.5"
        strokeOpacity="0.7"
      />
      <line
        x1="228"
        y1="76"
        x2="228"
        y2="300"
        stroke="#C6A477"
        strokeWidth="1.5"
        strokeOpacity="0.7"
      />

      {/* Window openings */}
      <rect x="104" y="100" width="36" height="32" stroke="#F1EDE6" strokeOpacity="0.6" />
      <rect x="174" y="100" width="36" height="32" stroke="#F1EDE6" strokeOpacity="0.6" />
      <rect x="104" y="164" width="36" height="44" stroke="#F1EDE6" strokeOpacity="0.6" />
      <rect x="174" y="164" width="36" height="44" stroke="#F1EDE6" strokeOpacity="0.6" />
      <rect x="322" y="168" width="46" height="48" stroke="#C6A477" strokeOpacity="0.75" />

      {/* Elevation dimension callouts */}
      <line x1="48" y1="64" x2="48" y2="300" stroke="#929395" strokeWidth="1" />
      <line x1="42" y1="64" x2="54" y2="64" stroke="#929395" strokeWidth="1" />
      <line x1="42" y1="300" x2="54" y2="300" stroke="#929395" strokeWidth="1" />

      <text
        x="86"
        y="330"
        fill="#929395"
        fontSize="11"
        fontFamily="Manrope, sans-serif"
        letterSpacing="1.5"
      >
        ELEVATION A-01 · SCOPELOCK VERIFIED DATUM
      </text>
      <text
        x="320"
        y="96"
        fill="#C6A477"
        fontSize="11"
        fontFamily="Manrope, sans-serif"
        letterSpacing="1.4"
      >
        +9.45 M
      </text>
    </svg>
  );
}

export default function PublicLandingPage() {
  const { locale, contrast, isOnline, t, setLocale, toggleContrast } = usePreferences();
  const { authenticated } = useAuth();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const devPreviews = isDevPreviewsEnabled();

  return (
    <div className="min-h-screen bg-[#101113] text-[#F1EDE6]">
      <a href="#main-content" className="nn-skip-link">
        {t.meta.skipToContent}
      </a>

      {/* Offline Shell Banner */}
      {!isOnline ? (
        <div
          role="status"
          className="border-b border-[#C68B3C] bg-[#17181B] px-4 py-2.5 text-center text-sm font-medium text-[#F1EDE6]"
        >
          {t.meta.offlineHonestBanner}
        </div>
      ) : null}

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[rgba(198,164,119,0.22)] bg-[#101113]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" className="rounded-[4px]">
            <NirmaanWordmark showTagline />
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-6 lg:flex">
            <a
              href="#ecosystem"
              className="min-h-[48px] inline-flex items-center text-[15px] font-medium text-[#b9babd] hover:text-[#F1EDE6]"
            >
              {t.nav.ecosystem}
            </a>
            <a
              href="#scopelock"
              className="min-h-[48px] inline-flex items-center text-[15px] font-medium text-[#b9babd] hover:text-[#F1EDE6]"
            >
              {t.nav.scopelock}
            </a>
            <a
              href="#voiceos"
              className="min-h-[48px] inline-flex items-center text-[15px] font-medium text-[#b9babd] hover:text-[#F1EDE6]"
            >
              {t.nav.voiceos}
            </a>
            <a
              href="#faq"
              className="min-h-[48px] inline-flex items-center text-[15px] font-medium text-[#b9babd] hover:text-[#F1EDE6]"
            >
              {t.nav.faq}
            </a>
            <Link
              to="/system-status"
              className="min-h-[48px] inline-flex items-center text-[15px] font-medium text-[#C6A477] hover:underline"
            >
              {t.nav.systemStatus}
            </Link>
          </nav>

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
            <Link
              to={authenticated ? '/app' : '/login'}
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(198,164,119,0.55)] bg-[#242528] px-4 py-2 text-sm font-semibold text-[#F1EDE6] transition-colors hover:border-[#C6A477]"
            >
              {authenticated ? t.auth.openWorkspace : t.auth.signIn}
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content">
        {/* Hero Section */}
        <section className="nn-arch-grid border-b border-[rgba(198,164,119,0.2)]">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:py-20">
            <div className="nn-hero-enter flex flex-col items-start gap-6 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-3">
                <StatusIndicator tone="bronze" label={t.meta.phaseBadge} />
                <StatusIndicator
                  tone={isOnline ? 'verified' : 'attention'}
                  label={isOnline ? t.meta.onlineStatus : t.meta.offlineStatus}
                />
              </div>

              <p className="text-xs font-semibold tracking-[0.18em] text-[#C6A477] uppercase">
                {t.landing.eyebrow}
              </p>

              <h1 className="font-editorial text-4xl font-semibold leading-[1.12] tracking-tight text-[#F1EDE6] sm:text-5xl lg:text-6xl">
                {t.landing.heroTitle}
              </h1>

              <p className="max-w-2xl text-base leading-relaxed text-[#b9babd] sm:text-lg">
                {t.landing.heroSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <Link
                  to={authenticated ? '/app' : '/register'}
                  className="inline-flex min-h-[56px] items-center gap-2.5 rounded-[8px] bg-[#C6A477] px-6 py-3 text-base font-bold text-[#101113] transition-colors hover:bg-[#d3b68d]"
                >
                  <span>{authenticated ? t.auth.openWorkspace : t.auth.register}</span>
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Link>

                {!authenticated ? (
                  <Link
                    to="/login"
                    className="inline-flex min-h-[56px] items-center gap-2 rounded-[8px] border border-[#C6A477] bg-[#242528] px-6 py-3 text-base font-semibold text-[#F1EDE6] transition-colors hover:bg-[#17181B]"
                  >
                    <span>{t.auth.signIn}</span>
                  </Link>
                ) : null}

                <Link
                  to="/system-status"
                  className="inline-flex min-h-[56px] items-center gap-2 rounded-[8px] border border-[rgba(241,237,230,0.28)] bg-[#17181B] px-6 py-3 text-base font-medium text-[#F1EDE6] transition-colors hover:border-[#C6A477]"
                >
                  <span>{t.landing.heroSecondaryCta}</span>
                </Link>
              </div>

              <p className="text-sm text-[#b9babd]">{t.landing.heroNote}</p>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-[10px] border border-[rgba(198,164,119,0.3)] bg-[#17181B] p-4">
                <ArchitecturalElevationGraphic />
                <div className="mt-4 border-t border-[rgba(241,237,230,0.12)] pt-4">
                  <p className="text-sm font-semibold text-[#C6A477]">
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

        {/* Ecosystem Role Pillars (Asymmetric Editorial Grid) */}
        <section id="ecosystem" className="border-b border-[rgba(241,237,230,0.12)] py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6] sm:text-4xl">
                {t.landing.pillarsTitle}
              </h2>
              <p className="mt-3 text-base text-[#b9babd]">{t.landing.pillarsSubtitle}</p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <article className="flex flex-col justify-between rounded-[8px] border border-[rgba(198,164,119,0.38)] bg-[#17181B] p-7 lg:col-span-6">
                <div>
                  <HardHat className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />
                  <h3 className="mt-4 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {t.landing.pillarContractorTitle}
                  </h3>
                  <p className="mt-3 text-[15px] leading-relaxed text-[#b9babd]">
                    {t.landing.pillarContractorBody}
                  </p>
                </div>
                {devPreviews ? (
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link
                      to="/preview/contractor"
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[#C6A477] px-4 py-2 text-sm font-semibold text-[#F1EDE6] hover:bg-[#242528]"
                    >
                      {t.shells.roles.contractor}
                    </Link>
                    <Link
                      to="/preview/contractor-simple"
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[6px] bg-[#C6A477] px-4 py-2 text-sm font-bold text-[#101113] hover:bg-[#d3b68d]"
                    >
                      {t.shells.simplifiedSwitch}
                    </Link>
                  </div>
                ) : null}
              </article>

              <article className="flex flex-col justify-between rounded-[8px] border border-[rgba(241,237,230,0.16)] bg-[#17181B] p-7 lg:col-span-3">
                <div>
                  <ShieldCheck className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />
                  <h3 className="mt-4 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {t.landing.pillarCustomerTitle}
                  </h3>
                  <p className="mt-3 text-[15px] leading-relaxed text-[#b9babd]">
                    {t.landing.pillarCustomerBody}
                  </p>
                </div>
                {devPreviews ? (
                  <Link
                    to="/preview/customer"
                    className="mt-6 inline-flex min-h-[48px] items-center text-sm font-semibold text-[#C6A477] hover:underline"
                  >
                    {t.shells.roles.customer} →
                  </Link>
                ) : null}
              </article>

              <article className="flex flex-col justify-between rounded-[8px] border border-[rgba(241,237,230,0.16)] bg-[#17181B] p-7 lg:col-span-3">
                <div>
                  <Users className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />
                  <h3 className="mt-4 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {t.landing.pillarWorkerTitle}
                  </h3>
                  <p className="mt-3 text-[15px] leading-relaxed text-[#b9babd]">
                    {t.landing.pillarWorkerBody}
                  </p>
                </div>
                {devPreviews ? (
                  <Link
                    to="/preview/worker"
                    className="mt-6 inline-flex min-h-[48px] items-center text-sm font-semibold text-[#C6A477] hover:underline"
                  >
                    {t.shells.roles.worker} →
                  </Link>
                ) : null}
              </article>
            </div>
          </div>
        </section>

        {/* ScopeLock & ProfitGuard Editorial Split */}
        <section id="scopelock" className="border-b border-[rgba(241,237,230,0.12)] py-16">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12">
            <div className="rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-7 lg:col-span-7">
              <p className="text-xs font-semibold tracking-[0.18em] text-[#C6A477] uppercase">
                {t.landing.scopelockBadge}
              </p>
              <h2 className="mt-3 font-editorial text-3xl font-semibold text-[#F1EDE6]">
                {t.landing.scopelockTitle}
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[#b9babd]">
                {t.landing.scopelockBody}
              </p>

              <p className="mt-6 text-sm font-semibold text-[#F1EDE6]">
                {t.landing.scopelockStatesTitle}
              </p>
              <ol className="mt-3 flex flex-wrap gap-2">
                {SCOPELOCK_FSM_STATES.map((state, idx) => (
                  <li
                    key={state}
                    className="rounded-[4px] border border-[rgba(241,237,230,0.2)] bg-[#242528] px-3 py-1.5 text-xs font-medium text-[#F1EDE6]"
                  >
                    <span className="mr-1.5 text-[#C6A477]">{idx + 1}.</span>
                    <code>{state}</code>
                  </li>
                ))}
              </ol>
            </div>

            <div
              id="profitguard"
              className="rounded-[8px] border border-[rgba(241,237,230,0.18)] bg-[#17181B] p-7 lg:col-span-5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#C6A477] uppercase">
                <IndianRupee className="h-4 w-4" aria-hidden="true" />
                <span>{t.landing.profitguardBadge}</span>
              </div>
              <h2 className="mt-3 font-editorial text-3xl font-semibold text-[#F1EDE6]">
                {t.landing.profitguardTitle}
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[#b9babd]">
                {t.landing.profitguardBody}
              </p>

              <ul className="mt-6 space-y-3 border-t border-[rgba(241,237,230,0.12)] pt-5">
                {t.landing.profitguardBuckets.map((bucket) => (
                  <li
                    key={bucket}
                    className="flex items-start gap-3 text-[15px] font-medium text-[#F1EDE6]"
                  >
                    <Sparkles className="mt-1 h-4 w-4 shrink-0 text-[#C6A477]" aria-hidden="true" />
                    <span>{bucket}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* VoiceOS Literacy-First Spotlight */}
        <section
          id="voiceos"
          className="border-b border-[rgba(241,237,230,0.12)] bg-[#17181B] py-16"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 sm:px-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <p className="text-xs font-semibold tracking-[0.18em] text-[#C6A477] uppercase">
                {t.landing.voiceBadge}
              </p>
              <h2 className="mt-3 font-editorial text-3xl font-semibold text-[#F1EDE6] sm:text-4xl">
                {t.landing.voiceTitle}
              </h2>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#b9babd]">
                {t.landing.voiceBody}
              </p>
              <p className="mt-4 rounded-[6px] border border-[rgba(198,164,119,0.3)] bg-[#101113] p-4 text-sm text-[#F1EDE6]">
                {t.landing.voiceHonestNote}
              </p>
            </div>
            <div className="flex flex-col items-start gap-4 lg:col-span-4 lg:items-end">
              <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#C6A477] bg-[#242528] text-[#C6A477]">
                <Mic className="h-10 w-10" aria-hidden="true" />
              </div>
              {devPreviews ? (
                <Link
                  to="/preview/contractor-simple"
                  className="inline-flex min-h-[56px] items-center gap-2 rounded-[8px] bg-[#C6A477] px-5 py-3 text-base font-bold text-[#101113] hover:bg-[#d3b68d]"
                >
                  <span>{t.shells.simplifiedSwitch}</span>
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          </div>
        </section>

        {/* 20-Module Ecosystem Index */}
        <section className="border-b border-[rgba(241,237,230,0.12)] py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.landing.modulesTitle}
            </h2>
            <p className="mt-2 text-base text-[#b9babd]">{t.landing.modulesSubtitle}</p>

            <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {ECOSYSTEM_MODULES_MATRIX.map((mod) => (
                <div
                  key={mod.id}
                  className="flex items-center justify-between gap-3 rounded-[6px] border border-[rgba(241,237,230,0.14)] bg-[#17181B] px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-[#F1EDE6]">{mod.name}</p>
                    <p className="truncate text-sm text-[#929395]">
                      {locale === 'kn' ? mod.domainKn : mod.domainEn}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-[4px] border border-[rgba(198,164,119,0.4)] bg-[#242528] px-2 py-0.5 text-xs font-bold text-[#C6A477]">
                    {mod.tier}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ Accordion */}
        <section id="faq" className="border-b border-[rgba(241,237,230,0.12)] py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.landing.faqTitle}
            </h2>

            <div className="mt-8 divide-y divide-[rgba(241,237,230,0.14)] rounded-[8px] border border-[rgba(241,237,230,0.18)] bg-[#17181B]">
              {t.landing.faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={faq.q} className="p-2 sm:p-3">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex min-h-[52px] w-full items-center justify-between gap-4 rounded-[6px] px-3 py-2 text-left text-base font-semibold text-[#F1EDE6] hover:bg-[#242528] cursor-pointer"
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
                      <p className="px-3 pt-2 pb-3 text-[15px] leading-relaxed text-[#b9babd]">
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

      {/* Footer */}
      <footer className="bg-[#101113] py-12">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 sm:px-6 md:flex-row md:items-center">
          <div className="flex items-start gap-4">
            <NirmaanMonogram size={42} variant="bronze" aria-hidden="true" />
            <div>
              <p className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                {t.meta.brandName} — {t.meta.tagline}
              </p>
              <p className="mt-1 text-sm text-[#C6A477]">{t.landing.footerOrigin}</p>
              <p className="mt-1 text-sm text-[#b9babd]">{t.landing.footerDisclaimer}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/system-status"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(241,237,230,0.22)] px-4 py-2 text-sm font-medium text-[#F1EDE6] hover:border-[#C6A477]"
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
