import { useEffect, useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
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

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-[var(--gh-scrim)]"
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
            className="relative z-10 w-full max-w-lg rounded-[10px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-6 text-[var(--gh-ink)]"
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
}

export interface DrawerProps extends OverlayProps {
  side?: 'right' | 'bottom';
}

export function Drawer({
  open,
  onClose,
  title,
  closeLabel,
  side = 'right',
  children,
  footer,
}: DrawerProps) {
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

  const panelClasses =
    side === 'bottom'
      ? 'inset-x-0 bottom-0 max-h-[85vh] rounded-t-[14px] border-t'
      : 'inset-y-0 right-0 w-full max-w-md border-l';

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50">
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-[var(--gh-scrim)]"
            aria-hidden="true"
            onClick={onClose}
          />
          <m.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={side === 'bottom' ? { y: 40, opacity: 0 } : { x: 40, opacity: 0 }}
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={side === 'bottom' ? { y: 40, opacity: 0 } : { x: 40, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={`fixed z-10 flex flex-col border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-6 text-[var(--gh-ink)] ${panelClasses}`}
          >
            <div className="flex items-center justify-between gap-4 border-b border-[var(--gh-hairline)] pb-4">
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
            <div className="flex-1 overflow-y-auto py-5">{children}</div>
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
}
