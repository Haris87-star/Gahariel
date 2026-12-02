import type { ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FolderOpen,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { Button } from './Button.js';

export type StatusTone = 'neutral' | 'bronze' | 'verified' | 'attention' | 'critical';

export interface StatusIndicatorProps {
  tone?: StatusTone;
  label: string;
  className?: string;
}

const STATUS_MAP: Record<StatusTone, { classes: string; icon: ReactNode }> = {
  neutral: {
    classes: 'border-[rgba(241,237,230,0.28)] bg-[#242528] text-[#F1EDE6]',
    icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  bronze: {
    classes: 'border-[#C6A477] bg-[#17181B] text-[#F1EDE6]',
    icon: <Clock className="h-4 w-4 shrink-0 text-[#C6A477]" aria-hidden="true" />,
  },
  verified: {
    classes: 'border-[#3D7A5A] bg-[rgba(61,122,90,0.18)] text-[#F1EDE6]',
    icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#63c18c]" aria-hidden="true" />,
  },
  attention: {
    classes: 'border-[#C68B3C] bg-[rgba(198,139,60,0.18)] text-[#F1EDE6]',
    icon: <AlertCircle className="h-4 w-4 shrink-0 text-[#f0b65a]" aria-hidden="true" />,
  },
  critical: {
    classes: 'border-[#B54B4B] bg-[rgba(181,75,75,0.2)] text-[#F1EDE6]',
    icon: <ShieldAlert className="h-4 w-4 shrink-0 text-[#ff9393]" aria-hidden="true" />,
  },
};

export function StatusIndicator({ tone = 'neutral', label, className = '' }: StatusIndicatorProps) {
  const cfg = STATUS_MAP[tone];
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-[4px] border px-3 py-1.5 text-sm font-medium ${cfg.classes} ${className}`}
    >
      {cfg.icon}
      <span>{label}</span>
    </span>
  );
}

export interface ProgressIndicatorProps {
  label: string;
  value: number;
  max?: number;
  valueText?: string;
}

export function ProgressIndicator({
  label,
  value,
  max = 100,
  valueText,
}: ProgressIndicatorProps) {
  const safeMax = max <= 0 ? 100 : max;
  const clamped = Math.max(0, Math.min(safeMax, value));
  const pct = Math.round((clamped / safeMax) * 100);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 text-sm font-medium text-[#F1EDE6]">
        <span>{label}</span>
        <span className="tabular-nums text-[#C6A477]">{valueText ?? `${pct}%`}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={clamped}
        className="h-2.5 w-full overflow-hidden rounded-full border border-[rgba(241,237,230,0.18)] bg-[#101113]"
      >
        <div
          className="h-full bg-[#C6A477] transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[8px] border border-dashed border-[rgba(198,164,119,0.35)] bg-[#17181B] p-6 text-left">
      <FolderOpen className="h-7 w-7 text-[#C6A477]" aria-hidden="true" />
      <h3 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">{title}</h3>
      <p className="max-w-prose text-[15px] text-[#b9babd]">{description}</p>
      {actionLabel && onAction ? (
        <Button variant="secondary" onClick={onAction} className="mt-1">
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-[8px] border border-[rgba(241,237,230,0.16)] bg-[#17181B] p-5 text-[#F1EDE6]"
    >
      <Loader2 className="h-5 w-5 animate-spin text-[#C6A477]" aria-hidden="true" />
      <span className="text-[15px] font-medium">{label}</span>
    </div>
  );
}

export function ErrorState({
  title,
  description,
  retryLabel,
  onRetry,
}: {
  title: string;
  description: string;
  retryLabel?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-[8px] border border-[#B54B4B] bg-[rgba(181,75,75,0.12)] p-6 text-left"
    >
      <ShieldAlert className="h-6 w-6 text-[#ff9393]" aria-hidden="true" />
      <h3 className="text-lg font-semibold text-[#F1EDE6]">{title}</h3>
      <p className="text-[15px] text-[#f1ede6]/90">{description}</p>
      {retryLabel && onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function Skeleton({ className = 'h-6 w-full' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-[6px] bg-[#242528] ${className}`}
    />
  );
}
