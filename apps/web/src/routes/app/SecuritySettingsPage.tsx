import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { Copy, KeyRound, LogOut, Plus, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  InputField,
  LoadingState,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { apiRequest, ClientApiError, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';

const passkeysListSchema = z.object({
  credentials: z.array(
    z.object({
      id: z.string(),
      friendlyName: z.string(),
      deviceType: z.string(),
      backedUp: z.boolean(),
      lastUsedAt: z.string().nullable(),
      revokedAt: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  recoveryCodesRemaining: z.number(),
});

const okVerifySchema = z.object({ verified: z.boolean() }).passthrough();
const addVerifySchema = z.object({ credentialId: z.string() });
const revokeSchema = z.object({ revoked: z.boolean() });
const regenerateSchema = z.object({ recoveryCodes: z.array(z.string()) });
const logoutAllSchema = z.object({ loggedOutAll: z.boolean() });

export default function SecuritySettingsPage() {
  const { user, csrfToken, refreshAuth, logout } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<z.infer<typeof passkeysListSchema> | null>(null);
  const [friendlyName, setFriendlyName] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newRecoveryCodes, setNewRecoveryCodes] = useState<string[] | null>(null);
  const [confirmRevokeCred, setConfirmRevokeCred] = useState<{
    id: string;
    friendlyName: string;
  } | null>(null);
  const [confirmRotateCodesOpen, setConfirmRotateCodesOpen] = useState(false);
  const [confirmLogoutAllOpen, setConfirmLogoutAllOpen] = useState(false);

  const loadPasskeys = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiRequest('/api/v1/auth/passkeys', passkeysListSchema);
      setData(res.data);
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'Unable to load passkey inventory.',
          'ಪಾಸ್‌ಕೀ ಪಟ್ಟಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    // Passkeys & recovery codes are platform-admin only (see /app/admin/security).
    if (!user?.isPlatformAdmin) {
      setLoading(false);
      return;
    }
    let active = true;
    void apiRequest('/api/v1/auth/passkeys', passkeysListSchema)
      .then((res) => {
        if (!active) return;
        setData(res.data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMessage(
          localizeApiError(
            err,
            locale,
            'Unable to load passkey inventory.',
            'ಪಾಸ್‌ಕೀ ಪಟ್ಟಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
          ),
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [locale, user?.isPlatformAdmin]);

  async function performStepUpReauth(): Promise<void> {
    const opts = await apiRequest('/api/v1/auth/reauth/options', webauthnOptionsResponseSchema, {
      method: 'POST',
      body: {},
      csrfToken,
    });
    const assertion = await startAuthentication({
      optionsJSON: opts.data.options as unknown as PublicKeyCredentialRequestOptionsJSON,
    });
    await apiRequest('/api/v1/auth/reauth/verify', okVerifySchema, {
      method: 'POST',
      body: { challengeId: opts.data.challengeId, credential: assertion },
      csrfToken,
    });
    await refreshAuth();
  }

  async function handleAddPasskey() {
    setErrorMessage(null);
    setBusy(true);
    try {
      const opts = await apiRequest(
        '/api/v1/auth/passkeys/add/options',
        webauthnOptionsResponseSchema,
        { method: 'POST', body: {}, csrfToken },
      );
      const attestation = await startRegistration({
        optionsJSON: opts.data.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });
      await apiRequest('/api/v1/auth/passkeys/add/verify', addVerifySchema, {
        method: 'POST',
        body: {
          challengeId: opts.data.challengeId,
          credential: attestation,
          ...(friendlyName.trim() ? { friendlyName: friendlyName.trim() } : {}),
        },
        csrfToken,
      });
      setFriendlyName('');
      pushToast({
        title: locale === 'kn' ? 'ಹೆಚ್ಚುವರಿ ಪಾಸ್‌ಕೀ ನೋಂದಾಯಿಸಲಾಗಿದೆ' : 'Secondary passkey enrolled',
        tone: 'verified',
      });
      await loadPasskeys();
    } catch (err) {
      setErrorMessage(
        localizeApiError(err, locale, 'Failed to enroll passkey.', 'ಪಾಸ್‌ಕೀ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokePasskey(credId: string) {
    setErrorMessage(null);
    setBusy(true);
    try {
      try {
        await apiRequest(
          `/api/v1/auth/passkeys/${encodeURIComponent(credId)}/revoke`,
          revokeSchema,
          {
            method: 'POST',
            body: {},
            csrfToken,
          },
        );
      } catch (err) {
        if (err instanceof ClientApiError && err.code === 'RECENT_AUTH_REQUIRED') {
          await performStepUpReauth();
          await apiRequest(
            `/api/v1/auth/passkeys/${encodeURIComponent(credId)}/revoke`,
            revokeSchema,
            {
              method: 'POST',
              body: {},
              csrfToken,
            },
          );
        } else {
          throw err;
        }
      }
      pushToast({
        title: locale === 'kn' ? 'ಪಾಸ್‌ಕೀ ರದ್ದುಪಡಿಸಲಾಗಿದೆ' : 'Passkey revoked',
        tone: 'verified',
      });
      await loadPasskeys();
    } catch (err) {
      setErrorMessage(
        localizeApiError(err, locale, 'Unable to revoke passkey.', 'ಪಾಸ್‌ಕೀ ರದ್ದುಪಡಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerateCodes() {
    setErrorMessage(null);
    setBusy(true);
    try {
      let res;
      try {
        res = await apiRequest('/api/v1/auth/recovery-codes/regenerate', regenerateSchema, {
          method: 'POST',
          body: {},
          csrfToken,
        });
      } catch (err) {
        if (err instanceof ClientApiError && err.code === 'RECENT_AUTH_REQUIRED') {
          await performStepUpReauth();
          res = await apiRequest('/api/v1/auth/recovery-codes/regenerate', regenerateSchema, {
            method: 'POST',
            body: {},
            csrfToken,
          });
        } else {
          throw err;
        }
      }
      setNewRecoveryCodes(res.data.recoveryCodes);
      await loadPasskeys();
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'Unable to regenerate recovery codes.',
          'ಹೊಸ ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleLogoutAll() {
    setBusy(true);
    try {
      await apiRequest('/api/v1/auth/logout-all', logoutAllSchema, {
        method: 'POST',
        body: {},
        csrfToken,
      });
      await logout();
      void navigate('/login', { replace: true });
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'Unable to revoke active sessions.',
          'ಎಲ್ಲಾ ಸಾಧನಗಳಿಂದ ಸೈನ್ ಔಟ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
      setBusy(false);
    }
  }

  const activePasskeysCount = data?.credentials.filter((c) => !c.revokedAt).length ?? 0;
  const identitySubtitle =
    [user?.displayName, user?.email].filter(Boolean).join(' · ') ||
    (locale === 'kn' ? 'ಸೈನ್ ಇನ್ ಮಾಡಿದ ಖಾತೆ' : 'Signed-in account');

  async function handleCopyCodes() {
    if (!newRecoveryCodes || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(newRecoveryCodes.join('\n'));
      pushToast({
        title: 'Recovery codes copied',
        titleKn: 'ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
    } catch {
      pushToast({
        title: 'Unable to copy codes automatically',
        titleKn: 'ಕೋಡ್‌ಗಳನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ನಕಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        tone: 'attention',
      });
    }
  }

  if (!user?.isPlatformAdmin) {
    return (
      <AuthenticatedShell
        roleLabel={locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings'}
        navItems={[
          {
            to: '/app',
            label: t.auth.openWorkspace,
            icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
            end: true,
          },
          {
            to: '/app/profile',
            label: locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
            icon: <KeyRound className="h-5 w-5" aria-hidden="true" />,
            end: true,
          },
        ]}
      >
        <SurfaceCard elevated>
          <h1 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings'}
          </h1>
          <p className="mt-2 text-sm text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ಪಾಸ್‌ಕೀ ಮತ್ತು ರಿಕವರಿ ಸೆಟ್ಟಿಂಗ್ಸ್ ವೇದಿಕೆ ನಿರ್ವಾಹಕರಿಗೆ ಮಾತ್ರ. ನಿಮ್ಮ ಖಾತೆ ಮತ್ತು ಆದ್ಯತೆಗಳನ್ನು ಇಲ್ಲಿ ನಿರ್ವಹಿಸಿ.'
              : 'Passkey and recovery settings are restricted to platform administrators. Manage your account and preferences in Profile & Settings.'}
          </p>
          <Link
            to="/app/profile"
            className="mt-4 inline-flex min-h-[48px] items-center rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold text-[#FAF7F2] hover:bg-[#9A3C23]"
          >
            {locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್ ತೆರೆಯಿರಿ' : 'Open Profile & Settings'}
          </Link>
        </SurfaceCard>
      </AuthenticatedShell>
    );
  }

  return (
    <AuthenticatedShell
      roleLabel={locale === 'kn' ? 'ಭದ್ರತೆ ಮತ್ತು ಪಾಸ್‌ಕೀಗಳು' : 'Account Security'}
      navItems={[
        {
          to: '/app',
          label: t.auth.openWorkspace,
          icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
        {
          to: '/app/security',
          label: locale === 'kn' ? 'ಭದ್ರತೆ' : 'Security',
          icon: <KeyRound className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <ContextualPageHeader
          eyebrow={locale === 'kn' ? 'ಖಾತೆ ಭದ್ರತೆ' : 'Account Security'}
          title={locale === 'kn' ? 'ಪಾಸ್‌ಕೀ ಮತ್ತು ರಿಕವರಿ ಭದ್ರತೆ' : 'Passkeys & Recovery Security'}
          subtitle={identitySubtitle}
          imageSrc="/images/sunlit/courtyard-living.webp"
        />

        {!isOnline ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-[8px] border border-[#C68B3C] bg-[rgba(198,139,60,0.14)] p-3.5 text-sm text-[var(--gh-ink)]"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gh-ink-soft)]" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? 'ನೀವು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿದ್ದೀರಿ. ಪಾಸ್‌ಕೀ ಸೇರಿಸಲು, ರದ್ದುಪಡಿಸಲು ಅಥವಾ ರಿಕವರಿ ಕೋಡ್ ಬದಲಾಯಿಸಲು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ.'
                : 'You are offline. Enrolling or revoking passkeys, rotating recovery codes, and signing out all devices require an internet connection.'}
            </span>
          </div>
        ) : null}

        {errorMessage && data ? (
          <div
            role="alert"
            className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--nn-status-critical)]"
          >
            {errorMessage}
          </div>
        ) : null}

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : !data ? (
          <ErrorState
            title={locale === 'kn' ? 'ಭದ್ರತಾ ವಿವರಗಳು ಲೋಡ್ ಆಗಲಿಲ್ಲ' : 'Unable to load security settings'}
            description={
              errorMessage ??
              (locale === 'kn'
                ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸಂಪರ್ಕವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
                : 'Please check your connection and try again.')
            }
            retryLabel={locale === 'kn' ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}
            onRetry={() => void loadPasskeys()}
          />
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SurfaceCard elevated>
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ನೋಂದಾಯಿತ ಪಾಸ್‌ಕೀಗಳು' : 'Enrolled Passkeys'}
                </h2>
                <p className="text-sm text-[var(--gh-ink-soft)]">
                  {locale === 'kn'
                    ? `${activePasskeysCount} ಸಕ್ರಿಯವಾಗಿದೆ`
                    : `${activePasskeysCount} active`}
                </p>
              </div>
              {data.credentials.length === 0 ? (
                <div className="pt-4">
                  <EmptyState
                    title={locale === 'kn' ? 'ಯಾವುದೇ ಪಾಸ್‌ಕೀ ಇಲ್ಲ' : 'No passkeys enrolled'}
                    description={
                      locale === 'kn'
                        ? 'ಬೆರಳಚ್ಚು ಅಥವಾ ಸಾಧನದ ಸ್ಕ್ರೀನ್-ಲಾಕ್ ಮೂಲಕ ತ್ವರಿತ ಪ್ರವೇಶಕ್ಕಾಗಿ ಕೆಳಗೆ ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ.'
                        : 'Add a passkey below for fast, phishing-resistant sign-in with your device biometrics or screen lock.'
                    }
                  />
                </div>
              ) : (
                <ul className="divide-y divide-[var(--gh-hairline)] pt-4">
                  {data.credentials.map((cred) => (
                    <li
                      key={cred.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[var(--gh-ink)]">
                          {cred.friendlyName}
                        </p>
                        <p className="text-xs text-[var(--gh-ink-soft)]">
                          {cred.deviceType === 'multiDevice'
                            ? locale === 'kn'
                              ? 'ಬಹು-ಸಾಧನ'
                              : 'Multi-device'
                            : locale === 'kn'
                              ? 'ಏಕ ಸಾಧನ'
                              : 'Single-device'}{' '}
                          ·{' '}
                          {cred.backedUp
                            ? locale === 'kn'
                              ? 'ಸಿಂಕ್ ಆಗಿದೆ'
                              : 'Synced'
                            : locale === 'kn'
                              ? 'ಸಾಧನಕ್ಕೆ ಸೀಮಿತ'
                              : 'Device-bound'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusIndicator
                          tone={cred.revokedAt ? 'critical' : 'verified'}
                          label={
                            cred.revokedAt
                              ? locale === 'kn'
                                ? 'ರದ್ದುಗೊಂಡಿದೆ'
                                : 'Revoked'
                              : locale === 'kn'
                                ? 'ಸಕ್ರಿಯ'
                                : 'Active'
                          }
                        />
                        {!cred.revokedAt && activePasskeysCount > 1 ? (
                          <Button
                            type="button"
                            size="md"
                            variant="ghost"
                            className="min-h-[48px]"
                            disabled={busy || !isOnline}
                            onClick={() =>
                              setConfirmRevokeCred({
                                id: cred.id,
                                friendlyName: cred.friendlyName,
                              })
                            }
                          >
                            {locale === 'kn' ? 'ರದ್ದುಮಾಡಿ' : 'Revoke'}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-4 space-y-3 border-t border-[var(--gh-hairline)] pt-4">
                <InputField
                  label={locale === 'kn' ? 'ಹೊಸ ಪಾಸ್‌ಕೀ ಹೆಸರು' : 'New passkey label'}
                  placeholder={locale === 'kn' ? 'ಕಚೇರಿ ಫೋನ್' : 'Backup Office Device'}
                  value={friendlyName}
                  onChange={(e) => setFriendlyName(e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-[48px] w-full sm:w-auto"
                  loading={busy}
                  disabled={!isOnline}
                  onClick={() => void handleAddPasskey()}
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'ಹೆಚ್ಚುವರಿ ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ' : 'Add Secondary Passkey'}
                </Button>
              </div>
            </SurfaceCard>

            <SurfaceCard elevated>
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳು ಮತ್ತು ಸೆಷನ್‌ಗಳು' : 'Recovery Codes & Sessions'}
                </h2>
                <p className="text-sm text-[var(--gh-ink-soft)]">
                  {locale === 'kn'
                    ? `${data.recoveryCodesRemaining} ಬಳಸದ ಕೋಡ್‌ಗಳು ಬಾಕಿ ಇವೆ`
                    : `${data.recoveryCodesRemaining} unused codes remaining`}
                </p>
              </div>
              <div className="space-y-4 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-[48px] w-full"
                  loading={busy}
                  disabled={!isOnline}
                  onClick={() => setConfirmRotateCodesOpen(true)}
                  leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'ಹೊಸ 8 ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ರಚಿಸಿ' : 'Rotate 8 Recovery Codes'}
                </Button>

                {newRecoveryCodes ? (
                  <div className="space-y-3 rounded-[8px] border border-[var(--gh-accent)] bg-[var(--gh-bg)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[var(--gh-accent)]">
                        {locale === 'kn'
                          ? 'ಈ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಸಿ — ಇವು ಒಮ್ಮೆ ಮಾತ್ರ ಕಾಣಿಸುತ್ತವೆ.'
                          : 'Save these codes safely — they are shown only once.'}
                      </p>
                      <Button
                        type="button"
                        size="md"
                        variant="ghost"
                        className="min-h-[44px]"
                        onClick={() => void handleCopyCodes()}
                        leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                      >
                        {locale === 'kn' ? 'ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಿ' : 'Copy all'}
                      </Button>
                    </div>
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {newRecoveryCodes.map((c) => (
                        <li
                          key={c}
                          className="rounded border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-ink)]"
                        >
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="border-t border-[var(--gh-hairline)] pt-4">
                  <Button
                    type="button"
                    variant="danger"
                    className="min-h-[48px] w-full"
                    loading={busy}
                    disabled={!isOnline}
                    onClick={() => setConfirmLogoutAllOpen(true)}
                    leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
                  >
                    {locale === 'kn' ? 'ಎಲ್ಲಾ ಸಾಧನಗಳಿಂದ ಸೈನ್ ಔಟ್ ಮಾಡಿ' : 'Sign Out All Devices'}
                  </Button>
                </div>
              </div>
            </SurfaceCard>
          </div>
        )}
      </div>

      <Dialog
        open={confirmRevokeCred !== null}
        onClose={() => setConfirmRevokeCred(null)}
        title={locale === 'kn' ? 'ಪಾಸ್‌ಕೀ ರದ್ದುಪಡಿಸಬೇಕೇ?' : 'Revoke this passkey?'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              className="min-h-[48px]"
              onClick={() => setConfirmRevokeCred(null)}
            >
              {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-[48px]"
              loading={busy}
              onClick={() => {
                if (!confirmRevokeCred) return;
                const id = confirmRevokeCred.id;
                setConfirmRevokeCred(null);
                void handleRevokePasskey(id);
              }}
            >
              {locale === 'kn' ? 'ಹೌದು, ರದ್ದುಮಾಡಿ' : 'Yes, Revoke Passkey'}
            </Button>
          </>
        }
      >
        <p>
          {locale === 'kn'
            ? `"${confirmRevokeCred?.friendlyName ?? ''}" ಪಾಸ್‌ಕೀಯನ್ನು ರದ್ದುಪಡಿಸಿದ ನಂತರ ಅದನ್ನು ಸೈನ್ ಇನ್ ಮಾಡಲು ಬಳಸಲು ಸಾಧ್ಯವಾಗುವುದಿಲ್ಲ.`
            : `Once "${confirmRevokeCred?.friendlyName ?? ''}" is revoked, it can no longer be used to sign in to your account.`}
        </p>
      </Dialog>

      <Dialog
        open={confirmRotateCodesOpen}
        onClose={() => setConfirmRotateCodesOpen(false)}
        title={locale === 'kn' ? 'ಹೊಸ ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ರಚಿಸಬೇಕೇ?' : 'Rotate recovery codes?'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              className="min-h-[48px]"
              onClick={() => setConfirmRotateCodesOpen(false)}
            >
              {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="min-h-[48px]"
              loading={busy}
              onClick={() => {
                setConfirmRotateCodesOpen(false);
                void handleRegenerateCodes();
              }}
            >
              {locale === 'kn' ? 'ಹೌದು, ಹೊಸ ಕೋಡ್ ರಚಿಸಿ' : 'Generate New Codes'}
            </Button>
          </>
        }
      >
        <p>
          {locale === 'kn'
            ? 'ಹೊಸ 8 ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ರಚಿಸಿದರೆ, ಹಿಂದೆ ಉಳಿಸಿದ್ದ ಎಲ್ಲಾ ಬಳಸದ ಕೋಡ್‌ಗಳು ತಕ್ಷಣವೇ ಅಮಾನ್ಯವಾಗುತ್ತವೆ.'
            : 'Generating 8 new recovery codes will immediately invalidate any previously unused recovery codes.'}
        </p>
      </Dialog>

      <Dialog
        open={confirmLogoutAllOpen}
        onClose={() => setConfirmLogoutAllOpen(false)}
        title={locale === 'kn' ? 'ಎಲ್ಲಾ ಸಾಧನಗಳಿಂದ ಸೈನ್ ಔಟ್ ಮಾಡಬೇಕೇ?' : 'Sign out from all devices?'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              className="min-h-[48px]"
              onClick={() => setConfirmLogoutAllOpen(false)}
            >
              {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-[48px]"
              loading={busy}
              onClick={() => {
                setConfirmLogoutAllOpen(false);
                void handleLogoutAll();
              }}
            >
              {locale === 'kn' ? 'ಎಲ್ಲಾ ಸಾಧನಗಳಿಂದ ಸೈನ್ ಔಟ್' : 'Sign Out All Devices'}
            </Button>
          </>
        }
      >
        <p>
          {locale === 'kn'
            ? 'ಈ ಸಾಧನವನ್ನೂ ಒಳಗೊಂಡು ಎಲ್ಲಾ ಫೋನ್‌ಗಳು ಮತ್ತು ಬ್ರೌಸರ್‌ಗಳಲ್ಲಿರುವ ಸಕ್ರಿಯ ಸೆಷನ್‌ಗಳು ಕೊನೆಗೊಳ್ಳುತ್ತವೆ.'
            : 'This will end active sessions across every phone and browser, including this device.'}
        </p>
      </Dialog>
    </AuthenticatedShell>
  );
}
