import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { Check, Copy, KeyRound, ShieldAlert } from 'lucide-react';
import { Button, InputField, LoadingState } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { apiRequest, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthPageShell } from './AuthPageShell.js';

const registerVerifySchema = z.object({
  userId: z.string(),
  activeTenantId: z.string().nullable(),
  recoveryCodes: z.array(z.string()),
});

export default function RegisterPage() {
  const { locale, contrast, isOnline, t } = usePreferences();
  const { loading, authenticated, registrationMode, refreshAuth } = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessCity, setBusinessCity] = useState('Bengaluru');
  const [testerAccessCode, setTesterAccessCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  if (loading) {
    return (
      <AuthPageShell title={t.auth.register}>
        <LoadingState label={t.statusPage.loadingLabel} />
      </AuthPageShell>
    );
  }

  if (authenticated && !recoveryCodes) {
    return <Navigate to="/app" replace />;
  }

  async function handleCopyCodes() {
    if (!recoveryCodes) return;
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopiedCodes(true);
    } catch {
      setCopiedCodes(false);
    }
  }

  async function handleRegister(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (displayName.trim().length < 2) {
      setErrorMessage(
        locale === 'kn'
          ? 'ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.'
          : 'Enter your name (at least 2 characters).',
      );
      return;
    }

    if (!email.includes('@')) {
      setErrorMessage(
        locale === 'kn' ? 'ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.' : 'Enter a valid email address.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const optsRes = await apiRequest(
        '/api/v1/auth/register/options',
        webauthnOptionsResponseSchema,
        {
          method: 'POST',
          body: {
            email: email.trim(),
            displayName: displayName.trim(),
            preferredLocale: locale,
            highContrastPref: contrast === 'high',
            ...(businessName.trim() ? { businessName: businessName.trim() } : {}),
            ...(businessName.trim() && businessCity.trim()
              ? { businessCity: businessCity.trim() }
              : {}),
            ...(testerAccessCode.trim() ? { testerAccessCode: testerAccessCode.trim() } : {}),
          },
        },
      );

      const attestation = await startRegistration({
        optionsJSON: optsRes.data.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });

      const verifyRes = await apiRequest('/api/v1/auth/register/verify', registerVerifySchema, {
        method: 'POST',
        body: {
          challengeId: optsRes.data.challengeId,
          credential: attestation,
          friendlyName: 'Primary Device Passkey',
        },
      });

      setRecoveryCodes(verifyRes.data.recoveryCodes);
      await refreshAuth();
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setErrorMessage(
          locale === 'kn'
            ? 'ಪಾಸ್‌ಕೀ ರಚನೆಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ ಅಥವಾ ಸಾಧನವು ಬೆಂಬಲಿಸುವುದಿಲ್ಲ.'
            : 'Passkey creation was cancelled or not completed on this device.',
        );
      } else {
        setErrorMessage(
          localizeApiError(
            err,
            locale,
            'Unable to create account. Please verify your details and try again.',
            'ಖಾತೆ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (recoveryCodes) {
    return (
      <AuthPageShell
        title={locale === 'kn' ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಸಿ' : 'Save Your Recovery Codes'}
        subtitle={
          locale === 'kn'
            ? 'ನಿಮ್ಮ ಸಾಧನ ಕಳೆದುಹೋದರೆ ಖಾತೆಯನ್ನು ಮರುಪಡೆಯಲು ಈ 8 ಏಕ-ಬಳಕೆಯ ಕೋಡ್‌ಗಳನ್ನು ಒಮ್ಮೆ ಮಾತ್ರ ತೋರಿಸಲಾಗುತ್ತದೆ.'
            : 'These 8 single-use recovery codes are shown once. Store them offline to recover access if you lose your passkey device.'
        }
      >
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-[6px] border border-[#C68B3C] bg-[rgba(198,139,60,0.14)] p-4">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#f0b65a]" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-[#F1EDE6]">
              {locale === 'kn'
                ? 'ಸರ್ವರ್‌ನಲ್ಲಿ ಮೂಲ ಕೋಡ್‌ಗಳನ್ನು ಸಂಗ್ರಹಿಸಲಾಗುವುದಿಲ್ಲ. ಪುಟವನ್ನು ಬಿಡುವ ಮೊದಲು ಇವುಗಳನ್ನು ನಕಲಿಸಿ ಅಥವಾ ಬರೆದಿಟ್ಟುಕೊಳ್ಳಿ.'
                : 'Plaintext codes are never stored on the server. Copy or write them down before leaving this screen.'}
            </p>
          </div>

          <ul
            aria-label={locale === 'kn' ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳು' : 'Recovery codes'}
            className="grid grid-cols-1 gap-2.5 rounded-[6px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4 sm:grid-cols-2"
          >
            {recoveryCodes.map((code) => (
              <li
                key={code}
                className="rounded-[4px] border border-[rgba(241,237,230,0.12)] bg-[#101113] px-3 py-2 text-center font-mono text-sm tracking-wider text-[#F1EDE6]"
              >
                {code}
              </li>
            ))}
          </ul>

          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => {
              void handleCopyCodes();
            }}
            leftIcon={
              copiedCodes ? (
                <Check className="h-4 w-4 text-[#63c18c]" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )
            }
          >
            {copiedCodes
              ? locale === 'kn'
                ? 'ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಲಾಗಿದೆ'
                : 'Recovery codes copied'
              : locale === 'kn'
                ? 'ಎಲ್ಲಾ ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಿ'
                : 'Copy all recovery codes'}
          </Button>

          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[6px] border border-[rgba(241,237,230,0.18)] bg-[#17181B] px-4 py-3 text-sm text-[#F1EDE6]">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="h-5 w-5 accent-[#C6A477]"
            />
            <span>
              {locale === 'kn'
                ? 'ನಾನು ಈ 8 ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತ ಸ್ಥಳದಲ್ಲಿ ಉಳಿಸಿದ್ದೇನೆ.'
                : 'I have saved these 8 recovery codes in a safe place.'}
            </span>
          </label>

          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={!savedConfirmed}
            onClick={() => {
              void navigate('/app', { replace: true });
            }}
          >
            {t.auth.openWorkspace}
          </Button>
        </div>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      title={t.auth.register}
      subtitle={
        locale === 'kn'
          ? 'ಗುತ್ತಿಗೆದಾರರ ಖಾತೆ ಮತ್ತು ವ್ಯವಹಾರ ಕಾರ್ಯಕ್ಷೇತ್ರವನ್ನು ಪಾಸ್‌ಕೀ ಭದ್ರತೆಯೊಂದಿಗೆ ಪ್ರಾರಂಭಿಸಿ.'
          : 'Create your contractor account and workspace protected by a device passkey.'
      }
      footer={
        <p>
          {locale === 'kn' ? 'ಈಗಾಗಲೇ ಖಾತೆ ಇದೆಯೇ?' : 'Already have an account?'}{' '}
          <Link to="/login" className="text-[#C6A477] underline-offset-4 hover:underline">
            {t.auth.signIn}
          </Link>
        </p>
      }
    >
      {registrationMode === 'disabled' ? (
        <div className="space-y-4 rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-4 text-sm text-[#F1EDE6]">
          <p>
            {locale === 'kn'
              ? 'ಪ್ರಸ್ತುತ ಸಾರ್ವಜನಿಕ ನೋಂದಣಿಯನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಆಹ್ವಾನ ಲಿಂಕ್ ಬಳಸಿ ಸೇರಿ.'
              : 'Public registration is currently disabled. Please join using a workspace invitation link.'}
          </p>
          <Link to="/login" className="inline-block text-[#C6A477] underline">
            {t.auth.signIn}
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void handleRegister(e)} className="space-y-4" noValidate>
          <InputField
            label={locale === 'kn' ? 'ಪೂರ್ಣ ಹೆಸರು' : 'Full name'}
            placeholder={locale === 'kn' ? 'ರಮೇಶ್ ಗೌಡ' : 'Ramesh Gowda'}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />

          <InputField
            label={locale === 'kn' ? 'ಇಮೇಲ್ ವಿಳಾಸ' : 'Email address'}
            type="email"
            autoComplete="email"
            placeholder="ramesh@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಯ ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Business name (optional)'}
              placeholder={locale === 'kn' ? 'ಶ್ರೀ ನಿಲಯ ಕನ್‌ಸ್ಟ್ರಕ್ಷನ್ಸ್' : 'Sri Nilaya Constructions'}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
            />
            <InputField
              label={locale === 'kn' ? 'ನಗರ' : 'City'}
              value={businessCity}
              onChange={(e) => setBusinessCity(e.target.value)}
            />
          </div>

          {registrationMode === 'restricted' ? (
            <InputField
              label={locale === 'kn' ? 'ಪ್ರೈವೇಟ್ ಪ್ರವೇಶ ಕೋಡ್' : 'Private staging access code'}
              type="password"
              helperText={
                locale === 'kn'
                  ? 'ಖಾಸಗಿ ಪರೀಕ್ಷಾ ಪರಿಸರದಲ್ಲಿ ಹೊಸ ಸಂಸ್ಥೆ ರಚಿಸಲು ಪ್ರವೇಶ ಕೋಡ್ ಅಗತ್ಯವಿದೆ.'
                  : 'Required during restricted private staging before joining without an invite.'
              }
              value={testerAccessCode}
              onChange={(e) => setTesterAccessCode(e.target.value)}
              required
            />
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[#ff9393]"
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
            leftIcon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ಪಾಸ್‌ಕೀ ರಚಿಸಿ ಮತ್ತು ಖಾತೆ ತೆರೆಯಿರಿ' : 'Create Account & Enroll Passkey'}
          </Button>
        </form>
      )}
    </AuthPageShell>
  );
}
