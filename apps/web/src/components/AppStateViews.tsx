import type { ReactNode } from 'react';
import { WifiOff, AlertCircle, RefreshCw } from 'lucide-react';

/**
 * Unified Imperial Noir 7-State primitives derived from docs/REFERENCE_ANALYSIS.md.
 * Keeps cached content visible during offline states and uses calm tonal surfaces
 * without unnecessary animations or excessive borders.
 */
export function EmptyStateCard({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-6 py-10 text-center">
      {icon ? (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--gh-hairline)] bg-[rgba(198,164,119,0.1)] text-[var(--gh-accent)]">
          {icon}
        </div>
      ) : null}
      <h3 className="text-base font-semibold text-[var(--gh-ink)]">{title}</h3>
      {description ? <p className="mt-1.5 max-w-md text-sm text-[var(--gh-ink-muted)]">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  return (
    <div
      className="rounded-xl border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="space-y-2.5">
        {Array.from({ length: lines }).map((_, idx) => (
          <div
            key={idx}
            className={`h-3.5 rounded bg-[var(--gh-surface)] ${idx === lines - 1 ? 'w-3/5' : 'w-11/12'}`}
          />
        ))}
      </div>
    </div>
  );
}

export function OfflineNoticeBanner({
  message,
  pendingCount = 0,
  onRetry,
  retryLabel = 'Retry',
}: {
  message: string;
  pendingCount?: number;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-[rgba(217,155,56,0.45)] bg-[rgba(217,155,56,0.12)] px-4 py-2.5 text-sm text-[var(--gh-ink)]"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-[#D99B38]" />
      <span className="flex-1">{pendingCount > 0 ? `${message} (${pendingCount})` : message}</span>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--gh-hairline-strong)] px-3 py-1 text-xs font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{retryLabel}</span>
        </button>
      ) : null}
    </div>
  );
}

export function ErrorStateCard({
  message,
  onRetry,
  retryLabel = 'Retry',
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-xl border border-[rgba(224,108,108,0.4)] bg-[rgba(224,108,108,0.08)] px-6 py-8 text-center"
    >
      <AlertCircle className="mb-2.5 h-7 w-7 text-[#E06C6C]" />
      <p className="max-w-md text-sm text-[var(--gh-ink)]">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--gh-hairline-strong)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{retryLabel}</span>
        </button>
      ) : null}
    </div>
  );
}
