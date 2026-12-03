import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { IconButton } from './Button.js';

export type ToastTone = 'info' | 'verified' | 'attention' | 'critical';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  titleKn?: string;
  description?: string;
  descriptionKn?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_STYLES: Record<ToastTone, string> = {
  info: 'border-[#C6A477] bg-[#17181B]',
  verified: 'border-[#3D7A5A] bg-[#17181B]',
  attention: 'border-[#C68B3C] bg-[#17181B]',
  critical: 'border-[#B54B4B] bg-[#17181B]',
};

export function ToastProvider({
  children,
  dismissLabel = 'Dismiss notification',
  locale = 'en',
}: {
  children: ReactNode;
  dismissLabel?: string;
  locale?: 'en' | 'kn';
}) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev.slice(-2), { ...toast, id }]);
      setTimeout(() => {
        dismissToast(id);
      }, 5000);
    },
    [dismissToast],
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="fixed right-4 bottom-20 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 lg:bottom-6"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className={`flex items-start gap-3 rounded-[8px] border-l-4 border p-3.5 text-[#F1EDE6] shadow-lg ${TONE_STYLES[item.tone]}`}
          >
            <span className="mt-0.5 shrink-0" aria-hidden="true">
              {item.tone === 'verified' ? (
                <CheckCircle2 className="h-5 w-5 text-[#63c18c]" />
              ) : item.tone === 'critical' || item.tone === 'attention' ? (
                <AlertTriangle className="h-5 w-5 text-[#f0b65a]" />
              ) : (
                <Info className="h-5 w-5 text-[#C6A477]" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-[#F1EDE6]">
                {locale === 'kn' && item.titleKn ? item.titleKn : item.title}
              </p>
              {item.description || item.descriptionKn ? (
                <p className="mt-0.5 text-sm text-[#b9babd]">
                  {locale === 'kn' && item.descriptionKn ? item.descriptionKn : item.description}
                </p>
              ) : null}
            </div>
            <IconButton
              label={dismissLabel}
              variant="ghost"
              onClick={() => dismissToast(item.id)}
              icon={<X className="h-4 w-4" aria-hidden="true" />}
            />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
