import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { Check, Copy, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Button, InputField, LoadingState, StatusIndicator } from '@gahariel/ui';
import { z } from 'zod';
import type { FounderBootstrapStatus } from '@gahariel/schemas';
import { localizeApiError } from '../../i18n/errorMessages.js';
import {
  apiRequest,
  fetchFounderBootstrapStatus,
  webauthnOptionsResponseSchema,
} from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthPageShell } from './AuthPageShell.js';

const founderVerifySchema = z.object({
  user: z.object({
    id: z.string(),
    email: z.string().nullable(),
    displayName: z.string(),
    isPlatformAdmin: z.boolean(),
  }),
  recoveryCodes: z.array(z.string()),
});

export default function FounderSetupPage() {
  const { locale, isOnline } = usePreferences();
  const { refreshAuth } = useAuth();
  const navigate = useNavigate();

  const [statusLoading, setStatusLoading] = useState(true);
  const [bootstrapStatus, setBootstrapStatus] = useState<FounderBootstrapStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [bootstrapToken, setBootstrapToken] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchFounderBootstrapStatus()
      .then((res) => {
        if (!active) return;
        setBootstrapStatus(res.data);
        setStatusLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setStatusError(
          locale === 'kn'
            ? 'ಸರ್ವರ್ ಬೂಟ್‌ಸ್ಟ್ರ್ಯಾಪ್ ಸ್ಥಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
            : 'Unable to check founder bootstrap status from the server.',
        );
        setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  async function handleProvisionFounder(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const optsRes = await apiRequest(
        '/api/v1/auth/founder-bootstrap/options',
        webauthnOptionsResponseSchema,
        {
          method: 'POST',
          body: {
            bootstrapToken: bootstrapToken.trim(),
            email: email.trim(),
            displayName: displayName.trim(),
            preferredLocale: locale,
          },
        },
      );

      const attestation = await startRegistration({
        optionsJSON: optsRes.data.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });

      const verifyRes = await apiRequest(
        '/api/v1/auth/founder-bootstrap/verify',
        founderVerifySchema,
        {
          method: 'POST',
          body: {
            challengeId: optsRes.data.challengeId,
            credential: attestation,
            friendlyName: 'Founder Hardware Passkey',
          },
        },
      );

      setRecoveryCodes(verifyRes.data.recoveryCodes);
      await refreshAuth();
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setErrorMessage(
          locale === 'kn'
            ? 'ಪಾಸ್‌ಕೀ ದೃಢೀಕರಣವನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.'
            : 'Passkey verification was cancelled or rejected by the authenticator.',
        );
      } else {
        setErrorMessage(
          localizeApiError(
            err,
            locale,
            'Unable to complete founder provisioning.',
            'ಸ್ಥಾಪಕ ಖಾತೆ ಸ್ಥಾಪನೆಯನ್ನು ಪೂರ್ಣಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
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

  return (
    <AuthPageShell
      title={locale === 'kn' ? 'ಸ್ಥಾಪಕ ಖಾತೆ ಸ್ಥಾಪನೆ' : 'Founder Command Provisioning'}
      subtitle={
        locale === 'kn'
          ? 'ಏಕ-ಬಳಕೆಯ ಸರ್ವರ್ ಬೂಟ್‌ಸ್ಟ್ರ್ಯಾಪ್ ಟೋಕನ್ ಮತ್ತು ಬಲವಾದ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಸ್ಥಾಪಕ ಖಾತೆಯನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ.'
          : 'One-time privileged founder account setup bound to server environment verification and user-verified WebAuthn passkey.'
      }
      footer={
        <Link to="/login" className="text-[var(--gh-accent)] underline-offset-4 hover:underline">
          {locale === 'kn' ? 'ಸೈನ್ ಇನ್ ಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ' : 'Return to Sign In'}
        </Link>
      }
    >
      {statusLoading ? (
        <LoadingState
          label={locale === 'kn' ? 'ಸ್ಥಾಪನೆ ಅರ್ಹತೆ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ' : 'Checking bootstrap eligibility'}
        />
      ) : statusError ? (
        <div
          role="alert"
          className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-4 text-sm text-[var(--gh-danger)]"
        >
          {statusError}
        </div>
      ) : recoveryCodes ? (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-[6px] border border-[#3D7A5A] bg-[rgba(61,122,90,0.16)] p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#1E6B47]" aria-hidden="true" />
            <p className="text-sm text-[var(--gh-ink)]">
              {locale === 'kn'
                ? 'ಸ್ಥಾಪಕ ಖಾತೆ ಸಿದ್ಧವಾಗಿದೆ ಮತ್ತು ಮರು-ಸ್ಥಾಪನೆ ಶಾಶ್ವತವಾಗಿ ಲಾಕ್ ಆಗಿದೆ. ಆಡಳಿತ ಕೇಂದ್ರ ತೆರೆಯುವ ಮೊದಲು ಈ 8 ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಿ.'
                : 'Founder account provisioned and permanently locked against duplicate bootstrapping. Store these 8 recovery codes offline before opening the Founder Command Centre.'}
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-2 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4 sm:grid-cols-2">
            {recoveryCodes.map((code) => (
              <li
                key={code}
                className="rounded-[4px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] px-3 py-2 text-center font-mono text-sm tracking-wider text-[var(--gh-ink)]"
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
                <Check className="h-4 w-4 text-[#1E6B47]" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )
            }
          >
            {copiedCodes
              ? locale === 'kn'
                ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಲಾಗಿದೆ'
                : 'Recovery codes copied'
              : locale === 'kn'
                ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಿ'
                : 'Copy recovery codes'}
          </Button>
          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-4 py-3 text-sm text-[var(--gh-ink)]">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="h-5 w-5 accent-[#C6A477]"
            />
            <span>
              {locale === 'kn'
                ? 'ನಾನು ಈ ಸ್ಥಾಪಕ ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಸಿದ್ದೇನೆ.'
                : 'I have stored these founder recovery codes offline.'}
            </span>
          </label>
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={!savedConfirmed}
            onClick={() => {
              void navigate('/app/admin', { replace: true });
            }}
          >
            {locale === 'kn' ? 'ಸ್ಥಾಪಕ ಆಡಳಿತ ಕೇಂದ್ರ ತೆರೆಯಿರಿ' : 'Open Founder Command Centre'}
          </Button>
        </div>
      ) : bootstrapStatus?.bootstrapped ? (
        <div className="space-y-4">
          <StatusIndicator
            tone="verified"
            label={
              locale === 'kn' ? 'ಸ್ಥಾಪಕ ಖಾತೆ ಪೂರ್ಣ & ಶಾಶ್ವತ ಲಾಕ್' : 'Founder Bootstrap Complete & Locked'
            }
          />
          <p className="text-[15px] leading-relaxed text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ಈ ಪರಿಸರಕ್ಕೆ ಸ್ಥಾಪಕ ಖಾತೆ ಈಗಾಗಲೇ ಸಿದ್ಧವಾಗಿದೆ. ಮತ್ತೆ ಸ್ಥಾಪಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.'
              : 'A privileged founder account has already been provisioned for this environment. One-time bootstrap cannot be run again.'}
          </p>
          <Link
            to="/login"
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-accent)] px-5 py-3 text-base font-semibold text-[var(--gh-ink)]"
          >
            {locale === 'kn' ? 'ಸ್ಥಾಪಕ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign in with Founder Passkey'}
          </Link>
        </div>
      ) : !bootstrapStatus?.available ? (
        <div className="space-y-4 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--gh-ink)]">
            <Lock className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
            {locale === 'kn' ? 'ಬೂಟ್‌ಸ್ಟ್ರ್ಯಾಪ್ ಟೋಕನ್ ಸಿದ್ಧವಾಗಿಲ್ಲ' : 'Bootstrap Token Not Configured'}
          </div>
          <p className="text-sm leading-relaxed text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ಸ್ಥಾಪಕ ಖಾತೆಯನ್ನು ಸಕ್ರಿಯಗೊಳಿಸುವ ಮೊದಲು ಸರ್ವರ್‌ನಲ್ಲಿ FOUNDER_BOOTSTRAP_TOKEN_SHA256 ಹೊಂದಿಸಿ.'
              : 'Set FOUNDER_BOOTSTRAP_TOKEN_SHA256 in Cloudflare Worker secrets (or apps/api/.dev.vars locally) before provisioning the founder account.'}
          </p>
        </div>
      ) : (
        <form onSubmit={(e) => void handleProvisionFounder(e)} className="space-y-4" noValidate>
          <InputField
            label={locale === 'kn' ? 'ಸ್ಥಾಪಕ ಬೂಟ್‌ಸ್ಟ್ರ್ಯಾಪ್ ಟೋಕನ್' : 'Founder Bootstrap Token'}
            type="password"
            helperText={
              locale === 'kn'
                ? 'ಸರ್ವರ್ FOUNDER_BOOTSTRAP_TOKEN_SHA256 ಮೌಲ್ಯಕ್ಕೆ ಹೊಂದಿಕೆಯಾಗಬೇಕು.'
                : 'Must match the SHA-256 hash stored in FOUNDER_BOOTSTRAP_TOKEN_SHA256.'
            }
            value={bootstrapToken}
            onChange={(e) => setBootstrapToken(e.target.value)}
            required
          />
          <InputField
            label={locale === 'kn' ? 'ಸ್ಥಾಪಕ ಇಮೇಲ್' : 'Founder Email'}
            type="email"
            placeholder="founder@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <InputField
            label={locale === 'kn' ? 'ಪ್ರದರ್ಶನ ಹೆಸರು' : 'Display Name'}
            placeholder={locale === 'kn' ? 'ಸ್ಥಾಪಕರ ಹೆಸರು' : 'Founder Name'}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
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
            leftIcon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ಸ್ಥಾಪಕ ಪಾಸ್‌ಕೀ ನೋಂದಾಯಿಸಿ' : 'Enroll Founder Passkey'}
          </Button>
        </form>
      )}
    </AuthPageShell>
  );
}
