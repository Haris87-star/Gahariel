import { Link } from 'react-router';
import { isDevPreviewsEnabled } from '../../config/devMode.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';

export function LandingFooter() {
  const { locale, t } = usePreferences();
  const { authenticated } = useAuth();
  const devPreviews = isDevPreviewsEnabled();

  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div>
          <div className="brand-name footer-brand">GAHARIEL</div>
          <div className="footer-note serif" style={{ fontSize: 17 }}>
            {locale === 'kn' ? 'ಕಟ್ಟುವವರಿಗಾಗಿ ಶಾಂತ ಶಿಸ್ತು.' : 'Quiet discipline for the people who build.'}
          </div>
          <div className="footer-note">© 2026 Gahariel · Built in Bengaluru for Indian residential construction.</div>
          <div className="footer-note">{t.landing.footerDisclaimer}</div>
        </div>
        <nav className="footer-links" aria-label={locale === 'kn' ? 'ಪುಟ ಮಾಹಿತಿ ಕೊಂಡಿಗಳು' : 'Footer navigation'}>
          <Link to="/about">{locale === 'kn' ? 'ಸ್ಥಾಪಕರು ಮತ್ತು ದೃಷ್ಟಿಕೋನ' : 'Founder & Vision'}</Link>
          <Link to="/install">{locale === 'kn' ? 'ಆಂಡ್ರಾಯ್ಡ್ ಆ್ಯಪ್' : 'Android App'}</Link>
          {devPreviews ? <Link to="/preview/contractor">{t.nav.devPreviews}</Link> : null}
          <Link to={authenticated ? '/app' : '/register'}>
            {authenticated
              ? t.auth.openWorkspace
              : locale === 'kn'
                ? 'ಪ್ರಾರಂಭಿಸಿ'
                : 'Get Started'}
          </Link>
          {!authenticated ? <Link to="/login">{t.auth.signIn}</Link> : null}
        </nav>
      </div>
    </footer>
  );
}
