import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  FileSignature,
  HardHat,
  IndianRupee,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type { Locale } from '@gahariel/schemas';
import { MoneyAmount } from './DataDisplay.js';

const ARCHITECTURAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface FinancialFlowBarProps {
  locale: Locale;
  agreedContractPaise: number;
  paymentsReceivedPaise: number;
  expensesIncurredPaise: number;
  wagesEarnedPaise: number;
}

/**
 * Visualizes genuine separated rupee buckets (integer paise only) as proportional
 * architectural bars without blending estimates, receipts, and liabilities.
 */
export function FinancialFlowBar({
  locale,
  agreedContractPaise,
  paymentsReceivedPaise,
  expensesIncurredPaise,
  wagesEarnedPaise,
}: FinancialFlowBarProps) {
  const prefersReduced = useReducedMotion();
  const maxPaise = Math.max(
    agreedContractPaise,
    paymentsReceivedPaise,
    expensesIncurredPaise + wagesEarnedPaise,
    1,
  );

  const bars = [
    {
      key: 'agreed',
      label: locale === 'kn' ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ' : 'Agreed Contract',
      paise: agreedContractPaise,
      color: 'bg-[var(--gh-accent)]',
    },
    {
      key: 'received',
      label: locale === 'kn' ? 'ಬಂದ ಹಣ' : 'Payments Received',
      paise: paymentsReceivedPaise,
      color: 'bg-[#3D7A5A]',
    },
    {
      key: 'expenses',
      label: locale === 'kn' ? 'ಸೈಟ್ ಖರ್ಚು' : 'Site Expenses',
      paise: expensesIncurredPaise,
      color: 'bg-[#C68B3C]',
    },
    {
      key: 'wages',
      label: locale === 'kn' ? 'ಕಾರ್ಮಿಕ ಕೂಲಿ' : 'Wages Earned',
      paise: wagesEarnedPaise,
      color: 'bg-[#929395]',
    },
  ];

  return (
    <div className="space-y-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[#141518] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-[0.16em] text-[var(--gh-accent)] uppercase">
          {locale === 'kn' ? 'ಹಣಕಾಸು ಹರಿವು ದೃಶ್ಯ' : 'Financial Movement'}
        </p>
        <span className="text-xs text-[var(--gh-ink-muted)]">
          {locale === 'kn' ? 'ಪ್ರತ್ಯೇಕ ಲೆಕ್ಕ (ಪೈಸೆ ನಿಖರ)' : 'Separated ledgers'}
        </span>
      </div>
      <div className="space-y-2.5">
        {bars.map((bar) => {
          const pct = Math.min(
            100,
            Math.max(bar.paise > 0 ? 4 : 0, Math.round((bar.paise * 100) / maxPaise)),
          );
          return (
            <div key={bar.key} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--gh-ink-soft)]">{bar.label}</span>
                <span className="font-mono font-semibold text-[var(--gh-ink)]">
                  <MoneyAmount paise={bar.paise} />
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--gh-bg-soft)]">
                {prefersReduced || typeof IntersectionObserver === 'undefined' ? (
                  <div
                    className={`h-full rounded-full ${bar.color}`}
                    style={{ width: `${pct}%` }}
                  />
                ) : (
                  <motion.div
                    initial={{ width: 0 }}
                    whileInView={{ width: `${pct}%` }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ duration: 0.55, ease: ARCHITECTURAL_EASE }}
                    className={`h-full rounded-full ${bar.color}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface LifecycleTimelineProps {
  locale: Locale;
  projectStatus: string;
  progressPercent: number;
  hasMilestones: boolean;
}

/**
 * Genuine-data construction stage timeline showing project lifecycle progression.
 */
export function LifecycleTimeline({
  locale,
  projectStatus,
  progressPercent,
  hasMilestones,
}: LifecycleTimelineProps) {
  const prefersReduced = useReducedMotion();
  const stageIndex =
    projectStatus === 'completed'
      ? 3
      : projectStatus === 'active'
        ? hasMilestones && progressPercent >= 80
          ? 2
          : 1
        : 0;

  const stages = [
    {
      id: 'planning',
      en: 'Scope & Agreement',
      kn: 'ಅಂದಾಜು ಮತ್ತು ಒಪ್ಪಂದ',
    },
    {
      id: 'execution',
      en: 'Active Construction',
      kn: 'ನಿರ್ಮಾಣ ಕಾರ್ಯ',
    },
    {
      id: 'finishing',
      en: 'Inspection & Handover',
      kn: 'ಪರಿಶೀಲನೆ ಮತ್ತು ಹಸ್ತಾಂತರ',
    },
    {
      id: 'completed',
      en: 'BuildingLife & Warranty',
      kn: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್',
    },
  ];

  const fillPct = Math.round(((stageIndex + 1) / stages.length) * 100);

  return (
    <div className="rounded-[8px] border border-[var(--gh-hairline)] bg-[#141518] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-[0.16em] text-[var(--gh-accent)] uppercase">
          {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಹಂತದ ನಕ್ಷೆ' : 'Construction Lifecycle Stage'}
        </p>
        <span className="font-mono text-xs text-[var(--gh-ink)]">
          {hasMilestones
            ? `${progressPercent}%`
            : locale === 'kn'
              ? 'ಹಂತಗಳು ಬಾಕಿ'
              : 'Awaiting milestones'}
        </span>
      </div>

      <div className="relative mt-4">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gh-bg-soft)]">
          {prefersReduced || typeof IntersectionObserver === 'undefined' ? (
            <div className="h-full bg-[var(--gh-accent)]" style={{ width: `${fillPct}%` }} />
          ) : (
            <motion.div
              initial={{ width: 0 }}
              whileInView={{ width: `${fillPct}%` }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.6, ease: ARCHITECTURAL_EASE }}
              className="h-full bg-gradient-to-r from-[#8B6E46] to-[#C6A477]"
            />
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stages.map((st, idx) => {
            const reached = idx <= stageIndex;
            const current = idx === stageIndex;
            return (
              <div
                key={st.id}
                className={`rounded-[6px] border px-2.5 py-2 text-xs ${
                  current
                    ? 'border-[var(--gh-accent)] bg-[#1C1D20] text-[var(--gh-ink)]'
                    : reached
                      ? 'border-[rgba(61,122,90,0.45)] bg-[var(--gh-bg-soft)] text-[var(--gh-ink-soft)]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] text-[var(--gh-ink-muted)]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      current ? 'text-[var(--gh-accent)]' : reached ? 'text-[#3D7A5A]' : 'text-[#555659]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-[11px]">0{idx + 1}</span>
                </div>
                <p className="mt-1 font-medium leading-snug">{locale === 'kn' ? st.kn : st.en}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export interface EcosystemNodeGraphProps {
  locale: Locale;
}

/**
 * Interactive 4-pillar ecosystem diagram showing how Gahariel connects
 * Contractor Command, Homeowner Transparency, Site Crew & VoiceOS, and Suppliers/ScopeLock.
 */
export function EcosystemNodeGraph({ locale }: EcosystemNodeGraphProps) {
  const [selectedId, setSelectedId] = useState<'contractor' | 'homeowner' | 'crew' | 'suppliers'>(
    'contractor',
  );

  const nodes = [
    {
      id: 'contractor' as const,
      icon: IndianRupee,
      title: locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ನಿಯಂತ್ರಣ' : 'Contractor Command',
      tag: locale === 'kn' ? 'ಕೇಂದ್ರ ಲೆಕ್ಕ' : 'Core Ledger',
      detail:
        locale === 'kn'
          ? 'ಒಪ್ಪಂದದ ಮೊತ್ತ, ಬಂದ ಹಣ, ಸೈಟ್ ಖರ್ಚು ಮತ್ತು ಕಾರ್ಮಿಕ ಕೂಲಿಯನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ತೋರಿಸುತ್ತದೆ — ಲಾಭದ ಅಂದಾಜಿನಲ್ಲಿ ಯಾವುದೇ ಗೊಂದಲವಿಲ್ಲ.'
          : 'Separates agreed contract value, customer receipts, incurred site expenses, and worker wages with exact integer-paise precision.',
      metrics:
        locale === 'kn'
          ? ['ನಿಖರ ಪೈಸೆ ಲೆಕ್ಕ', 'ಬಹು-ಸೈಟ್ ನಿಯಂತ್ರಣ']
          : ['Integer-paise ledgers', 'Multi-site portfolio'],
    },
    {
      id: 'homeowner' as const,
      icon: ShieldCheck,
      title: locale === 'kn' ? 'ಮನೆ ಮಾಲೀಕರ ಪೋರ್ಟಲ್' : 'Homeowner Portal',
      tag: locale === 'kn' ? 'ಪಾರದರ್ಶಕತೆ' : 'Client View',
      detail:
        locale === 'kn'
          ? 'ಅನುಮೋದಿತ ಕೊಟೇಷನ್, ಕೆಲಸದ ಬದಲಾವಣೆ ಒಪ್ಪಿಗೆ ಮತ್ತು ಪಾವತಿ ದಾಖಲೆಗಳು ಮಾತ್ರ ಕಾಣಿಸುತ್ತವೆ; ಆಂತರಿಕ ವ್ಯಾಪಾರಿ ದರ ಗೌಪ್ಯವಾಗಿರುತ್ತದೆ.'
          : 'Displays approved quotations, work-change sign-offs, milestone progress, and receipts — physically isolating vendor rates and margins.',
      metrics:
        locale === 'kn'
          ? ['ಆಂತರಿಕ ದರ ಗೌಪ್ಯ', 'ಹಸ್ತಾಂತರ ದಾಖಲೆ']
          : ['Zero vendor-rate leak', 'Digital handover record'],
    },
    {
      id: 'crew' as const,
      icon: HardHat,
      title: locale === 'kn' ? 'ಸೈಟ್ ತಂಡ ಮತ್ತು VoiceOS' : 'Site Crew & VoiceOS',
      tag: locale === 'kn' ? 'ಕ್ಷೇತ್ರ ಕಾರ್ಯಾಚರಣೆ' : 'Field Ops',
      detail:
        locale === 'kn'
          ? 'ದಿನದ ಹಾಜರಾತಿ, ಅರ್ಧ ದಿನ, ಓವರ್‌ಟೈಮ್ ಮತ್ತು ಶನಿವಾರದ ಕೂಲಿ ಲೆಕ್ಕಾಚಾರದೊಂದಿಗೆ ಕನ್ನಡ ಧ್ವನಿ-ಮೊದಲ ಸರಳ ಪರದೆ.'
          : 'Tracks daily attendance, half-day, overtime, Saturday settlements, and Kannada-first big-touch field entry.',
      metrics:
        locale === 'kn'
          ? ['27+ ಕೌಶಲ್ಯಗಳು', 'ಶನಿವಾರದ ಲೆಕ್ಕ']
          : ['27+ construction trades', 'Saturday settlement'],
    },
    {
      id: 'suppliers' as const,
      icon: Truck,
      title: locale === 'kn' ? 'ಸಪ್ಲೈಯರ್ ಮತ್ತು ScopeLock' : 'Suppliers & ScopeLock',
      tag: locale === 'kn' ? 'ಬದಲಾವಣೆ ರಕ್ಷಣೆ' : 'Change Control',
      detail:
        locale === 'kn'
          ? 'ಸಾಮಗ್ರಿ ಖರೀದಿ, ಕ್ರೆಡಿಟ್ ಬಾಕಿ ಮತ್ತು ಕೆಲಸದ ಬದಲಾವಣೆ ವಿನಂತಿಗಳನ್ನು ಲಿಖಿತ ಒಪ್ಪಿಗೆಯೊಂದಿಗೆ ಒಪ್ಪಂದದ ದಾಖಲೆಗೆ ಸೇರಿಸುತ್ತದೆ.'
          : 'Connects supplier credit ledgers, site stock, and ScopeLock change requests into immutable approved contract versions.',
      metrics:
        locale === 'kn'
          ? ['ಸಪ್ಲೈಯರ್ ಕ್ರೆಡಿಟ್', 'ಬದಲಾವಣೆ ಒಪ್ಪಿಗೆ']
          : ['Supplier credit ledger', 'Signed change orders'],
    },
  ];

  const active = nodes.find((n) => n.id === selectedId) ?? nodes[0]!;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
        {nodes.map((node) => {
          const Icon = node.icon;
          const isSelected = node.id === selectedId;
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => setSelectedId(node.id)}
              aria-pressed={isSelected}
              className={`flex min-h-[112px] cursor-pointer flex-col justify-between rounded-[8px] border p-4 text-left transition-colors ${
                isSelected
                  ? 'border-[var(--gh-accent)] bg-[#1C1D20] ring-1 ring-[rgba(198,164,119,0.4)]'
                  : 'border-[var(--gh-hairline)] bg-[#141518] hover:border-[var(--gh-hairline-strong)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] text-[var(--gh-accent)]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="font-mono text-[11px] tracking-wider text-[var(--gh-accent)] uppercase">
                  {node.tag}
                </span>
              </div>
              <p className="mt-3 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                {node.title}
              </p>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col justify-between rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[#151619] p-6 lg:col-span-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[var(--gh-accent)] uppercase">
            <FileSignature className="h-4 w-4" aria-hidden="true" />
            <span>{active.tag}</span>
          </div>
          <h3 className="mt-3 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
            {active.title}
          </h3>
          <p className="mt-3 text-[15px] leading-relaxed text-[var(--gh-ink-soft)]">{active.detail}</p>
        </div>

        <div className="mt-6 flex flex-wrap gap-2 border-t border-[var(--gh-hairline)] pt-4">
          {active.metrics.map((m) => (
            <span
              key={m}
              className="rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] px-2.5 py-1 text-xs font-medium text-[var(--gh-ink)]"
            >
              {m}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
