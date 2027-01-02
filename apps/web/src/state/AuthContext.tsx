import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AuthMeResponse, MembershipSummary, UserProfile } from '@gahariel/schemas';
import { z } from 'zod';
import { apiRequest, clearApiCache, ClientApiError, fetchAuthMe } from '../lib/apiClient.js';
import { usePreferences } from './PreferencesContext.js';

interface AuthContextValue {
  loading: boolean;
  authenticated: boolean;
  sessionExpired: boolean;
  user: UserProfile | null;
  csrfToken: string | null;
  session: AuthMeResponse['session'];
  activeMembership: MembershipSummary | null;
  memberships: MembershipSummary[];
  registrationMode: AuthMeResponse['registrationMode'];
  authChannels: {
    password?: boolean | undefined;
    passkey: boolean;
    emailOtp: boolean;
    emailRecovery?: boolean | undefined;
    smsOtp: boolean;
    whatsappOtp: boolean;
  };
  refreshAuth: () => Promise<AuthMeResponse | null>;
  logout: () => Promise<void>;
  markSessionExpired: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function clearSharedDeviceLocalData(): Promise<void> {
  // 1. Delete Dexie IndexedDB local stores & partitioned offline outbox databases
  if (typeof indexedDB !== 'undefined') {
    try {
      const { default: Dexie } = await import('dexie');
      await Dexie.delete('nirmaan_nexus_phase1_prefs');
      const { clearAllOfflineOutboxDatabases } = await import('../lib/offlineOutbox.js');
      await clearAllOfflineOutboxDatabases();
      const { clearOfflineVoiceStore } = await import('../voice/offlineVoiceStore.js');
      await clearOfflineVoiceStore();
    } catch {
      // Ignore deletion errors on restricted browsers
    }
  }
  // 2. Purge private/non-shell Cache Storage entries while keeping public app-shell so /login renders offline
  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => !k.startsWith('nn-app-shell-')).map((k) => caches.delete(k)),
      );
    } catch {
      // Ignore cache API errors
    }
  }
  // 3. Clear sessionStorage
  try {
    window.sessionStorage.clear();
  } catch {
    // Ignore
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { hydrateFromUserPreferences } = usePreferences();
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [authData, setAuthData] = useState<AuthMeResponse>({
    authenticated: false,
    user: null,
    csrfToken: null,
    session: null,
    activeMembership: null,
    memberships: [],
    registrationMode: 'restricted',
  });

  const refreshAuth = useCallback(async (): Promise<AuthMeResponse | null> => {
    try {
      const res = await fetchAuthMe();
      if (!res.data.authenticated) {
        clearApiCache();
      }
      setAuthData(res.data);
      if (res.data.authenticated && res.data.user) {
        hydrateFromUserPreferences(res.data.user.preferredLocale, res.data.user.highContrastPref);
      }
      setSessionExpired(false);
      return res.data;
    } catch (err) {
      if (err instanceof ClientApiError && err.status === 401) {
        clearApiCache();
        setSessionExpired(true);
      }
      setAuthData((prev) => ({
        ...prev,
        authenticated: false,
        user: null,
        csrfToken: null,
        session: null,
        activeMembership: null,
        memberships: [],
      }));
      return null;
    } finally {
      setLoading(false);
    }
  }, [hydrateFromUserPreferences]);

  useEffect(() => {
    let active = true;
    void fetchAuthMe()
      .then((res) => {
        if (!active) return;
        setAuthData(res.data);
        if (res.data.authenticated && res.data.user) {
          hydrateFromUserPreferences(res.data.user.preferredLocale, res.data.user.highContrastPref);
        }
        setSessionExpired(false);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ClientApiError && err.status === 401) {
          setSessionExpired(true);
        }
        setAuthData((prev) => ({
          ...prev,
          authenticated: false,
          user: null,
          csrfToken: null,
          session: null,
          activeMembership: null,
          memberships: [],
        }));
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [hydrateFromUserPreferences]);

  const logout = useCallback(async () => {
    try {
      if (authData.csrfToken) {
        await apiRequest('/api/v1/auth/logout', z.object({ loggedOut: z.boolean() }), {
          method: 'POST',
          csrfToken: authData.csrfToken,
        });
      }
    } catch {
      // Best-effort server revocation even if offline
    } finally {
      await clearSharedDeviceLocalData();
      clearApiCache();
      setAuthData((prev) => ({
        ...prev,
        authenticated: false,
        user: null,
        csrfToken: null,
        session: null,
        activeMembership: null,
        memberships: [],
      }));
      setSessionExpired(false);
    }
  }, [authData.csrfToken]);

  const markSessionExpired = useCallback(() => {
    clearApiCache();
    setSessionExpired(true);
    setAuthData((prev) => ({
      ...prev,
      authenticated: false,
      user: null,
      csrfToken: null,
      session: null,
      activeMembership: null,
      memberships: [],
    }));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      authenticated: authData.authenticated,
      sessionExpired,
      user: authData.user,
      csrfToken: authData.csrfToken,
      session: authData.session,
      activeMembership: authData.activeMembership,
      memberships: authData.memberships,
      registrationMode: authData.registrationMode,
      authChannels: authData.authChannels ?? {
        password: true,
        passkey: true,
        emailOtp: false,
        emailRecovery: false,
        smsOtp: false,
        whatsappOtp: false,
      },
      refreshAuth,
      logout,
      markSessionExpired,
    }),
    [loading, authData, sessionExpired, refreshAuth, logout, markSessionExpired],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
