import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { Button, InputField, LoadingState } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { apiRequest, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthPageShell } from './AuthPageShell.js';

const loginVerifySchema = z.object({
  authenticated: z.boolean(),
});

export default function LoginPage() {
  const { locale, isOnline, t } = usePreferences();
  const { loading, authenticated, user, refreshAuth } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const nextPath =
    (location.state as { from?: string } | null)?.from ??
    (user?.isPlatformAdmin ? '/app/admin' : '/app');

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (loading) {
    return (
      <AuthPageShell title={t.auth.signIn}>
        <LoadingState label={t.statusPage.loadingLabel} />
      </AuthPageShell>
    );
  }

  if (authenticated) {
    return <Navigate to={nextPath} replace />;
  }

  async function handlePasskeySignIn(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const trimmedEmail = email.trim();
      const optsRes = await apiRequest(
        '/api/v1/auth/login/options',
        webauthnOptionsResponseSchema,
        {
          method: 'POST',
          body: trimmedEmail ? { email: trimmedEmail } : {},
        },
      );

      const assertion = await startAuthentication({
        optionsJSON: optsRes.data.options as unknown as PublicKeyCredentialRequestOptionsJSON,
      });

      await apiRequest('/api/v1/auth/login/verify', loginVerifySchema, {
        method: 'POST',
        body: {
          challengeId: optsRes.data.challengeId,
          credential: assertion,
        },
      });

      await refreshAuth();
      void navigate(nextPath, { replace: true });
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setErrorMessage(
          locale === 'kn'
            ? 'ಪಾಸ್‌ಕೀ ದೃಢೀಕರಣವನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ ಅಥವಾ ಸಮಯ ಮೀರಿದೆ.'
            : 'Passkey verification was cancelled or timed out.',
        );
      } else {
        setErrorMessage(
          localizeApiError(
            err,
            locale,
            'Unable to sign in. Please try again.',
            'ಸೈನ್ ಇನ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthPageShell
      title={t.auth.signIn}
      subtitle={
        locale === 'kn'
          ? 'ಪಾಸ್‌ವರ್ಡ್ ಇಲ್ಲದೆ ನಿಮ್ಮ ಸಾಧನದ ಬಯೋಮೆಟ್ರಿಕ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಬಳಸಿ ಸುರಕ್ಷಿತವಾಗಿ ಸೈನ್ ಇನ್ ಮಾಡಿ.'
          : 'Sign in securely without a password using your device passkey or biometric key.'
      }
      footer={
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          <Link to="/register" className="text-[#C6A477] underline-offset-4 hover:underline">
            {t.auth.register}
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/recover" className="text-[#C6A477] underline-offset-4 hover:underline">
            {t.auth.recoverLink}
          </Link>
        </div>
      }
    >
      <form onSubmit={(e) => void handlePasskeySignIn(e)} className="space-y-5" noValidate>
        <div className="flex items-start gap-3 rounded-[6px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C6A477]" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-[#b9babd]">
            {locale === 'kn'
              ? 'ಇಮೇಲ್ ಐಚ್ಛಿಕವಾಗಿದೆ. ನಿಮ್ಮ ಇಮೇಲ್ ನಮೂದಿಸಿದರೆ ಈ ಸಾಧನಕ್ಕೆ ಸಂಬಂಧಿಸಿದ ಪಾಸ್‌ಕೀಗಳನ್ನು ಮಾತ್ರ ತೋರಿಸಲಾಗುತ್ತದೆ.'
              : 'Email is optional for discoverable passkeys. Enter your email to scope credentials for this account.'}
          </p>
        </div>

        <InputField
          label={locale === 'kn' ? 'ಇಮೇಲ್ ವಿಳಾಸ (ಐಚ್ಛಿಕ)' : 'Email address (optional)'}
          type="email"
          autoComplete="username webauthn"
          placeholder="ramesh@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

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
          {locale === 'kn' ? 'ಪಾಸ್‌ಕೀ ಮೂಲಕ ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign in with Passkey'}
        </Button>
      </form>
    </AuthPageShell>
  );
}
