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

export type SunlitTheme = 'day' | 'dusk';

interface PrefRecord {
  id: 'user_prefs';
  locale: Locale;
  contrast: ContrastMode;
  sunlitTheme: SunlitTheme;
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
const SUNLIT_THEME_STORAGE_KEY = 'nn_sunlit_theme';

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

function readStoredSunlitTheme(): SunlitTheme {
  try {
    const raw = window.localStorage.getItem(SUNLIT_THEME_STORAGE_KEY);
    return raw === 'dusk' ? 'dusk' : 'day';
  } catch {
    return 'day';
  }
}

interface PreferencesContextValue {
  locale: Locale;
  contrast: ContrastMode;
  sunlitTheme: SunlitTheme;
  isOnline: boolean;
  t: TranslationDictionary;
  setLocale: (next: Locale) => void;
  toggleContrast: () => void;
  setSunlitTheme: (next: SunlitTheme) => void;
  toggleSunlitTheme: () => void;
  hydrateFromUserPreferences: (preferredLocale: Locale, highContrastPref?: boolean) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => readStoredLocale());
  const [contrast, setContrastState] = useState<ContrastMode>(() => readStoredContrast());
  const [sunlitTheme, setSunlitThemeState] = useState<SunlitTheme>(() => readStoredSunlitTheme());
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

  // Global Sunlit theme (Day default / Warm Dusk) on <html> so shared
  // tokens switch cleanly on every route, not just the landing page.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', sunlitTheme);
    try {
      window.localStorage.setItem(SUNLIT_THEME_STORAGE_KEY, sunlitTheme);
    } catch {
      // Ignore storage quota restrictions
    }
  }, [sunlitTheme]);

  // Mirror preference snapshot into Dexie IndexedDB foundation asynchronously (off initial bundle)
  useEffect(() => {
    void persistPrefsToDexie({
      id: 'user_prefs',
      locale,
      contrast,
      sunlitTheme,
      updatedAt: new Date().toISOString(),
    }).catch(() => undefined);
  }, [locale, contrast, sunlitTheme]);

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

  const setSunlitTheme = useCallback((next: SunlitTheme) => {
    setSunlitThemeState(next);
  }, []);

  const toggleSunlitTheme = useCallback(() => {
    setSunlitThemeState((prev) => (prev === 'dusk' ? 'day' : 'dusk'));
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
      sunlitTheme,
      isOnline,
      t: locale === 'kn' ? kn : en,
      setLocale,
      toggleContrast,
      setSunlitTheme,
      toggleSunlitTheme,
      hydrateFromUserPreferences,
    }),
    [
      locale,
      contrast,
      sunlitTheme,
      isOnline,
      setLocale,
      toggleContrast,
      setSunlitTheme,
      toggleSunlitTheme,
      hydrateFromUserPreferences,
    ],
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
