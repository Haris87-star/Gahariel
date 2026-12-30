import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Radio } from 'lucide-react';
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

export type SignalChannelId = 'all' | 'scopelock' | 'profitguard' | 'voiceos' | 'offline_sync';

interface LivingNetworkGraphProps {
  locale: Locale;
  authenticated: boolean;
  selectedId: EcosystemParticipantId;
  onSelect: (id: EcosystemParticipantId) => void;
  highlightedIds: EcosystemParticipantId[];
  activeSignal: SignalChannelId;
  reducedMotion: boolean;
}

const NODE_TELEMETRY: Record<
  EcosystemParticipantId,
  {
    enProtocol: string;
    knProtocol: string;
    enSync: string;
    knSync: string;
    enChannel: string;
    knChannel: string;
  }
> = {
  customer: {
    enProtocol: 'ScopeLock · BuildingLife',
    knProtocol: 'ಸ್ಕೋಪ್‌ಲಾಕ್ · ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್',
    enSync: 'Zero Margin Exposure',
    knSync: 'ಗೌಪ್ಯ ವೆಚ್ಚ ಪ್ರತ್ಯೇಕತೆ',
    enChannel: 'Digital Sign-Off',
    knChannel: 'ಡಿಜಿಟಲ್ ಒಪ್ಪಿಗೆ',
  },
  contractor: {
    enProtocol: 'VoiceOS (EN/KN) · Command',
    knProtocol: 'ವಾಯ್ಸ್‌ಓಎಸ್ (EN/KN) · ಕಮಾಂಡ್',
    enSync: 'Offline-First Queue',
    knSync: 'ಆಫ್‌ಲೈನ್-ಫಸ್ಟ್ ಕ್ಯೂ',
    enChannel: 'Multi-Site Ledger',
    knChannel: 'ಬಹು-ಸೈಟ್ ಲೆಡ್ಜರ್',
  },
  project_manager: {
    enProtocol: 'ScopeLock · Phased BOQ',
    knProtocol: 'ಸ್ಕೋಪ್‌ಲಾಕ್ · ಹಂತವಾರು ಬಿಒಕ್ಯು',
    enSync: 'Versioned Baseline',
    knSync: 'ಆವೃತ್ತಿ ನಿಯಂತ್ರಿತ ಒಪ್ಪಂದ',
    enChannel: 'Milestone Gate',
    knChannel: 'ಹಂತದ ದೃಢೀಕರಣ',
  },
  supervisor: {
    enProtocol: 'Offline Sync · Field Check',
    knProtocol: 'ಆಫ್‌ಲೈನ್ ಸಿಂಕ್ · ಸೈಟ್ ತಪಾಸಣೆ',
    enSync: 'Idempotent Replay',
    knSync: 'ಸುರಕ್ಷಿತ ಮರು-ಸಿಂಕ್',
    enChannel: 'VoiceOS + Photo Log',
    knChannel: 'ವಾಯ್ಸ್‌ಓಎಸ್ + ಫೋಟೋ',
  },
  worker: {
    enProtocol: 'VoiceOS (KN) · Attendance',
    knProtocol: 'ವಾಯ್ಸ್‌ಓಎಸ್ (KN) · ಹಾಜರಾತಿ',
    enSync: 'Tenant-Isolated Shift',
    knSync: 'ಪ್ರತ್ಯೇಕಿತ ಶಿಫ್ಟ್ ದಾಖಲೆ',
    enChannel: 'Wage Clarity',
    knChannel: 'ನಿಖರ ಕೂಲಿ ವಿವರ',
  },
  supplier: {
    enProtocol: 'PO Dispatch · Gate Challan',
    knProtocol: 'ಖರೀದಿ ಆದೇಶ · ಗೇಟ್ ಚಲನ್',
    enSync: 'Committed PO Sync',
    knSync: 'ಬಾಕಿ ಆದೇಶ ಸಿಂಕ್',
    enChannel: 'Credit Settlement',
    knChannel: 'ಕ್ರೆಡಿಟ್ ಪಾವತಿ',
  },
  finance: {
    enProtocol: 'ProfitGuard · Accountant',
    knProtocol: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ · ಲೆಕ್ಕಪತ್ರ',
    enSync: 'Integer Paise Only',
    knSync: 'ಪೈಸೆ ನಿಖರ ಲೆಡ್ಜರ್',
    enChannel: 'Saturday Accounts',
    knChannel: 'ಶನಿವಾರ ವ್ಯಾಪಾರ ಲೆಕ್ಕ',
  },
  founder_command: {
    enProtocol: 'Audit Log · Entitlements',
    knProtocol: 'ಆಡಿಟ್ ದಾಖಲೆ · ಹಕ್ಕುಗಳು',
    enSync: 'Append-Only Digest',
    knSync: 'ಬದಲಾಯಿಸಲಾಗದ ಆಡಿಟ್',
    enChannel: 'Passkey Step-Up',
    knChannel: 'ಪಾಸ್‌ಕೀ ಭದ್ರತೆ',
  },
};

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

function NodeSchematicSvg({
  code,
  reducedMotion,
}: {
  code: string;
  reducedMotion: boolean;
}) {
  return (
    <svg
      viewBox="0 0 360 96"
      className="h-24 w-full bg-[#101113]"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="gh-node-sweep" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#C6A477" stopOpacity="0" />
          <stop offset="50%" stopColor="#C6A477" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#C6A477" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Architectural hairline grid */}
      <g stroke="rgba(198,164,119,0.12)" strokeWidth="0.75">
        <line x1="0" y1="24" x2="360" y2="24" />
        <line x1="0" y1="48" x2="360" y2="48" />
        <line x1="0" y1="72" x2="360" y2="72" />
        {[60, 120, 180, 240, 300].map((x) => (
          <line key={x} x1={x} y1="0" x2={x} y2="96" />
        ))}
      </g>

      {/* Signal waveform */}
      <path
        d="M 16 60 L 82 60 L 98 34 L 114 70 L 130 44 L 146 60 L 244 60 L 260 28 L 276 74 L 292 48 L 308 60 L 344 60"
        fill="none"
        stroke="rgba(198,164,119,0.35)"
        strokeWidth="1.25"
      />

      {!reducedMotion ? (
        <motion.path
          d="M 16 60 L 82 60 L 98 34 L 114 70 L 130 44 L 146 60 L 244 60 L 260 28 L 276 74 L 292 48 L 308 60 L 344 60"
          fill="none"
          stroke="#C6A477"
          strokeWidth="1.75"
          strokeDasharray="48 260"
          animate={{ strokeDashoffset: [0, -308] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'linear' }}
        />
      ) : null}

      {/* Architectural target reticle */}
      <circle cx="312" cy="48" r="22" fill="none" stroke="rgba(198,164,119,0.28)" strokeDasharray="3 4" />
      <circle cx="312" cy="48" r="10" fill="#242528" stroke="#C6A477" strokeWidth="1.2" />
      <text
        x="312"
        y="51"
        textAnchor="middle"
        fill="#F1EDE6"
        fontSize="8"
        fontFamily="monospace"
        fontWeight="700"
      >
        {code}
      </text>
    </svg>
  );
}

export function LivingNetworkGraph({
  locale,
  authenticated,
  selectedId,
  onSelect,
  highlightedIds,
  activeSignal,
  reducedMotion,
}: LivingNetworkGraphProps) {
  const isKn = locale === 'kn';
  const selectedNode = getParticipantById(selectedId);
  const telemetry = NODE_TELEMETRY[selectedNode.id];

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
    if (
      activeSignal !== 'all' &&
      ((from === 'core' && to !== 'core' && highlightedIds.includes(to)) ||
        (to === 'core' && from !== 'core' && highlightedIds.includes(from)))
    ) {
      return true;
    }
    return false;
  };

  return (
    <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
      {/* Left: Animated Spatial Network (7 cols on desktop) */}
      <div className="min-w-0 lg:col-span-7">
        {/* Desktop / Tablet Spatial Graph */}
        <div className="relative hidden aspect-[800/520] w-full overflow-hidden border border-[rgba(198,164,119,0.28)] bg-[#101113] md:block">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(198,164,119,0.12)_0%,rgba(16,17,19,0)_62%)]"
          />

          <svg
            viewBox="0 0 800 520"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <defs>
              <radialGradient id="gh-core-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#C6A477" stopOpacity="0.4" />
                <stop offset="100%" stopColor="#C6A477" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Architectural coordinate crosshairs */}
            <line
              x1="40"
              y1={CORE_POS.y}
              x2="760"
              y2={CORE_POS.y}
              stroke="rgba(198,164,119,0.1)"
              strokeDasharray="3 8"
            />
            <line
              x1={CORE_POS.x}
              y1="24"
              x2={CORE_POS.x}
              y2="496"
              stroke="rgba(198,164,119,0.1)"
              strokeDasharray="3 8"
            />

            {/* Architectural orbital craft rings */}
            <motion.circle
              cx={CORE_POS.x}
              cy={CORE_POS.y}
              r="142"
              fill="none"
              stroke="rgba(198,164,119,0.2)"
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
                  <path
                    d={d}
                    fill="none"
                    stroke={active ? 'rgba(198,164,119,0.82)' : 'rgba(241,237,230,0.14)'}
                    strokeWidth={active ? 1.85 : 1}
                    className="transition-colors duration-300"
                  />
                  {active && !reducedMotion ? (
                    <motion.path
                      d={d}
                      fill="none"
                      stroke="#F1EDE6"
                      strokeWidth={1.2}
                      strokeOpacity={0.6}
                      strokeDasharray="6 14"
                      animate={{ strokeDashoffset: [0, -40] }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }}
                    />
                  ) : null}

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
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#C6A477]/40"
              style={{ width: 108, height: 108 }}
              {...(reducedMotion
                ? {}
                : {
                    animate: { scale: [0.92, 1.25, 0.92], opacity: [0.15, 0.5, 0.15] },
                    transition: { duration: 4.5, repeat: Infinity, ease: 'easeInOut' },
                  })}
            />
            <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full border border-[rgba(198,164,119,0.78)] bg-[#101113]/95 text-center shadow-[0_0_32px_rgba(198,164,119,0.18)]">
              <span className="font-editorial text-xl font-semibold tracking-[0.08em] text-[#C6A477]">
                GH
              </span>
              <span className="mt-0.5 text-[9px] font-semibold tracking-[0.18em] text-[#F1EDE6] uppercase">
                {isKn ? 'ಕೋರ್' : 'CORE'}
              </span>
            </div>
          </div>

          {/* 8 Interactive Participant Nodes (Click + Hover) */}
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
                onMouseEnter={() => onSelect(node.id)}
                onFocus={() => onSelect(node.id)}
                aria-pressed={isSelected}
                style={{
                  left: `${(node.x / 800) * 100}%`,
                  top: `${(node.y / 520) * 100}%`,
                }}
                className={`group absolute z-20 flex min-h-[40px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-left transition-transform duration-200 focus-visible:outline-2 focus-visible:outline-[#C6A477] ${
                  isSelected
                    ? 'scale-105 border-[#C6A477] bg-[#242528] text-[#F1EDE6] shadow-[0_0_24px_rgba(198,164,119,0.3)]'
                    : isPeer || isStageActive
                      ? 'border-[rgba(198,164,119,0.65)] bg-[#242528]/90 text-[#F1EDE6] hover:border-[#C6A477]'
                      : 'border-[rgba(241,237,230,0.22)] bg-[#101113]/92 text-[#F1EDE6]/80 hover:border-[#C6A477] hover:text-[#F1EDE6]'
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
          <div className="relative mx-auto aspect-[360/260] w-full overflow-hidden border border-[rgba(198,164,119,0.28)] bg-[#101113]">
            <svg viewBox="0 0 800 520" className="h-full w-full" aria-hidden="true">
              <circle
                cx={CORE_POS.x}
                cy={CORE_POS.y}
                r="170"
                fill="none"
                stroke="rgba(198,164,119,0.18)"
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
                  className={`absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border transition-transform ${
                    isSelected
                      ? 'scale-110 border-[#C6A477] bg-[#C6A477] text-[#101113] shadow-[0_0_16px_rgba(198,164,119,0.5)]'
                      : isPeer
                        ? 'border-[#C6A477] bg-[#242528] text-[#C6A477]'
                        : 'border-[rgba(241,237,230,0.24)] bg-[#101113] text-[#F1EDE6]/80'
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
                  className={`min-h-[44px] border px-3 py-2 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#242528] text-[#F1EDE6]'
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-80">{node.code}</span> ·{' '}
                  {getLocalizedText(locale, node.enName, node.knName)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Architectural Node Telemetry Inspector (5 cols on desktop, NO static images) */}
      <div className="min-w-0 lg:col-span-5">
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedNode.id}
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            {...(reducedMotion ? {} : { exit: { opacity: 0, y: -6 } })}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="border border-[rgba(198,164,119,0.3)] bg-[#242528]/55"
          >
            {/* GPU-composited SVG Schematic Header */}
            <div className="border-b border-[rgba(198,164,119,0.22)]">
              <NodeSchematicSvg code={selectedNode.code} reducedMotion={reducedMotion} />
            </div>

            <div className="space-y-5 p-5 sm:p-6">
              {/* Role Index + Title */}
              <div className="border-b border-[rgba(241,237,230,0.12)] pb-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center bg-[#C6A477] px-2 py-0.5 font-mono text-[11px] font-bold text-[#101113]">
                    {selectedNode.code}
                  </span>
                  <p className="text-[11px] font-semibold tracking-[0.18em] text-[#F1EDE6]/80 uppercase">
                    {getLocalizedText(locale, selectedNode.enRole, selectedNode.knRole)}
                  </p>
                </div>
                <h3 className="mt-2 font-editorial text-2xl font-semibold text-[#F1EDE6] sm:text-3xl">
                  {getLocalizedText(locale, selectedNode.enName, selectedNode.knName)}
                </h3>
              </div>

              {/* Concise Live Telemetry Readout (Hairline-divided) */}
              <div className="grid grid-cols-1 gap-3 border-b border-[rgba(241,237,230,0.12)] pb-4 sm:grid-cols-2">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.14em] text-[#929395] uppercase">
                    {isKn ? 'ಪ್ರೋಟೋಕಾಲ್' : 'ACTIVE PROTOCOL'}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-[#F1EDE6]">
                    {getLocalizedText(locale, telemetry.enProtocol, telemetry.knProtocol)}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[10px] tracking-[0.14em] text-[#929395] uppercase">
                    {isKn ? 'ಸಿಂಕ್ ಸ್ಥಿತಿ' : 'LEDGER BOUNDARY'}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-[#F1EDE6]">
                    {getLocalizedText(locale, telemetry.enSync, telemetry.knSync)}
                  </p>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-[#F1EDE6]/85">
                {getLocalizedText(locale, selectedNode.enSummary, selectedNode.knSummary)}
              </p>

              {/* Connected Nodes (Interactive Traversal) */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.14em] text-[#929395] uppercase">
                  <Radio className="h-3.5 w-3.5 text-[#C6A477]" aria-hidden="true" />
                  <span>{isKn ? 'ಸಂಪರ್ಕಿತ ಪಾಲುದಾರರು' : 'CONNECTED NODES'}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedNode.connectedTo.map((peerId) => {
                    const peer = getParticipantById(peerId);
                    return (
                      <button
                        key={peerId}
                        type="button"
                        onClick={() => onSelect(peerId)}
                        className="min-h-[38px] cursor-pointer border border-[rgba(198,164,119,0.34)] bg-[#101113] px-3 py-1 text-xs font-medium text-[#F1EDE6] transition hover:border-[#C6A477] hover:bg-[#C6A477] hover:text-[#101113]"
                      >
                        <span className="font-mono text-[10px] opacity-75">{peer.code}</span> ·{' '}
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
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[#C6A477] bg-[#101113] px-4 py-1.5 text-xs font-semibold text-[#F1EDE6] transition hover:bg-[#C6A477] hover:text-[#101113]"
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
