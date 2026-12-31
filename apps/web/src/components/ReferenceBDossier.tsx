import type { ReactNode } from 'react';
import { CheckCircle2, Circle, Clock } from 'lucide-react';

export interface ProgressRingProps {
  percent: number;
  hasMilestones: boolean;
  locale: 'en' | 'kn';
  size?: number;
}

/**
 * Architectural circular progress ring in Brushed Bronze (#C6A477).
 * Never fabricates progress: when no milestones exist, displays 0% with an honest prompt.
 */
export function ProgressRing({ percent, hasMilestones, locale, size = 88 }: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex items-center gap-4">
      <div
        className="relative flex shrink-0 items-center justify-center"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(241,237,230,0.12)"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#C6A477"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-300"
          />
        </svg>
        <span className="absolute font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          {clamped}%
        </span>
      </div>
      <div className="space-y-0.5">
        <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
          {locale === 'kn' ? 'ಒಟ್ಟು ಪ್ರಗತಿ' : 'Overall Progress'}
        </p>
        <p className="text-xs text-[var(--gh-ink-muted)]">
          {hasMilestones
            ? locale === 'kn'
              ? 'ದೃಢೀಕೃತ ಹಂತಗಳ ಆಧಾರಿತ'
              : 'Based on verified milestones'
            : locale === 'kn'
              ? 'ಹಂತಗಳನ್ನು ಸೇರಿಸಿದ ನಂತರ ಅಳೆಯಲಾಗುತ್ತದೆ'
              : 'Add milestones to track real progress'}
        </p>
      </div>
    </div>
  );
}

export interface DossierTabItem {
  id: string;
  label: string;
  count?: number;
}

export function DossierTabBar({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
}: {
  tabs: DossierTabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex gap-1 overflow-x-auto border-b border-[var(--gh-hairline)] pb-px"
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${
              active
                ? 'border-[var(--gh-accent)] text-[var(--gh-ink)]'
                : 'border-transparent text-[var(--gh-ink-muted)] hover:text-[var(--gh-ink)]'
            }`}
          >
            <span>{tab.label}</span>
            {typeof tab.count === 'number' ? (
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[11px] ${
                  active
                    ? 'bg-[var(--gh-accent-soft)] text-[var(--gh-accent)]'
                    : 'bg-[var(--gh-bg-soft)] text-[var(--gh-ink-muted)]'
                }`}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export interface ConstructionStageItem {
  id: string;
  label: string;
  status: 'completed' | 'in_progress' | 'pending';
  meta?: string | undefined;
}

export function ConstructionStageTimeline({
  stages,
  emptyLabel,
}: {
  stages: ConstructionStageItem[];
  emptyLabel: string;
}) {
  if (stages.length === 0) {
    return <p className="text-sm text-[var(--gh-ink-muted)]">{emptyLabel}</p>;
  }

  return (
    <ol className="space-y-3">
      {stages.map((stage, idx) => {
        const isLast = idx === stages.length - 1;
        return (
          <li key={stage.id} className="relative flex items-start gap-3">
            {!isLast ? (
              <span
                aria-hidden="true"
                className="absolute top-6 left-[9px] h-[calc(100%+4px)] w-px bg-[var(--gh-hairline-strong)]"
              />
            ) : null}
            <span className="relative z-10 mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--gh-ink)]">
              {stage.status === 'completed' ? (
                <CheckCircle2 className="h-4 w-4 text-[#63c18c]" aria-hidden="true" />
              ) : stage.status === 'in_progress' ? (
                <Clock className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 text-[var(--gh-ink-muted)]" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className={`text-sm font-medium ${
                  stage.status === 'pending' ? 'text-[var(--gh-ink-muted)]' : 'text-[var(--gh-ink)]'
                }`}
              >
                {stage.label}
              </p>
              {stage.meta ? <p className="text-xs text-[var(--gh-ink-muted)]">{stage.meta}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function RoleWorkspaceBanner({
  eyebrow,
  title,
  subtitle,
  imageSrc,
  variant = 'photo',
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  imageSrc?: string;
  variant?: 'photo' | 'ledger' | 'restrained';
  actions?: ReactNode;
}) {
  return (
    <section
      className={`relative overflow-hidden rounded-[10px] border p-5 sm:p-6 ${
        variant === 'ledger'
          ? 'border-[var(--gh-hairline-strong)] bg-[linear-gradient(110deg,var(--gh-bg-soft)_0%,var(--gh-surface)_58%,rgba(194,87,58,0.10)_100%)]'
          : variant === 'restrained'
            ? 'border-[var(--gh-hairline)] bg-[linear-gradient(110deg,var(--gh-bg-soft)_0%,var(--gh-surface)_72%,rgba(47,93,70,0.08)_100%)]'
            : 'gh-glass-strong border-[var(--gh-hairline-strong)]'
      }`}
    >
      {variant === 'photo' && imageSrc ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-full sm:w-[58%] lg:w-[52%]"
        >
          <img
            src={imageSrc}
            alt=""
            className="h-full w-full object-cover object-center opacity-45 sm:opacity-75 [data-contrast=high]:opacity-20"
          />
          <div className="absolute inset-0 bg-[linear-gradient(105deg,color-mix(in_srgb,var(--gh-bg)_90%,transparent)_0%,color-mix(in_srgb,var(--gh-bg)_72%,transparent)_55%,color-mix(in_srgb,var(--gh-bg)_35%,transparent)_100%)]" />
        </div>
      ) : null}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl space-y-1.5">
          <p className="text-xs font-semibold tracking-[0.18em] text-[var(--gh-accent)] uppercase">
            {eyebrow}
          </p>
          <h1 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)] sm:text-3xl">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--gh-ink-soft)]">{subtitle}</p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
    </section>
  );
}

export const ContextualPageHeader = RoleWorkspaceBanner;

export function ArchitecturalSectionHeader({
  eyebrow,
  title,
  action,
}: {
  eyebrow?: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--gh-hairline)] pb-3">
      <div>
        {eyebrow ? (
          <p className="text-[11px] font-semibold tracking-[0.18em] text-[var(--gh-accent)] uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">{title}</h2>
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
