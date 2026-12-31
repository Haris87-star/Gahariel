import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useReducedMotion } from 'motion/react';
import { GaharielMonogram } from '@gahariel/ui';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences, type SunlitTheme } from '../../state/PreferencesContext.js';

export type LandingTheme = SunlitTheme;

const NAV_COPY = {
  en: {
    estate: 'Estate Explorer',
    eco: 'Living OS',
    people: '8 Roles',
    clarity: 'Protocol',
    faq: 'Questions',
  },
  kn: {
    estate: 'ನಿವಾಸ ನೋಟ',
    eco: 'ಲೈವ್ OS',
    people: '8 ಪಾತ್ರಗಳು',
    clarity: 'ನಿಯಮಗಳು',
    faq: 'ಪ್ರಶ್ನೆಗಳು',
  },
} as const;

export function LandingHeader() {
  const { locale, contrast, sunlitTheme, setLocale, toggleContrast, toggleSunlitTheme, t } =
    usePreferences();
  const { authenticated } = useAuth();
  const nav = NAV_COPY[locale];
  const isDusk = sunlitTheme === 'dusk';
  const isHighContrast = contrast === 'high';
  const reducedMotion = Boolean(useReducedMotion());
  const torchRef = useRef<HTMLDivElement | null>(null);

  // Small-radius cursor torch: rAF-throttled pointer tracking on fine
  // pointers only; disabled for touch/coarse pointers and reduced motion.
  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') return;
    if (!window.matchMedia('(pointer: fine)').matches) return;
    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    const onPointerMove = (event: PointerEvent) => {
      lastX = event.clientX;
      lastY = event.clientY;
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const el = torchRef.current;
        if (!el) return;
        el.style.setProperty('--torch-x', `${lastX}px`);
        el.style.setProperty('--torch-y', `${lastY}px`);
        el.classList.add('on');
      });
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  return (
    <>
      <div ref={torchRef} className="cursor-torch" aria-hidden="true" />
    <header className="nav-wrap">
      <nav className="nav-pill liquid-glass" aria-label={locale === 'kn' ? 'ಮುಖ್ಯ ಸಂಚರಣೆ' : 'Primary Navigation'}>
        <Link to="/" className="brand-link" aria-label="Gahariel">
          <GaharielMonogram size={32} aria-hidden="true" className="shrink-0 rounded-[10px]" />
          <span className="brand-name">GAHARIEL</span>
        </Link>

        <div className="nav-links">
          <a href="#estate" className="nav-link">
            {nav.estate}
          </a>
          <a href="#ecosystem" className="nav-link">
            {nav.eco}
          </a>
          <a href="#stakeholders" className="nav-link">
            {nav.people}
          </a>
          <a href="#clarity" className="nav-link">
            {nav.clarity}
          </a>
          <a href="#questions" className="nav-link">
            {nav.faq}
          </a>
        </div>

        <div className="nav-controls">
          <div className="seg-control" role="group" aria-label={locale === 'kn' ? 'ಭಾಷೆ' : 'Language'}>
            <button
              className={`seg-btn ${locale === 'en' ? 'active' : ''}`}
              type="button"
              aria-pressed={locale === 'en'}
              onClick={() => setLocale('en')}
            >
              EN
            </button>
            <button
              className={`seg-btn ${locale === 'kn' ? 'active' : ''}`}
              type="button"
              aria-pressed={locale === 'kn'}
              onClick={() => setLocale('kn')}
            >
              ಕನ್ನಡ
            </button>
          </div>
          <button
            className={`icon-pill ${isDusk ? 'active' : ''}`}
            type="button"
            title={locale === 'kn' ? 'ಹಗಲು / ಸಾಯಂಕಾಲ' : 'Toggle Sunlit Day / Golden Dusk'}
            aria-pressed={isDusk}
            onClick={toggleSunlitTheme}
          >
            {isDusk ? (locale === 'kn' ? 'Day' : 'Day') : 'Dusk'}
          </button>
          <button
            className={`icon-pill ${isHighContrast ? 'active' : ''}`}
            type="button"
            title={t.meta.highContrastLabel}
            aria-label={t.meta.highContrastLabel}
            aria-pressed={isHighContrast}
            onClick={toggleContrast}
          >
            HC
          </button>
          <Link to={authenticated ? '/app' : '/login'} className="btn-primary nav-entry-compact">
            {authenticated ? (locale === 'kn' ? 'ವರ್ಕ್‌ಸ್ಪೇಸ್' : 'Workspace') : t.auth.signIn}
          </Link>
          {!authenticated ? (
            <Link to="/login" className="nav-link nav-signin-desktop">
              {t.auth.signIn}
            </Link>
          ) : null}
          <Link to={authenticated ? '/app' : '/register'} className="btn-primary nav-cta">
            {authenticated
              ? t.auth.openWorkspace
              : locale === 'kn'
                ? 'ವರ್ಕ್‌ಸ್ಪೇಸ್ →'
                : 'Open Workspace →'}
          </Link>
        </div>
      </nav>
    </header>
    </>
  );
}
