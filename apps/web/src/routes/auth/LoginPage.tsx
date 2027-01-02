import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import {
  Building2,
  ClipboardCheck,
  Eye,
  EyeOff,
  HardHat,
  Home,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Package,
  ShieldCheck,
} from 'lucide-react';
import {
  formatIndianPhoneDisplay,
  loginRoleSchema,
  normalizePhoneToE164,
  type LoginRole,
} from '@gahariel/schemas';
import { Button, InputField, LoadingState } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { humanizeRole } from '../../i18n/statusLabels.js';
import { apiRequest, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { routeForRole } from '../app/AppShellGuards.js';
import { AuthPageShell } from './AuthPageShell.js';

type AuthMode = 'password' | 'passkey' | 'recovery';

const loginVerifySchema = z.object({
  authenticated: z.boolean(),
  selectedRole: loginRoleSchema.optional(),
  redirectTo: z.string().optional(),
});

const passwordLoginResponseSchema = z.object({
  authenticated: z.boolean(),
  csrfToken: z.string(),
  activeTenantId: z.string().nullable(),
  selectedRole: loginRoleSchema.optional(),
  redirectTo: z.string().optional(),
});

const resetRequestResponseSchema = z.object({
  challenge_id: z.string(),
  expires_in_seconds: z.number(),
  resend_cooldown_seconds: z.number().optional(),
  message: z.string().optional(),
});

const resetConfirmResponseSchema = z.object({
  authenticated: z.boolean(),
  passwordSet: z.boolean(),
  csrfToken: z.string(),
  activeTenantId: z.string().nullable(),
});

interface RoleCardConfig {
  role: Exclude<LoginRole, 'founder'>;
  titleEn: string;
  titleKn: string;
  descEn: string;
  descKn: string;
  icon: typeof Building2;
}

const PUBLIC_LOGIN_ROLES: readonly RoleCardConfig[] = [
  {
    role: 'contractor',
    titleEn: 'Contractor / Ops Manager',
    titleKn: 'ಗುತ್ತಿಗೆದಾರ / ವ್ಯವಸ್ಥಾಪಕ',
    descEn: 'Build & manage sites',
    descKn: 'ಸೈಟ್ ನಿರ್ಮಾಣ ಮತ್ತು ನಿರ್ವಹಣೆ',
    icon: Building2,
  },
  {
    role: 'supervisor_engineer',
    titleEn: 'Site Supervisor',
    titleKn: 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರು',
    descEn: 'Daily logs & crew',
    descKn: 'ದೈನಂದಿನ ದಾಖಲೆ ಮತ್ತು ತಂಡ',
    icon: ClipboardCheck,
  },
  {
    role: 'customer',
    titleEn: 'Customer',
    titleKn: 'ಗ್ರಾಹಕರು',
    descEn: 'Track your home',
    descKn: 'ಮನೆ ನಿರ್ಮಾಣದ ಪ್ರಗತಿ',
    icon: Home,
  },
  {
    role: 'worker_subcontractor',
    titleEn: 'Worker / Crew',
    titleKn: 'ಕಾರ್ಮಿಕರು / ತಂಡ',
    descEn: 'Shifts & wages',
    descKn: 'ಶಿಫ್ಟ್ ಮತ್ತು ಕೂಲಿ',
    icon: HardHat,
  },
  {
    role: 'supplier',
    titleEn: 'Material Supplier',
    titleKn: 'ಸಾಮಗ್ರಿ ಪೂರೈಕೆದಾರರು',
    descEn: 'POs & deliveries',
    descKn: 'ಖರೀದಿ ಆದೇಶ ಮತ್ತು ವಿತರಣೆ',
    icon: Package,
  },
];

function sanitizeInternalPath(candidate: string | null | undefined): string | null {
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) return null;
  return candidate;
}

export default function LoginPage({ founderPortal = false }: { founderPortal?: boolean }) {
  const { locale, isOnline, t } = usePreferences();
  const { loading, authenticated, user, activeMembership, authChannels, refreshAuth, logout } =
    useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);

  const explicitQueryRedirect = sanitizeInternalPath(
    searchParams.get('next') ?? searchParams.get('returnTo'),
  );
  const stateFromRedirect = sanitizeInternalPath(
    (location.state as { from?: string } | null)?.from ?? null,
  );
  const parsedQueryRole = loginRoleSchema.safeParse(searchParams.get('role'));
  const isFounderPortal =
    founderPortal || (parsedQueryRole.success && parsedQueryRole.data === 'founder');

  function resolvePostLoginTarget(
    isPlatformAdmin: boolean | undefined,
    serverRedirect?: string,
    activeRoleCode?: string,
  ): string {
    const safeServerRedirect = sanitizeInternalPath(serverRedirect);
    if (explicitQueryRedirect) {
      if (
        explicitQueryRedirect.startsWith('/invite/') ||
        !explicitQueryRedirect.startsWith('/app/') ||
        !safeServerRedirect ||
        explicitQueryRedirect.startsWith(safeServerRedirect)
      ) {
        return explicitQueryRedirect;
      }
    }
    if (safeServerRedirect) return safeServerRedirect;
    const roleRedirect = activeRoleCode ? routeForRole(activeRoleCode) : null;
    if (stateFromRedirect && stateFromRedirect !== '/app' && stateFromRedirect !== '/') {
      if (
        !stateFromRedirect.startsWith('/app/') ||
        (isPlatformAdmin && stateFromRedirect.startsWith('/app/admin')) ||
        (roleRedirect && stateFromRedirect.startsWith(roleRedirect))
      ) {
        return stateFromRedirect;
      }
    }
    if (isPlatformAdmin) return '/app/admin';
    return roleRedirect ?? '/app';
  }

  const nextPath = resolvePostLoginTarget(
    user?.isPlatformAdmin,
    undefined,
    activeMembership?.roleCode,
  );

  const isKn = locale === 'kn';
  const [selectedRole, setSelectedRole] = useState<LoginRole | null>(() => {
    if (isFounderPortal) return 'founder';
    return parsedQueryRole.success ? parsedQueryRole.data : null;
  });
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [mode, setMode] = useState<AuthMode>('password');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Recovery / legacy password enrolment state
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);

  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  function selectMode(next: AuthMode) {
    setMode(next);
    setChallengeId(null);
    setOtpCode('');
    setNewPassword('');
    setConfirmPassword('');
    setResendSeconds(0);
    setErrorMessage(null);
    setInfoMessage(null);
  }

  function handleRoleSelect(role: LoginRole) {
    setSelectedRole(role);
    setErrorMessage(null);
  }

  if (loading) {
    return (
      <AuthPageShell title={isFounderPortal ? 'Founder Command Sign In' : t.auth.signIn}>
        <LoadingState label={t.statusPage.loadingLabel} />
      </AuthPageShell>
    );
  }

  if (authenticated && user) {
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
    return (
      <AuthPageShell
        purpose="login"
        title={isFounderPortal ? 'Founder Command Sign In' : t.auth.signIn}
      >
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
              onClick={() => void navigate(nextPath, { replace: true })}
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

  async function handlePasswordSignIn(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    if (!selectedRole) {
      setErrorMessage(
        isKn ? 'ದಯವಿಟ್ಟು ಮೊದಲು ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ.' : 'Please select your role above to sign in.',
      );
      return;
    }

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setErrorMessage(
        isKn
          ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್ ನಮೂದಿಸಿ.'
          : 'Please enter your mobile number or email address.',
      );
      return;
    }

    if (trimmedIdentifier.includes('@')) {
      if (!z.string().email().safeParse(trimmedIdentifier).success) {
        setErrorMessage(
          isKn ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.' : 'Please enter a valid email address.',
        );
        return;
      }
    } else if (!normalizePhoneToE164(trimmedIdentifier)) {
      setErrorMessage(
        isKn
          ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಭಾರತೀಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್ ನಮೂದಿಸಿ.'
          : 'Please enter a valid 10-digit Indian mobile number (+91) or email address.',
      );
      return;
    }

    if (!password) {
      setErrorMessage(isKn ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ.' : 'Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest('/api/v1/auth/password/login', passwordLoginResponseSchema, {
        method: 'POST',
        body: { identifier: trimmedIdentifier, password, selectedRole },
      });
      const refreshed = await refreshAuth();
      void navigate(
        resolvePostLoginTarget(
          refreshed?.user?.isPlatformAdmin,
          res.data.redirectTo,
          refreshed?.activeMembership?.roleCode,
        ),
        { replace: true },
      );
    } catch (err) {
      setErrorMessage(
        localizeApiError(err, locale, 'Invalid email or password.', 'ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasskeySignIn(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    if (!selectedRole) {
      setErrorMessage(
        isKn ? 'ದಯವಿಟ್ಟು ಮೊದಲು ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ.' : 'Please select your role above to sign in.',
      );
      return;
    }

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

      const verifyRes = await apiRequest('/api/v1/auth/login/verify', loginVerifySchema, {
        method: 'POST',
        body: {
          challengeId: optsRes.data.challengeId,
          credential: assertion,
          selectedRole,
        },
      });

      const refreshed = await refreshAuth();
      void navigate(
        resolvePostLoginTarget(
          refreshed?.user?.isPlatformAdmin,
          verifyRes.data.redirectTo,
          refreshed?.activeMembership?.roleCode,
        ),
        { replace: true },
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setErrorMessage(
          isKn
            ? 'ಸೈನ್ ಇನ್ ದೃಢೀಕರಣವನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ ಅಥವಾ ಸಮಯ ಮೀರಿದೆ.'
            : 'Sign-in verification was cancelled or timed out.',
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

  async function handleRequestRecoveryOtp(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage(
        isKn ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.' : 'Please enter a valid email address.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest(
        '/api/v1/auth/password/reset/request',
        resetRequestResponseSchema,
        {
          method: 'POST',
          body: { email: trimmedEmail },
        },
      );
      setChallengeId(res.data.challenge_id);
      setResendSeconds(res.data.resend_cooldown_seconds ?? 60);
      setInfoMessage(
        isKn
          ? 'ಈ ಇಮೇಲ್‌ಗೆ ಖಾತೆ ಇದ್ದರೆ, 6-ಅಂಕಿಯ ಪರಿಶೀಲನಾ ಕೋಡ್ ಕಳುಹಿಸಲಾಗಿದೆ.'
          : 'If an account exists for this email, a 6-digit verification code has been sent.',
      );
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'We could not send a reset code right now. Please try again shortly.',
          'ಈಗ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಕೋಡ್ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmRecoveryReset(event: FormEvent) {
    event.preventDefault();
    if (!challengeId) return;
    setErrorMessage(null);
    setInfoMessage(null);

    if (otpCode.trim().length !== 6) {
      setErrorMessage(
        isKn ? 'ದಯವಿಟ್ಟು 6-ಅಂಕಿಯ ಕೋಡ್ ನಮೂದಿಸಿ.' : 'Please enter the 6-digit verification code.',
      );
      return;
    }

    if (newPassword.length < 8) {
      setErrorMessage(
        isKn ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು.' : 'Password must be at least 8 characters long.',
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage(isKn ? 'ಪಾಸ್‌ವರ್ಡ್‌ಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.' : 'Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/v1/auth/password/reset/confirm', resetConfirmResponseSchema, {
        method: 'POST',
        body: {
          challengeId,
          code: otpCode.trim(),
          newPassword,
        },
      });
      const refreshed = await refreshAuth();
      void navigate(resolvePostLoginTarget(refreshed?.user?.isPlatformAdmin), { replace: true });
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'The code is invalid or expired. Please request a new code.',
          'ಕೋಡ್ ತಪ್ಪಾಗಿದೆ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಹೊಸ ಕೋಡ್ ಪಡೆಯಿರಿ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const recoveryAvailable = authChannels.emailRecovery !== false;

  return (
    <AuthPageShell
      purpose={mode === 'recovery' ? 'recover' : 'login'}
      title={
        mode === 'recovery'
          ? isKn
            ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಿ / ಹೊಂದಿಸಿ'
            : 'Set or reset password'
          : isFounderPortal
            ? isKn
              ? 'ಸ್ಥಾಪಕ ಕಮಾಂಡ್ ಸೈನ್ ಇನ್'
              : 'Founder Command Sign In'
            : t.auth.signIn
      }
      subtitle={
        mode === 'recovery'
          ? isKn
            ? 'ನಿಮ್ಮ ಇಮೇಲ್‌ಗೆ ಬರುವ ಕೋಡ್ ಬಳಸಿ ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಿ. ಹಿಂದಿನ ಖಾತೆಗಳೂ ಇಲ್ಲಿಂದ ಪಾಸ್‌ವರ್ಡ್ ರಚಿಸಬಹುದು.'
            : 'Verify your email with a one-time code to set or reset your password.'
          : isFounderPortal
            ? isKn
              ? 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಆಡಳಿತಾಧಿಕಾರಿಗಳು ಮಾತ್ರ ಇಲ್ಲಿ ಸೈನ್ ಇನ್ ಮಾಡಬಹುದು.'
              : 'Restricted platform founder administration portal.'
            : isKn
              ? 'ಮೊದಲು ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ, ನಂತರ ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಸೈನ್ ಇನ್ ಮಾಡಿ.'
              : 'Select your role first, then sign in with your email and password or device passkey.'
      }
      footer={
        <p>
          {isKn ? 'ಗಹಾರಿಯೆಲ್‌ಗೆ ಹೊಸಬರೇ?' : 'New to Gahariel?'}{' '}
          <Link
            to="/register"
            className="font-semibold text-[var(--gh-accent)] underline-offset-4 hover:underline"
          >
            {t.auth.register}
          </Link>
        </p>
      }
    >
      {mode !== 'recovery' ? (
        <>
          {/* Step 1: Mandatory Role Selector (public 5 roles on /login; locked Founder portal on /founder-login) */}
          {isFounderPortal ? (
            <div className="mb-5 flex items-center gap-2.5 rounded-[8px] border border-[#B3482C]/40 bg-[#B3482C]/10 px-3.5 py-2.5 text-xs font-semibold text-[#B3482C]">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isKn ? 'ಸ್ಥಾಪಕ ಕಮಾಂಡ್ ಸೆಂಟರ್ ಪ್ರವೇಶ' : 'Founder Command Sign In'}
              </span>
            </div>
          ) : (
            <div className="mb-5 space-y-2.5">
              <p className="text-xs font-semibold tracking-wider text-[var(--gh-ink)] uppercase">
                {isKn ? 'ಮುಂದುವರಿಯಲು ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ' : 'Select your role to continue'}
              </p>

              <div
                role="group"
                aria-label={isKn ? 'ಪಾತ್ರ ಆಯ್ಕೆ' : 'Select your role to continue'}
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                {PUBLIC_LOGIN_ROLES.map((item, idx) => {
                  const Icon = item.icon;
                  const active = selectedRole === item.role;
                  const isLastOdd = idx === PUBLIC_LOGIN_ROLES.length - 1;
                  return (
                    <button
                      key={item.role}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleRoleSelect(item.role)}
                      className={`flex min-h-[54px] cursor-pointer items-center gap-3 rounded-[8px] border px-3 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)] ${
                        isLastOdd ? 'sm:col-span-2' : ''
                      } ${
                        active
                          ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                          : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-[#FAF7F2]' : 'text-[var(--gh-accent)]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold">
                          {isKn ? item.titleKn : item.titleEn}
                        </span>
                        <span
                          className={`block text-[11px] ${
                            active ? 'text-[#FAF7F2]/90' : 'text-[var(--gh-ink-muted)]'
                          }`}
                        >
                          {isKn ? item.descKn : item.descEn}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div
            role="tablist"
            aria-label={isKn ? 'ಲಾಗಿನ್ ವಿಧಾನ ಆಯ್ಕೆ' : 'Choose sign-in method'}
            className="mb-5 grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'password'}
              onClick={() => selectMode('password')}
              className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-2 text-xs font-semibold transition-colors ${
                mode === 'password'
                  ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                  : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-hairline-strong)]'
              }`}
            >
              <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isKn ? 'ಮೊಬೈಲ್ / ಇಮೇಲ್' : 'Mobile / Email'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'passkey'}
              onClick={() => selectMode('passkey')}
              className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-2 text-xs font-semibold transition-colors ${
                mode === 'passkey'
                  ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                  : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-hairline-strong)]'
              }`}
            >
              <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isKn ? 'ಪಾಸ್‌ಕೀ (ಐಚ್ಛಿಕ)' : 'Passkey (optional)'}</span>
            </button>
          </div>
        </>
      ) : null}

      {mode === 'password' ? (
        <form onSubmit={(e) => void handlePasswordSignIn(e)} className="space-y-4" noValidate>
          <InputField
            label={isKn ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್' : 'Mobile Number or Email'}
            type="text"
            inputMode="email"
            autoComplete="username"
            placeholder="98765 43210 or name@example.com"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />

          <div className="relative">
            <InputField
              label={isKn ? 'ಪಾಸ್‌ವರ್ಡ್' : 'Password'}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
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

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => selectMode('recovery')}
              className="text-xs font-medium text-[var(--gh-accent)] underline-offset-4 hover:underline"
            >
              {isKn ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿದ್ದೀರಾ / ಹೊಸದಾಗಿ ಹೊಂದಿಸಿ?' : 'Forgot or need to set a password?'}
            </button>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--gh-danger)] bg-[rgba(181,75,75,0.12)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
            >
              {errorMessage}
            </div>
          ) : null}

          {!selectedRole ? (
            <p className="text-center text-xs font-medium text-[var(--gh-ink-muted)]">
              {isKn
                ? 'ಸೈನ್ ಇನ್ ಮಾಡಲು ಮೊದಲು ಮೇಲಿನ ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ'
                : 'Select your role above to sign in'}
            </p>
          ) : null}

          <span className="block w-full [&>button]:border-[#B3482C] [&>button]:bg-[#B3482C] [&>button]:text-[#FAF7F2] [&>button:hover]:bg-[#9A3C23]">
            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={submitting}
              disabled={!isOnline || !selectedRole}
              leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
            >
              {isKn ? 'ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign in'}
            </Button>
          </span>
        </form>
      ) : mode === 'passkey' ? (
        <form onSubmit={(e) => void handlePasskeySignIn(e)} className="space-y-5" noValidate>
          <div className="flex items-start gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-[var(--gh-ink-soft)]">
              {isKn
                ? 'ಇಮೇಲ್ ಐಚ್ಛಿಕವಾಗಿದೆ. ನಿಮ್ಮ ಫೋನ್ ಅಥವಾ ಕಂಪ್ಯೂಟರ್‌ನಲ್ಲಿ ಹಲವು ಖಾತೆಗಳಿದ್ದರೆ ಮಾತ್ರ ಇಮೇಲ್ ನಮೂದಿಸಿ.'
                : 'Email is optional. Enter it only if this device holds more than one account.'}
            </p>
          </div>

          <InputField
            label={isKn ? 'ಇಮೇಲ್ ವಿಳಾಸ (ಐಚ್ಛಿಕ)' : 'Email address (optional)'}
            type="email"
            autoComplete="username webauthn"
            placeholder="ramesh@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--gh-danger)] bg-[rgba(181,75,75,0.12)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
            >
              {errorMessage}
            </div>
          ) : null}

          {!selectedRole ? (
            <p className="text-center text-xs font-medium text-[var(--gh-ink-muted)]">
              {isKn
                ? 'ಸೈನ್ ಇನ್ ಮಾಡಲು ಮೊದಲು ಮೇಲಿನ ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ'
                : 'Select your role above to sign in'}
            </p>
          ) : null}

          <span className="block w-full [&>button]:border-[#B3482C] [&>button]:bg-[#B3482C] [&>button]:text-[#FAF7F2] [&>button:hover]:bg-[#9A3C23]">
            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={submitting}
              disabled={!isOnline || !selectedRole}
              leftIcon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
            >
              {isKn ? 'ಪಾಸ್‌ಕೀ ಮೂಲಕ ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign in with Passkey'}
            </Button>
          </span>
        </form>
      ) : (
        <form
          onSubmit={(e) =>
            void (challengeId ? handleConfirmRecoveryReset(e) : handleRequestRecoveryOtp(e))
          }
          className="space-y-4"
          noValidate
        >
          {!recoveryAvailable ? (
            <div
              role="status"
              className="rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-4 text-sm leading-relaxed text-[var(--gh-ink)]"
            >
              {isKn
                ? 'ಇಮೇಲ್ ಮರುಹೊಂದಿಸುವ ಸೇವೆ ಪ್ರಸ್ತುತ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಸೈನ್ ಇನ್ ಮಾಡಿ ಅಥವಾ ಬೆಂಬಲವನ್ನು ಸಂಪರ್ಕಿಸಿ.'
                : 'Email password reset is currently unavailable. Please sign in with your passkey or contact support.'}
            </div>
          ) : null}

          <InputField
            label={isKn ? 'ಇಮೇಲ್ ವಿಳಾಸ' : 'Email address'}
            type="email"
            autoComplete="email"
            placeholder="ramesh@example.com"
            value={email}
            disabled={Boolean(challengeId)}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          {challengeId ? (
            <>
              <InputField
                label={isKn ? '6-ಅಂಕಿಯ ಪರಿಶೀಲನಾ ಕೋಡ್' : '6-digit verification code'}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="••••••"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />

              <div className="relative">
                <InputField
                  label={isKn ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್' : 'New password'}
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder={isKn ? 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು' : 'At least 8 characters'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  aria-label={
                    showNewPassword
                      ? isKn
                        ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ'
                        : 'Hide password'
                      : isKn
                        ? 'ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ'
                        : 'Show password'
                  }
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute right-2 top-[34px] flex h-10 w-10 items-center justify-center rounded-[6px] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <InputField
                label={isKn ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ' : 'Confirm new password'}
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={isKn ? 'ಮತ್ತೆ ನಮೂದಿಸಿ' : 'Re-enter new password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </>
          ) : null}

          {infoMessage ? (
            <div
              role="status"
              className="rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-3.5 text-sm text-[var(--gh-ink)]"
            >
              {infoMessage}
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--gh-danger)] bg-[rgba(181,75,75,0.12)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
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
              disabled={
                !isOnline || !recoveryAvailable || (Boolean(challengeId) && otpCode.length !== 6)
              }
            >
              {challengeId
                ? isKn
                  ? 'ಪಾಸ್‌ವರ್ಡ್ ಉಳಿಸಿ ಮತ್ತು ಸೈನ್ ಇನ್ ಮಾಡಿ'
                  : 'Save password & sign in'
                : isKn
                  ? 'ಪರಿಶೀಲನಾ ಕೋಡ್ ಕಳುಹಿಸಿ'
                  : 'Send verification code'}
            </Button>
          </span>

          <div className="flex items-center justify-between text-xs text-[var(--gh-ink-soft)]">
            <button
              type="button"
              className="underline-offset-4 hover:underline"
              onClick={() => selectMode('password')}
            >
              {isKn ? 'ಲಾಗಿನ್‌ಗೆ ಹಿಂತಿರುಗಿ' : 'Back to sign in'}
            </button>
            {challengeId ? (
              <button
                type="button"
                disabled={resendSeconds > 0 || submitting}
                className="text-[var(--gh-accent)] disabled:opacity-50"
                onClick={(e) => void handleRequestRecoveryOtp(e)}
              >
                {resendSeconds > 0
                  ? isKn
                    ? `${resendSeconds} ಸೆಕೆಂಡಿನಲ್ಲಿ ಮರುಕಳುಹಿಸಿ`
                    : `Resend in ${resendSeconds}s`
                  : isKn
                    ? 'ಕೋಡ್ ಮರುಕಳುಹಿಸಿ'
                    : 'Resend code'}
              </button>
            ) : null}
          </div>
        </form>
      )}

    </AuthPageShell>
  );
}
