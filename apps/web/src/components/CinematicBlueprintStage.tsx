import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { Locale } from '@gahariel/schemas';

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface StageSpec {
  id: 'blueprint' | 'execution' | 'handover';
  num: string;
  enTitle: string;
  knTitle: string;
  enCaption: string;
  knCaption: string;
  enMeta: string;
  knMeta: string;
}

const STAGES: readonly StageSpec[] = [
  {
    id: 'blueprint',
    num: '01',
    enTitle: 'Blueprint & Scope',
    knTitle: 'ನಕ್ಷೆ ಮತ್ತು ಒಪ್ಪಂದ',
    enCaption: 'Itemized quotation locked into SmartContract v1 before excavation begins.',
    knCaption: 'ಕೆಲಸ ಆರಂಭವಾಗುವ ಮುನ್ನವೇ ಕೊಟೇಷನ್ ಮತ್ತು ಒಪ್ಪಂದದ ದರ ನಿಗದಿಯಾಗುತ್ತದೆ.',
    enMeta: 'DATUM +0.00 M · SCOPE LOCKED',
    knMeta: 'ಹಂತ 01 · ಒಪ್ಪಂದ ದೃಢ',
  },
  {
    id: 'execution',
    num: '02',
    enTitle: 'Structural & Crew',
    knTitle: 'ನಿರ್ಮಾಣ ಮತ್ತು ತಂಡ',
    enCaption: 'Daily attendance, supplier credit, expenses, and ScopeLock changes stay separated.',
    knCaption: 'ದೈನಂದಿನ ಹಾಜರಾತಿ, ಸಾಮಗ್ರಿ ಖರೀದಿ ಮತ್ತು ಸೈಟ್ ಖರ್ಚುಗಳು ಪ್ರತ್ಯೇಕವಾಗಿ ದಾಖಲಾಗುತ್ತವೆ.',
    enMeta: 'DATUM +6.40 M · SLAB & MASONRY',
    knMeta: 'ಹಂತ 02 · ಪ್ರಗತಿ ಮತ್ತು ಕೂಲಿ',
  },
  {
    id: 'handover',
    num: '03',
    enTitle: 'BuildingLife Handover',
    knTitle: 'ಹಸ್ತಾಂತರ ಪಾಸ್‌ಪೋರ್ಟ್',
    enCaption: 'Digital handover, permanent building passport, and warranty records preserved.',
    knCaption: 'ಹಸ್ತಾಂತರ ದೃಢೀಕರಣ, ಕಟ್ಟಡದ ಶಾಶ್ವತ ಪಾಸ್‌ಪೋರ್ಟ್ ಮತ್ತು ವಾರಂಟಿ ದಾಖಲೆಗಳು ಸುರಕ್ಷಿತ.',
    enMeta: 'DATUM +9.85 M · HANDOVER READY',
    knMeta: 'ಹಂತ 03 · ಹಸ್ತಾಂತರ ಸಿದ್ಧ',
  },
];

/**
 * Interactive 3-stage architectural blueprint-to-building centerpiece.
 * Replaces static placeholder boxes with choreographed isometric volumes and datum lines.
 */
export function CinematicBlueprintStage({
  locale,
  ariaLabel,
}: {
  locale: Locale;
  ariaLabel: string;
}) {
  const [stageIdx, setStageIdx] = useState(1);
  const prefersReduced = useReducedMotion();
  const stage = STAGES[stageIdx] ?? STAGES[1]!;

  return (
    <div className="gh-glass-strong relative overflow-hidden rounded-[10px] p-4 sm:p-5">
      {/* Subtle architectural depth glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(194,87,58,0.14)_0%,transparent_70%)]"
      />

      {/* Interactive Stage Switcher */}
      <div
        role="tablist"
        aria-label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಹಂತಗಳು' : 'Architectural progression'}
        className="relative z-10 grid grid-cols-3 gap-1.5 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] p-1"
      >
        {STAGES.map((st, idx) => {
          const active = idx === stageIdx;
          return (
            <button
              key={st.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStageIdx(idx)}
              className={`min-h-[42px] cursor-pointer rounded-[4px] px-2 py-1.5 text-left text-xs transition-colors ${
                active
                  ? 'bg-[var(--gh-accent)] font-bold text-[#FAF7F2]'
                  : 'text-[var(--gh-ink-muted)] hover:bg-[var(--gh-surface)] hover:text-[var(--gh-ink)]'
              }`}
            >
              <span className="block font-mono text-[10px] opacity-80">{st.num}</span>
              <span className="block truncate">{locale === 'kn' ? st.knTitle : st.enTitle}</span>
            </button>
          );
        })}
      </div>

      {/* Isometric Architectural Canvas */}
      <div className="relative mt-4 overflow-hidden rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)]">
          <img
            src="/images/sunlit/blueprint-desk.webp"
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(105deg,color-mix(in_srgb,var(--gh-bg)_88%,transparent)_0%,color-mix(in_srgb,var(--gh-bg)_68%,transparent)_55%,color-mix(in_srgb,var(--gh-bg)_40%,transparent)_100%)]"
          />
        <svg
          viewBox="0 0 520 320"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label={ariaLabel}
          className="relative z-10 h-auto w-full"
        >
          <defs>
            <linearGradient id="gaharielBronzeFace" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#B3482C" stopOpacity="0.20" />
              <stop offset="100%" stopColor="#C6A477" stopOpacity="0.10" />
            </linearGradient>
            <linearGradient id="gaharielObsidianFace" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#EFE7DA" />
              <stop offset="100%" stopColor="#FAF7F2" />
            </linearGradient>
          </defs>

          {/* Perspective Architectural Grid */}
          <g stroke="#B3482C" strokeOpacity="0.18" strokeWidth="1">
            <line x1="40" y1="264" x2="480" y2="264" />
            <line x1="60" y1="210" x2="460" y2="210" strokeDasharray="3 5" />
            <line x1="60" y1="148" x2="460" y2="148" strokeDasharray="3 5" />
            <line x1="60" y1="86" x2="460" y2="86" strokeDasharray="3 5" />
            <line x1="120" y1="36" x2="120" y2="284" />
            <line x1="260" y1="36" x2="260" y2="284" />
            <line x1="400" y1="36" x2="400" y2="284" />
          </g>

          {/* Ground Plinth Isometric Slab (Always Present) */}
          <polygon
            points="92,248 260,292 436,242 268,200"
            fill="#E9DFCE"
            stroke="#B3482C"
            strokeOpacity="0.65"
            strokeWidth="1.5"
          />

          {/* Stage 01+: Blueprint Footing & Lower Volume */}
          <motion.g
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.45, ease: EASE }}
          >
            {/* Left structural facade */}
            <polygon
              points="116,242 248,276 248,176 116,144"
              fill={stageIdx === 0 ? 'transparent' : 'url(#gaharielObsidianFace)'}
              stroke="#1C1917"
              strokeOpacity={stageIdx === 0 ? 0.5 : 0.85}
              strokeWidth="1.5"
              strokeDasharray={stageIdx === 0 ? '5 4' : undefined}
            />
            {/* Right bronze-lit wing */}
            <polygon
              points="248,276 388,236 388,140 248,176"
              fill={stageIdx === 0 ? 'transparent' : 'url(#gaharielBronzeFace)'}
              stroke="#B3482C"
              strokeWidth="1.5"
              strokeDasharray={stageIdx === 0 ? '5 4' : undefined}
            />
            {/* Ground floor terrace / slab */}
            <polygon
              points="116,144 256,108 388,140 248,176"
              fill={stageIdx === 0 ? '#FAF7F2' : '#EFE7DA'}
              stroke="#B3482C"
              strokeOpacity="0.75"
              strokeWidth="1.3"
            />
          </motion.g>

          {/* Stage 02+: Upper Cantilevered Volume & Warm Lighting */}
          <motion.g
            initial={false}
            animate={{
              opacity: stageIdx >= 1 ? 1 : 0.14,
              y: stageIdx >= 1 ? 0 : 12,
            }}
            transition={{ duration: prefersReduced ? 0 : 0.5, ease: EASE }}
          >
            {/* Upper floor left facade */}
            <polygon
              points="146,148 258,176 258,92 146,66"
              fill={stageIdx >= 2 ? '#F1EDE6' : '#E9DFCE'}
              stroke="#1C1917"
              strokeOpacity="0.88"
              strokeWidth="1.5"
            />
            {/* Upper floor right facade */}
            <polygon
              points="258,176 364,146 364,66 258,92"
              fill="url(#gaharielBronzeFace)"
              stroke="#B3482C"
              strokeWidth="1.5"
            />
            {/* Roof overhang slab */}
            <polygon
              points="132,64 252,36 378,64 258,94"
              fill="#EFE7DA"
              stroke="#B3482C"
              strokeWidth="1.6"
            />
          </motion.g>

          {/* Stage 03: Warm Architectural Glazing & Handover Beacon */}
          <motion.g
            initial={false}
            animate={{ opacity: stageIdx >= 2 ? 1 : 0.25 }}
            transition={{ duration: prefersReduced ? 0 : 0.4, ease: EASE }}
          >
            {/* Warm interior window bays */}
            <polygon
              points="166,134 218,147 218,104 166,92"
              fill={stageIdx >= 2 ? '#B3482C' : 'transparent'}
              fillOpacity={stageIdx >= 2 ? 0.28 : 0}
              stroke="#B3482C"
              strokeWidth="1.2"
            />
            <polygon
              points="280,254 328,240 328,184 280,198"
              fill={stageIdx >= 2 ? '#B3482C' : 'transparent'}
              fillOpacity={stageIdx >= 2 ? 0.24 : 0}
              stroke="#B3482C"
              strokeWidth="1.2"
            />
          </motion.g>

          {/* Elevation Datum Callout */}
          <line x1="428" y1="54" x2="428" y2="254" stroke="#B3482C" strokeOpacity="0.45" />
          <circle
            cx="428"
            cy={stageIdx === 0 ? 176 : stageIdx === 1 ? 94 : 54}
            r="4"
            fill="#B3482C"
          />
          <text
            x="24"
            y="28"
            fill="#9A3C23"
            fontSize="10.5"
            fontFamily="Manrope, sans-serif"
            letterSpacing="1.8"
          >
            {locale === 'kn' ? stage.knMeta : stage.enMeta}
          </text>
        </svg>
      </div>

      {/* Stage Story Caption */}
      <div className="mt-3.5 flex items-start justify-between gap-3">
        <div>
          <p className="font-editorial text-lg font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? stage.knTitle : stage.enTitle}
          </p>
          <p className="mt-0.5 text-sm leading-relaxed text-[var(--gh-ink-soft)]">
            {locale === 'kn' ? stage.knCaption : stage.enCaption}
          </p>
        </div>
      </div>
    </div>
  );
}
