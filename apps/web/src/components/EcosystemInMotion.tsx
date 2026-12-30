import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import type { Locale } from '@gahariel/schemas';
import {
  JOURNEY_STAGES,
  type EcosystemParticipantId,
  type JourneyStageId,
} from './ecosystem/ecosystemData.js';
import { EvolvingBuildingJourney } from './ecosystem/EvolvingBuildingJourney.js';
import { LivingNetworkGraph, type SignalChannelId } from './ecosystem/LivingNetworkGraph.js';

interface SignalChannelSpec {
  id: SignalChannelId;
  index: string;
  enLabel: string;
  knLabel: string;
  enTelemetry: string;
  knTelemetry: string;
  nodes: EcosystemParticipantId[];
  defaultStage: JourneyStageId;
}

const SIGNAL_CHANNELS: SignalChannelSpec[] = [
  {
    id: 'all',
    index: '00',
    enLabel: 'All Signals',
    knLabel: 'ಎಲ್ಲಾ ಸಿಗ್ನಲ್‌ಗಳು',
    enTelemetry: '8 Nodes · 4 Active Protocols',
    knTelemetry: '8 ನೋಡ್‌ಗಳು · 4 ಸಕ್ರಿಯ ಪ್ರೋಟೋಕಾಲ್‌ಗಳು',
    nodes: [],
    defaultStage: 'blueprint',
  },
  {
    id: 'scopelock',
    index: '01',
    enLabel: 'ScopeLock',
    knLabel: 'ಸ್ಕೋಪ್‌ಲಾಕ್',
    enTelemetry: 'Append-Only Contract Baseline',
    knTelemetry: 'ಬದಲಾಯಿಸಲಾಗದ ಒಪ್ಪಂದ ದಾಖಲೆ',
    nodes: ['customer', 'contractor', 'project_manager', 'founder_command'],
    defaultStage: 'agreement',
  },
  {
    id: 'profitguard',
    index: '02',
    enLabel: 'ProfitGuard',
    knLabel: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್',
    enTelemetry: 'Integer Paise Ledger · Zero Float',
    knTelemetry: 'ಪೈಸೆ ನಿಖರ ಲೆಡ್ಜರ್ · ಪ್ರತ್ಯೇಕ ಅಂದಾಜು',
    nodes: ['finance', 'contractor', 'supplier', 'worker'],
    defaultStage: 'financial_control',
  },
  {
    id: 'voiceos',
    index: '03',
    enLabel: 'VoiceOS (EN/KN)',
    knLabel: 'ವಾಯ್ಸ್‌ಓಎಸ್ (EN/KN)',
    enTelemetry: 'Kannada + English Field Dispatch',
    knTelemetry: 'ಕನ್ನಡ + ಇಂಗ್ಲಿಷ್ ಧ್ವನಿ ನಿಯಂತ್ರಣ',
    nodes: ['contractor', 'supervisor', 'worker'],
    defaultStage: 'execution',
  },
  {
    id: 'offline_sync',
    index: '04',
    enLabel: 'Offline Sync',
    knLabel: 'ಆಫ್‌ಲೈನ್ ಸಿಂಕ್',
    enTelemetry: 'IndexedDB Queue · Idempotent Replay',
    knTelemetry: 'ಆಫ್‌ಲೈನ್ ಕ್ಯೂ · ಸುರಕ್ಷಿತ ಮರು-ಸಿಂಕ್',
    nodes: ['supervisor', 'worker', 'supplier', 'finance'],
    defaultStage: 'procurement',
  },
];

export function EcosystemInMotion({
  locale,
  authenticated,
}: {
  locale: Locale;
  authenticated: boolean;
}) {
  const isKn = locale === 'kn';
  const reducedMotion = Boolean(useReducedMotion());
  const supportsIntersectionObserver = typeof IntersectionObserver !== 'undefined';
  const useScrollReveal = !reducedMotion && supportsIntersectionObserver;

  const [selectedParticipant, setSelectedParticipant] =
    useState<EcosystemParticipantId>('contractor');
  const [activeStageId, setActiveStageId] = useState<JourneyStageId>('blueprint');
  const [activeSignal, setActiveSignal] = useState<SignalChannelId>('all');

  const activeStage =
    JOURNEY_STAGES.find((stage) => stage.id === activeStageId) ?? JOURNEY_STAGES[0]!;
  const activeChannel =
    SIGNAL_CHANNELS.find((channel) => channel.id === activeSignal) ?? SIGNAL_CHANNELS[0]!;

  const highlightedNodes: EcosystemParticipantId[] =
    activeSignal === 'all' ? activeStage.activeParticipants : activeChannel.nodes;

  const handleSelectStage = (stageId: JourneyStageId) => {
    setActiveStageId(stageId);
    const nextStage = JOURNEY_STAGES.find((s) => s.id === stageId);
    if (nextStage && !nextStage.activeParticipants.includes(selectedParticipant)) {
      const leadParticipant = nextStage.activeParticipants[0];
      if (leadParticipant) {
        setSelectedParticipant(leadParticipant);
      }
    }
  };

  const handleSelectSignal = (channel: SignalChannelSpec) => {
    setActiveSignal(channel.id);
    if (channel.id !== 'all') {
      setActiveStageId(channel.defaultStage);
      const lead = channel.nodes[0];
      if (lead) {
        setSelectedParticipant(lead);
      }
    }
  };

  return (
    <section
      id="ecosystem"
      aria-label={isKn ? 'ಗಹಾರಿಯೆಲ್ ಪರಿಸರ ವ್ಯವಸ್ಥೆ' : 'Gahariel Ecosystem in Motion'}
      className="relative overflow-hidden border-y border-[rgba(198,164,119,0.22)] bg-[#101113] py-16 lg:py-24"
    >
      {/* Subtle architectural radial lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_14%,rgba(198,164,119,0.08)_0%,transparent_56%)]"
      />

      <motion.div
        initial={useScrollReveal ? { opacity: 0, y: 20 } : false}
        {...(useScrollReveal
          ? {
              whileInView: { opacity: 1, y: 0 },
              viewport: { once: true, amount: 0.1 },
            }
          : { animate: { opacity: 1, y: 0 } })}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="relative z-10 mx-auto max-w-7xl space-y-10 px-4 sm:px-6"
      >
        {/* Architectural Index Header */}
        <div className="flex flex-col gap-6 border-b border-[rgba(198,164,119,0.22)] pb-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center bg-[#C6A477] px-2 py-0.5 font-mono text-[11px] font-bold tracking-[0.16em] text-[#101113]">
                01
              </span>
              <p className="text-xs font-semibold tracking-[0.22em] text-[#C6A477] uppercase">
                {isKn ? 'ಚಲನಶೀಲ ಪರಿಸರ ವ್ಯವಸ್ಥೆ · 8 ನೋಡ್‌ಗಳು' : 'ECOSYSTEM IN MOTION · 8 NODES'}
              </p>
            </div>
            <h2 className="font-editorial text-4xl font-semibold leading-[1.04] text-[#F1EDE6] sm:text-5xl">
              {isKn ? (
                <>
                  ಎಂಟು ಪಾತ್ರಗಳು. <span className="text-[#C6A477]">ಒಂದೇ ಜೀವಂತ ಸತ್ಯ.</span>
                </>
              ) : (
                <>
                  Eight participants. <span className="text-[#C6A477]">One living network.</span>
                </>
              )}
            </h2>
            <p className="text-[15px] leading-relaxed text-[#929395]">
              {isKn
                ? 'ಪ್ರತಿ ಪಾಲುದಾರರು ಮತ್ತು ನಿರ್ಮಾಣ ಹಂತವು ಒಂದೇ ದೃಢೀಕೃತ ಸೈಟ್ ಲೆಡ್ಜರ್‌ಗೆ ಸಂಪರ್ಕಿತವಾಗಿದೆ. ಸಿಗ್ನಲ್ ಅಥವಾ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ ನೇರ ಹರಿವನ್ನು ನೋಡಿ.'
                : 'Every participant and construction stage connects to a single verified site ledger. Hover or select any signal channel, node, or stage to trace live operational flows.'}
            </p>
          </div>

          <Link
            to={authenticated ? '/app' : '/register'}
            className="inline-flex min-h-[44px] w-fit shrink-0 items-center gap-2 rounded-full bg-[#C6A477] px-6 py-2.5 text-sm font-semibold text-[#101113] transition hover:bg-[#d8b88e] focus-visible:outline-2 focus-visible:outline-[#F1EDE6]"
          >
            <span>
              {authenticated
                ? isKn
                  ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ'
                  : 'Open Workspace'
                : isKn
                  ? 'ಪ್ರಾರಂಭಿಸಿ'
                  : 'Get Started'}
            </span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {/* Live Signal Channels Strip (ScopeLock, ProfitGuard, VoiceOS, Offline Sync) */}
        <div className="flex flex-col gap-4 border-b border-[rgba(241,237,230,0.1)] pb-6 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label={isKn ? 'ಸಿಗ್ನಲ್ ಚಾನೆಲ್‌ಗಳು' : 'Live Signal Channels'}
            className="flex flex-wrap items-center gap-2"
          >
            {SIGNAL_CHANNELS.map((channel) => {
              const isSelected = activeSignal === channel.id;
              return (
                <button
                  key={channel.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectSignal(channel)}
                  onMouseEnter={() => {
                    if (channel.id !== 'all') {
                      setActiveSignal(channel.id);
                    }
                  }}
                  className={`inline-flex min-h-[40px] cursor-pointer items-center gap-2 border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#C6A477] ${
                    isSelected
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(198,164,119,0.28)] bg-[#242528]/50 text-[#F1EDE6] hover:border-[#C6A477]'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] ${
                      isSelected ? 'text-[#101113]' : 'text-[#C6A477]'
                    }`}
                  >
                    {channel.index}
                  </span>
                  <span>{isKn ? channel.knLabel : channel.enLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full bg-[#C6A477] ${
                reducedMotion ? '' : 'animate-pulse'
              }`}
            />
            <span className="font-mono text-[11px] tracking-[0.12em] text-[#929395] uppercase">
              {isKn ? 'ಸಿಗ್ನಲ್:' : 'SIGNAL:'}
            </span>
            <span className="font-medium text-[#F1EDE6]">
              {isKn ? activeChannel.knTelemetry : activeChannel.enTelemetry}
            </span>
          </div>
        </div>

        {/* 1. Living 8-Node Animated Ecosystem Network */}
        <LivingNetworkGraph
          locale={locale}
          authenticated={authenticated}
          selectedId={selectedParticipant}
          onSelect={setSelectedParticipant}
          highlightedIds={highlightedNodes}
          activeSignal={activeSignal}
          reducedMotion={reducedMotion}
        />

        {/* Hairline Architectural Divider */}
        <div
          aria-hidden="true"
          className="h-px w-full bg-gradient-to-r from-transparent via-[rgba(198,164,119,0.35)] to-transparent"
        />

        {/* 2. Continuous 7-Stage Evolving Building Journey */}
        <EvolvingBuildingJourney
          locale={locale}
          authenticated={authenticated}
          activeStageId={activeStageId}
          onSelectStage={handleSelectStage}
          onSelectParticipant={setSelectedParticipant}
          reducedMotion={reducedMotion}
        />
      </motion.div>
    </section>
  );
}
