import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { IconButton } from './Button.js';

export interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Dialog({ open, onClose, title, closeLabel, children, footer }: OverlayProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const content = (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[80] bg-[var(--gh-scrim)]"
            aria-hidden="true"
            onClick={onClose}
          />
          <m.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-[90] w-full max-w-lg rounded-[10px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-6 text-[var(--gh-ink)]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--gh-hairline)] pb-4">
              <h2 id={titleId} className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                {title}
              </h2>
              <IconButton
                label={closeLabel}
                variant="ghost"
                onClick={onClose}
                icon={<X className="h-5 w-5" aria-hidden="true" />}
              />
            </div>
            <div className="py-5 text-[15px] leading-relaxed text-[var(--gh-ink)]">{children}</div>
            {footer ? (
              <div className="flex flex-wrap justify-end gap-3 border-t border-[var(--gh-hairline)] pt-4">
                {footer}
              </div>
            ) : null}
          </m.div>
        </div>
      ) : null}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') {
    return content;
  }
  return createPortal(content, document.body);
}

export interface DrawerProps extends OverlayProps {
  side?: 'right' | 'bottom';
  size?: 'md' | 'lg' | 'xl';
  subtitle?: string;
  /** Default true: right slide-over on >=768px, rounded bottom sheet below. */
  responsive?: boolean;
}

const DRAWER_SPRING = { type: 'spring' as const, stiffness: 420, damping: 38, mass: 0.9 };

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  closeLabel,
  side = 'right',
  size = 'md',
  responsive = true,
  children,
  footer,
}: DrawerProps) {
  const titleId = useId();
  const reducedMotion = Boolean(useReducedMotion());
  const [isMobileSheet, setIsMobileSheet] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobileSheet(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  const sizeClass =
    size === 'xl' ? 'md:max-w-2xl' : size === 'lg' ? 'md:max-w-xl' : 'md:max-w-md';
  const panelClasses = responsive
    ? `inset-x-0 bottom-0 max-h-[90vh] rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)] md:inset-x-auto md:inset-y-0 md:right-0 md:h-full md:max-h-none md:rounded-none md:border-t-0 md:border-l md:pb-0 md:w-full ${sizeClass}`
    : side === 'bottom'
      ? 'inset-x-0 bottom-0 max-h-[85vh] rounded-t-[14px] border-t'
      : `inset-y-0 right-0 w-full ${sizeClass.replace('md:', '')} border-l`;

  const axisY = responsive ? isMobileSheet : side === 'bottom';
  const transition = reducedMotion ? { duration: 0.01 } : DRAWER_SPRING;

  const content = (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[60]">
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.01 : 0.16 }}
            className="fixed inset-0 z-[60] bg-[var(--gh-scrim)] backdrop-blur-[6px]"
            aria-hidden="true"
            onClick={onClose}
          />
          <m.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, x: axisY ? 0 : 56, y: axisY ? 56 : 0 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: axisY ? 0 : 40, y: axisY ? 40 : 0 }}
            transition={transition}
            className={`fixed z-[70] flex flex-col border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] ${panelClasses}`}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--gh-hairline)] bg-[color-mix(in_srgb,var(--gh-surface)_88%,transparent)] px-6 pt-6 pb-4 backdrop-blur-md">
              <div className="min-w-0">
                <h2 id={titleId} className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {title}
                </h2>
                {subtitle ? (
                  <p className="mt-1 text-sm text-[var(--gh-ink-soft)]">{subtitle}</p>
                ) : null}
              </div>
              <IconButton
                label={closeLabel}
                variant="ghost"
                onClick={onClose}
                icon={<X className="h-5 w-5" aria-hidden="true" />}
              />
            </div>
            <div className="flex-1 overflow-y-auto px-6 pt-5 pb-8">{children}</div>
            {footer ? (
              <div className="sticky bottom-0 flex flex-wrap justify-end gap-3 border-t border-[var(--gh-hairline)] bg-[color-mix(in_srgb,var(--gh-surface)_88%,transparent)] px-6 pt-4 pb-6 backdrop-blur-md">
                {footer}
              </div>
            ) : null}
          </m.div>
        </div>
      ) : null}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') {
    return content;
  }
  return createPortal(content, document.body);
}
