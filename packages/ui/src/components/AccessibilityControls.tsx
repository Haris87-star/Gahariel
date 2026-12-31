import { Check, Contrast, Globe, Mic, Moon, Sun, X } from 'lucide-react';
import type { ContrastMode, Locale } from '@gahariel/schemas';
import { Button } from './Button.js';

export function LanguageSelector({
  locale,
  onChange,
  label,
}: {
  locale: Locale;
  onChange: (next: Locale) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex min-h-[48px] shrink-0 items-center whitespace-nowrap rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg)] p-1 backdrop-blur-md"
    >
      <Globe
        className="mx-1.5 hidden h-4 w-4 shrink-0 text-[var(--gh-accent)] sm:block"
        aria-hidden="true"
      />
      <button
        type="button"
        aria-pressed={locale === 'kn'}
        onClick={() => onChange('kn')}
        className={`min-h-[40px] whitespace-nowrap rounded-[4px] px-2.5 py-1.5 text-sm font-semibold cursor-pointer transition-colors sm:px-3 ${
          locale === 'kn' ? 'bg-[var(--gh-accent)] text-[var(--gh-bg)]' : 'text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]'
        }`}
      >
        ಕನ್ನಡ
      </button>
      <button
        type="button"
        aria-pressed={locale === 'en'}
        onClick={() => onChange('en')}
        className={`min-h-[40px] whitespace-nowrap rounded-[4px] px-2.5 py-1.5 text-sm font-semibold cursor-pointer transition-colors sm:px-3 ${
          locale === 'en' ? 'bg-[var(--gh-accent)] text-[var(--gh-bg)]' : 'text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]'
        }`}
      >
        EN
      </button>
    </div>
  );
}

export function ContrastToggle({
  contrast,
  onToggle,
  label,
  activeLabel,
}: {
  contrast: ContrastMode;
  onToggle: () => void;
  label: string;
  activeLabel: string;
}) {
  const isHigh = contrast === 'high';
  return (
    <button
      type="button"
      aria-pressed={isHigh}
      onClick={onToggle}
      aria-label={isHigh ? activeLabel : label}
      title={isHigh ? activeLabel : label}
      className={`inline-flex min-h-[48px] shrink-0 items-center gap-2 whitespace-nowrap rounded-[6px] border px-3.5 py-2 text-sm font-semibold cursor-pointer transition-colors ${
        isHigh
          ? 'border-[var(--gh-accent)] bg-[var(--gh-accent-soft)] text-[var(--gh-accent)]'
          : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg)] text-[var(--gh-ink)] backdrop-blur-md hover:border-[var(--gh-accent)]'
      }`}
    >
      <Contrast className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden min-[640px]:inline">{isHigh ? activeLabel : label}</span>
    </button>
  );
}

export type SunlitThemeMode = 'day' | 'dusk';

export function SunlitThemeToggle({
  theme,
  onToggle,
  label,
  activeLabel,
}: {
  theme: SunlitThemeMode;
  onToggle: () => void;
  label: string;
  activeLabel: string;
}) {
  const isDusk = theme === 'dusk';
  return (
    <button
      type="button"
      aria-pressed={isDusk}
      onClick={onToggle}
      aria-label={isDusk ? activeLabel : label}
      title={isDusk ? activeLabel : label}
      className={`inline-flex min-h-[48px] shrink-0 items-center gap-2 whitespace-nowrap rounded-[6px] border px-3.5 py-2 text-sm font-semibold cursor-pointer transition-colors backdrop-blur-md ${
        isDusk
          ? 'border-[var(--gh-accent)] bg-[var(--gh-accent-soft)] text-[var(--gh-accent)]'
          : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
      }`}
    >
      {isDusk ? (
        <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span className="hidden min-[640px]:inline">{isDusk ? activeLabel : label}</span>
    </button>
  );
}

export function VoiceControlButton({
  label,
  hint,
  statusTag,
  onPress,
}: {
  label: string;
  hint: string;
  statusTag: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="group flex w-full min-h-[112px] items-center gap-5 rounded-[10px] border-2 border-[var(--gh-accent)] bg-[var(--gh-surface)] p-5 text-left transition-colors hover:bg-[var(--gh-bg-soft)] cursor-pointer"
    >
      <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border-2 border-[var(--gh-ink)] bg-[var(--gh-accent)] text-[var(--gh-bg)] shadow-sm">
        <Mic className="h-9 w-9" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="inline-flex w-fit items-center rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] px-2.5 py-0.5 text-xs font-semibold tracking-wider text-[var(--gh-ink)] uppercase">
          {statusTag}
        </span>
        <span className="text-xl font-bold text-[var(--gh-ink)]">{label}</span>
        <span className="text-sm text-[var(--gh-ink-soft)]">{hint}</span>
      </span>
    </button>
  );
}

export function ConfirmationControls({
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  disabled = false,
}: {
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Button
        variant="confirm"
        size="accessible"
        fullWidth
        disabled={disabled}
        onClick={onConfirm}
        leftIcon={<Check className="h-6 w-6" aria-hidden="true" />}
      >
        {confirmLabel}
      </Button>
      <Button
        variant="cancel"
        size="accessible"
        fullWidth
        disabled={disabled}
        onClick={onCancel}
        leftIcon={<X className="h-6 w-6" aria-hidden="true" />}
      >
        {cancelLabel}
      </Button>
    </div>
  );
}
