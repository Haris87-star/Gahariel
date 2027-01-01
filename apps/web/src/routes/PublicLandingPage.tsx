import { useCallback, useEffect } from 'react';
import { useReducedMotion } from 'motion/react';
import { usePreferences } from '../state/PreferencesContext.js';
import '../styles/landing.css';
import { EstateHero } from '../components/landing/EstateHero.js';
import { EcosystemWorkbench } from '../components/landing/EcosystemWorkbench.js';
import { HumanEcosystemSection } from '../components/landing/HumanEcosystemSection.js';
import { ProtocolFaqSection } from '../components/landing/ProtocolFaqSection.js';
import { LandingHeader } from '../components/landing/LandingHeader.js';
import { LandingFooter } from '../components/landing/LandingFooter.js';

export default function PublicLandingPage() {
  const { t, locale, contrast, sunlitTheme } = usePreferences();
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    document.title =
      locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ — ಉತ್ತಮ ನಿರ್ಮಾಣದ ಕಲೆ' : 'Gahariel — The Art of Building Better';
  }, [locale]);

  const scrollToHash = useCallback(() => {
    const hash = window.location.hash;
    if (!hash || hash === '#') return;
    const targetId = decodeURIComponent(hash.slice(1));
    document
      .getElementById(targetId)
      ?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  }, [reducedMotion]);

  // Smooth scroll (Lenis) on public landing desktop pointers only; /app/* and touch stay native.
  useEffect(() => {
    if (
      reducedMotion ||
      typeof window === 'undefined' ||
      window.matchMedia('(pointer: coarse)').matches
    ) {
      return;
    }
    let lenis: { raf: (time: number) => void; destroy: () => void } | null = null;
    let raf = 0;
    let cancelled = false;
    void import('lenis').then(({ default: Lenis }) => {
      if (cancelled) return;
      lenis = new Lenis({ duration: 1.15, smoothWheel: true });
      const loop = (time: number) => {
        lenis?.raf(time);
        raf = window.requestAnimationFrame(loop);
      };
      raf = window.requestAnimationFrame(loop);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      lenis?.destroy();
    };
  }, [reducedMotion]);

  // Direct visits to /#ecosystem or /#stakeholders can resolve before React
  // mounts the target; re-scroll after mount and on later hash changes.
  // Section scroll-margin-top in landing.css keeps the fixed pill nav clear.
  useEffect(() => {
    const frame = window.requestAnimationFrame(scrollToHash);
    window.addEventListener('hashchange', scrollToHash);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', scrollToHash);
    };
  }, [scrollToHash]);

  return (
    <div
      className="gh-landing-root"
      data-theme={sunlitTheme}
      data-contrast={contrast === 'high' ? 'high' : 'standard'}
      data-lang={locale}
    >
      <a href="#main-content" className="nn-skip-link">
        {t.meta.skipToContent}
      </a>

      <LandingHeader />

      <main id="main-content">
        <EstateHero />
        <EcosystemWorkbench />
        <HumanEcosystemSection />
        <ProtocolFaqSection />
      </main>

      <LandingFooter />
    </div>
  );
}
