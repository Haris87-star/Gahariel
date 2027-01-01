import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Contrast, Mic, Moon, Search, Sun, X } from 'lucide-react';
import { useNavigate } from 'react-router';

export interface CommandPaletteItem {
  label: string;
  hint?: string;
  to: string;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: readonly CommandPaletteItem[];
  isKannada: boolean;
  currentLocale: 'en' | 'kn';
  onSelectLocale: (locale: 'en' | 'kn') => void;
  sunlitTheme: 'day' | 'dusk';
  onToggleSunlitTheme: () => void;
  highContrast: boolean;
  onToggleContrast: () => void;
}

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.9 };

/**
 * Flagship ⌘K command palette: jump to any allowed module, switch EN/ಕನ್ನಡ,
 * toggle Day / Warm Dusk / High Contrast, or launch VoiceOS — animated with
 * motion/react spring physics.
 */
export function CommandPalette({
  open,
  onClose,
  items,
  isKannada,
  currentLocale,
  onSelectLocale,
  sunlitTheme,
  onToggleSunlitTheme,
  highContrast,
  onToggleContrast,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || (item.hint ?? '').toLowerCase().includes(q),
    );
  }, [items, query]);

  const go = (to: string) => {
    onClose();
    void navigate(to);
  };

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[10dvh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          role="presentation"
          onMouseDown={onClose}
        >
          <div className="absolute inset-0 bg-[rgba(28,23,20,0.38)] backdrop-blur-[3px]" aria-hidden="true" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={isKannada ? 'ಕಮಾಂಡ್ ಪ್ಯಾಲೆಟ್' : 'Command palette'}
            className="gh-glass-strong relative w-full max-w-xl rounded-[14px] p-3"
            initial={{ opacity: 0, y: reducedMotion ? 0 : 14, scale: reducedMotion ? 1 : 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: reducedMotion ? 0 : 8, scale: reducedMotion ? 1 : 0.98 }}
            transition={reducedMotion ? { duration: 0.01 } : SPRING}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] px-3">
              <Search className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  isKannada
                    ? 'ಮಾಡ್ಯೂಲ್ ಹುಡುಕಿ ಅಥವಾ ಆಜ್ಞೆ ಟೈಪ್ ಮಾಡಿ…'
                    : 'Search modules or type a command…'
                }
                aria-label={isKannada ? 'ಮಾಡ್ಯೂಲ್ ಹುಡುಕಿ' : 'Search modules'}
                className="min-h-[48px] w-full bg-transparent text-[15px] text-[var(--gh-ink)] outline-none placeholder:text-[var(--gh-ink-muted)]"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label={isKannada ? 'ಮುಚ್ಚಿ' : 'Close'}
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--gh-ink-soft)] hover:bg-[var(--gh-surface)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-2 max-h-[52dvh] overflow-y-auto pb-1 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[var(--gh-hairline-strong)] [&::-webkit-scrollbar-track]:bg-transparent" role="listbox" aria-label={isKannada ? 'ಮಾಡ್ಯೂಲ್‌ಗಳು' : 'Modules'}>
              {filtered.map((item) => (
                <button
                  key={item.to}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => go(item.to)}
                  className="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] px-3 py-1.5 text-left transition-colors hover:bg-[var(--gh-accent-soft)]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-[var(--gh-ink)]">
                      {item.label}
                    </span>
                    {item.hint ? (
                      <span className="block truncate text-xs text-[var(--gh-ink-muted)]">{item.hint}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--gh-ink-muted)]">↵</span>
                </button>
              ))}
              {filtered.length === 0 ? (
                <p className="px-3 py-4 text-sm text-[var(--gh-ink-muted)]">
                  {isKannada ? 'ಯಾವುದೇ ಮಾಡ್ಯೂಲ್ ಸಿಗಲಿಲ್ಲ' : 'No module found'}
                </p>
              ) : null}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[var(--gh-hairline)] pt-3 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => onSelectLocale(currentLocale === 'kn' ? 'en' : 'kn')}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-2 text-xs font-semibold whitespace-nowrap text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
              >
                {currentLocale === 'kn' ? 'EN' : 'ಕನ್ನಡ'}
              </button>
              <button
                type="button"
                onClick={onToggleSunlitTheme}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-2 text-xs font-semibold whitespace-nowrap text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
              >
                {sunlitTheme === 'dusk' ? (
                  <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {sunlitTheme === 'dusk'
                  ? isKannada
                    ? 'ಹಗಲು'
                    : 'Day'
                  : isKannada
                    ? 'ಸಾಯಂಕಾಲ'
                    : 'Warm Dusk'}
              </button>
              <button
                type="button"
                aria-pressed={highContrast}
                onClick={onToggleContrast}
                className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border px-2 text-xs font-semibold whitespace-nowrap ${
                  highContrast
                    ? 'border-[var(--gh-accent)] bg-[var(--gh-accent-soft)] text-[var(--gh-accent)]'
                    : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
                }`}
              >
                <Contrast className="h-4 w-4 shrink-0" aria-hidden="true" />
                {isKannada ? 'ಕಾಂಟ್ರಾಸ್ಟ್' : 'Contrast'}
              </button>
              <button
                type="button"
                onClick={() => go('/app/contractor/voice')}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-[#B3482C] px-2 text-xs font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"
              >
                <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                VoiceOS
              </button>
            </div>
            <p className="mt-2 flex items-center justify-between px-1 font-mono text-[11px] text-[var(--gh-ink-muted)]">
              <span>↵ {isKannada ? 'ತೆರೆಯಿರಿ' : 'Open'}</span>
              <span>Esc {isKannada ? 'ಮುಚ್ಚಿ' : 'Close'}</span>
            </p>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
