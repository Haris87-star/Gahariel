import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { usePreferences } from '../../state/PreferencesContext.js';

// Per-stage candidate chain: exact local .png first, then .jpg, then the
// verified remote fallback, then the bundled local last-resort photo.
const STAGE_PHOTOS: readonly { candidates: readonly string[]; alt: string }[] = [
  {
    candidates: [
      '/images/stage-01-groundwork.webp',
      '/images/stage-01-groundwork.jpg',
      'https://images.unsplash.com/photo-1503387762-592deb58ef4e?auto=format&fit=crop&w=1920&q=85',
      '/images/sunlit/site-construction.webp',
    ],
    alt: 'Stage 01 Groundwork and RCC foundation',
  },
  {
    candidates: [
      '/images/stage-02-rcc-frame.webp',
      '/images/stage-02-rcc-frame.jpg',
      'https://images.unsplash.com/photo-1541888946425-d81bb19240f5?auto=format&fit=crop&w=1920&q=85',
      '/images/sunlit/site-construction.webp',
    ],
    alt: 'Stage 02 RCC structural frame',
  },
  {
    candidates: [
      '/images/stage-03-bricks-roof.webp',
      '/images/stage-03-bricks-roof.jpg',
      'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1920&q=85',
      '/images/sunlit/blueprint-desk.webp',
    ],
    alt: 'Stage 03 Brick masonry and terracotta roof',
  },
  {
    // Handover always renders the local villa photo at full native
    // resolution — no stock or thumbnail fallback override.
    candidates: ['/images/stage-04-handover.webp'],
    alt: 'Stage 04 Completed sunlit estate villa with pool and lawn',
  },
];

const STAGES = [
  {
    desc: 'Excavation, PCC bed & stone retaining footings',
    prog: '15%',
    crew: '14 Crew',
    spend: '₹11.40 L',
  },
  {
    desc: 'Fe550D rebar, M25 columns, beams & roof slab',
    prog: '42%',
    crew: '22 Crew',
    spend: '₹38.65 L',
  },
  {
    desc: 'Wire-cut clay brickwork, teak frames & Mangalore tiles',
    prog: '71%',
    crew: '19 Crew',
    spend: '₹69.20 L',
  },
  {
    desc: 'Final snag sign-off, pool commissioning & building passport',
    prog: '100%',
    crew: '08 Crew',
    spend: '₹96.50 L',
  },
] as const;

interface PinSpec {
  id: string;
  short: string;
  tag: string;
  title: string;
  meta: string;
  rows: readonly (readonly [string, string])[];
  /** Photo-space coordinates as percentages of the hero image frame. */
  x: number;
  y: number;
}

const PINS: readonly PinSpec[] = [
  {
    id: 'mangalore-roof',
    short: 'ROOF',
    tag: 'MAIN VILLA · ROOF',
    title: 'Mangalore Clay Tile Roof',
    meta: 'Clay tile roof truss, ridge ventilation, and waterproofing over the main villa.',
    rows: [
      ['Milestone', 'Tiles complete · Photo verified'],
      ['Crew Logged', '6 Roofers'],
      ['ScopeLock', 'Locked · ₹9,40,000'],
    ],
    x: 52,
    y: 33,
  },
  {
    id: 'brick-verandah',
    short: 'VERANDAH',
    tag: 'FIRST FLOOR · VERANDAH',
    title: 'Arched Brick Verandah',
    meta: 'Wire-cut exposed red clay brickwork, lime-plaster arches, and teak upper balcony.',
    rows: [
      ['Material Batch', '18,400 Bricks · Challan #412'],
      ['Active Crew', '6 Masons · Saturday Paid'],
      ['ScopeLock', 'v1.1 Locked · ₹34,20,000'],
    ],
    x: 53,
    y: 52,
  },
  {
    id: 'stone-plinth',
    short: 'PLINTH',
    tag: 'GROUND LEVEL · PLINTH',
    title: 'Stepped Stone Plinth & Retaining Wall',
    meta: 'Dressed granite retaining terraces, PCC foundation bed, and central entrance steps.',
    rows: [
      ['Concrete Grade', 'M25 RMC · Cube test passed'],
      ['Steel Verified', '4.8 MT Fe550D · Challan #204'],
      ['Ledger Total', '₹28,40,000.00'],
    ],
    x: 43,
    y: 64,
  },
  {
    id: 'courtyard-pool',
    short: 'POOL',
    tag: 'COURTYARD · POOL DECK',
    title: 'Courtyard Pool & Sandstone Deck',
    meta: 'Waterproofed RCC plunge pool shell, filtration line, and honed sandstone deck.',
    rows: [
      ['Waterproofing', 'Photo verified · Zero seepage'],
      ['Filtration', 'Line tested · 12KL sump'],
      ['Ledger Total', '₹26,80,000.00'],
    ],
    x: 39,
    y: 73,
  },
  {
    id: 'guest-wing',
    short: 'GUEST WING',
    tag: 'OUTHOUSE · DRIVEWAY',
    title: 'Guest Wing & Paver Courtyard',
    meta: 'Single-storey brick outhouse, tiled roof, and interlocking stone driveway.',
    rows: [
      ['Structure', 'Brick outhouse complete'],
      ['Driveway', 'Interlocking stone pavers laid'],
      ['Snag Sign-off', 'Cleared · Handover ready'],
    ],
    x: 78,
    y: 43,
  },
];

const COPY = {
  en: {
    modeEstate: 'Estate View',
    modeXray: 'Structural X-Ray',
    badge: 'BUILT FOR INDIAN RESIDENTIAL CONSTRUCTION',
    h1a: 'Every brick, rupee, and promise —',
    h1b: 'accounted for.',
    sub: 'Gahariel is the operating system for contractors, site supervisors, and homeowners. Lock scope before the first pit is dug, log site bills by voice in Kannada or English, and close Saturday Accounts without a single missing rupee.',
    pins: [
      'Mangalore Clay Tile Roof',
      'Arched Brick Verandah',
      'Stepped Stone Plinth',
      'Courtyard Pool & Deck',
      'Guest Wing & Pavers',
    ],
    stages: ['01 Groundwork', '02 RCC Frame', '03 Bricks & Roof', '04 Handover'],
    progress: 'Progress',
    crew: 'Active Crew',
    spend: 'Verified Spend',
    close: 'Close inspector',
  },
  kn: {
    modeEstate: 'ನಿವಾಸ ನೋಟ',
    modeXray: 'ಎಕ್ಸ್-ರೇ ನೋಟ',
    badge: 'ಭಾರತೀಯ ವಸತಿ ನಿರ್ಮಾಣಕ್ಕಾಗಿ ನಿರ್ಮಿಸಲಾಗಿದೆ',
    h1a: 'ಪ್ರತಿ ಇಟ್ಟಿಗೆ, ಪ್ರತಿ ರೂಪಾಯಿ, ಪ್ರತಿ ಭರವಸೆ —',
    h1b: 'ಲೆಕ್ಕಕ್ಕೆ ಸಿಗುತ್ತದೆ.',
    sub: 'ಗುತ್ತಿಗೆದಾರರು, ಸೈಟ್ ಸೂಪರ್‌ವೈಸರ್‌ಗಳು ಮತ್ತು ಮನೆ ಮಾಲೀಕರಿಗಾಗಿ ಗಹಾರಿಯೆಲ್ ಕಾರ್ಯಾಚರಣಾ ವ್ಯವಸ್ಥೆ. ಮೊದಲ ಗುಂಡಿ ತೋಡುವ ಮೊದಲೇ ವ್ಯಾಪ್ತಿಯನ್ನು ಲಾಕ್ ಮಾಡಿ, ಕನ್ನಡ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಧ್ವನಿಯ ಮೂಲಕ ಸೈಟ್ ಬಿಲ್‌ಗಳನ್ನು ದಾಖಲಿಸಿ, ಮತ್ತು ಒಂದೇ ರೂಪಾಯಿ ತಪ್ಪದೆ ಶನಿವಾರದ ಲೆಕ್ಕ ಮುಗಿಸಿ.',
    pins: [
      'ಮಂಗಳೂರು ಹೆಂಚಿನ ಛಾವಣಿ',
      'ಕಮಾನಿನ ಇಟ್ಟಿಗೆ ವರಾಂಡಾ',
      'ಕಲ್ಲಿನ ಅಡಿಪಾಯ ಮೆಟ್ಟಿಲುಗಳು',
      'ಅಂಗಳದ ಕೊಳ ಮತ್ತು ಡೆಕ್',
      'ಅತಿಥಿ ವಿಭಾಗ ಮತ್ತು ಪೇವರ್ಸ್',
    ],
    stages: ['01 ಅಡಿಪಾಯ', '02 ಆರ್‌ಸಿಸಿ ಫ್ರೇಮ್', '03 ಇಟ್ಟಿಗೆ ಮತ್ತು ಛಾವಣಿ', '04 ಹಸ್ತಾಂತರ'],
    progress: 'ಪ್ರಗತಿ',
    crew: 'ಸಕ್ರಿಯ ತಂಡ',
    spend: 'ದೃಢೀಕೃತ ವೆಚ್ಚ',
    close: 'ಪರಿಶೀಲಕವನ್ನು ಮುಚ್ಚಿ',
  },
} as const;

export function EstateHero() {
  const { locale } = usePreferences();
  const reducedMotion = Boolean(useReducedMotion());
  const copy = COPY[locale];
  const [stage, setStage] = useState(3);
  const [activePin, setActivePin] = useState<number | null>(null);
  const [splitPct, setSplitPct] = useState(62);
  // Error attempt index keyed by stage id — never shared across stages.
  const [stageAttempts, setStageAttempts] = useState<Readonly<Record<number, number>>>({});
  const [rigSize, setRigSize] = useState({ w: 0, h: 0 });
  const [naturalSizes, setNaturalSizes] = useState<Readonly<Record<number, { w: number; h: number }>>>({});

  const heroRef = useRef<HTMLElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const parallaxTarget = useRef({ x: 0, y: 0 });
  const parallaxCurrent = useRef({ x: 0, y: 0 });
  const zoom = useRef({ scale: 1, ox: 50, oy: 50 });
  const splitDragging = useRef(false);

  // Preload all 4 primary stage images so stage clicks swap instantly.
  useEffect(() => {
    STAGE_PHOTOS.forEach((photo) => {
      const img = new Image();
      img.src = photo.candidates[0]!;
    });
  }, []);

  function stageSrc(index: number): string {
    const photo = STAGE_PHOTOS[index]!;
    const attempt = stageAttempts[index] ?? 0;
    return photo.candidates[Math.min(attempt, photo.candidates.length - 1)]!;
  }

  // Track the parallax rig size so pins can be locked to the painted
  // object-fit: cover rectangle of the active photo (never raw viewport %).
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setRigSize({ w: rect.width, h: rect.height });
    });
    observer.observe(rig);
    return () => observer.disconnect();
  }, []);

  const activeNatural = naturalSizes[stage] ?? { w: 1920, h: 1080 };
  const coverScale =
    rigSize.w > 0 && rigSize.h > 0
      ? Math.max(rigSize.w / activeNatural.w, rigSize.h / activeNatural.h)
      : 1;
  const paintedW = activeNatural.w * coverScale;
  const paintedH = activeNatural.h * coverScale;
  const pinLayerStyle: CSSProperties | undefined =
    rigSize.w > 0
      ? {
          left: (rigSize.w - paintedW) / 2,
          top: (rigSize.h - paintedH) / 2,
          width: paintedW,
          height: paintedH,
          // Finished-state pins live only on the handover (right) side of the split.
          clipPath: `inset(0 0 0 ${Math.max(0, (splitPct / 100) * rigSize.w - (rigSize.w - paintedW) / 2)}px)`,
        }
      : undefined;

  // Safe bounds in rig coordinates: keep every pin below the floating nav +
  // mode dock and above the bottom stage-scrubber dock (18px bottom offset
  // + ~74px bar + 20px clearance), on desktop and 390px mobile alike.
  const pinOffsetX = (rigSize.w - paintedW) / 2;
  const pinOffsetY = (rigSize.h - paintedH) / 2;
  const isMobileRig = rigSize.w > 0 && rigSize.w < 768;
  const headerClearance = (isMobileRig ? 140 : 124) + rigSize.h * 0.024;
  const dockClearance = 112 + rigSize.h * 0.024;
  function pinCoords(pin: (typeof PINS)[number]): { x: number; y: number } {
    if (isMobileRig) {
      if (pin.id === 'mangalore-roof') return { x: 52, y: 29 };
      if (pin.id === 'brick-verandah') return { x: 53, y: 55 };
      if (pin.id === 'stone-plinth') return { x: 48, y: 61 };
      if (pin.id === 'courtyard-pool') return { x: 35, y: 74 };
    }
    return { x: pin.x, y: pin.y };
  }
  function pinStyle(pin: (typeof PINS)[number]): CSSProperties {
    const coords = pinCoords(pin);
    if (rigSize.w <= 0 || rigSize.h <= 0) {
      return { left: `${coords.x}%`, top: `${coords.y}%` };
    }
    const absLeft = pinOffsetX + (coords.x / 100) * paintedW;
    const absTop = pinOffsetY + (coords.y / 100) * paintedH;
    const maxTop = rigSize.h - dockClearance;
    const clampedLeft = Math.min(Math.max(absLeft, 28), Math.max(28, rigSize.w - 28));
    const clampedTop = Math.min(Math.max(absTop, headerClearance), Math.max(headerClearance, maxTop));
    return { left: `${clampedLeft - pinOffsetX}px`, top: `${clampedTop - pinOffsetY}px` };
  }

  function handleStageLoad(index: number) {
    return (event: React.SyntheticEvent<HTMLImageElement>) => {
      const img = event.currentTarget;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        setNaturalSizes((prev) =>
          prev[index]?.w === img.naturalWidth && prev[index]?.h === img.naturalHeight
            ? prev
            : { ...prev, [index]: { w: img.naturalWidth, h: img.naturalHeight } },
        );
      }
    };
  }

  function handleStageError(index: number) {
    return () => {
      setStageAttempts((prev) => {
        const current = prev[index] ?? 0;
        const max = STAGE_PHOTOS[index]!.candidates.length - 1;
        if (current >= max) return prev;
        return { ...prev, [index]: current + 1 };
      });
    };
  }

  useEffect(() => {
    if (reducedMotion) return;
    let raf = 0;
    const tick = () => {
      const rig = rigRef.current;
      parallaxCurrent.current.x += (parallaxTarget.current.x - parallaxCurrent.current.x) * 0.08;
      parallaxCurrent.current.y += (parallaxTarget.current.y - parallaxCurrent.current.y) * 0.08;
      if (rig) {
        rig.style.transformOrigin = `${zoom.current.ox}% ${zoom.current.oy}%`;
        rig.style.transform = `translate3d(${parallaxCurrent.current.x.toFixed(2)}px, ${parallaxCurrent.current.y.toFixed(2)}px, 0) scale(${zoom.current.scale})`;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [reducedMotion]);

  function onHeroPointerMove(event: PointerEvent<HTMLElement>) {
    const hero = heroRef.current;
    if (hero) {
      hero.querySelectorAll<HTMLElement>('.liquid-glass, .liquid-glass-strong').forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (!rect.width) return;
        el.style.setProperty('--mx', `${event.clientX - rect.left}px`);
        el.style.setProperty('--my', `${event.clientY - rect.top}px`);
      });
    }
    if (reducedMotion) return;
    parallaxTarget.current = {
      x: ((event.clientX / window.innerWidth) - 0.5) * -14,
      y: ((event.clientY / window.innerHeight) - 0.5) * -10,
    };
  }

  function selectPin(index: number) {
    setActivePin(index);
    if (!reducedMotion) {
      zoom.current = { scale: 1.09, ox: PINS[index]!.x, oy: PINS[index]!.y };
    }
  }

  function closeInspector() {
    setActivePin(null);
    zoom.current.scale = 1;
  }

  function moveSplit(event: PointerEvent<HTMLElement>) {
    const rig = rigRef.current;
    if (!rig) return;
    const rect = rig.getBoundingClientRect();
    if (!rect.width) return;
    const pct = Math.max(8, Math.min(92, ((event.clientX - rect.left) / rect.width) * 100));
    setSplitPct(Math.round(pct));
  }

  function onSplitPointerDown(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return;
    splitDragging.current = true;
    moveSplit(event);
  }

  function onSplitPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!splitDragging.current) return;
    moveSplit(event);
  }

  function onSplitPointerUp() {
    splitDragging.current = false;
  }

  function onSplitKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setSplitPct((prev) => Math.max(8, prev - 2));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setSplitPct((prev) => Math.min(92, prev + 2));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSplitPct(8);
    } else if (event.key === 'End') {
      event.preventDefault();
      setSplitPct(92);
    }
  }

  const activePinData = activePin !== null ? PINS[activePin] : null;
  const stageData = STAGES[stage] ?? STAGES[3]!;
  const constructionStage = Math.min(stage, 2);

  return (
    <section
      id="estate"
      className="hero"
      ref={heroRef}
      aria-label={locale === 'kn' ? 'ಸೂರ್ಯನ ಬೆಳಕಿನ ನಿವಾಸ, ಹಸ್ತಾಂತರ ವಿಭಜನೆ ಹೋಲಿಕೆ' : 'Sunlit estate handover split comparison'}
      onPointerMove={onHeroPointerMove}
    >
      <div className="hero-mode-layer active">
        <div
          className="hero-rig"
          ref={rigRef}
          onPointerDown={onSplitPointerDown}
          onPointerMove={onSplitPointerMove}
          onPointerUp={onSplitPointerUp}
          onPointerCancel={onSplitPointerUp}
        >
          <img
            className="hero-photo active"
            src={stageSrc(3)}
            alt={STAGE_PHOTOS[3]!.alt}
            loading="eager"
            decoding="async"
            onLoad={handleStageLoad(3)}
            onError={handleStageError(3)}
          />
          <img
            className="hero-photo split-top active"
            src={stageSrc(constructionStage)}
            alt={STAGE_PHOTOS[constructionStage]!.alt}
            loading="eager"
            decoding="async"
            onLoad={handleStageLoad(constructionStage)}
            onError={handleStageError(constructionStage)}
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          />
          <div className="hero-split-line" style={{ left: `${splitPct}%` }} aria-hidden="true">
            <div
              role="slider"
              tabIndex={0}
              aria-label={locale === 'kn' ? 'ಹಂತ ವಿಭಜನೆ ಸರಿಸಿ' : 'Drag construction split'}
              aria-valuemin={8}
              aria-valuemax={92}
              aria-valuenow={splitPct}
              aria-valuetext={`${splitPct}%`}
              onKeyDown={onSplitKeyDown}
              className="hero-split-handle"
            >
              <span aria-hidden="true">‹›</span>
            </div>
          </div>
          {/* Pins live inside the parallax rig and are positioned over the
              painted cover rectangle, so photo-space % stays locked to the
              image at every container aspect (desktop and 390px mobile). */}
          <div className="pins-layer" style={pinLayerStyle} aria-label="Estate Inspection Pins">
            {PINS.map((pin, index) => (
              <button
                key={pin.id}
                className={`estate-pin liquid-glass-strong ${activePin === index ? 'active' : ''}`}
                style={pinStyle(pin)}
                type="button"
                aria-pressed={activePin === index}
                onClick={() => selectPin(index)}
              >
                <span className="pin-num">{String(index + 1).padStart(2, '0')}</span>
                <span className="pin-text">{copy.pins[index]}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="hero-scrim" aria-hidden="true" />

        {activePinData ? (
          <button
            type="button"
            className="pin-backdrop"
            aria-label={copy.close}
            onClick={closeInspector}
          />
        ) : null}

        <aside
          className={`pin-inspector liquid-glass-strong ${activePinData ? 'open' : ''}`}
          style={
            activePinData &&
            activePinData.y >= 50 &&
            typeof window !== 'undefined' &&
            window.innerWidth >= 768
              ? { top: 'auto', bottom: 118 }
              : undefined
          }
          aria-live="polite"
        >
          <div className="insp-head">
            <span className="insp-tag">{activePinData?.tag ?? 'VERIFIED SITE RECORD'}</span>
            <button className="insp-close" type="button" aria-label={copy.close} onClick={closeInspector}>
              ✕
            </button>
          </div>
          <h2 className="insp-title serif">{activePinData?.title ?? ''}</h2>
          <p className="insp-meta">{activePinData?.meta ?? ''}</p>
          <div className="insp-record mono">
            {activePinData?.rows.map(([label, value]) => (
              <div className="insp-row" key={label}>
                <span style={{ color: 'var(--ink-muted)' }}>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </aside>

        <div className="hero-copy">
          <div className="hero-eyebrow">
            <span className="dot" />
            <span>{copy.badge}</span>
          </div>
          <h1 className="hero-h1 serif">
            <span>{copy.h1a}</span>
            <br />
            <em>{copy.h1b}</em>
          </h1>
          <p className="hero-sub">{copy.sub}</p>
        </div>

        <div className="timeline-wrap">
          <div className="timeline-bar">
            <div className="stage-pills" role="tablist" aria-label="Build Stages">
              {copy.stages.map((label, index) => (
                <button
                  key={label}
                  className={`stage-btn ${stage === index ? 'active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={stage === index}
                  onClick={() => setStage(index)}
                >
                  {stage === index ? (
                    <motion.span
                      layoutId="stage-active-pill"
                      className="stage-pill-bg"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="stage-btn-label">{label}</span>
                </button>
              ))}
            </div>
            <span className="stage-desc">{stageData.desc}</span>
            <div className="stage-metrics mono">
              <div className="st-metric">
                <span className="st-label">{copy.progress}</span>
                <span className="st-val">{stageData.prog}</span>
              </div>
              <div className="st-metric">
                <span className="st-label">{copy.crew}</span>
                <span className="st-val">{stageData.crew}</span>
              </div>
              <div className="st-metric">
                <span className="st-label">{copy.spend}</span>
                <span className="st-val">{stageData.spend}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
