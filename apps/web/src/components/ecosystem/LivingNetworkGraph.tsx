import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import type { Locale } from '@gahariel/schemas';
import {
  CORE_POS,
  NETWORK_EDGES,
  PARTICIPANT_NODES,
  getLocalizedText,
  getParticipantById,
  resolveDestination,
  type EcosystemParticipantId,
} from './ecosystemData.js';

interface LivingNetworkGraphProps {
  locale: Locale;
  authenticated: boolean;
  selectedId: EcosystemParticipantId;
  onSelect: (id: EcosystemParticipantId) => void;
  highlightedIds: EcosystemParticipantId[];
  reducedMotion: boolean;
}

function getPoint(id: EcosystemParticipantId | 'core'): { x: number; y: number } {
  if (id === 'core') return CORE_POS;
  const node = getParticipantById(id);
  return { x: node.x, y: node.y };
}

function buildCurvedPath(
  from: EcosystemParticipantId | 'core',
  to: EcosystemParticipantId | 'core',
): string {
  const p1 = getPoint(from);
  const p2 = getPoint(to);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const offset = from === 'core' || to === 'core' ? 0.08 : 0.14;
  const cx = mx - dy * offset;
  const cy = my + dx * offset;
  return `M ${p1.x} ${p1.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p2.x} ${p2.y}`;
}

export function LivingNetworkGraph({
  locale,
  authenticated,
  selectedId,
  onSelect,
  highlightedIds,
  reducedMotion,
}: LivingNetworkGraphProps) {
  const isKn = locale === 'kn';
  const selectedNode = getParticipantById(selectedId);

  const isEdgeActive = (
    from: EcosystemParticipantId | 'core',
    to: EcosystemParticipantId | 'core',
  ) => {
    if (from === selectedId || to === selectedId) return true;
    if (
      from !== 'core' &&
      to !== 'core' &&
      highlightedIds.includes(from) &&
      highlightedIds.includes(to)
    ) {
      return true;
    }
    return false;
  };

  return (
    <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
      {/* Left: Animated Spatial Network (7 cols on desktop) */}
      <div className="lg:col-span-7">
        {/* Desktop / Tablet Spatial Graph */}
        <div className="relative hidden aspect-[800/520] w-full overflow-hidden rounded-xl border border-[rgba(198,164,119,0.28)] bg-[#121316] shadow-[0_24px_60px_rgba(0,0,0,0.55)] md:block">
          {/* Subtle architectural radial depth */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(198,164,119,0.14)_0%,rgba(16,17,19,0)_62%)]"
          />

          <svg
            viewBox="0 0 800 520"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <defs>
              <radialGradient id="gh-core-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#C6A477" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#C6A477" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Architectural coordinate crosshairs */}
            <line
              x1="40"
              y1={CORE_POS.y}
              x2="760"
              y2={CORE_POS.y}
              stroke="rgba(198,164,119,0.08)"
              strokeDasharray="3 8"
            />
            <line
              x1={CORE_POS.x}
              y1="24"
              x2={CORE_POS.x}
              y2="496"
              stroke="rgba(198,164,119,0.08)"
              strokeDasharray="3 8"
            />

            {/* Architectural orbital craft rings */}
            <motion.circle
              cx={CORE_POS.x}
              cy={CORE_POS.y}
              r="142"
              fill="none"
              stroke="rgba(198,164,119,0.16)"
              strokeDasharray="4 6"
              {...(reducedMotion
                ? {}
                : {
                    animate: { rotate: 360 },
                    transition: { duration: 90, repeat: Infinity, ease: 'linear' },
                    style: { transformOrigin: `${CORE_POS.x}px ${CORE_POS.y}px` },
                  })}
            />
            <circle
              cx={CORE_POS.x}
              cy={CORE_POS.y}
              r="235"
              fill="none"
              stroke="rgba(241,237,230,0.08)"
              strokeWidth="1"
            />
            <circle cx={CORE_POS.x} cy={CORE_POS.y} r="78" fill="url(#gh-core-glow)" />

            {/* Connection Paths + Animated Data-Flow Particles */}
            {NETWORK_EDGES.map((edge, idx) => {
              const active = isEdgeActive(edge.from, edge.to);
              const d = buildCurvedPath(edge.from, edge.to);
              const duration = active ? `${2.2 + (idx % 3) * 0.45}s` : `${4.5 + (idx % 3) * 0.6}s`;

              return (
                <g key={edge.id}>
                  {/* Base track */}
                  <path
                    d={d}
                    fill="none"
                    stroke={active ? 'rgba(198,164,119,0.75)' : 'rgba(241,237,230,0.14)'}
                    strokeWidth={active ? 2 : 1}
                    className="transition-all duration-500"
                  />
                  {/* Animated flow dash on active edges */}
                  {active && !reducedMotion ? (
                    <motion.path
                      d={d}
                      fill="none"
                      stroke="#F1EDE6"
                      strokeWidth={1.25}
                      strokeOpacity={0.55}
                      strokeDasharray="6 14"
                      animate={{ strokeDashoffset: [0, -40] }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }}
                    />
                  ) : null}

                  {/* Traveling data-flow particle */}
                  {!reducedMotion && (active || idx % 2 === 0) ? (
                    <circle
                      r={active ? 3.5 : 2}
                      fill={active ? '#F1EDE6' : '#C6A477'}
                      opacity={active ? 0.95 : 0.45}
                    >
                      <animateMotion dur={duration} repeatCount="indefinite" path={d} />
                    </circle>
                  ) : null}
                </g>
              );
            })}
          </svg>

          {/* Central Gahariel Operating Core */}
          <div
            style={{
              left: `${(CORE_POS.x / 800) * 100}%`,
              top: `${(CORE_POS.y / 520) * 100}%`,
            }}
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
          >
            <motion.div
              {...(reducedMotion
                ? {}
                : { animate: { scale: [1, 1.04, 1], opacity: [0.92, 1, 0.92] } })}
              transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
              className="flex h-24 w-24 flex-col items-center justify-center rounded-full border border-[rgba(198,164,119,0.78)] bg-[#101113]/95 text-center shadow-[0_0_32px_rgba(198,164,119,0.22)]"
            >
              <span className="font-editorial text-xl font-semibold tracking-[0.08em] text-[#C6A477]">
                GH
              </span>
              <span className="mt-0.5 text-[9px] font-semibold tracking-[0.18em] text-[#F1EDE6] uppercase">
                {isKn ? 'ಕೋರ್' : 'CORE'}
              </span>
            </motion.div>
          </div>

          {/* 8 Interactive Participant Nodes */}
          {PARTICIPANT_NODES.map((node) => {
            const Icon = node.icon;
            const isSelected = node.id === selectedId;
            const isPeer = selectedNode.connectedTo.includes(node.id);
            const isStageActive = highlightedIds.includes(node.id);

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => onSelect(node.id)}
                aria-pressed={isSelected}
                style={{
                  left: `${(node.x / 800) * 100}%`,
                  top: `${(node.y / 520) * 100}%`,
                }}
                className={`group absolute z-20 flex min-h-[40px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-left transition-all duration-300 focus-visible:outline-2 focus-visible:outline-[#C6A477] ${
                  isSelected
                    ? 'scale-105 border-[#C6A477] bg-[#1E1F24] text-[#F1EDE6] shadow-[0_0_24px_rgba(198,164,119,0.3)]'
                    : isPeer || isStageActive
                      ? 'border-[rgba(198,164,119,0.58)] bg-[#17181D]/95 text-[#F1EDE6] hover:border-[#C6A477]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#131418]/92 text-[#d4d2cc] hover:border-[rgba(198,164,119,0.5)] hover:text-[#F1EDE6]'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
                    isSelected
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(198,164,119,0.45)] bg-[#101113] text-[#C6A477]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="whitespace-nowrap text-xs font-semibold">
                  {getLocalizedText(locale, node.enName, node.knName)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Mobile Compact Network Visual + Selector (< md) */}
        <div className="space-y-4 md:hidden">
          <div className="relative mx-auto aspect-[360/260] w-full overflow-hidden rounded-xl border border-[rgba(198,164,119,0.28)] bg-[#121316]">
            <svg viewBox="0 0 800 520" className="h-full w-full" aria-hidden="true">
              <circle
                cx={CORE_POS.x}
                cy={CORE_POS.y}
                r="170"
                fill="none"
                stroke="rgba(198,164,119,0.16)"
                strokeDasharray="4 6"
              />
              {NETWORK_EDGES.filter((e) => e.from === 'core' || e.to === 'core').map(
                (edge, idx) => {
                  const active = isEdgeActive(edge.from, edge.to);
                  const d = buildCurvedPath(edge.from, edge.to);
                  return (
                    <g key={edge.id}>
                      <path
                        d={d}
                        fill="none"
                        stroke={active ? 'rgba(198,164,119,0.85)' : 'rgba(241,237,230,0.16)'}
                        strokeWidth={active ? 3 : 1.5}
                      />
                      {!reducedMotion && active ? (
                        <circle r={5} fill="#F1EDE6">
                          <animateMotion
                            dur={`${2 + (idx % 2) * 0.4}s`}
                            repeatCount="indefinite"
                            path={d}
                          />
                        </circle>
                      ) : null}
                    </g>
                  );
                },
              )}
              <circle
                cx={CORE_POS.x}
                cy={CORE_POS.y}
                r="46"
                fill="#101113"
                stroke="#C6A477"
                strokeWidth="2.5"
              />
              <text
                x={CORE_POS.x}
                y={CORE_POS.y + 8}
                textAnchor="middle"
                fill="#C6A477"
                fontSize="26"
                fontWeight="700"
              >
                GH
              </text>
            </svg>

            {PARTICIPANT_NODES.map((node) => {
              const Icon = node.icon;
              const isSelected = node.id === selectedId;
              const isPeer = selectedNode.connectedTo.includes(node.id);
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelect(node.id)}
                  aria-label={getLocalizedText(locale, node.enName, node.knName)}
                  aria-pressed={isSelected}
                  style={{
                    left: `${(node.x / 800) * 100}%`,
                    top: `${(node.y / 520) * 100}%`,
                  }}
                  className={`absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border transition-all ${
                    isSelected
                      ? 'scale-110 border-[#C6A477] bg-[#C6A477] text-[#101113] shadow-[0_0_16px_rgba(198,164,119,0.5)]'
                      : isPeer
                        ? 'border-[#C6A477] bg-[#1D1E23] text-[#C6A477]'
                        : 'border-[rgba(241,237,230,0.24)] bg-[#141519] text-[#d4d2cc]'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          {/* Mobile Node Pill Selector */}
          <div className="flex flex-wrap gap-2">
            {PARTICIPANT_NODES.map((node) => {
              const isSelected = node.id === selectedId;
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelect(node.id)}
                  aria-pressed={isSelected}
                  className={`min-h-[44px] rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#17181B] text-[#F1EDE6]'
                  }`}
                >
                  {node.code} · {getLocalizedText(locale, node.enName, node.knName)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Smooth Contextual Node Inspector (5 cols on desktop) */}
      <div className="lg:col-span-5">
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedNode.id}
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            {...(reducedMotion ? {} : { exit: { opacity: 0, y: -8 } })}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="overflow-hidden rounded-xl border border-[rgba(198,164,119,0.3)] bg-[#15161A]"
          >
            <div className="relative h-48 w-full overflow-hidden sm:h-52">
              <img
                src={selectedNode.image}
                alt={getLocalizedText(locale, selectedNode.enName, selectedNode.knName)}
                loading="lazy"
                className="h-full w-full object-cover"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#15161A] via-[#15161A]/50 to-transparent"
              />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-5">
                <div>
                  <p className="text-[11px] font-semibold tracking-[0.2em] text-[#C6A477] uppercase">
                    {selectedNode.code} ·{' '}
                    {getLocalizedText(locale, selectedNode.enRole, selectedNode.knRole)}
                  </p>
                  <h3 className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6] sm:text-3xl">
                    {getLocalizedText(locale, selectedNode.enName, selectedNode.knName)}
                  </h3>
                </div>
              </div>
            </div>

            <div className="space-y-5 p-5 sm:p-6">
              <p className="text-sm leading-relaxed text-[#d4d2cc]">
                {getLocalizedText(locale, selectedNode.enSummary, selectedNode.knSummary)}
              </p>

              {/* Connected Nodes (interactive traversal) */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.16em] text-[#d4d2cc] uppercase">
                  <Sparkles className="h-3.5 w-3.5 text-[#C6A477]" aria-hidden="true" />
                  <span>{isKn ? 'ಸಂಪರ್ಕಿತ ಪಾಲುದಾರರು' : 'Live Connected Participants'}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedNode.connectedTo.map((peerId) => {
                    const peer = getParticipantById(peerId);
                    return (
                      <button
                        key={peerId}
                        type="button"
                        onClick={() => onSelect(peerId)}
                        className="min-h-[38px] cursor-pointer rounded-full border border-[rgba(198,164,119,0.34)] bg-[#101113] px-3 py-1 text-xs font-medium text-[#F1EDE6] transition hover:border-[#C6A477] hover:text-[#C6A477]"
                      >
                        {getLocalizedText(locale, peer.enName, peer.knName)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Direct Gahariel Capabilities */}
              <div className="flex flex-wrap gap-2.5 border-t border-[rgba(241,237,230,0.12)] pt-4">
                {selectedNode.capabilities.map((cap) => (
                  <Link
                    key={cap.en}
                    to={resolveDestination(cap.to, authenticated)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[rgba(198,164,119,0.55)] bg-[rgba(198,164,119,0.1)] px-4 py-1.5 text-xs font-semibold text-[#F1EDE6] transition hover:bg-[#C6A477] hover:text-[#101113]"
                  >
                    <span>{getLocalizedText(locale, cap.en, cap.kn)}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
