import { useEffect, useState } from 'react';
import { Link } from 'react-router';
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
  const { locale, setLocale, t } = usePreferences();
  const { authenticated } = useAuth();
  const nav = NAV_COPY[locale];
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <>
      <div className={`nav-mask${scrolled ? ' scrolled' : ''}`} aria-hidden="true" />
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
