import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, LogOut, Mail, Phone, ShieldAlert } from 'lucide-react';
import { formatIndianPhoneDisplay, normalizePhoneToE164 } from '@gahariel/schemas';
import { Button, InputField, LoadingState } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { humanizeRole } from '../../i18n/statusLabels.js';
import { apiRequest, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { routeForRole } from '../app/AppShellGuards.js';
import { AuthPageShell } from './AuthPageShell.js';

type RegisterMode = 'password' | 'passkey';

const registerVerifySchema = z.object({
  userId: z.string(),
  activeTenantId: z.string().nullable(),
  recoveryCodes: z.array(z.string()),
});

const passwordRegisterResponseSchema = z.object({
  userId: z.string(),
  activeTenantId: z.string().nullable(),
  csrfToken: z.string(),
});

export default function RegisterPage() {
  const { locale, contrast, isOnline, t } = usePreferences();
  const { loading, authenticated, user, activeMembership, registrationMode, refreshAuth, logout } =
    useAuth();
  const navigate = useNavigate();

  const isKn = locale === 'kn';
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [accountType, setAccountType] = useState<'contractor' | 'site_role'>('contractor');
  const [inviteInput, setInviteInput] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [mode, setMode] = useState<RegisterMode>('password');
  const [contactMethod, setContactMethod] = useState<'phone' | 'email'>('phone');
  const [displayName, setDisplayName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [businessName, setBusinessName] = useState('');
  const [businessCity, setBusinessCity] = useState('Bengaluru');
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

  if (authenticated && user && !recoveryCodes) {
    const activeRoleText = activeMembership
      ? humanizeRole(activeMembership.roleCode, locale)
      : user.isPlatformAdmin
        ? t.shells.roles.admin
        : isKn
          ? 'ಖಾತೆ ಸದಸ್ಯರು'
          : 'Member';
    const identityLabel =
      user.email ??
      (user.phoneE164 ? formatIndianPhoneDisplay(user.phoneE164) : user.displayName);
    const workspaceTarget = user.isPlatformAdmin
      ? '/app/admin'
      : routeForRole(activeMembership?.roleCode);

    return (
      <AuthPageShell purpose="register" title={t.auth.register}>
        <div className="space-y-4 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-4">
          <p className="text-sm leading-relaxed text-[var(--gh-ink)]">
            {isKn
              ? `ಪ್ರಸ್ತುತ ${identityLabel} (${activeRoleText}) ಆಗಿ ಸೈನ್ ಇನ್ ಆಗಿದ್ದೀರಿ.`
              : `Currently signed in as ${identityLabel} (${activeRoleText}).`}
          </p>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button
              type="button"
              size="md"
              variant="primary"
              className="flex-1"
              onClick={() => void navigate(workspaceTarget, { replace: true })}
            >
              {isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರಕ್ಕೆ ಮುಂದುವರಿಯಿರಿ' : 'Continue to Workspace'}
            </Button>
            <Button
              type="button"
              size="md"
              variant="secondary"
              className="flex-1"
              loading={switchingAccount}
              leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
              onClick={async () => {
                setSwitchingAccount(true);
                await logout();
                setSwitchingAccount(false);
              }}
            >
              {isKn ? 'ಖಾತೆ ಬದಲಿಸಲು ಸೈನ್ ಔಟ್ ಮಾಡಿ' : 'Sign Out to Switch Account'}
            </Button>
          </div>
        </div>
      </AuthPageShell>
    );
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
        isKn ? 'ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.' : 'Enter your name (at least 2 characters).',
      );
      return;
    }

    const usingPhone = mode === 'password' && contactMethod === 'phone';
    const normalizedPhone = usingPhone ? normalizePhoneToE164(phoneInput) : null;
    if (usingPhone) {
      if (!normalizedPhone) {
        setErrorMessage(
          isKn
            ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಭಾರತೀಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (+91).'
            : 'Enter a valid 10-digit Indian mobile number (+91).',
        );
        return;
      }
    } else if (!email.includes('@')) {
      setErrorMessage(isKn ? 'ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.' : 'Enter a valid email address.');
      return;
    }

    if (mode === 'password') {
      if (password.length < 8) {
        setErrorMessage(
          isKn ? 'ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು.' : 'Password must be at least 8 characters long.',
        );
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage(isKn ? 'ಪಾಸ್‌ವರ್ಡ್‌ಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.' : 'Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'password') {
        await apiRequest('/api/v1/auth/password/register', passwordRegisterResponseSchema, {
          method: 'POST',
          body: {
            ...(usingPhone && normalizedPhone
              ? { phone: normalizedPhone }
              : { email: email.trim() }),
            password,
            displayName: displayName.trim(),
            preferredLocale: locale,
            highContrastPref: contrast === 'high',
            ...(businessName.trim() ? { businessName: businessName.trim() } : {}),
            ...(businessName.trim() && businessCity.trim()
              ? { businessCity: businessCity.trim() }
              : {}),
          },
        });
        await refreshAuth();
        void navigate('/app', { replace: true });
        return;
      }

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
          isKn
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
        title={isKn ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಸಿ' : 'Save Your Recovery Codes'}
        subtitle={
          isKn
            ? 'ನಿಮ್ಮ ಸಾಧನ ಕಳೆದುಹೋದರೆ ಖಾತೆಯನ್ನು ಮರುಪಡೆಯಲು ಈ 8 ಏಕ-ಬಳಕೆಯ ಕೋಡ್‌ಗಳನ್ನು ಒಮ್ಮೆ ಮಾತ್ರ ತೋರಿಸಲಾಗುತ್ತದೆ.'
            : 'These 8 single-use recovery codes are shown once. Store them offline to recover access if you lose your passkey device.'
        }
      >
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-[6px] border border-[#8C5610] bg-[rgba(198,139,60,0.14)] p-4">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#8C5610]" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-[var(--gh-ink)]">
              {isKn
                ? 'ಸರ್ವರ್‌ನಲ್ಲಿ ಮೂಲ ಕೋಡ್‌ಗಳನ್ನು ಸಂಗ್ರಹಿಸಲಾಗುವುದಿಲ್ಲ. ಪುಟವನ್ನು ಬಿಡುವ ಮೊದಲು ಇವುಗಳನ್ನು ನಕಲಿಸಿ ಅಥವಾ ಬರೆದಿಟ್ಟುಕೊಳ್ಳಿ.'
                : 'Plaintext codes are never stored on the server. Copy or write them down before leaving this screen.'}
            </p>
          </div>

          <ul
            aria-label={isKn ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳು' : 'Recovery codes'}
            className="grid grid-cols-1 gap-2.5 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4 sm:grid-cols-2"
          >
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
              ? isKn
                ? 'ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಲಾಗಿದೆ'
                : 'Recovery codes copied'
              : isKn
                ? 'ಎಲ್ಲಾ ಕೋಡ್‌ಗಳನ್ನು ನಕಲಿಸಿ'
                : 'Copy all recovery codes'}
          </Button>

          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-4 py-3 text-sm text-[var(--gh-ink)]">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="h-5 w-5 accent-[#C6A477]"
            />
            <span>
              {isKn
                ? 'ನಾನು ಈ 8 ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತ ಸ್ಥಳದಲ್ಲಿ ಉಳಿಸಿದ್ದೇನೆ.'
                : 'I have saved these 8 recovery codes in a safe place.'}
            </span>
          </label>

          <span className="block w-full [&>button]:border-[#B3482C] [&>button]:bg-[#B3482C] [&>button]:text-[#FAF7F2] [&>button:hover]:bg-[#9A3C23]">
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
          </span>
        </div>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      purpose="register"
      title={isKn ? 'ನಿಮ್ಮ ವ್ಯವಹಾರ. ಇನ್ನಷ್ಟು ಸುಸಂಬದ್ಧ.' : 'Your business. Better connected.'}
      subtitle={
        isKn
          ? 'ನಿಮ್ಮ ಯೋಜನೆಗಳು, ಜನರು ಮತ್ತು ಕಾರ್ಯಾಚರಣೆಗಳನ್ನು ಒಂದೇ ಕಡೆ ತರಲು ಗಹಾರಿಯೆಲ್ ಖಾತೆ ತೆರೆಯಿರಿ.'
          : 'Create your Gahariel account to bring your projects, people, and operations together.'
      }
      footer={
        <p>
          {isKn ? 'ಈಗಾಗಲೇ ಖಾತೆ ಇದೆಯೇ?' : 'Already have an account?'}{' '}
          <Link to="/login" className="text-[var(--gh-accent)] underline-offset-4 hover:underline">
            {t.auth.signIn}
          </Link>
        </p>
      }
    >
      {registrationMode === 'disabled' ? (
        <div className="space-y-4 rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-4 text-sm text-[var(--gh-ink)]">
          <p>
            {isKn
              ? 'ಪ್ರಸ್ತುತ ಸಾರ್ವಜನಿಕ ನೋಂದಣಿಯನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಆಹ್ವಾನ ಲಿಂಕ್ ಬಳಸಿ ಸೇರಿ.'
              : 'Public registration is currently disabled. Please join using a workspace invitation link.'}
          </p>
          <Link to="/login" className="inline-block text-[var(--gh-accent)] underline">
            {t.auth.signIn}
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Account Type Guardrail */}
          <div
            role="group"
            aria-label={isKn ? 'ನಿಮ್ಮ ಪಾತ್ರ ಆಯ್ಕೆಮಾಡಿ' : 'Choose your account role'}
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            <button
              type="button"
              aria-pressed={accountType === 'contractor'}
              onClick={() => {
                setAccountType('contractor');
                setInviteError(null);
              }}
              className={`min-h-[44px] cursor-pointer rounded-[6px] border px-3 py-2 text-xs font-semibold transition-colors ${
                accountType === 'contractor'
                  ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                  : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
              }`}
            >
              {isKn ? 'ಗುತ್ತಿಗೆದಾರರು (ವ್ಯವಹಾರ)' : 'Contractor (Business)'}
            </button>
            <button
              type="button"
              aria-pressed={accountType === 'site_role'}
              onClick={() => {
                setAccountType('site_role');
                setErrorMessage(null);
              }}
              className={`min-h-[44px] cursor-pointer rounded-[6px] border px-3 py-2 text-xs font-semibold transition-colors ${
                accountType === 'site_role'
                  ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                  : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
              }`}
            >
              {isKn
                ? 'ಮೇಲ್ವಿಚಾರಕ / ಗ್ರಾಹಕ / ಕಾರ್ಮಿಕ / ಪೂರೈಕೆದಾರ'
                : 'Supervisor / Customer / Worker / Supplier'}
            </button>
          </div>

          {accountType === 'site_role' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setInviteError(null);
                const raw = inviteInput.trim();
                const match = /\/invite\/([^/?#\s]+)/i.exec(raw);
                const token = match ? match[1] : raw;
                if (!token || token.length < 4) {
                  setInviteError(
                    isKn
                      ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಆಹ್ವಾನ ಲಿಂಕ್ ಅಥವಾ ಟೋಕನ್ ನಮೂದಿಸಿ.'
                      : 'Please paste a valid workspace invite link or token.',
                  );
                  return;
                }
                void navigate(`/invite/${encodeURIComponent(token)}`);
              }}
              className="space-y-4 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-4"
            >
              <p className="text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                {isKn
                  ? 'ಮೇಲ್ವಿಚಾರಕರು, ಗ್ರಾಹಕರು, ಕಾರ್ಮಿಕರು ಮತ್ತು ಪೂರೈಕೆದಾರರು ತಮ್ಮ ಗುತ್ತಿಗೆದಾರರು ಕಳುಹಿಸಿದ ಆಹ್ವಾನ ಲಿಂಕ್ ಮೂಲಕ ಸೇರುತ್ತಾರೆ.'
                  : 'Site Supervisors, Customers, Crew Workers, and Material Suppliers join their contractor’s workspace using an invitation link sent by their builder.'}
              </p>
              <InputField
                label={isKn ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ಅಥವಾ ಟೋಕನ್' : 'Invite Link or Token'}
                placeholder="https://gahariel.../invite/..."
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                required
              />
              {inviteError ? (
                <p role="alert" className="text-xs font-medium text-[var(--gh-danger)]">
                  {inviteError}
                </p>
              ) : null}
              <Button type="submit" size="lg" variant="primary" className="w-full">
                {isKn ? 'ಆಹ್ವಾನ ಪುಟ ತೆರೆಯಿರಿ' : 'Continue with Invite'}
              </Button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-4" noValidate>
              <div
                role="tablist"
                aria-label={isKn ? 'ನೋಂದಣಿ ವಿಧಾನ' : 'Choose sign-up method'}
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'password'}
                  onClick={() => {
                    setMode('password');
                    setErrorMessage(null);
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    mode === 'password'
                      ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-hairline-strong)]'
                  }`}
                >
                  <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isKn ? 'ಮೊಬೈಲ್ / ಪಾಸ್‌ವರ್ಡ್' : 'Mobile / Password'}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'passkey'}
                  onClick={() => {
                    setMode('passkey');
                    setErrorMessage(null);
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    mode === 'passkey'
                      ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-hairline-strong)]'
                  }`}
                >
                  <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isKn ? 'ಪಾಸ್‌ಕೀ' : 'Passkey'}</span>
                </button>
              </div>

          {mode === 'password' ? (
            <div
              role="group"
              aria-label={isKn ? 'ಸಂಪರ್ಕ ವಿಧಾನ' : 'Sign-up contact method'}
              className="grid grid-cols-2 gap-2"
            >
              <button
                type="button"
                aria-pressed={contactMethod === 'phone'}
                onClick={() => {
                  setContactMethod('phone');
                  setErrorMessage(null);
                }}
                className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  contactMethod === 'phone'
                    ? 'border-[var(--gh-accent)] bg-[var(--gh-bg-soft)] text-[var(--gh-ink)] ring-1 ring-[var(--gh-accent)]'
                    : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
                }`}
              >
                <Phone className="h-3.5 w-3.5 text-[var(--gh-accent)]" aria-hidden="true" />
                <span>{isKn ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (+91)' : 'Mobile Number (+91)'}</span>
              </button>
              <button
                type="button"
                aria-pressed={contactMethod === 'email'}
                onClick={() => {
                  setContactMethod('email');
                  setErrorMessage(null);
                }}
                className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  contactMethod === 'email'
                    ? 'border-[var(--gh-accent)] bg-[var(--gh-bg-soft)] text-[var(--gh-ink)] ring-1 ring-[var(--gh-accent)]'
                    : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
                }`}
              >
                <Mail className="h-3.5 w-3.5 text-[var(--gh-accent)]" aria-hidden="true" />
                <span>{isKn ? 'ಇಮೇಲ್' : 'Email'}</span>
              </button>
            </div>
          ) : null}

          <InputField
            label={isKn ? 'ಪೂರ್ಣ ಹೆಸರು' : 'Full name'}
            placeholder={isKn ? 'ರಮೇಶ್ ಗೌಡ' : 'Ramesh Gowda'}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />

          {mode === 'password' && contactMethod === 'phone' ? (
            <InputField
              label={isKn ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (+91)' : 'Mobile number (+91)'}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="98765 43210"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              required
            />
          ) : (
            <InputField
              label={isKn ? 'ಇಮೇಲ್ ವಿಳಾಸ' : 'Email address'}
              type="email"
              autoComplete="email"
              placeholder="ramesh@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          )}

          {mode === 'password' ? (
            <>
              <div className="relative">
                <InputField
                  label={isKn ? 'ಪಾಸ್‌ವರ್ಡ್' : 'Password'}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder={isKn ? 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು' : 'At least 8 characters'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  aria-label={
                    showPassword
                      ? isKn
                        ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ'
                        : 'Hide password'
                      : isKn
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
                label={isKn ? 'ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ' : 'Confirm password'}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={isKn ? 'ಮತ್ತೆ ನಮೂದಿಸಿ' : 'Re-enter password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label={isKn ? 'ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಯ ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Business name (optional)'}
              placeholder={isKn ? 'ಶ್ರೀ ನಿಲಯ ಕನ್‌ಸ್ಟ್ರಕ್ಷನ್ಸ್' : 'Sri Nilaya Constructions'}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
            />
            <InputField
              label={isKn ? 'ನಗರ' : 'City'}
              value={businessCity}
              onChange={(e) => setBusinessCity(e.target.value)}
            />
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--nn-status-critical)]"
            >
              {errorMessage}
            </div>
          ) : null}

          <span className="block w-full [&>button]:border-[#B3482C] [&>button]:bg-[#B3482C] [&>button]:text-[#FAF7F2] [&>button:hover]:bg-[#9A3C23]">
            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={submitting}
              disabled={!isOnline}
              leftIcon={
                mode === 'password' ? (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                )
              }
            >
              {mode === 'password'
                ? isKn
                  ? 'ಖಾತೆ ತೆರೆಯಿರಿ'
                  : 'Create Account'
                : isKn
                  ? 'ಪಾಸ್‌ಕೀ ರಚಿಸಿ ಮತ್ತು ಖಾತೆ ತೆರೆಯಿರಿ'
                  : 'Create Account & Enroll Passkey'}
            </Button>
          </span>
            </form>
          )}
        </div>
      )}
    </AuthPageShell>
  );
}
