import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { KeyRound, LogOut, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  Button,
  InputField,
  LoadingState,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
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

  const loadPasskeys = useCallback(async () => {
    setLoading(true);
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
  }, [locale]);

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
        <div className="border-b border-[rgba(198,164,119,0.24)] pb-5">
          <h1 className="font-display text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಪಾಸ್‌ಕೀ ಮತ್ತು ರಿಕವರಿ ಭದ್ರತೆ' : 'Passkeys & Recovery Security'}
          </h1>
          <p className="mt-2 text-[15px] text-[#b9babd]">
            {user?.displayName} · {user?.email ?? ''}
          </p>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[#ff9393]"
          >
            {errorMessage}
          </div>
        ) : null}

        {loading || !data ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SurfaceCard elevated>
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ನೋಂದಾಯಿತ ಪಾಸ್‌ಕೀಗಳು' : 'Enrolled Passkeys'}
                </h2>
                <p className="text-sm text-[#929395]">
                  {locale === 'kn'
                    ? `${activePasskeysCount} ಸಕ್ರಿಯವಾಗಿದೆ`
                    : `${activePasskeysCount} active`}
                </p>
              </div>
              <ul className="divide-y divide-[rgba(241,237,230,0.1)] pt-4">
                {data.credentials.map((cred) => (
                  <li
                    key={cred.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#F1EDE6]">{cred.friendlyName}</p>
                      <p className="text-xs text-[#929395]">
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
                          disabled={busy || !isOnline}
                          onClick={() => void handleRevokePasskey(cred.id)}
                        >
                          {locale === 'kn' ? 'ರದ್ದುಮಾಡಿ' : 'Revoke'}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>

              <div className="mt-4 space-y-3 border-t border-[rgba(241,237,230,0.12)] pt-4">
                <InputField
                  label={locale === 'kn' ? 'ಹೊಸ ಪಾಸ್‌ಕೀ ಹೆಸರು' : 'New passkey label'}
                  placeholder={locale === 'kn' ? 'ಕಚೇರಿ ಫೋನ್' : 'Backup Office Device'}
                  value={friendlyName}
                  onChange={(e) => setFriendlyName(e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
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
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳು ಮತ್ತು ಸೆಷನ್‌ಗಳು' : 'Recovery Codes & Sessions'}
                </h2>
                <p className="text-sm text-[#929395]">
                  {locale === 'kn'
                    ? `${data.recoveryCodesRemaining} ಬಳಸದ ಕೋಡ್‌ಗಳು ಬಾಕಿ ಇವೆ`
                    : `${data.recoveryCodesRemaining} unused codes remaining`}
                </p>
              </div>
              <div className="space-y-4 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  loading={busy}
                  disabled={!isOnline}
                  onClick={() => void handleRegenerateCodes()}
                  leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'ಹೊಸ 8 ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ರಚಿಸಿ' : 'Rotate 8 Recovery Codes'}
                </Button>

                {newRecoveryCodes ? (
                  <ul className="grid grid-cols-2 gap-2 rounded-[6px] border border-[#C6A477] bg-[#101113] p-3">
                    {newRecoveryCodes.map((c) => (
                      <li key={c} className="font-mono text-xs text-[#F1EDE6]">
                        {c}
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="border-t border-[rgba(241,237,230,0.12)] pt-4">
                  <Button
                    type="button"
                    variant="danger"
                    className="w-full"
                    loading={busy}
                    disabled={!isOnline}
                    onClick={() => void handleLogoutAll()}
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
    </AuthenticatedShell>
  );
}
