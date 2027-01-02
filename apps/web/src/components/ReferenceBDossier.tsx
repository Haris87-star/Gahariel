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
            <span className="relative z-10 mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]">
              {stage.status === 'completed' ? (
                <CheckCircle2 className="h-4 w-4 text-[#1E6B47]" aria-hidden="true" />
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

export function SiteBlueprintBackdrop({
  photoUrl,
  alt,
  placeholderLabel,
}: {
  photoUrl?: string | null | undefined;
  alt: string;
  placeholderLabel?: string;
}) {
  if (photoUrl) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-[38%] overflow-hidden border-l border-[var(--gh-hairline)] sm:block [data-contrast=high]:hidden"
      >
        <img
          src={photoUrl}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-center"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[linear-gradient(135deg,var(--gh-surface)_0%,var(--gh-bg-soft)_100%)] [data-contrast=high]:bg-none"
    >
      <svg
        viewBox="0 0 480 220"
        fill="none"
        preserveAspectRatio="xMaxYMid slice"
        className="absolute inset-y-0 right-0 h-full w-72 text-[var(--gh-hairline-strong)] opacity-60 sm:w-96 [data-contrast=high]:opacity-20"
      >
        <path d="M90 192H448" stroke="currentColor" strokeWidth="1" />
        <path d="M132 192V84L268 48L404 84V192" stroke="currentColor" strokeWidth="1.15" />
        <path d="M268 48V192" stroke="currentColor" strokeWidth="0.9" strokeDasharray="4 4" />
        <path
          d="M168 118H236M168 152H236M300 118H368M300 152H368"
          stroke="currentColor"
          strokeWidth="0.9"
        />
        <rect
          x="242"
          y="138"
          width="52"
          height="54"
          stroke="var(--gh-accent)"
          strokeWidth="1.1"
          opacity="0.55"
        />
        <path
          d="M116 84L268 38L420 84"
          stroke="var(--gh-accent)"
          strokeWidth="1.1"
          opacity="0.45"
        />
        <circle cx="268" cy="38" r="2.5" fill="var(--gh-accent)" opacity="0.6" />
      </svg>
      {placeholderLabel ? (
        <span className="absolute right-4 bottom-3 hidden font-mono text-[10px] tracking-[0.14em] text-[var(--gh-ink-muted)] uppercase opacity-80 sm:inline">
          {placeholderLabel}
        </span>
      ) : null}
    </div>
  );
}

export function RoleWorkspaceBanner({
  eyebrow,
  title,
  subtitle,
  imageSrc: _imageSrc,
  variant: _variant = 'photo',
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  /** Backwards-compatible: decorative banner photos are no longer rendered inside /app/*. */
  imageSrc?: string;
  variant?: 'photo' | 'ledger' | 'restrained';
  actions?: ReactNode;
}) {
  void _imageSrc;
  void _variant;
  return (
    <section className="relative overflow-hidden rounded-[10px] border border-[var(--gh-hairline)] bg-[linear-gradient(120deg,var(--gh-surface)_0%,var(--gh-bg-soft)_100%)] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl space-y-1.5">
          <p className="text-[11px] font-semibold tracking-[0.22em] text-[var(--gh-accent)] uppercase">
            {eyebrow}
          </p>
          <h1 className="font-editorial text-2xl font-semibold tracking-[-0.025em] text-[var(--gh-ink)] sm:text-3xl">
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
