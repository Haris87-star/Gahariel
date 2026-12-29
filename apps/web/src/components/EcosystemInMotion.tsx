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
import { LivingNetworkGraph } from './ecosystem/LivingNetworkGraph.js';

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

  const activeStage =
    JOURNEY_STAGES.find((stage) => stage.id === activeStageId) ?? JOURNEY_STAGES[0]!;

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

  return (
    <section
      id="ecosystem"
      aria-label={isKn ? 'ಗಹಾರಿಯೆಲ್ ಪರಿಸರ ವ್ಯವಸ್ಥೆ' : 'Gahariel Ecosystem in Motion'}
      className="relative overflow-hidden border-b border-[rgba(198,164,119,0.22)] bg-[#101113] py-16 lg:py-24"
    >
      {/* Subtle obsidian-gold ambient lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(198,164,119,0.08)_0%,transparent_58%)]"
      />

      <motion.div
        initial={useScrollReveal ? { opacity: 0, y: 24 } : false}
        {...(useScrollReveal
          ? {
              whileInView: { opacity: 1, y: 0 },
              viewport: { once: true, amount: 0.12 },
            }
          : { animate: { opacity: 1, y: 0 } })}
        transition={{ duration: 0.65, ease: 'easeOut' }}
        className="relative z-10 mx-auto max-w-7xl space-y-14 px-4 sm:px-6"
      >
        {/* Ecosystem Introduction */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold tracking-[0.22em] text-[#C6A477] uppercase">
              {isKn ? 'ಚಲನಶೀಲ ಪರಿಸರ ವ್ಯವಸ್ಥೆ 2.0' : 'LIVING ECOSYSTEM · 8 CONNECTED NODES'}
            </p>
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
            <p className="text-[15px] leading-relaxed text-[#b9babd]">
              {isKn
                ? 'ಪ್ರತಿ ಪಾಲುದಾರರು ಮತ್ತು ನಿರ್ಮಾಣ ಹಂತವು ಒಂದೇ ದೃಢೀಕೃತ ಸೈಟ್ ಲೆಡ್ಜರ್‌ಗೆ ನೇರವಾಗಿ ಸಂಪರ್ಕಿತವಾಗಿದೆ. ಜಾಲದಲ್ಲಿನ ಯಾವುದೇ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ ಸಂಬಂಧಿತ ಹರಿವನ್ನು ನೋಡಿ.'
                : 'Select any participant node in the network to illuminate live operational relationships, or watch the seven-stage construction journey unfold below.'}
            </p>
          </div>

          <Link
            to={authenticated ? '/app' : '/register'}
            className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-full bg-[#C6A477] px-6 py-2.5 text-sm font-semibold text-[#101113] transition hover:bg-[#d8b88e]"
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

        {/* 1. Living 8-Node Animated Ecosystem Network */}
        <LivingNetworkGraph
          locale={locale}
          authenticated={authenticated}
          selectedId={selectedParticipant}
          onSelect={setSelectedParticipant}
          highlightedIds={activeStage.activeParticipants}
          reducedMotion={reducedMotion}
        />

        {/* 2. Continuous 7-Stage Evolving Building Journey + Illustrative Scenarios */}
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
