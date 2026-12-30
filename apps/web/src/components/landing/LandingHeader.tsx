import { Link } from 'react-router';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';

export type LandingTheme = 'day' | 'dusk';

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

export function LandingHeader({
  theme,
  onThemeChange,
}: {
  theme: LandingTheme;
  onThemeChange: (theme: LandingTheme) => void;
}) {
  const { locale, contrast, setLocale, toggleContrast, t } = usePreferences();
  const { authenticated } = useAuth();
  const nav = NAV_COPY[locale];
  const isDusk = theme === 'dusk';
  const isHighContrast = contrast === 'high';

  return (
    <header className="nav-wrap">
      <nav className="nav-pill liquid-glass" aria-label={locale === 'kn' ? 'ಮುಖ್ಯ ಸಂಚರಣೆ' : 'Primary Navigation'}>
        <Link to="/" className="brand-link" aria-label="Gahariel">
          <span className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 5.5H11.5V7.8H6.3V16.2H11.5V12.4H9V10.2H13.8V18.5H4V5.5Z" fill="currentColor" />
              <path d="M15.4 5.5H17.7V10.8H20.2V5.5H22.5V18.5H20.2V13H17.7V18.5H15.4V5.5Z" fill="currentColor" />
            </svg>
          </span>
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
            onClick={() => onThemeChange(isDusk ? 'day' : 'dusk')}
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
          {!authenticated ? (
            <Link to="/login" className="nav-link">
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
  );
}
