import { Check, Contrast, Globe, Mic, X } from 'lucide-react';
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
      className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(198,164,119,0.35)] bg-[#17181B] p-1"
    >
      <Globe
        className="mx-1.5 hidden h-4 w-4 shrink-0 text-[#C6A477] sm:block"
        aria-hidden="true"
      />
      <button
        type="button"
        aria-pressed={locale === 'kn'}
        onClick={() => onChange('kn')}
        className={`min-h-[40px] rounded-[4px] px-2.5 py-1.5 text-sm font-semibold cursor-pointer transition-colors sm:px-3 ${
          locale === 'kn' ? 'bg-[#C6A477] text-[#101113]' : 'text-[#F1EDE6] hover:bg-[#242528]'
        }`}
      >
        ಕನ್ನಡ
      </button>
      <button
        type="button"
        aria-pressed={locale === 'en'}
        onClick={() => onChange('en')}
        className={`min-h-[40px] rounded-[4px] px-2.5 py-1.5 text-sm font-semibold cursor-pointer transition-colors sm:px-3 ${
          locale === 'en' ? 'bg-[#C6A477] text-[#101113]' : 'text-[#F1EDE6] hover:bg-[#242528]'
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
      className={`inline-flex min-h-[48px] items-center gap-2 rounded-[6px] border px-3.5 py-2 text-sm font-semibold cursor-pointer transition-colors ${
        isHigh
          ? 'border-[#F1EDE6] bg-[#F1EDE6] text-[#101113]'
          : 'border-[rgba(241,237,230,0.28)] bg-[#17181B] text-[#F1EDE6] hover:border-[#C6A477]'
      }`}
    >
      <Contrast className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{isHigh ? activeLabel : label}</span>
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
      className="group flex w-full min-h-[112px] items-center gap-5 rounded-[10px] border-2 border-[#C6A477] bg-[#17181B] p-5 text-left transition-colors hover:bg-[#242528] cursor-pointer"
    >
      <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border-2 border-[#101113] bg-[#C6A477] text-[#101113] shadow-sm">
        <Mic className="h-9 w-9" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="inline-flex w-fit items-center rounded-[4px] border border-[rgba(198,164,119,0.45)] bg-[#242528] px-2.5 py-0.5 text-xs font-semibold tracking-wider text-[#F1EDE6] uppercase">
          {statusTag}
        </span>
        <span className="text-xl font-bold text-[#F1EDE6]">{label}</span>
        <span className="text-sm text-[#b9babd]">{hint}</span>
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
