import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ContrastMode, Locale } from '@gahariel/schemas';
import { en } from '../i18n/en.js';
import { kn } from '../i18n/kn.js';
import type { TranslationDictionary } from '../i18n/types.js';

interface PrefRecord {
  id: 'user_prefs';
  locale: Locale;
  contrast: ContrastMode;
  updatedAt: string;
}

async function persistPrefsToDexie(record: PrefRecord): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const { default: Dexie } = await import('dexie');
  const db = new Dexie('nirmaan_nexus_phase1_prefs');
  db.version(1).stores({ prefs: 'id' });
  await db.table<PrefRecord, 'user_prefs'>('prefs').put(record);
  db.close();
}

const LOCALE_STORAGE_KEY = 'nn_locale';
const CONTRAST_STORAGE_KEY = 'nn_contrast';

function readStoredLocale(): Locale {
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return raw === 'en' ? 'en' : 'kn';
  } catch {
    return 'kn';
  }
}

function readStoredContrast(): ContrastMode {
  try {
    const raw = window.localStorage.getItem(CONTRAST_STORAGE_KEY);
    return raw === 'high' ? 'high' : 'standard';
  } catch {
    return 'standard';
  }
}

interface PreferencesContextValue {
  locale: Locale;
  contrast: ContrastMode;
  isOnline: boolean;
  t: TranslationDictionary;
  setLocale: (next: Locale) => void;
  toggleContrast: () => void;
  hydrateFromUserPreferences: (preferredLocale: Locale, highContrastPref?: boolean) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => readStoredLocale());
  const [contrast, setContrastState] = useState<ContrastMode>(() => readStoredContrast());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  // Sync DOM attributes & localStorage whenever preferences change
  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage quota restrictions
    }
  }, [locale]);

  useEffect(() => {
    if (contrast === 'high') {
      document.documentElement.setAttribute('data-contrast', 'high');
    } else {
      document.documentElement.removeAttribute('data-contrast');
    }
    try {
      window.localStorage.setItem(CONTRAST_STORAGE_KEY, contrast);
    } catch {
      // Ignore storage quota restrictions
    }
  }, [contrast]);

  // Mirror preference snapshot into Dexie IndexedDB foundation asynchronously (off initial bundle)
  useEffect(() => {
    void persistPrefsToDexie({
      id: 'user_prefs',
      locale,
      contrast,
      updatedAt: new Date().toISOString(),
    }).catch(() => undefined);
  }, [locale, contrast]);

  // Real online/offline connectivity listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const toggleContrast = useCallback(() => {
    setContrastState((prev) => (prev === 'high' ? 'standard' : 'high'));
  }, []);

  const hydrateFromUserPreferences = useCallback(
    (preferredLocale: Locale, highContrastPref?: boolean) => {
      try {
        if (!window.localStorage.getItem(LOCALE_STORAGE_KEY)) {
          setLocaleState(preferredLocale);
        }
        if (highContrastPref !== undefined && !window.localStorage.getItem(CONTRAST_STORAGE_KEY)) {
          setContrastState(highContrastPref ? 'high' : 'standard');
        }
      } catch {
        setLocaleState(preferredLocale);
      }
    },
    [],
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      locale,
      contrast,
      isOnline,
      t: locale === 'kn' ? kn : en,
      setLocale,
      toggleContrast,
      hydrateFromUserPreferences,
    }),
    [locale, contrast, isOnline, setLocale, toggleContrast, hydrateFromUserPreferences],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
