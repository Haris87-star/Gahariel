import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Button, InputField, LoadingState, StatusIndicator } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { apiRequest, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthPageShell } from './AuthPageShell.js';

const recoveryRedeemResponseSchema = z.object({
  recovered: z.boolean(),
  requiresPasskeyEnrollment: z.boolean(),
});

const addPasskeyVerifySchema = z.object({
  credentialId: z.string(),
});

const resetTokenPreviewSchema = z.object({
  valid: z.boolean(),
  displayName: z.string(),
  contactLabel: z.string(),
  expiresAt: z.string(),
});

const resetTokenConfirmSchema = z.object({
  authenticated: z.boolean(),
  passwordSet: z.boolean(),
  csrfToken: z.string(),
  activeTenantId: z.string().nullable(),
  redirectTo: z.string().optional(),
});

export default function RecoverPage() {
  const { locale, isOnline, t } = usePreferences();
  const { csrfToken, refreshAuth } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const resetToken = (searchParams.get('token') ?? '').trim();

  // WhatsApp / single-use reset link state
  const [loadingToken, setLoadingToken] = useState(Boolean(resetToken));
  const [tokenInfo, setTokenInfo] = useState<z.infer<typeof resetTokenPreviewSchema> | null>(null);
  const [tokenLoadError, setTokenLoadError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Legacy passkey recovery code state
  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [step, setStep] = useState<'redeem' | 'enroll'>('redeem');
  const [activeCsrf, setActiveCsrf] = useState<string | null>(csrfToken);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!resetToken) {
      setLoadingToken(false);
      return;
    }
    let active = true;
    void apiRequest(
      `/api/v1/auth/password/reset-token/${encodeURIComponent(resetToken)}`,
      resetTokenPreviewSchema,
    )
      .then((res) => {
        if (!active) return;
        setTokenInfo(res.data);
        setLoadingToken(false);
      })
      .catch((err) => {
        if (!active) return;
        setTokenLoadError(
          localizeApiError(
            err,
            locale,
            'This password reset link is invalid, expired, or has already been used.',
            'ಈ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ಅಮಾನ್ಯವಾಗಿದೆ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ.',
          ),
        );
        setLoadingToken(false);
      });
    return () => {
      active = false;
    };
  }, [resetToken, locale]);

  async function handleCompleteTokenReset(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    if (newPassword.length < 8) {
      setErrorMessage(
        locale === 'kn'
          ? 'ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು.'
          : 'Password must be at least 8 characters long.',
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage(locale === 'kn' ? 'ಪಾಸ್‌ವರ್ಡ್‌ಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.' : 'Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest('/api/v1/auth/password/reset', resetTokenConfirmSchema, {
        method: 'POST',
        body: { token: resetToken, newPassword },
      });
      await refreshAuth();
      void navigate(res.data.redirectTo || '/app', { replace: true });
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'Unable to reset password with this link.',
          'ಈ ಲಿಂಕ್ ಮೂಲಕ ಪಾಸ್‌ವರ್ಡ್ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRedeem(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      await apiRequest('/api/v1/auth/recovery/redeem', recoveryRedeemResponseSchema, {
        method: 'POST',
        body: {
          email: email.trim(),
          recoveryCode: recoveryCode.trim(),
        },
      });
      const updated = await refreshAuth();
      setActiveCsrf(updated?.csrfToken ?? null);
      setStep('enroll');
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'Unable to verify recovery code.',
          'ರಿಕವರಿ ಕೋಡ್ ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEnrollReplacementPasskey() {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const optsRes = await apiRequest(
        '/api/v1/auth/passkeys/add/options',
        webauthnOptionsResponseSchema,
        {
          method: 'POST',
          body: {},
          csrfToken: activeCsrf ?? csrfToken,
        },
      );

      const attestation = await startRegistration({
        optionsJSON: optsRes.data.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });

      await apiRequest('/api/v1/auth/passkeys/add/verify', addPasskeyVerifySchema, {
        method: 'POST',
        body: {
          challengeId: optsRes.data.challengeId,
          credential: attestation,
          friendlyName: 'Replacement Passkey',
        },
        csrfToken: activeCsrf ?? csrfToken,
      });

      await refreshAuth();
      void navigate('/app/security', { replace: true });
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'Unable to register replacement passkey.',
          'ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (resetToken) {
    return (
      <AuthPageShell
        purpose="recover"
        title={locale === 'kn' ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಿ' : 'Set New Password'}
        subtitle={
          locale === 'kn'
            ? 'ನಿಮ್ಮ ಗುತ್ತಿಗೆದಾರರು ಕಳುಹಿಸಿದ ಏಕ-ಬಳಕೆಯ ಲಿಂಕ್ ಮೂಲಕ ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಉಳಿಸಿ.'
            : 'Use your one-time password reset link to save a new password and sign in.'
        }
        footer={
          <Link to="/login" className="text-[var(--gh-accent)] underline-offset-4 hover:underline">
            {t.auth.signIn}
          </Link>
        }
      >
        {loadingToken ? (
          <LoadingState
            label={locale === 'kn' ? 'ಲಿಂಕ್ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ' : 'Verifying reset link'}
          />
        ) : tokenLoadError || !tokenInfo ? (
          <div className="space-y-4">
            <StatusIndicator
              tone="critical"
              label={tokenLoadError ?? (locale === 'kn' ? 'ಅಮಾನ್ಯ ಲಿಂಕ್' : 'Invalid link')}
            />
            <Link to="/login" className="inline-block text-sm text-[var(--gh-accent)] underline">
              {t.auth.signIn}
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleCompleteTokenReset(e)} className="space-y-4" noValidate>
            <div className="rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] p-3.5 text-sm">
              <p className="font-semibold text-[var(--gh-ink)]">{tokenInfo.displayName}</p>
              <p className="mt-0.5 text-xs text-[var(--gh-ink-soft)]">{tokenInfo.contactLabel}</p>
            </div>

            <div className="relative">
              <InputField
                label={locale === 'kn' ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್' : 'New password'}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={locale === 'kn' ? 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು' : 'Minimum 8 characters'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <button
                type="button"
                aria-label={
                  showPassword
                    ? locale === 'kn'
                      ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ'
                      : 'Hide password'
                    : locale === 'kn'
                      ? 'ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ'
                      : 'Show password'
                }
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-[34px] flex h-10 w-10 items-center justify-center rounded-[6px] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>

            <InputField
              label={locale === 'kn' ? 'ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ' : 'Confirm password'}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
              >
                {errorMessage}
              </div>
            ) : null}

            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={submitting}
              disabled={!isOnline}
              leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಪಾಸ್‌ವರ್ಡ್ ಉಳಿಸಿ ಮತ್ತು ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Save Password & Sign In'}
            </Button>
          </form>
        )}
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      purpose="recover"
      title={t.auth.recoverLink}
      subtitle={
        step === 'redeem'
          ? locale === 'kn'
            ? 'ನಿಮ್ಮ ಪಾಸ್‌ಕೀ ಸಾಧನ ಲಭ್ಯವಿಲ್ಲದಿದ್ದರೆ ಉಳಿಸಿಟ್ಟ ಏಕ-ಬಳಕೆಯ ರಿಕವರಿ ಕೋಡ್ ನಮೂದಿಸಿ.'
            : 'Use one of your stored single-use recovery codes when your passkey device is unavailable.'
          : locale === 'kn'
            ? 'ಖಾತೆ ಮರುಸ್ಥಾಪನೆಯಾಗಿದೆ. ಮುಂದುವರಿಯುವ ಮೊದಲು ಹೊಸ ಸಾಧನ ಪಾಸ್‌ಕೀ ನೋಂದಾಯಿಸಿ.'
            : 'Account access restored. Enroll a replacement passkey on this device to continue.'
      }
      footer={
        <Link to="/login" className="text-[var(--gh-accent)] underline-offset-4 hover:underline">
          {t.auth.signIn}
        </Link>
      }
    >
      {step === 'redeem' ? (
        <form onSubmit={(e) => void handleRedeem(e)} className="space-y-4" noValidate>
          <InputField
            label={locale === 'kn' ? 'ಇಮೇಲ್ ವಿಳಾಸ' : 'Email address'}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <InputField
            label={locale === 'kn' ? 'ಏಕ-ಬಳಕೆಯ ರಿಕವರಿ ಕೋಡ್' : 'Single-use recovery code'}
            placeholder="ABCD-1234-EFGH-5678"
            className="font-mono uppercase tracking-wider"
            value={recoveryCode}
            onChange={(e) => setRecoveryCode(e.target.value)}
            required
          />

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
            >
              {errorMessage}
            </div>
          ) : null}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={submitting}
            disabled={!isOnline}
          >
            {locale === 'kn' ? 'ಕೋಡ್ ದೃಢೀಕರಿಸಿ' : 'Verify Recovery Code'}
          </Button>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-[6px] border border-[#3D7A5A] bg-[rgba(61,122,90,0.16)] p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#1E6B47]" aria-hidden="true" />
            <p className="text-sm text-[var(--gh-ink)]">
              {locale === 'kn'
                ? 'ಈ ರಿಕವರಿ ಕೋಡ್ ಈಗ ಬಳಸಲ್ಪಟ್ಟಿದೆ ಮತ್ತು ಮರುಬಳಕೆ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಹೊಸ ಪಾಸ್‌ಕೀ ನೋಂದಾಯಿಸಿ.'
                : 'This recovery code has been permanently consumed. Enroll a replacement passkey now.'}
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
            >
              {errorMessage}
            </div>
          ) : null}

          <Button
            type="button"
            size="lg"
            className="w-full"
            loading={submitting}
            disabled={!isOnline}
            onClick={() => {
              void handleEnrollReplacementPasskey();
            }}
            leftIcon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ಹೊಸ ಪಾಸ್‌ಕೀ ನೋಂದಾಯಿಸಿ' : 'Enroll Replacement Passkey'}
          </Button>
        </div>
      )}
    </AuthPageShell>
  );
}
