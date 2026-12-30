import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useReducedMotion } from 'motion/react';
import { usePreferences } from '../../state/PreferencesContext.js';

type HeroMode = 'estate' | 'xray';
type XraySub = 'loupe' | 'curtain';
type XrayFilter = 'all' | 'rcc' | 'plumb' | 'elec' | 'boq';

const STAGE_PHOTOS: readonly { src: string; fallback: string; lastResort: string; alt: string }[] = [
  {
    src: '/images/stage-01-groundwork.jpg',
    fallback:
      'https://images.unsplash.com/photo-1503387762-592deb58ef4e?auto=format&fit=crop&w=1920&q=85',
    lastResort: '/images/site-structure.jpg',
    alt: 'Stage 01 Groundwork and RCC foundation',
  },
  {
    src: '/images/stage-02-rcc-frame.jpg',
    fallback:
      'https://images.unsplash.com/photo-1541888946425-d81bb19240f5?auto=format&fit=crop&w=1920&q=85',
    lastResort: '/images/hero-construction.jpg',
    alt: 'Stage 02 RCC structural frame',
  },
  {
    src: '/images/stage-03-bricks-roof.jpg',
    fallback:
      'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1920&q=85',
    lastResort: '/images/blueprint-villa.jpg',
    alt: 'Stage 03 Brick masonry and terracotta roof',
  },
  {
    src: '/images/stage-04-handover.jpg',
    fallback:
      'https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=1920&q=85',
    lastResort: '/images/skyline-tomorrow.jpg',
    alt: 'Stage 04 Completed sunlit estate villa with pool and lawn',
  },
];

const STAGES = [
  { prog: '22%', crew: '12 Ground Crew', spend: '₹28,40,000' },
  { prog: '54%', crew: '18 RCC & Steel', spend: '₹69,10,000' },
  { prog: '84%', crew: '11 Brick & Roof', spend: '₹1,16,50,000' },
  { prog: '100%', crew: '4 Finishing', spend: '₹1,42,80,000' },
] as const;

interface PinSpec {
  tag: string;
  title: string;
  meta: string;
  rows: readonly (readonly [string, string])[];
  top: string;
  left: string;
  ox: number;
  oy: number;
}

const PINS: readonly PinSpec[] = [
  {
    tag: 'LEVEL 04 · ROOF & SOLAR',
    title: 'Mangalore Tile Roof & 8kW Solar',
    meta: 'Double-pitched terracotta tiles over seasoned teak rafters with integrated 8kW net-metered solar array.',
    rows: [
      ['Milestone', '100% Complete · Verified'],
      ['Crew Logged', '6 Roofers · 2 Solar Techs'],
      ['ScopeLock', 'v1.0 Locked · ₹18,40,000'],
    ],
    top: '32%',
    left: '50%',
    ox: 50,
    oy: 32,
  },
  {
    tag: 'LEVEL 03 · MASONRY & COURTYARD',
    title: 'Brick Verandah & Courtyard',
    meta: 'Exposed wire-cut clay bricks with lime-cement flush pointing and cross-ventilated teak verandah arches.',
    rows: [
      ['Material Batch', '18,400 Bricks · Challan #412'],
      ['Active Crew', '6 Masons · Saturday Paid'],
      ['ScopeLock', 'v1.1 Locked · ₹34,20,000'],
    ],
    top: '50%',
    left: '34%',
    ox: 34,
    oy: 50,
  },
  {
    tag: 'LEVEL 02 · OUTDOOR LIVING',
    title: 'Plunge Pool & Kota Stone Deck',
    meta: 'Natural Kota stone deck with 3-coat crystalline waterproofing and integrated 12KL rainwater sump.',
    rows: [
      ['Waterproofing', 'Photo Verified · Zero Seepage'],
      ['Change Order', 'ScopeLock v1.2 · +₹2,48,500'],
      ['Ledger Total', '₹26,80,000.00'],
    ],
    top: '66%',
    left: '48%',
    ox: 48,
    oy: 66,
  },
  {
    tag: 'LEVEL 01 · STRUCTURAL PLINTH',
    title: 'M25 RCC Plinth & Foundation',
    meta: 'Fe550D TMT rebar footing grid engineered for 180 kN/m² soil bearing capacity with anti-termite barrier.',
    rows: [
      ['Concrete Grade', 'M25 RMC · Cube Test Passed'],
      ['Steel Verified', '4.8 MT Fe550D · Challan #204'],
      ['Ledger Total', '₹28,40,000.00'],
    ],
    top: '54%',
    left: '68%',
    ox: 68,
    oy: 54,
  },
];

const COPY = {
  en: {
    modeEstate: 'Estate View',
    modeXray: 'Structural X-Ray',
    badge: 'Bengaluru · Sunlit Courtyard Estate Record',
    h1a: 'Built with clarity.',
    h1b: 'Lived in for generations.',
    sub: 'Inspect the sunlit estate across every build milestone, or glide our Liquid Glass X-Ray lens across every column, pipe, and solar conduit.',
    pins: ['Mangalore Tile Roof & Solar', 'Brick Verandah & Courtyard', 'Plunge Pool & Stone Deck', 'RCC Plinth & Foundation'],
    stages: ['01 Groundwork', '02 RCC Frame', '03 Brick & Roof', '04 Handover'],
    progress: 'Progress',
    crew: 'Active Crew',
    spend: 'Verified Spend',
    close: 'Close inspector',
  },
  kn: {
    modeEstate: 'ನಿವಾಸ ನೋಟ',
    modeXray: 'ಎಕ್ಸ್-ರೇ ನೋಟ',
    badge: 'ಬೆಂಗಳೂರು · ಲೈವ್ ನಿವಾಸ ನಿರ್ಮಾಣ ದಾಖಲೆ',
    h1a: 'ಸ್ಪಷ್ಟತೆಯೊಂದಿಗೆ ನಿರ್ಮಾಣ.',
    h1b: 'ತಲೆಮಾರುಗಳ ವಾಸ.',
    sub: 'ಸೂರ್ಯನ ಬೆಳಕಿನ ನಿವಾಸದ ಪ್ರತಿ ನಿರ್ಮಾಣ ಹಂತವನ್ನು ನೋಡಿ, ಅಥವಾ ಲಿಕ್ವಿಡ್ ಗ್ಲಾಸ್ ಎಕ್ಸ್-ರೇ ಮೂಲಕ ಪ್ರತಿ ಕಂಬ, ಪೈಪ್ ಮತ್ತು ಸೋಲಾರ್ ವ್ಯವಸ್ಥೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.',
    pins: ['ಮಂಗಳೂರು ಹೆಂಚು ಮತ್ತು ಸೋಲಾರ್', 'ಇಟ್ಟಿಗೆ ವರಾಂಡಾ ಮತ್ತು ಅಂಗಳ', 'ಕೊಳ ಮತ್ತು ಕೋಟಾ ಕಲ್ಲು', 'ಆರ್‌ಸಿಸಿ ಅಡಿಪಾಯ'],
    stages: ['01 ಅಡಿಪಾಯ', '02 ಆರ್‌ಸಿಸಿ ಫ್ರೇಮ್', '03 ಇಟ್ಟಿಗೆ ಮತ್ತು ಛಾವಣಿ', '04 ಹಸ್ತಾಂತರ'],
    progress: 'ಪ್ರಗತಿ',
    crew: 'ಸಕ್ರಿಯ ತಂಡ',
    spend: 'ದೃಢೀಕೃತ ವೆಚ್ಚ',
    close: 'ಪರಿಶೀಲಕವನ್ನು ಮುಚ್ಚಿ',
  },
} as const;

function handlePhotoError(fallback: string, lastResort?: string) {
  return (event: React.SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    const tries = Number.parseInt(img.dataset.tries ?? '0', 10);
    if (tries === 0 && !img.src.endsWith(fallback)) {
      img.dataset.tries = '1';
      img.src = fallback;
      return;
    }
    if (lastResort && !img.src.endsWith(lastResort)) {
      img.dataset.tries = '2';
      img.src = lastResort;
    }
  };
}

export function EstateHero() {
  const { locale } = usePreferences();
  const reducedMotion = Boolean(useReducedMotion());
  const copy = COPY[locale];
  const [mode, setMode] = useState<HeroMode>('estate');
  const [stage, setStage] = useState(3);
  const [activePin, setActivePin] = useState<number | null>(null);
  const [xraySub, setXraySub] = useState<XraySub>('loupe');
  const [xrayFilter, setXrayFilter] = useState<XrayFilter>('all');
  const [curtainPct, setCurtainPct] = useState(48);
  const [telemetry, setTelemetry] = useState('ELEV +6.40m · BIM X-RAY');

  const heroRef = useRef<HTMLElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const xrayStageRef = useRef<HTMLDivElement | null>(null);
  const parallaxTarget = useRef({ x: 0, y: 0 });
  const parallaxCurrent = useRef({ x: 0, y: 0 });
  const zoom = useRef({ scale: 1, ox: 50, oy: 50 });
  const draggingCurtain = useRef(false);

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
      zoom.current = { scale: 1.09, ox: PINS[index]!.ox, oy: PINS[index]!.oy };
    }
  }

  function closeInspector() {
    setActivePin(null);
    zoom.current.scale = 1;
  }

  function onXrayPointerMove(event: PointerEvent<HTMLDivElement>) {
    const stageEl = xrayStageRef.current;
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    if (draggingCurtain.current && xraySub === 'curtain') {
      const pct = Math.max(8, Math.min(92, ((event.clientX - rect.left) / rect.width) * 100));
      setCurtainPct(Math.round(pct));
      return;
    }
    if (xraySub !== 'loupe') return;
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    stageEl.style.setProperty('--lx', `${x}px`);
    stageEl.style.setProperty('--ly', `${y}px`);
    const elev = Math.max(0, (1 - y / rect.height) * 10.5).toFixed(2);
    setTelemetry(`ELEV +${elev}m · BIM X-RAY`);
  }

  const activePinData = activePin !== null ? PINS[activePin] : null;
  const stageData = STAGES[stage] ?? STAGES[3]!;
  const xrayStyle = { '--cx': `${curtainPct}%` } as CSSProperties;

  return (
    <section
      id="estate"
      className="hero"
      ref={heroRef}
      aria-label={locale === 'kn' ? 'ಸೂರ್ಯನ ಬೆಳಕಿನ ನಿವಾಸ ಮತ್ತು ಎಕ್ಸ್-ರೇ' : 'Sunlit estate and structural X-Ray'}
      onPointerMove={onHeroPointerMove}
    >
      <div className="mode-dock-wrap">
        <div className="mode-dock liquid-glass-strong" role="tablist" aria-label="Architectural Inspection Modes">
          <button
            className={`mode-btn ${mode === 'estate' ? 'active' : ''}`}
            data-mode="estate"
            type="button"
            role="tab"
            aria-selected={mode === 'estate'}
            onClick={() => setMode('estate')}
          >
            <span aria-hidden="true">☀</span> {copy.modeEstate}
          </button>
          <button
            className={`mode-btn ${mode === 'xray' ? 'active' : ''}`}
            data-mode="xray"
            type="button"
            role="tab"
            aria-selected={mode === 'xray'}
            onClick={() => setMode('xray')}
          >
            <span aria-hidden="true">◎</span> {copy.modeXray}
          </button>
        </div>
      </div>

      <div className={`hero-mode-layer ${mode === 'estate' ? 'active' : ''}`} aria-hidden={mode !== 'estate'}>
        <div className="hero-rig" ref={rigRef}>
          {STAGE_PHOTOS.map((photo, index) => (
            <img
              key={photo.src}
              className={`hero-photo ${stage === index ? 'active' : ''}`}
              src={photo.src}
              alt={photo.alt}
              loading={index === 3 ? 'eager' : 'lazy'}
              onError={handlePhotoError(photo.fallback, photo.lastResort)}
            />
          ))}
        </div>

        <div className="hero-scrim" aria-hidden="true" />

        <div className="pins-layer" aria-label="Estate Inspection Pins">
          {PINS.map((pin, index) => (
            <button
              key={pin.tag}
              className={`estate-pin liquid-glass-strong ${activePin === index ? 'active' : ''}`}
              style={{ top: pin.top, left: pin.left }}
              type="button"
              aria-pressed={activePin === index}
              onClick={() => selectPin(index)}
            >
              <span className="pin-num">{String(index + 1).padStart(2, '0')}</span>
              <span className="pin-text">{copy.pins[index]}</span>
            </button>
          ))}
        </div>

        <aside className={`pin-inspector liquid-glass-strong ${activePinData ? 'open' : ''}`} aria-live="polite">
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
          <div className="hero-eyebrow liquid-glass-strong">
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
          <div className="timeline-bar liquid-glass-strong">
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
                  {label}
                </button>
              ))}
            </div>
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

      <div className={`hero-mode-layer ${mode === 'xray' ? 'active' : ''}`} aria-hidden={mode !== 'xray'}>
        <div
          className="xray-stage"
          ref={xrayStageRef}
          data-xray-sub={xraySub}
          data-filter={xrayFilter}
          style={xrayStyle}
          onPointerMove={onXrayPointerMove}
          onPointerUp={() => {
            draggingCurtain.current = false;
          }}
        >
          <img
            className="xray-base-photo"
            src={STAGE_PHOTOS[3]!.src}
            alt="Sunlit estate villa under structural X-Ray inspection"
            onError={handlePhotoError(STAGE_PHOTOS[3]!.fallback, STAGE_PHOTOS[3]!.lastResort)}
          />

          <div className="xray-blueprint-layer">
            <img
              className="xray-under-photo"
              src={STAGE_PHOTOS[3]!.src}
              alt=""
              aria-hidden="true"
              onError={handlePhotoError(STAGE_PHOTOS[3]!.fallback, STAGE_PHOTOS[3]!.lastResort)}
            />
            <svg className="xray-svg" viewBox="0 0 1440 820" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
              <defs>
                <pattern id="cadGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(147,197,253,0.14)" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="1440" height="820" fill="url(#cadGrid)" />
              <g className="sys-rcc">
                <path d="M360 220 H1080 V620 H360 Z" stroke="#93C5FD" strokeWidth="2" strokeDasharray="8 4" />
                <path d="M360 350 H1080 M360 490 H1080" stroke="#E09862" strokeWidth="2.5" />
                <path d="M440 220 V620 M640 220 V620 M840 220 V620 M1020 220 V620" stroke="#93C5FD" strokeWidth="3" />
                <circle cx="440" cy="350" r="7" fill="#1E3A5F" stroke="#FDE68A" strokeWidth="2" />
                <text x="454" y="344" fill="#FDE68A" fontSize="12" fontFamily="monospace" fontWeight="700">C1 · Fe550D 16mm</text>
                <circle cx="640" cy="350" r="7" fill="#1E3A5F" stroke="#FDE68A" strokeWidth="2" />
                <text x="654" y="344" fill="#FDE68A" fontSize="12" fontFamily="monospace" fontWeight="700">C4 · SPAN 5.4m</text>
                <circle cx="840" cy="490" r="7" fill="#1E3A5F" stroke="#FDE68A" strokeWidth="2" />
                <text x="854" y="484" fill="#FDE68A" fontSize="12" fontFamily="monospace" fontWeight="700">C8 · M25 BEAM</text>
                <circle cx="1020" cy="620" r="7" fill="#1E3A5F" stroke="#FDE68A" strokeWidth="2" />
                <text x="900" y="644" fill="#93C5FD" fontSize="12" fontFamily="monospace">FOOTING ±0.00m · 180 kN/m²</text>
              </g>
              <g className="sys-plumb">
                <path d="M510 260 V560 H780 V660 H980" stroke="#38BDF8" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M522 260 V548 H768" stroke="#7DD3FC" strokeWidth="1.8" strokeDasharray="6 4" />
                <rect x="760" y="595" width="230" height="82" rx="8" stroke="#38BDF8" strokeWidth="2.5" fill="rgba(56,189,248,0.12)" />
                <text x="875" y="642" textAnchor="middle" fill="#BAE6FD" fontSize="13" fontFamily="monospace" fontWeight="700">POOL FILTRATION · 12KL SUMP</text>
                <text x="532" y="425" fill="#7DD3FC" fontSize="12" fontFamily="monospace">CPVC HOT/COLD RISER</text>
              </g>
              <g className="sys-elec">
                <rect x="590" y="175" width="260" height="58" rx="6" stroke="#F59E0B" strokeWidth="2.5" fill="rgba(245,158,11,0.14)" />
                <text x="720" y="209" textAnchor="middle" fill="#FDE68A" fontSize="13" fontFamily="monospace" fontWeight="700">8kW SOLAR ARRAY · NET METER</text>
                <path d="M720 233 V320 H940 V510" stroke="#F59E0B" strokeWidth="2.5" strokeDasharray="8 4" />
                <circle cx="940" cy="510" r="8" fill="#F59E0B" />
                <text x="954" y="515" fill="#FDE68A" fontSize="12" fontFamily="monospace">3-PHASE DB PANEL</text>
              </g>
              <g className="sys-boq">
                <rect x="380" y="248" width="210" height="44" rx="8" fill="rgba(16,35,61,0.82)" stroke="#E09862" strokeWidth="1.5" />
                <text x="485" y="275" textAnchor="middle" fill="#FFFFFF" fontSize="12.5" fontFamily="monospace" fontWeight="700">ROOF BOQ: ₹18,40,000</text>
                <rect x="665" y="388" width="225" height="44" rx="8" fill="rgba(16,35,61,0.82)" stroke="#E09862" strokeWidth="1.5" />
                <text x="777" y="415" textAnchor="middle" fill="#FFFFFF" fontSize="12.5" fontFamily="monospace" fontWeight="700">MASONRY BOQ: ₹34,20,000</text>
              </g>
            </svg>
          </div>

          <div className="loupe-ring">
            <div className="loupe-crosshair" />
            <span className="loupe-telemetry mono">{telemetry}</span>
          </div>

          <div
            className="xray-curtain-divider"
            role="slider"
            tabIndex={0}
            aria-label="Drag X-Ray Curtain"
            aria-valuemin={8}
            aria-valuemax={92}
            aria-valuenow={curtainPct}
            onPointerDown={(event) => {
              draggingCurtain.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setCurtainPct((v) => Math.max(8, v - 2));
              if (event.key === 'ArrowRight') setCurtainPct((v) => Math.min(92, v + 2));
            }}
          >
            <div className="xray-curtain-handle liquid-glass-strong">↔</div>
          </div>

          <div className="xray-controls">
            <div className="xray-controls-inner liquid-glass-strong">
              <div className="seg-control" role="group" aria-label="X-Ray Inspection Style">
                <button className={`seg-btn ${xraySub === 'loupe' ? 'active' : ''}`} type="button" onClick={() => setXraySub('loupe')}>
                  ◎ Magic Glass Loupe
                </button>
                <button className={`seg-btn ${xraySub === 'curtain' ? 'active' : ''}`} type="button" onClick={() => setXraySub('curtain')}>
                  ◧ Full X-Ray Curtain
                </button>
              </div>
              <div className="stage-pills" role="group" aria-label="Engineering Layers">
                {(
                  [
                    ['all', 'All Systems'],
                    ['rcc', 'RCC & Rebar'],
                    ['plumb', 'Plumbing & Pool'],
                    ['elec', 'Electrical & Solar'],
                    ['boq', 'BOQ Cost Zones'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    className={`stage-btn ${xrayFilter === value ? 'active' : ''}`}
                    data-xfilter={value}
                    type="button"
                    onClick={() => setXrayFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
