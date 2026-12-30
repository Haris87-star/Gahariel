import { useEffect, useRef, useState } from 'react';
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'motion/react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BarChart3,
  Box,
  ChevronDown,
  GitBranch,
  IndianRupee,
  Mic,
  Play,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { ArchitecturalReveal, GaharielMonogram } from '@gahariel/ui';
import { CinematicBackdrop } from '../components/CinematicBackdrop.js';
import { EcosystemInMotion } from '../components/EcosystemInMotion.js';
import { PublicFooter, PublicHeader } from '../components/PublicSiteChrome.js';
import { useAuth } from '../state/AuthContext.js';
import { usePreferences } from '../state/PreferencesContext.js';
import { resolvePublicRegistrationNote } from './publicRegistrationCopy.js';

type StoryChapterId = 'patient_ground' | 'structural_frame' | 'detail_light' | 'handover';

interface StoryChapterSpec {
  id: StoryChapterId;
  index: string;
  elevation: string;
  imageSrc: string;
  imageAltEn: string;
  imageAltKn: string;
  enTitle: string;
  knTitle: string;
  enNote: string;
  knNote: string;
}

const STORY_CHAPTERS: StoryChapterSpec[] = [
  {
    id: 'patient_ground',
    index: '01',
    elevation: '+0.00 M',
    imageSrc: '/images/site-structure.jpg',
    imageAltEn: 'Excavation and foundation footing on a residential construction site',
    imageAltKn: 'ವಸತಿ ನಿರ್ಮಾಣ ಸೈಟ್‌ನಲ್ಲಿ ಅಡಿಪಾಯ ಮತ್ತು ಪ್ರಾಥಮಿಕ ಕಾರ್ಯ',
    enTitle: 'Patient Ground',
    knTitle: 'ದೃಢ ಅಡಿಪಾಯ',
    enNote:
      'Itemized quotations convert cleanly into SmartContract v1 before excavation begins, locking scope and exclusions.',
    knNote: 'ಕೆಲಸ ಆರಂಭವಾಗುವ ಮುನ್ನವೇ ಕೊಟೇಷನ್ ಮತ್ತು ಒಪ್ಪಂದದ ದರ ನಿಗದಿಯಾಗಿ ಅಡಿಪಾಯ ಸ್ಪಷ್ಟವಾಗುತ್ತದೆ.',
  },
  {
    id: 'structural_frame',
    index: '02',
    elevation: '+3.20 M',
    imageSrc: '/images/blueprint-villa.jpg',
    imageAltEn: 'Structural frame and cantilevered villa elevation with architectural lines',
    imageAltKn: 'ರಚನಾತ್ಮಕ ಚೌಕಟ್ಟು ಮತ್ತು ಕಟ್ಟಡದ ಎತ್ತರದ ವಿನ್ಯಾಸ',
    enTitle: 'Structural Frame',
    knTitle: 'ರಚನಾತ್ಮಕ ಚೌಕಟ್ಟು',
    enNote:
      'Daily site attendance, supplier challans, and ScopeLock change orders stay separated in integer paise.',
    knNote: 'ದೈನಂದಿನ ಹಾಜರಾತಿ, ಸಪ್ಲೈಯರ್ ಚಲನ್ ಮತ್ತು ಕೆಲಸ ಬದಲಾವಣೆಗಳು ಪೈಸೆ ನಿಖರತೆಯಲ್ಲಿ ದಾಖಲಾಗುತ್ತವೆ.',
  },
  {
    id: 'detail_light',
    index: '03',
    elevation: '+6.40 M',
    imageSrc: '/images/interior-architecture.jpg',
    imageAltEn: 'Architectural interior detail with warm natural light',
    imageAltKn: 'ಬೆಳಕು ಮತ್ತು ಒಳಾಂಗಣ ವಿನ್ಯಾಸದ ಸೂಕ್ಷ್ಮ ವಿವರಗಳು',
    enTitle: 'Detail & Light',
    knTitle: 'ವಿನ್ಯಾಸ ಮತ್ತು ಬೆಳಕು',
    enNote:
      'Concealed-work inspections, finish schedules, and Saturday Accounts keep margins and homeowner trust aligned.',
    knNote: 'ಅಡಗಿದ ಕೆಲಸದ ಪರಿಶೀಲನೆ ಮತ್ತು ಶನಿವಾರ ವ್ಯಾಪಾರ ಲೆಕ್ಕವು ಗುಣಮಟ್ಟ ಹಾಗೂ ನಂಬಿಕೆಯನ್ನು ಕಾಪಾಡುತ್ತವೆ.',
  },
  {
    id: 'handover',
    index: '04',
    elevation: '+9.60 M',
    imageSrc: '/images/skyline-tomorrow.jpg',
    imageAltEn: 'Completed twilight architecture ready for BuildingLife handover',
    imageAltKn: 'ಹಸ್ತಾಂತರಕ್ಕೆ ಸಿದ್ಧವಾದ ಪೂರ್ಣಗೊಂಡ ಕಟ್ಟಡ',
    enTitle: 'BuildingLife Handover',
    knTitle: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಹಸ್ತಾಂತರ',
    enNote:
      'Digital handover dossier, warranty tracking, and permanent BuildingLife identity preserved for the homeowner.',
    knNote: 'ಹಸ್ತಾಂತರ ದೃಢೀಕರಣ, ವಾರಂಟಿ ಮತ್ತು ಶಾಶ್ವತ ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಮನೆ ಮಾಲೀಕರಿಗೆ ಸುರಕ್ಷಿತ.',
  },
];

function ScrollRevealNumber({
  target,
  padZero = false,
  reducedMotion,
}: {
  target: number;
  padZero?: boolean;
  reducedMotion: boolean;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const supportsObserver = typeof IntersectionObserver !== 'undefined';
  const [value, setValue] = useState(reducedMotion || !supportsObserver ? target : 0);

  useEffect(() => {
    if (reducedMotion || !supportsObserver) return;
    const node = ref.current;
    if (!node) return;

    let frame = 0;
    let started = false;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting || started) return;
        started = true;
        observer.disconnect();

        const durationMs = 700;
        const start = performance.now();
        const step = (now: number) => {
          const progress = Math.min(1, (now - start) / durationMs);
          const eased = 1 - Math.pow(1 - progress, 3);
          setValue(Math.round(eased * target));
          if (progress < 1) {
            frame = window.requestAnimationFrame(step);
          }
        };
        frame = window.requestAnimationFrame(step);
      },
      { threshold: 0.35 },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [reducedMotion, supportsObserver, target]);

  const displayValue = reducedMotion || !supportsObserver ? target : value;
  const formatted = padZero && displayValue < 10 ? `0${displayValue}` : `${displayValue}`;
  return (
    <span ref={ref} className="tabular-nums">
      {formatted}
    </span>
  );
}

export default function PublicLandingPage() {
  const { t, locale } = usePreferences();
  const { authenticated, registrationMode } = useAuth();
  const reducedMotion = Boolean(useReducedMotion());
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeChapterIdx, setActiveChapterIdx] = useState<number>(0);

  const storylineRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: storylineRef,
    offset: ['start 75%', 'end 35%'],
  });

  const elevationFill = useTransform(scrollYProgress, [0, 1], ['25%', '100%']);

  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    if (reducedMotion) return;
    const nextIdx = Math.min(
      STORY_CHAPTERS.length - 1,
      Math.max(0, Math.floor(latest * STORY_CHAPTERS.length)),
    );
    setActiveChapterIdx(nextIdx);
  });

  useEffect(() => {
    document.title =
      locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ — ಉತ್ತಮ ನಿರ್ಮಾಣದ ಕಲೆ' : 'Gahariel — The Art of Building Better';
  }, [locale]);

  // Direct loads such as /#ecosystem or /#stakeholders can resolve before React
  // has mounted the target section. Re-scroll after mount; scroll-margin-top
  // (global CSS + scroll-mt utilities) keeps the sticky header off headings.
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || hash === '#') return;
    const targetId = decodeURIComponent(hash.slice(1));
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(targetId)
        ?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reducedMotion]);

  const pillars = [
    {
      id: 'intelligence',
      icon: Box,
      enTitle: 'Project Intelligence',
      knTitle: 'ಯೋಜನಾ ಬುದ್ಧಿಮತ್ತೆ',
      enSub: 'Visualise. Plan. Execute.',
      knSub: 'ನಕ್ಷೆ. ಯೋಜನೆ. ಜಾರಿ.',
      href: '#blueprint-to-life',
    },
    {
      id: 'business-os',
      icon: BarChart3,
      enTitle: 'Business OS',
      knTitle: 'ವ್ಯವಹಾರ ನಿಯಂತ್ರಣ',
      enSub: 'Operate. Optimise. Grow.',
      knSub: 'ನಿರ್ವಹಣೆ. ನಿಖರತೆ. ಬೆಳವಣಿಗೆ.',
      href: '#blueprint-to-life',
    },
    {
      id: 'workforce',
      icon: Users,
      enTitle: 'Workforce Network',
      knTitle: 'ಕಾರ್ಮಿಕರ ತಂಡ',
      enSub: 'Manage. Empower. Scale.',
      knSub: 'ಹಾಜರಾತಿ. ಕೂಲಿ. ನಂಬಿಕೆ.',
      href: '#ecosystem',
    },
    {
      id: 'scopelock',
      icon: ShieldCheck,
      enTitle: 'ScopeLock',
      knTitle: 'ಒಪ್ಪಂದ ರಕ್ಷಣೆ',
      enSub: 'Control. Protect. Deliver.',
      knSub: 'ನಿಯಂತ್ರಣ. ರಕ್ಷಣೆ. ಹಸ್ತಾಂತರ.',
      href: '#blueprint-to-life',
    },
  ];

  const ledgerMetrics = [
    {
      value: 8,
      padZero: true,
      enLabel: 'Connected Roles',
      knLabel: 'ಸಂಪರ್ಕಿತ ಪಾತ್ರಗಳು',
      enNote: 'Homeowner to Founder',
      knNote: 'ಮಾಲೀಕರಿಂದ ಸ್ಥಾಪಕರವರೆಗೆ',
    },
    {
      value: 7,
      padZero: true,
      enLabel: 'Lifecycle Stages',
      knLabel: 'ನಿರ್ಮಾಣ ಹಂತಗಳು',
      enNote: 'Blueprint to Handover',
      knNote: 'ನಕ್ಷೆಯಿಂದ ಹಸ್ತಾಂತರದವರೆಗೆ',
    },
    {
      value: 100,
      padZero: false,
      enLabel: 'Paise Precision',
      knLabel: 'ಪೈಸೆ ನಿಖರತೆ',
      enNote: 'Zero float rounding',
      knNote: 'ನಿಖರ ಪೂರ್ಣಾಂಕ ಲೆಕ್ಕ',
    },
    {
      value: 2,
      padZero: true,
      enLabel: 'Native Languages',
      knLabel: 'ಮೂಲ ಭಾಷೆಗಳು',
      enNote: 'Kannada VoiceOS & EN',
      knNote: 'ಕನ್ನಡ ವಾಯ್ಸ್‌ಓಎಸ್ ಮತ್ತು ಇಂಗ್ಲಿಷ್',
    },
  ];

  const mosaicFrames = [
    {
      src: '/images/architectural-blueprints.jpg',
      enTag: '01 · BOQ & Blueprint',
      knTag: '01 · ನಕ್ಷೆ ಮತ್ತು ಬಿಒಕ್ಯು',
      enAlt: 'Architectural blueprint plans and scale rulers',
      knAlt: 'ಕಟ್ಟಡ ನಕ್ಷೆ ಮತ್ತು ಅಳತೆ ಪಟ್ಟಿಗಳು',
      spanClass: 'sm:col-span-7 sm:row-span-2',
    },
    {
      src: '/images/supervisor-tablet.jpg',
      enTag: '02 · Site Verification',
      knTag: '02 · ಸೈಟ್ ಪರಿಶೀಲನೆ',
      enAlt: 'Site supervisor reviewing structural progress on tablet',
      knAlt: 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರು ಟ್ಯಾಬ್ಲೆಟ್‌ನಲ್ಲಿ ಪ್ರಗತಿ ಪರಿಶೀಲನೆ',
      spanClass: 'sm:col-span-5',
    },
    {
      src: '/images/crew-attendance.jpg',
      enTag: '03 · Crew & Wages',
      knTag: '03 · ಕಾರ್ಮಿಕ ಹಾಜರಾತಿ',
      enAlt: 'Construction crew coordinating morning site shift',
      knAlt: 'ಬೆಳಗಿನ ಸೈಟ್ ಶಿಫ್ಟ್‌ನಲ್ಲಿ ಕಾರ್ಮಿಕರ ತಂಡ',
      spanClass: 'sm:col-span-5',
    },
    {
      src: '/images/construction-materials.jpg',
      enTag: '04 · Material Ledger',
      knTag: '04 · ಸಾಮಗ್ರಿ ದಾಖಲೆ',
      enAlt: 'Steel and structural materials staged on construction site',
      knAlt: 'ನಿರ್ಮಾಣ ಸೈಟ್‌ನಲ್ಲಿ ಜೋಡಿಸಿದ ಕಬ್ಬಿಣ ಮತ್ತು ಸಾಮಗ್ರಿ',
      spanClass: 'sm:col-span-12',
    },
  ];

  const activeChapter = STORY_CHAPTERS[activeChapterIdx] ?? STORY_CHAPTERS[0]!;

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#101113] text-[#F1EDE6]">
      <a href="#main-content" className="nn-skip-link">
        {t.meta.skipToContent}
      </a>

      <PublicHeader />

      <main id="main-content">
        {/* 1. Asymmetric Oversized Editorial Hero + Centered Architectural Cutout */}
        <section className="relative isolate overflow-hidden border-b border-[rgba(198,164,119,0.22)]">
          <CinematicBackdrop scene="hero" />

          <div
            aria-hidden="true"
            className="nn-arch-grid pointer-events-none absolute inset-0 z-0 opacity-30"
          />

          <div className="relative z-10 mx-auto flex min-h-[86vh] max-w-7xl flex-col justify-between px-4 py-12 sm:px-6 lg:py-20">
            <div className="my-auto grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-6">
              {/* Left / Overlapping Asymmetric Editorial Typography */}
              <div className="relative z-20 space-y-6 lg:col-span-7 lg:-mr-14">
                <motion.div
                  initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, ease: 'easeOut' }}
                  className="flex items-center gap-3"
                >
                  <span className="text-xs font-semibold tracking-[0.22em] text-[#C6A477] uppercase">
                    {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಬುದ್ಧಿಮತ್ತೆ ವೇದಿಕೆ' : 'CONSTRUCTION INTELLIGENCE PLATFORM'}
                  </span>
                  <motion.span
                    initial={reducedMotion ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.7, delay: 0.15, ease: 'easeOut' }}
                    className="h-px w-14 origin-left bg-[rgba(198,164,119,0.65)]"
                    aria-hidden="true"
                  />
                </motion.div>

                <motion.h1
                  initial={reducedMotion ? false : { opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, delay: 0.12, ease: 'easeOut' }}
                  className="font-editorial text-5xl font-semibold leading-[0.95] tracking-tight text-[#F1EDE6] sm:text-7xl lg:text-[5.5rem]"
                >
                  {locale === 'kn' ? (
                    <>
                      <span className="block">ಯೋಜಿಸಿ. ನಿರ್ಮಿಸಿ.</span>
                      <span className="block text-[#C6A477]">ಬೆಳೆಯಿರಿ.</span>
                    </>
                  ) : (
                    <>
                      <span className="block">Plan. Build.</span>
                      <span className="block text-[#C6A477]">Grow.</span>
                    </>
                  )}
                </motion.h1>

                <motion.p
                  initial={reducedMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, delay: 0.24, ease: 'easeOut' }}
                  className="max-w-md text-base leading-relaxed text-[#d4d2cc] sm:text-lg"
                >
                  {t.landing.heroSubtitle}
                </motion.p>

                <motion.div
                  initial={reducedMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, delay: 0.34, ease: 'easeOut' }}
                  className="flex flex-wrap items-center gap-4 pt-2"
                >
                  <a
                    href="#ecosystem"
                    className="inline-flex min-h-[54px] items-center gap-2.5 rounded-full bg-[#C6A477] px-7 py-3 text-base font-bold text-[#101113] transition-colors hover:bg-[#d3b68d]"
                  >
                    <span>{locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ ಅನ್ವೇಷಿಸಿ' : 'Explore Gahariel'}</span>
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                  </a>

                  <Link
                    to="/about"
                    className="inline-flex min-h-[54px] items-center gap-3 rounded-full border border-[rgba(241,237,230,0.34)] bg-[#101113]/80 px-6 py-3 text-base font-semibold text-[#F1EDE6] backdrop-blur-sm transition-colors hover:border-[#C6A477]"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#C6A477] text-[#C6A477]">
                      <Play className="ml-0.5 h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span>{locale === 'kn' ? 'ಕಥೆ ನೋಡಿ' : 'Watch Story'}</span>
                  </Link>

                  {!authenticated ? (
                    <Link
                      to="/login"
                      className="inline-flex min-h-[48px] items-center px-3 text-sm font-semibold text-[#C6A477] underline-offset-4 hover:underline"
                    >
                      {t.auth.signIn}
                    </Link>
                  ) : null}
                </motion.div>

                <p className="max-w-lg text-xs leading-relaxed text-[#d4d2cc]">
                  {resolvePublicRegistrationNote(registrationMode, locale)}
                </p>
              </div>

              {/* Right / Centered Architectural Portal Cutout */}
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.75, delay: 0.18, ease: 'easeOut' }}
                className="relative z-10 lg:col-span-5"
              >
                <div className="relative mx-auto max-w-md lg:max-w-none">
                  {/* Outer architectural datum frame */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-3 rounded-t-[160px] rounded-b-[10px] border border-[rgba(198,164,119,0.28)]"
                  />
                  <div className="relative overflow-hidden rounded-t-[150px] rounded-b-[8px] border border-[rgba(198,164,119,0.42)] bg-[#141518] shadow-[0_28px_70px_rgba(0,0,0,0.65)]">
                    <img
                      src="/images/blueprint-villa.jpg"
                      alt={
                        locale === 'kn'
                          ? 'ನಕ್ಷೆಯಿಂದ ನಿರ್ಮಾಣದವರೆಗಿನ ವಸತಿ ವಿನ್ಯಾಸ'
                          : 'Architectural twilight residence framed in Imperial Noir'
                      }
                      className="h-[320px] w-full object-cover sm:h-[380px] lg:h-[430px]"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-[linear-gradient(180deg,rgba(16,17,19,0.12)_0%,rgba(16,17,19,0.2)_55%,rgba(16,17,19,0.88)_100%)]"
                    />
                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-5">
                      <div>
                        <p className="font-mono text-[11px] font-semibold tracking-[0.18em] text-[#C6A477] uppercase">
                          {locale === 'kn' ? 'ದೃಢ ಲೆಡ್ಜರ್ · SL-01' : 'DATUM · SL-01'}
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-[#F1EDE6]">
                          {locale === 'kn'
                            ? 'ಮನೆ ಮಾಲೀಕರು · ಗುತ್ತಿಗೆದಾರರು · ತಂಡ'
                            : 'Homeowners · Contractors · Field Crew'}
                        </p>
                      </div>
                      <GaharielMonogram size={32} variant="bronze" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>

            {/* Scroll-triggered cue into the living ecosystem */}
            <motion.a
              href="#ecosystem"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.5 }}
              className="mt-10 inline-flex w-fit items-center gap-2.5 text-xs font-semibold tracking-[0.18em] text-[#C6A477] uppercase transition hover:text-[#F1EDE6]"
            >
              <motion.span
                {...(reducedMotion ? {} : { animate: { y: [0, 4, 0] } })}
                transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-[rgba(198,164,119,0.5)]"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </motion.span>
              <span>
                {locale === 'kn' ? 'ಜೀವಂತ ಪರಿಸರ ವ್ಯವಸ್ಥೆಯನ್ನು ಪ್ರವೇಶಿಸಿ' : 'Enter the Living Ecosystem'}
              </span>
            </motion.a>
          </div>
        </section>

        {/* 2. Real DOM Numbers Revealed on Scroll + 4-Column Ecosystem Pillar Strip */}
        <section
          aria-label={locale === 'kn' ? 'ವೇದಿಕೆಯ ಪ್ರಮುಖ ಅಂಕಿಅಂಶಗಳು' : 'Platform architecture metrics'}
          className="border-b border-[rgba(198,164,119,0.18)] bg-[#121316]"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-y divide-[rgba(198,164,119,0.16)] lg:grid-cols-4 lg:divide-y-0">
            {ledgerMetrics.map((metric) => (
              <div key={metric.enLabel} className="px-5 py-7 sm:px-7">
                <p className="font-editorial text-4xl font-semibold text-[#C6A477] sm:text-5xl">
                  <ScrollRevealNumber
                    target={metric.value}
                    padZero={metric.padZero}
                    reducedMotion={reducedMotion}
                  />
                </p>
                <p className="mt-1.5 text-sm font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? metric.knLabel : metric.enLabel}
                </p>
                <p className="mt-0.5 text-xs text-[#d4d2cc]">
                  {locale === 'kn' ? metric.knNote : metric.enNote}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section
          id="pillars"
          aria-label={locale === 'kn' ? 'ಪ್ರಮುಖ ಸ್ತಂಭಗಳು' : 'Core platform pillars'}
          className="scroll-mt-24 border-b border-[rgba(198,164,119,0.2)] bg-[#101113]"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-y divide-[rgba(198,164,119,0.16)] lg:grid-cols-4 lg:divide-y-0">
            {pillars.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <a
                  key={pillar.id}
                  href={pillar.href}
                  className="group flex flex-col items-center px-4 py-8 text-center transition-colors hover:bg-[#151619]"
                >
                  <Icon
                    className="h-6 w-6 text-[#C6A477] transition-transform group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 font-editorial text-xl font-semibold text-[#F1EDE6] sm:text-2xl">
                    {locale === 'kn' ? pillar.knTitle : pillar.enTitle}
                  </h2>
                  <p className="mt-1 text-xs text-[#d4d2cc] sm:text-sm">
                    {locale === 'kn' ? pillar.knSub : pillar.enSub}
                  </p>
                </a>
              );
            })}
          </div>
        </section>

        {/* 3. Scroll-Linked Architectural Storyline (Patient Ground -> Structural Frame -> Detail & Light -> BuildingLife Handover) */}
        <section
          id="blueprint-to-life"
          ref={storylineRef}
          className="nn-arch-grid scroll-mt-24 border-b border-[rgba(198,164,119,0.2)] bg-gradient-to-b from-[#101113] to-[#131417] py-16 lg:py-24"
        >
          <ArchitecturalReveal className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
            {/* Left: Scroll-linked Storyline Frame + 4 Chapter Tabs */}
            <div className="space-y-4 lg:col-span-5">
              <div className="relative overflow-hidden rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#101113]">
                <img
                  src={activeChapter.imageSrc}
                  alt={locale === 'kn' ? activeChapter.imageAltKn : activeChapter.imageAltEn}
                  className="h-[290px] w-full object-cover transition-opacity duration-300 sm:h-[350px]"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#101113] via-[#101113]/25 to-transparent"
                />

                {/* Top-left elevation marker */}
                <div className="absolute top-3 left-3 rounded-full border border-[rgba(198,164,119,0.45)] bg-[#101113]/85 px-3 py-1 font-mono text-[11px] font-semibold text-[#C6A477]">
                  {activeChapter.index} · {activeChapter.elevation}
                </div>

                {/* Bottom chapter switcher */}
                <div className="absolute inset-x-0 bottom-0 space-y-2 p-4">
                  <div className="h-0.5 w-full overflow-hidden rounded-full bg-[rgba(241,237,230,0.18)]">
                    <motion.div
                      className="h-full bg-[#C6A477]"
                      style={
                        reducedMotion
                          ? { width: `${((activeChapterIdx + 1) / STORY_CHAPTERS.length) * 100}%` }
                          : { width: elevationFill }
                      }
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {STORY_CHAPTERS.map((ch, idx) => {
                      const active = idx === activeChapterIdx;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => setActiveChapterIdx(idx)}
                          aria-pressed={active}
                          className={`min-h-[38px] cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                              : 'border-[rgba(241,237,230,0.28)] bg-[#101113]/85 text-[#F1EDE6] hover:border-[#C6A477]'
                          }`}
                        >
                          {ch.index} {locale === 'kn' ? ch.knTitle : ch.enTitle}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <p className="border-l-2 border-[#C6A477] pl-3.5 text-sm text-[#d4d2cc]">
                {locale === 'kn' ? activeChapter.knNote : activeChapter.enNote}
              </p>
            </div>

            {/* Center: Editorial Statement */}
            <div className="space-y-5 lg:col-span-4">
              <p className="text-xs font-semibold tracking-[0.22em] text-[#C6A477] uppercase">
                {locale === 'kn' ? 'ಯೋಜನಾ ಬುದ್ಧಿಮತ್ತೆ' : 'PROJECT INTELLIGENCE'}
              </p>
              <h2 className="font-editorial text-4xl font-semibold leading-[1.04] text-[#F1EDE6] sm:text-5xl">
                {locale === 'kn' ? (
                  <>
                    ನಕ್ಷೆಯಿಂದ <span className="text-[#C6A477]">ಕಟ್ಟಡದ ಪೂರ್ಣ ಜೀವನದವರೆಗೆ.</span>
                  </>
                ) : (
                  <>
                    From blueprint <span className="text-[#C6A477]">to building life.</span>
                  </>
                )}
              </h2>
              <p className="text-[15px] leading-relaxed text-[#d4d2cc]">
                {t.landing.scopelockBody}
              </p>
              <div className="pt-1">
                <Link
                  to={authenticated ? '/app' : '/register'}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[rgba(198,164,119,0.5)] px-5 py-2.5 text-sm font-semibold text-[#F1EDE6] transition-colors hover:border-[#C6A477]"
                >
                  <span>{locale === 'kn' ? 'ಇನ್ನಷ್ಟು ನೋಡಿ' : 'Discover more'}</span>
                  <ArrowRight className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Right: 4 Clean Capability Rows */}
            <div className="divide-y divide-[rgba(198,164,119,0.16)] border-l border-[rgba(198,164,119,0.18)] pl-6 lg:col-span-3">
              {[
                {
                  icon: BarChart3,
                  en: 'Milestone & Progress Tracking',
                  kn: 'ಹಂತ ಮತ್ತು ಪ್ರಗತಿ ಟ್ರ್ಯಾಕಿಂಗ್',
                },
                {
                  icon: GitBranch,
                  en: 'ScopeLock Change Control',
                  kn: 'ಕೆಲಸ ಬದಲಾವಣೆ ನಿಯಂತ್ರಣ',
                },
                {
                  icon: IndianRupee,
                  en: 'Exact Paise Financial Clarity',
                  kn: 'ನಿಖರ ಪೈಸೆ ಹಣಕಾಸು ಸ್ಪಷ್ಟತೆ',
                },
                {
                  icon: Mic,
                  en: 'Kannada Field VoiceOS',
                  kn: 'ಕನ್ನಡ ಸೈಟ್ ಧ್ವನಿ ನಿಯಂತ್ರಣ',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.en} className="flex items-center gap-3.5 py-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] border border-[rgba(198,164,119,0.34)] bg-[#17181B] text-[#C6A477]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-sm font-medium text-[#F1EDE6]">
                      {locale === 'kn' ? item.kn : item.en}
                    </span>
                  </div>
                );
              })}
            </div>
          </ArchitecturalReveal>
        </section>

        {/* 4. Architectural Mosaic Grid + Orbital Craft Ring */}
        <section
          aria-label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಕೌಶಲ್ಯ ಮತ್ತು ಜಾಲ' : 'Architectural craft mosaic'}
          className="border-b border-[rgba(198,164,119,0.2)] bg-[#101113] py-16 lg:py-24"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-12">
            {/* Left: Asymmetric Mosaic Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 lg:col-span-7">
              {mosaicFrames.map((frame) => (
                <div
                  key={frame.src}
                  className={`group relative overflow-hidden rounded-[8px] border border-[rgba(198,164,119,0.24)] bg-[#151619] ${frame.spanClass}`}
                >
                  <img
                    src={frame.src}
                    alt={locale === 'kn' ? frame.knAlt : frame.enAlt}
                    loading="lazy"
                    className="h-48 w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] sm:h-full sm:min-h-[168px]"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#101113]/90 via-[#101113]/20 to-transparent"
                  />
                  <p className="absolute bottom-3 left-3 font-mono text-[11px] font-semibold tracking-[0.12em] text-[#F1EDE6]">
                    {locale === 'kn' ? frame.knTag : frame.enTag}
                  </p>
                </div>
              ))}
            </div>

            {/* Right: Orbital Craft Ring */}
            <div className="flex flex-col items-center space-y-6 text-center lg:col-span-5">
              <div className="relative flex h-72 w-72 items-center justify-center sm:h-80 sm:w-80">
                {/* Outer rotating architectural ring */}
                <motion.div
                  aria-hidden="true"
                  {...(reducedMotion
                    ? {}
                    : {
                        animate: { rotate: 360 },
                        transition: { duration: 48, repeat: Infinity, ease: 'linear' },
                      })}
                  className="absolute inset-0 rounded-full border border-dashed border-[rgba(198,164,119,0.42)]"
                />
                {/* Inner solid ring */}
                <div
                  aria-hidden="true"
                  className="absolute inset-8 rounded-full border border-[rgba(241,237,230,0.16)]"
                />
                {/* 4 Cardinal Craft Labels */}
                <span className="absolute -top-3 rounded-full border border-[rgba(198,164,119,0.45)] bg-[#101113] px-3 py-1 text-[11px] font-semibold text-[#C6A477]">
                  {locale === 'kn' ? 'ಕೊಟೇಷನ್ BOQ' : 'Precision BOQ'}
                </span>
                <span className="absolute -bottom-3 rounded-full border border-[rgba(198,164,119,0.45)] bg-[#101113] px-3 py-1 text-[11px] font-semibold text-[#C6A477]">
                  {locale === 'kn' ? 'ಪೈಸೆ ಲೆಡ್ಜರ್' : 'Paise Ledger'}
                </span>
                <span className="absolute left-0 -translate-x-2 rounded-full border border-[rgba(198,164,119,0.45)] bg-[#101113] px-2.5 py-1 text-[11px] font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ಸ್ಕೋಪ್‌ಲಾಕ್' : 'ScopeLock'}
                </span>
                <span className="absolute right-0 translate-x-2 rounded-full border border-[rgba(198,164,119,0.45)] bg-[#101113] px-2.5 py-1 text-[11px] font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ವಾಯ್ಸ್‌ಓಎಸ್' : 'VoiceOS'}
                </span>

                {/* Center Monogram Core */}
                <div className="relative flex h-28 w-28 flex-col items-center justify-center rounded-full border border-[#C6A477] bg-[#141518] shadow-[0_0_40px_rgba(198,164,119,0.18)]">
                  <GaharielMonogram size={42} variant="bronze" aria-hidden="true" />
                  <span className="mt-1 font-mono text-[10px] tracking-[0.2em] text-[#F1EDE6]">
                    CRAFT
                  </span>
                </div>
              </div>

              <div className="max-w-sm space-y-2">
                <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn'
                    ? 'ಕ್ಷೇತ್ರದ ಶಿಸ್ತು ಮತ್ತು ಕರಕುಶಲತೆ'
                    : 'Discipline across every square foot'}
                </h2>
                <p className="text-sm leading-relaxed text-[#d4d2cc]">
                  {locale === 'kn'
                    ? 'ನಕ್ಷೆ, ಸಾಮಗ್ರಿ, ಕಾರ್ಮಿಕರ ಹಾಜರಾತಿ ಮತ್ತು ಲೆಕ್ಕಪತ್ರ — ಎಲ್ಲವೂ ಒಂದೇ ಗೌರವಾನ್ವಿತ ವ್ಯವಸ್ಥೆಯಲ್ಲಿ.'
                    : 'Blueprints, material challans, crew attendance, and Saturday Accounts unified inside one calm architectural ledger.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Ecosystem in Motion — 8 Participants & 7-Stage Project Journey */}
        <EcosystemInMotion locale={locale} authenticated={authenticated} />

        {/* 6. Concise FAQ */}
        <section
          id="faq"
          className="scroll-mt-24 bg-gradient-to-b from-[#101113] to-[#131417] py-16"
        >
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="font-editorial text-3xl font-semibold text-[#F1EDE6] sm:text-4xl">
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
                      <p className="pt-1 pb-3 text-[15px] leading-relaxed text-[#d4d2cc]">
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

      <PublicFooter />
    </div>
  );
}
