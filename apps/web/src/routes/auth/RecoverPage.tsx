import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { Button, InputField } from '@gahariel/ui';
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

export default function RecoverPage() {
  const { locale, isOnline, t } = usePreferences();
  const { csrfToken, refreshAuth } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [step, setStep] = useState<'redeem' | 'enroll'>('redeem');
  const [activeCsrf, setActiveCsrf] = useState<string | null>(csrfToken);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
