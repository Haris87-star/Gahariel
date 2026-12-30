import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import { Link } from 'react-router';
import type { Locale } from '@gahariel/schemas';
import {
  JOURNEY_STAGES,
  getLocalizedText,
  getParticipantById,
  resolveDestination,
  type EcosystemParticipantId,
  type JourneyStageId,
  type StorylinePhaseId,
} from './ecosystemData.js';

interface EvolvingBuildingJourneyProps {
  locale: Locale;
  authenticated: boolean;
  activeStageId: JourneyStageId;
  onSelectStage: (id: JourneyStageId) => void;
  onSelectParticipant: (id: EcosystemParticipantId) => void;
  reducedMotion: boolean;
}

const STORYLINE_CHAPTERS: Array<{
  id: StorylinePhaseId;
  en: string;
  kn: string;
  firstStage: JourneyStageId;
}> = [
  { id: 'patient_ground', en: 'Patient Ground', kn: 'ದೃಢ ಅಡಿಪಾಯ', firstStage: 'blueprint' },
  { id: 'structural_frame', en: 'Structural Frame', kn: 'ರಚನಾತ್ಮಕ ಚೌಕಟ್ಟು', firstStage: 'agreement' },
  { id: 'detail_light', en: 'Detail & Light', kn: 'ವಿನ್ಯಾಸ ಮತ್ತು ಬೆಳಕು', firstStage: 'execution' },
  {
    id: 'handover',
    en: 'BuildingLife Handover',
    kn: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಹಸ್ತಾಂತರ',
    firstStage: 'handover',
  },
];

const STAGE_SIGNAL_TAG: Record<JourneyStageId, { en: string; kn: string }> = {
  blueprint: { en: 'ScopeLock · Intake', kn: 'ಸ್ಕೋಪ್‌ಲಾಕ್ · ಆರಂಭ' },
  planning: { en: 'ProfitGuard · BOQ Baseline', kn: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ · ಅಂದಾಜು' },
  agreement: { en: 'ScopeLock · Append-Only v1', kn: 'ಸ್ಕೋಪ್‌ಲಾಕ್ · ಒಪ್ಪಂದ v1' },
  procurement: { en: 'Offline Sync · Challan Gate', kn: 'ಆಫ್‌ಲೈನ್ ಸಿಂಕ್ · ಚಲನ್' },
  execution: { en: 'VoiceOS (EN/KN) · Field Log', kn: 'ವಾಯ್ಸ್‌ಓಎಸ್ (EN/KN) · ಸೈಟ್' },
  financial_control: { en: 'ProfitGuard · Paise Ledger', kn: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ · ಪೈಸೆ ಲೆಕ್ಕ' },
  handover: { en: 'ScopeLock · BuildingLife Seal', kn: 'ಸ್ಕೋಪ್‌ಲಾಕ್ · ಹಸ್ತಾಂತರ' },
};

function EvolvingBuildingSvg({
  stageIndex,
  reducedMotion,
}: {
  stageIndex: number;
  reducedMotion: boolean;
}) {
  const hasFoundation = stageIndex >= 1;
  const hasScopeLock = stageIndex >= 2;
  const hasProcurement = stageIndex >= 3;
  const hasExecution = stageIndex >= 4;
  const hasFinance = stageIndex >= 5;
  const hasHandover = stageIndex >= 6;

  return (
    <svg
      viewBox="0 0 440 280"
      className="h-full w-full"
      role="img"
      aria-label={`Architectural progression stage ${stageIndex + 1} of 7`}
    >
      <defs>
        <linearGradient id="gh-warm-window" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F1EDE6" stopOpacity={hasHandover ? 0.85 : 0.4} />
          <stop offset="100%" stopColor="#C6A477" stopOpacity={hasHandover ? 0.65 : 0.16} />
        </linearGradient>
        <radialGradient id="gh-stage-aura" cx="50%" cy="62%" r="55%">
          <stop offset="0%" stopColor="#C6A477" stopOpacity={hasHandover ? 0.24 : 0.12} />
          <stop offset="100%" stopColor="#101113" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Atmospheric backdrop */}
      <rect x="0" y="0" width="440" height="280" fill="#101113" />
      <rect x="0" y="0" width="440" height="280" fill="url(#gh-stage-aura)" />

      {/* Blueprint Hairline Grid */}
      <g stroke="rgba(198,164,119,0.12)" strokeWidth="0.75">
        {[40, 80, 120, 160, 200, 240].map((y) => (
          <line key={`h-${y}`} x1="20" y1={y} x2="420" y2={y} />
        ))}
        {[60, 120, 180, 240, 300, 360].map((x) => (
          <line key={`v-${x}`} x1={x} y1="20" x2={x} y2="260" />
        ))}
      </g>

      {/* Elevation datum ruler on right edge */}
      <g fill="#929395" fontSize="7" fontFamily="monospace">
        <text x="378" y="236">
          +0.00
        </text>
        <text x="378" y="186">
          +3.20
        </text>
        <text x="378" y="140">
          +6.40
        </text>
        <text x="378" y="96">
          +9.60
        </text>
      </g>

      {/* Ground datum line */}
      <line x1="36" y1="238" x2="404" y2="238" stroke="rgba(198,164,119,0.45)" strokeWidth="1.2" />

      {/* Stage 0: Blueprint Wireframe */}
      <motion.g
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.45 }}
      >
        <rect
          x="104"
          y="96"
          width="232"
          height="142"
          fill="none"
          stroke="rgba(198,164,119,0.52)"
          strokeWidth="1.2"
          strokeDasharray="5 4"
        />
        <line x1="104" y1="252" x2="336" y2="252" stroke="rgba(241,237,230,0.3)" strokeWidth="1" />
        <line x1="104" y1="247" x2="104" y2="257" stroke="rgba(241,237,230,0.3)" strokeWidth="1" />
        <line x1="336" y1="247" x2="336" y2="257" stroke="rgba(241,237,230,0.3)" strokeWidth="1" />
      </motion.g>

      {/* Stage 1+: Foundation & Structural Columns */}
      <motion.g
        initial={false}
        animate={{ opacity: hasFoundation ? 1 : 0.14 }}
        transition={{ duration: 0.4 }}
      >
        <rect
          x="92"
          y="230"
          width="256"
          height="8"
          fill="#242528"
          stroke="#C6A477"
          strokeWidth="1"
        />
        {[108, 180, 256, 328].map((colX) => (
          <rect
            key={colX}
            x={colX}
            y="98"
            width="6"
            height="132"
            fill={hasExecution ? '#242528' : '#18191C'}
            stroke="rgba(198,164,119,0.55)"
            strokeWidth="0.8"
          />
        ))}
      </motion.g>

      {/* Stage 2+: ScopeLock Contract Baseline Perimeter */}
      <motion.g
        initial={false}
        animate={{ opacity: hasScopeLock ? 1 : 0 }}
        transition={{ duration: 0.4 }}
      >
        <rect
          x="98"
          y="90"
          width="244"
          height="148"
          fill="none"
          stroke="#C6A477"
          strokeWidth="1.5"
          strokeOpacity="0.7"
        />
        <rect x="304" y="72" width="38" height="14" fill="#C6A477" />
        <text x="323" y="82" textAnchor="middle" fill="#101113" fontSize="8" fontWeight="700">
          LOCK
        </text>
      </motion.g>

      {/* Stage 3+: Procurement Crane & Floor Slabs */}
      <motion.g
        initial={false}
        animate={{ opacity: hasProcurement ? 1 : 0 }}
        transition={{ duration: 0.45 }}
      >
        <rect
          x="102"
          y="186"
          width="236"
          height="6"
          fill="#242528"
          stroke="rgba(198,164,119,0.7)"
          strokeWidth="0.8"
        />
        <rect
          x="102"
          y="140"
          width="236"
          height="6"
          fill="#242528"
          stroke="rgba(198,164,119,0.7)"
          strokeWidth="0.8"
        />
        <rect
          x="96"
          y="94"
          width="248"
          height="7"
          fill="#242528"
          stroke="#C6A477"
          strokeWidth="1"
        />

        <motion.g animate={{ opacity: hasHandover ? 0.16 : 0.92 }} transition={{ duration: 0.45 }}>
          <line x1="60" y1="238" x2="60" y2="42" stroke="#C6A477" strokeWidth="2.5" />
          <line x1="44" y1="54" x2="184" y2="54" stroke="#C6A477" strokeWidth="2" />
          <line x1="60" y1="42" x2="140" y2="54" stroke="rgba(198,164,119,0.65)" strokeWidth="1" />
          <line
            x1="156"
            y1="54"
            x2="156"
            y2="82"
            stroke="#F1EDE6"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
          <rect x="148" y="82" width="16" height="8" fill="#C6A477" />
        </motion.g>
      </motion.g>

      {/* Stage 4+: Active Site Execution — Walls & Structural Bays */}
      <motion.g
        initial={false}
        animate={{ opacity: hasExecution ? 1 : 0 }}
        transition={{ duration: 0.45 }}
      >
        <rect x="114" y="192" width="212" height="38" fill="#1A1B1E" />
        <rect x="114" y="146" width="212" height="40" fill="#1D1E22" />
        <rect x="114" y="101" width="212" height="39" fill="#242528" />
      </motion.g>

      {/* Stage 5+: Financial Control — Glazing & Margin Ledger Beam */}
      <motion.g
        initial={false}
        animate={{ opacity: hasFinance ? 1 : 0 }}
        transition={{ duration: 0.45 }}
      >
        {[124, 192, 260].map((wx) => (
          <g key={wx}>
            <rect
              x={wx}
              y="198"
              width="48"
              height="26"
              fill="url(#gh-warm-window)"
              stroke="rgba(198,164,119,0.75)"
              strokeWidth="0.8"
            />
            <rect
              x={wx}
              y="152"
              width="48"
              height="26"
              fill="url(#gh-warm-window)"
              stroke="rgba(198,164,119,0.75)"
              strokeWidth="0.8"
            />
            <rect
              x={wx}
              y="108"
              width="48"
              height="24"
              fill="url(#gh-warm-window)"
              stroke="rgba(198,164,119,0.75)"
              strokeWidth="0.8"
            />
          </g>
        ))}
      </motion.g>

      {/* Stage 6: Handover — Completed BuildingLife Seal */}
      <motion.g
        initial={false}
        animate={{ opacity: hasHandover ? 1 : 0, scale: hasHandover ? 1 : 0.92 }}
        transition={{ duration: 0.4 }}
      >
        <rect
          x="148"
          y="54"
          width="144"
          height="22"
          fill="#101113"
          stroke="#C6A477"
          strokeWidth="1.2"
        />
        <text x="220" y="68" textAnchor="middle" fill="#F1EDE6" fontSize="9.5" fontWeight="600">
          BUILDINGLIFE PASSPORT
        </text>
      </motion.g>
    </svg>
  );
}

export function EvolvingBuildingJourney({
  locale,
  authenticated,
  activeStageId,
  onSelectStage,
  onSelectParticipant,
  reducedMotion,
}: EvolvingBuildingJourneyProps) {
  const isKn = locale === 'kn';
  const [isPlaying, setIsPlaying] = useState(!reducedMotion);

  const stageIndex = Math.max(
    0,
    JOURNEY_STAGES.findIndex((s) => s.id === activeStageId),
  );
  const currentStage = JOURNEY_STAGES[stageIndex] ?? JOURNEY_STAGES[0]!;
  const stageSignal = STAGE_SIGNAL_TAG[currentStage.id];

  useEffect(() => {
    if (!isPlaying || reducedMotion) return;
    const timer = window.setInterval(() => {
      const nextIdx = (stageIndex + 1) % JOURNEY_STAGES.length;
      const nextStage = JOURNEY_STAGES[nextIdx];
      if (nextStage) {
        onSelectStage(nextStage.id);
      }
    }, 4800);
    return () => window.clearInterval(timer);
  }, [isPlaying, reducedMotion, stageIndex, onSelectStage]);

  const progressScale = (stageIndex + 1) / JOURNEY_STAGES.length;
  const fromNode = getParticipantById(currentStage.scenario.from);
  const toNode = getParticipantById(currentStage.scenario.to);

  return (
    <div className="space-y-8 border border-[rgba(198,164,119,0.28)] bg-[#242528]/35 p-5 sm:p-8">
      {/* Header + Play/Pause Control */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center bg-[#C6A477] px-2 py-0.5 font-mono text-[11px] font-bold tracking-[0.16em] text-[#101113]">
              02
            </span>
            <p className="text-[11px] font-semibold tracking-[0.22em] text-[#C6A477] uppercase">
              {isKn ? 'ನಿರಂತರ ನಿರ್ಮಾಣ ಪಯಣ · 7 ಹಂತಗಳು' : 'CONSTRUCTION JOURNEY · 7 STAGES'}
            </p>
          </div>
          <h3 className="mt-2 font-editorial text-2xl font-semibold text-[#F1EDE6] sm:text-3xl">
            {isKn
              ? 'ನಕ್ಷೆಯಿಂದ ಕಟ್ಟಡ ಹಸ್ತಾಂತರದವರೆಗೆ ಜೀವಂತ ಪ್ರಗತಿ'
              : 'Watch the building and ecosystem evolve together'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!reducedMotion ? (
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-[rgba(198,164,119,0.45)] bg-[#101113] px-4 py-2 text-xs font-semibold text-[#F1EDE6] transition hover:border-[#C6A477]"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-[#C6A477]" aria-hidden="true" />
                  <span>{isKn ? 'ನಿಲ್ಲಿಸಿ' : 'Pause Journey'}</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-[#C6A477]" aria-hidden="true" />
                  <span>{isKn ? 'ಚಲಾಯಿಸಿ' : 'Play Journey'}</span>
                </>
              )}
            </button>
          ) : null}

          <Link
            to={resolveDestination(currentStage.route, authenticated)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#C6A477] px-5 py-2 text-xs font-semibold text-[#101113] transition hover:bg-[#d8b88e]"
          >
            <span>
              {getLocalizedText(locale, currentStage.moduleLabelEn, currentStage.moduleLabelKn)}
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* 4-Chapter Architectural Storyline Sync Bar */}
      <div className="grid grid-cols-2 gap-2 border-y border-[rgba(198,164,119,0.2)] py-3 sm:grid-cols-4">
        {STORYLINE_CHAPTERS.map((chapter, idx) => {
          const isCurrentChapter = currentStage.storyPhase === chapter.id;
          return (
            <button
              key={chapter.id}
              type="button"
              onClick={() => {
                setIsPlaying(false);
                onSelectStage(chapter.firstStage);
              }}
              className={`flex min-h-[44px] cursor-pointer items-center gap-2 px-3 py-1.5 text-left transition-colors ${
                isCurrentChapter
                  ? 'border-l-2 border-[#C6A477] bg-[#101113] text-[#F1EDE6]'
                  : 'text-[#929395] hover:bg-[#101113]/60 hover:text-[#F1EDE6]'
              }`}
            >
              <span className="font-mono text-[11px] font-semibold text-[#C6A477]">0{idx + 1}</span>
              <span className="text-xs font-medium">
                {getLocalizedText(locale, chapter.en, chapter.kn)}
              </span>
            </button>
          );
        })}
      </div>

      {/* GPU-Composited Progress Track + 7 Stage Selectors (Click + Hover) */}
      <div className="space-y-3">
        <div className="relative h-1 w-full overflow-hidden bg-[rgba(241,237,230,0.12)]">
          <motion.div
            className="h-full w-full origin-left bg-[#C6A477]"
            initial={false}
            animate={{ scaleX: progressScale }}
            transition={{ duration: reducedMotion ? 0 : 0.4, ease: 'easeOut' }}
          />
        </div>

        <div className="grid grid-cols-2 gap-px border border-[rgba(198,164,119,0.22)] bg-[rgba(198,164,119,0.22)] sm:grid-cols-4 lg:grid-cols-7">
          {JOURNEY_STAGES.map((stage, idx) => {
            const Icon = stage.icon;
            const active = stage.id === currentStage.id;
            const completed = idx < stageIndex;

            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  onSelectStage(stage.id);
                }}
                onMouseEnter={() => {
                  setIsPlaying(false);
                  onSelectStage(stage.id);
                }}
                aria-pressed={active}
                className={`flex min-h-[68px] cursor-pointer flex-col justify-between p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#C6A477] ${
                  active
                    ? 'bg-[#242528] text-[#F1EDE6]'
                    : completed
                      ? 'bg-[#101113] text-[#F1EDE6]'
                      : 'bg-[#101113]/85 text-[#929395] hover:bg-[#242528]/60 hover:text-[#F1EDE6]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      active ? 'bg-[#C6A477] px-1.5 py-0.5 text-[#101113]' : 'text-[#C6A477]'
                    }`}
                  >
                    {stage.step}
                  </span>
                  <Icon className="h-3.5 w-3.5 text-[#C6A477]" aria-hidden="true" />
                </div>
                <p className="mt-2 text-xs font-semibold leading-tight">
                  {getLocalizedText(locale, stage.enTitle, stage.knTitle)}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Evolving Building Visualization + Live Illustrative Scenario */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Left: Evolving Building SVG */}
        <div className="min-w-0 overflow-hidden border border-[rgba(198,164,119,0.22)] bg-[#101113] lg:col-span-6">
          <div className="aspect-[440/280] w-full">
            <EvolvingBuildingSvg stageIndex={stageIndex} reducedMotion={reducedMotion} />
          </div>
        </div>

        {/* Right: Stage Narrative + Illustrative Ecosystem Working Scenario */}
        <div className="flex min-w-0 flex-col justify-between gap-5 border border-[rgba(241,237,230,0.12)] bg-[#101113] p-5 sm:p-6 lg:col-span-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentStage.id}
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              {...(reducedMotion ? {} : { exit: { opacity: 0, y: -6 } })}
              transition={{ duration: 0.22 }}
              className="space-y-4"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#C6A477] uppercase">
                    {currentStage.step}/07 ·{' '}
                    {getLocalizedText(locale, currentStage.enSubtitle, currentStage.knSubtitle)}
                  </p>
                  <span className="border border-[rgba(198,164,119,0.4)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#F1EDE6]">
                    {getLocalizedText(locale, stageSignal.en, stageSignal.kn)}
                  </span>
                </div>
                <p className="mt-2.5 text-sm leading-relaxed text-[#F1EDE6]/85">
                  {getLocalizedText(locale, currentStage.enDetail, currentStage.knDetail)}
                </p>
              </div>

              {/* Active Participants for this stage */}
              <div className="flex flex-wrap items-center gap-1.5">
                {currentStage.activeParticipants.map((pid) => {
                  const p = getParticipantById(pid);
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => onSelectParticipant(pid)}
                      className="min-h-[38px] cursor-pointer border border-[rgba(198,164,119,0.35)] bg-[#242528]/70 px-3 py-1 text-xs font-medium text-[#F1EDE6] transition hover:border-[#C6A477] hover:bg-[#C6A477] hover:text-[#101113]"
                    >
                      <span className="font-mono text-[10px] opacity-75">{p.code}</span> ·{' '}
                      {getLocalizedText(locale, p.enName, p.knName)}
                    </button>
                  );
                })}
              </div>

              {/* Illustrative Operational Flow Demonstration */}
              <div className="border-t border-[rgba(198,164,119,0.28)] bg-[#242528]/45 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-[0.16em] text-[#C6A477] uppercase">
                    {isKn
                      ? 'ಮಾದರಿ ಕಾರ್ಯಪ್ರವಾಹ (ನೇರ ಡೇಟಾ ಅಲ್ಲ)'
                      : 'ILLUSTRATIVE SCENARIO · SIMULATED FLOW'}
                  </span>
                </div>

                <p className="mt-2 text-sm font-semibold text-[#F1EDE6]">
                  {getLocalizedText(
                    locale,
                    currentStage.scenario.enTitle,
                    currentStage.scenario.knTitle,
                  )}
                </p>

                {/* Animated Packet Trace: Sender -> GH Core -> Receiver */}
                <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 border border-[rgba(241,237,230,0.1)] bg-[#101113] p-2.5 text-center">
                  <span className="truncate text-xs font-semibold text-[#F1EDE6]">
                    {getLocalizedText(locale, fromNode.enName, fromNode.knName)}
                  </span>

                  <div className="flex items-center gap-1.5 px-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#C6A477]" />
                    <span className="relative h-px w-8 overflow-hidden bg-[rgba(198,164,119,0.35)] sm:w-10">
                      {!reducedMotion ? (
                        <motion.span
                          className="absolute inset-y-0 left-0 w-3 bg-[#F1EDE6]"
                          animate={{ x: [-12, 40] }}
                          transition={{ duration: 1.4, repeat: Infinity, ease: 'linear' }}
                        />
                      ) : null}
                    </span>
                    <span className="border border-[rgba(198,164,119,0.5)] px-1.5 py-0.5 font-mono text-[10px] text-[#C6A477]">
                      GH
                    </span>
                    <span className="relative h-px w-8 overflow-hidden bg-[rgba(198,164,119,0.35)] sm:w-10">
                      {!reducedMotion ? (
                        <motion.span
                          className="absolute inset-y-0 left-0 w-3 bg-[#F1EDE6]"
                          animate={{ x: [-12, 40] }}
                          transition={{
                            duration: 1.4,
                            delay: 0.5,
                            repeat: Infinity,
                            ease: 'linear',
                          }}
                        />
                      ) : null}
                    </span>
                    <span className="h-1.5 w-1.5 rounded-full bg-[#C6A477]" />
                  </div>

                  <span className="truncate text-xs font-semibold text-[#F1EDE6]">
                    {getLocalizedText(locale, toNode.enName, toNode.knName)}
                  </span>
                </div>

                <p className="mt-2.5 text-xs text-[#F1EDE6]/85">
                  <strong className="text-[#F1EDE6]">{isKn ? 'ದಾಖಲೆ:' : 'Signal:'}</strong>{' '}
                  {getLocalizedText(
                    locale,
                    currentStage.scenario.enPayload,
                    currentStage.scenario.knPayload,
                  )}
                </p>
                <p className="mt-1 text-xs text-[#929395]">
                  <strong className="text-[#C6A477]">{isKn ? 'ಫಲಿತಾಂಶ:' : 'Outcome:'}</strong>{' '}
                  {getLocalizedText(
                    locale,
                    currentStage.scenario.enOutcome,
                    currentStage.scenario.knOutcome,
                  )}
                </p>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
