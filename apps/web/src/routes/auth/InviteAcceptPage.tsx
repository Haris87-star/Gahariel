import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Hammer,
  HardHat,
  Home,
  KeyRound,
  Lock,
  Mail,
  Package,
  Phone,
  Wallet,
} from 'lucide-react';
import {
  CONSTRUCTION_TRADE_CATALOG,
  formatIndianPhoneDisplay,
  formatTradeLabel,
  normalizePhoneToE164,
  type ConstructionTradeCode,
} from '@gahariel/schemas';
import { Button, InputField, LoadingState, SelectField, StatusIndicator } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { humanizeRole } from '../../i18n/statusLabels.js';
import { apiRequest, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { routeForRole } from '../app/AppShellGuards.js';
import { AuthPageShell } from './AuthPageShell.js';

const invitationPreviewSchema = z.object({
  tenantName: z.string(),
  projectName: z.string().nullable(),
  roleCode: z.string(),
  recipientName: z.string().nullable(),
  tradeCode: z.string().nullable().optional(),
  tradeCustomLabel: z.string().nullable().optional(),
  requiresEmailMatch: z.boolean(),
  requiresPhoneMatch: z.boolean().optional(),
  targetEmail: z.string().nullable().optional(),
  targetPhone: z.string().nullable().optional(),
  targetEmailHint: z.string().nullable(),
  expiresAt: z.string(),
});

const acceptInviteSchema = z.object({
  accepted: z.boolean(),
  tenantId: z.string(),
  roleCode: z.string(),
  projectId: z.string().nullable().optional(),
});

const passwordInviteRegisterSchema = z.object({
  userId: z.string(),
  activeTenantId: z.string().nullable(),
  tenantId: z.string().nullable().optional(),
  roleCode: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  csrfToken: z.string(),
});

const registerInviteVerifySchema = z.object({
  userId: z.string(),
  activeTenantId: z.string().nullable(),
  recoveryCodes: z.array(z.string()),
});

function roleBadgeMeta(roleCode: string, locale: 'en' | 'kn') {
  switch (roleCode) {
    case 'customer':
      return {
        icon: <Home className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಮನೆ ಮಾಲೀಕ / ಗ್ರಾಹಕ' : 'Homeowner / Customer',
      };
    case 'worker_subcontractor':
    case 'worker':
      return {
        icon: <Hammer className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಸೈಟ್ ಕಾರ್ಮಿಕ' : 'Site Crew / Worker',
      };
    case 'supervisor_engineer':
    case 'supervisor':
      return {
        icon: <HardHat className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕ' : 'Site Supervisor',
      };
    case 'supplier':
      return {
        icon: <Package className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಸರಬರಾಜುದಾರ' : 'Material Supplier',
      };
    case 'contractor_manager':
      return {
        icon: <Building2 className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಕಾರ್ಯಾಚರಣೆ ವ್ಯವಸ್ಥಾಪಕ' : 'Operations Manager',
      };
    case 'contractor_owner':
    case 'contractor_admin':
      return {
        icon: <Building2 className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರ / ವ್ಯವಹಾರ' : 'Contractor / Business',
      };
    case 'accountant':
      return {
        icon: <Wallet className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಲೆಕ್ಕಪತ್ರಗಾರ' : 'Accountant',
      };
    default:
      return {
        icon: <Building2 className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ವ್ಯವಹಾರ ಸದಸ್ಯ' : 'Business Member',
      };
  }
}

export default function InviteAcceptPage() {
  const { token = '' } = useParams();
  const { locale, contrast, isOnline } = usePreferences();
  const { authenticated, csrfToken, refreshAuth } = useAuth();
  const navigate = useNavigate();

  const [loadingInvite, setLoadingInvite] = useState(true);
  const [invite, setInvite] = useState<z.infer<typeof invitationPreviewSchema> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [workerTradeCode, setWorkerTradeCode] = useState<ConstructionTradeCode>('mason');
  const [workerTradeCustomLabel, setWorkerTradeCustomLabel] = useState('');
  const [contactMethod, setContactMethod] = useState<'phone' | 'email'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signupMethod, setSignupMethod] = useState<'password' | 'passkey'>('password');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  useEffect(() => {
    let active = true;
    void apiRequest(`/api/v1/invitations/${encodeURIComponent(token)}`, invitationPreviewSchema)
      .then((res) => {
        if (!active) return;
        setInvite(res.data);
        if (res.data.recipientName) {
          setDisplayName(res.data.recipientName);
        }
        if (res.data.targetPhone) {
          setPhoneInput(formatIndianPhoneDisplay(res.data.targetPhone));
          setContactMethod('phone');
        } else if (res.data.targetEmail) {
          setEmail(res.data.targetEmail);
          setContactMethod('email');
        }
        if (res.data.targetEmail && !res.data.targetPhone) {
          setEmail(res.data.targetEmail);
        }
        setLoadingInvite(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          localizeApiError(
            err,
            locale,
            'Invitation link is invalid or has expired.',
            'ಆಹ್ವಾನ ಲಿಂಕ್ ಮಾನ್ಯವಾಗಿಲ್ಲ ಅಥವಾ ಅವಧಿ ಮೀರಿದೆ.',
          ),
        );
        setLoadingInvite(false);
      });
    return () => {
      active = false;
    };
  }, [token, locale]);

  const needsWorkerTradePick = Boolean(
    invite && invite.roleCode === 'worker_subcontractor' && !invite.tradeCode,
  );
  const selectedWorkerTradeCustom =
    needsWorkerTradePick && workerTradeCode === 'other' && workerTradeCustomLabel.trim()
      ? workerTradeCustomLabel.trim()
      : undefined;

  async function handleAcceptAuthenticated() {
    setActionError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest(
        `/api/v1/invitations/${encodeURIComponent(token)}/accept`,
        acceptInviteSchema,
        {
          method: 'POST',
          body: needsWorkerTradePick
            ? {
                tradeCode: workerTradeCode,
                ...(selectedWorkerTradeCustom ? { tradeCustomLabel: selectedWorkerTradeCustom } : {}),
              }
            : {},
          csrfToken,
        },
      );
      await refreshAuth();
      void navigate(routeForRole(res.data.roleCode), { replace: true });
    } catch (err) {
      setActionError(
        localizeApiError(err, locale, 'Unable to accept invitation.', 'ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasswordInviteRegister(event: FormEvent) {
    event.preventDefault();
    setActionError(null);

    if (displayName.trim().length < 2) {
      setActionError(
        locale === 'kn'
          ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter your full name.',
      );
      return;
    }

    const usingPhone = contactMethod === 'phone';
    const normalizedPhone = usingPhone ? normalizePhoneToE164(phoneInput) : null;
    const trimmedEmail = email.trim();
    if (usingPhone) {
      if (!normalizedPhone) {
        setActionError(
          locale === 'kn'
            ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಭಾರತೀಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (+91).'
            : 'Please enter a valid 10-digit Indian mobile number (+91).',
        );
        return;
      }
    } else if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setActionError(
        locale === 'kn'
          ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter a valid email address.',
      );
      return;
    }
    if (password.length < 8) {
      setActionError(
        locale === 'kn'
          ? 'ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು.'
          : 'Password must be at least 8 characters long.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest(
        '/api/v1/auth/password/register',
        passwordInviteRegisterSchema,
        {
          method: 'POST',
          body: {
            ...(usingPhone && normalizedPhone
              ? { phone: normalizedPhone }
              : { email: trimmedEmail }),
            password,
            displayName: displayName.trim(),
            preferredLocale: locale,
            highContrastPref: contrast === 'high',
            inviteToken: token,
            ...(needsWorkerTradePick
              ? {
                  tradeCode: workerTradeCode,
                  ...(selectedWorkerTradeCustom
                    ? { tradeCustomLabel: selectedWorkerTradeCustom }
                    : {}),
                }
              : {}),
          },
        },
      );
      await refreshAuth();
      const targetRoute = routeForRole(res.data.roleCode ?? invite?.roleCode);
      void navigate(targetRoute, { replace: true });
    } catch (err) {
      setActionError(
        localizeApiError(
          err,
          locale,
          'Unable to create account and accept invitation.',
          'ಖಾತೆ ರಚಿಸಿ ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleNewAccountFromInvite(event: FormEvent) {
    event.preventDefault();
    setActionError(null);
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
            inviteToken: token,
          },
        },
      );

      const attestation = await startRegistration({
        optionsJSON: optsRes.data.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });

      const verifyRes = await apiRequest(
        '/api/v1/auth/register/verify',
        registerInviteVerifySchema,
        {
          method: 'POST',
          body: {
            challengeId: optsRes.data.challengeId,
            credential: attestation,
            friendlyName: 'Invited Device Passkey',
          },
        },
      );

      setRecoveryCodes(verifyRes.data.recoveryCodes);
      await refreshAuth();
    } catch (err) {
      setActionError(
        localizeApiError(
          err,
          locale,
          'Unable to create account and accept invitation.',
          'ಖಾತೆ ರಚಿಸಿ ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const roleMeta = invite ? roleBadgeMeta(invite.roleCode, locale) : null;

  return (
    <AuthPageShell
      title={locale === 'kn' ? 'ವ್ಯವಹಾರ ಆಹ್ವಾನ' : 'Workspace Invitation'}
      subtitle={
        locale === 'kn'
          ? 'ಸೇರುವ ಮೊದಲು ನಿರ್ಮಾಣ ಸಂಸ್ಥೆ ಮತ್ತು ನಿಮ್ಮ ಪಾತ್ರದ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.'
          : 'Review the construction business and your assigned role before accepting access.'
      }
    >
      {loadingInvite ? (
        <LoadingState label={locale === 'kn' ? 'ಆಹ್ವಾನ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ' : 'Verifying invitation'} />
      ) : loadError || !invite || !roleMeta ? (
        <div className="space-y-4">
          <StatusIndicator
            tone="critical"
            label={loadError ?? (locale === 'kn' ? 'ಅಮಾನ್ಯ ಆಹ್ವಾನ' : 'Invalid invitation')}
          />
          <Link to="/" className="inline-block text-sm text-[var(--gh-accent)] underline">
            {locale === 'kn' ? 'ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ' : 'Back to home'}
          </Link>
        </div>
      ) : recoveryCodes ? (
        <div className="space-y-4">
          <StatusIndicator
            tone="verified"
            label={locale === 'kn' ? 'ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಲಾಗಿದೆ' : 'Invitation Accepted'}
          />
          <p className="text-sm text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ನಿಮ್ಮ ಸಾಧನ ಕಳೆದುಹೋದರೆ ಬಳಸಲು ಈ ರಿಕವರಿ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಸಿ:'
              : 'Save these single-use recovery codes before entering your workspace:'}
          </p>
          <ul className="grid grid-cols-1 gap-2 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4 sm:grid-cols-2">
            {recoveryCodes.map((code) => (
              <li
                key={code}
                className="rounded-[4px] bg-[var(--gh-bg)] px-3 py-2 text-center font-mono text-sm text-[var(--gh-ink)]"
              >
                {code}
              </li>
            ))}
          </ul>
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() => {
              void navigate(routeForRole(invite.roleCode), { replace: true });
            }}
          >
            {locale === 'kn' ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ' : 'Open Workspace'}
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-[8px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] p-5">
            <div className="flex items-start gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]">
                {roleMeta.icon}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--gh-accent)]">
                    {humanizeRole(invite.roleCode, locale)}
                  </p>
                  {invite.roleCode === 'worker_subcontractor' && invite.tradeCode ? (
                    <span className="inline-flex items-center rounded-[5px] border border-[var(--gh-accent)]/50 bg-[var(--gh-bg-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--gh-ink)]">
                      {formatTradeLabel(invite.tradeCode, invite.tradeCustomLabel, locale)}
                    </span>
                  ) : null}
                </div>
                <h2 className="text-xl font-semibold text-[var(--gh-ink)]">{invite.tenantName}</h2>
                <p className="text-sm text-[var(--gh-ink-soft)]">
                  {invite.projectName ?? (locale === 'kn' ? 'ಸಂಸ್ಥೆಯ ಸದಸ್ಯತ್ವ' : 'Organization access')}
                  {invite.targetPhone
                    ? ` · ${formatIndianPhoneDisplay(invite.targetPhone)}`
                    : invite.targetEmailHint
                      ? ` · ${invite.targetEmailHint}`
                      : ''}
                </p>
              </div>
            </div>
          </div>

          {actionError ? (
            <div
              role="alert"
              className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
            >
              {actionError}
            </div>
          ) : null}

          {authenticated ? (
            <div className="space-y-4">
              {needsWorkerTradePick ? (
                <div className="space-y-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] p-3.5">
                  <SelectField
                    label={
                      locale === 'kn' ? 'ನಿಮ್ಮ ಕೆಲಸ / ವೃತ್ತಿ' : 'Your Construction Trade / Craft'
                    }
                    value={workerTradeCode}
                    onChange={(e) => setWorkerTradeCode(e.target.value as ConstructionTradeCode)}
                    options={CONSTRUCTION_TRADE_CATALOG.map((item) => ({
                      value: item.value,
                      label: locale === 'kn' ? item.kn : item.en,
                    }))}
                  />
                  {workerTradeCode === 'other' ? (
                    <InputField
                      label={locale === 'kn' ? 'ವಿಶೇಷ ಕೆಲಸದ ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Custom Trade (Optional)'}
                      placeholder={
                        locale === 'kn' ? 'ಉದಾ. ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ / POP' : 'e.g. Waterproofing / POP'
                      }
                      value={workerTradeCustomLabel}
                      onChange={(e) => setWorkerTradeCustomLabel(e.target.value)}
                    />
                  ) : null}
                </div>
              ) : null}
              <Button
                type="button"
                size="lg"
                className="min-h-[56px] w-full"
                loading={submitting}
                disabled={!isOnline}
                onClick={() => {
                  void handleAcceptAuthenticated();
                }}
                leftIcon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'ಸಮ್ಮತಿಸಿ ಮತ್ತು ಕಾರ್ಯಕ್ಷೇತ್ರಕ್ಕೆ ಸೇರಿ' : 'Accept & Join Workspace'}
              </Button>
            </div>
          ) : (
            <div className="space-y-5">
              <div
                role="tablist"
                aria-label={locale === 'kn' ? 'ನೋಂದಣಿ ವಿಧಾನ' : 'Account registration method'}
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={signupMethod === 'password'}
                  onClick={() => {
                    setSignupMethod('password');
                    setActionError(null);
                  }}
                  className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[6px] border px-3 py-2 text-sm font-semibold transition-colors ${
                    signupMethod === 'password'
                      ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                      : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
                  }`}
                >
                  <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಮೊಬೈಲ್ / ಪಾಸ್‌ವರ್ಡ್' : 'Mobile / Password'}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={signupMethod === 'passkey'}
                  onClick={() => {
                    setSignupMethod('passkey');
                    setActionError(null);
                  }}
                  className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[6px] border px-3 py-2 text-sm font-semibold transition-colors ${
                    signupMethod === 'passkey'
                      ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                      : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
                  }`}
                >
                  <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಪಾಸ್‌ಕೀ' : 'Passkey'}</span>
                </button>
              </div>

              {signupMethod === 'password' ? (
                <form
                  onSubmit={(e) => void handlePasswordInviteRegister(e)}
                  className="space-y-4"
                  noValidate
                >
                  {!invite.requiresEmailMatch && !invite.requiresPhoneMatch ? (
                    <div
                      role="group"
                      aria-label={locale === 'kn' ? 'ಸಂಪರ್ಕ ವಿಧಾನ' : 'Sign-up contact method'}
                      className="grid grid-cols-2 gap-2"
                    >
                      <button
                        type="button"
                        aria-pressed={contactMethod === 'phone'}
                        onClick={() => {
                          setContactMethod('phone');
                          setActionError(null);
                        }}
                        className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          contactMethod === 'phone'
                            ? 'border-[var(--gh-accent)] bg-[var(--gh-bg-soft)] text-[var(--gh-ink)] ring-1 ring-[var(--gh-accent)]'
                            : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
                        }`}
                      >
                        <Phone className="h-3.5 w-3.5 text-[var(--gh-accent)]" aria-hidden="true" />
                        <span>{locale === 'kn' ? 'ಮೊಬೈಲ್ (+91)' : 'Mobile (+91)'}</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={contactMethod === 'email'}
                        onClick={() => {
                          setContactMethod('email');
                          setActionError(null);
                        }}
                        className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          contactMethod === 'email'
                            ? 'border-[var(--gh-accent)] bg-[var(--gh-bg-soft)] text-[var(--gh-ink)] ring-1 ring-[var(--gh-accent)]'
                            : 'border-[var(--gh-hairline)] bg-[var(--gh-surface)] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
                        }`}
                      >
                        <Mail className="h-3.5 w-3.5 text-[var(--gh-accent)]" aria-hidden="true" />
                        <span>{locale === 'kn' ? 'ಇಮೇಲ್' : 'Email'}</span>
                      </button>
                    </div>
                  ) : null}

                  <InputField
                    label={locale === 'kn' ? 'ಪೂರ್ಣ ಹೆಸರು' : 'Full name'}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                  {needsWorkerTradePick ? (
                    <div className="space-y-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] p-3.5">
                      <SelectField
                        label={
                          locale === 'kn'
                            ? 'ನಿಮ್ಮ ಕೆಲಸ / ವೃತ್ತಿ'
                            : 'Your Construction Trade / Craft'
                        }
                        value={workerTradeCode}
                        onChange={(e) =>
                          setWorkerTradeCode(e.target.value as ConstructionTradeCode)
                        }
                        options={CONSTRUCTION_TRADE_CATALOG.map((item) => ({
                          value: item.value,
                          label: locale === 'kn' ? item.kn : item.en,
                        }))}
                      />
                      {workerTradeCode === 'other' ? (
                        <InputField
                          label={
                            locale === 'kn' ? 'ವಿಶೇಷ ಕೆಲಸದ ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Custom Trade (Optional)'
                          }
                          placeholder={
                            locale === 'kn'
                              ? 'ಉದಾ. ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ / POP'
                              : 'e.g. Waterproofing / POP'
                          }
                          value={workerTradeCustomLabel}
                          onChange={(e) => setWorkerTradeCustomLabel(e.target.value)}
                        />
                      ) : null}
                    </div>
                  ) : null}
                  {contactMethod === 'phone' ? (
                    <InputField
                      label={locale === 'kn' ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (+91)' : 'Mobile number (+91)'}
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
                      label={locale === 'kn' ? 'ಇಮೇಲ್ ವಿಳಾಸ' : 'Email address'}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  )}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="invite-password"
                      className="block text-[15px] font-medium text-[var(--gh-ink)]"
                    >
                      {locale === 'kn' ? 'ಪಾಸ್‌ವರ್ಡ್' : 'Password'}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="invite-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                        placeholder={
                          locale === 'kn' ? 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು' : 'Minimum 8 characters'
                        }
                        className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] pr-12 pl-3.5 text-base text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] transition-colors focus:border-[var(--gh-accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={
                          showPassword
                            ? locale === 'kn'
                              ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ'
                              : 'Hide password'
                            : locale === 'kn'
                              ? 'ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ'
                              : 'Show password'
                        }
                        className="absolute right-1.5 inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-[6px] text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    className="min-h-[56px] w-full"
                    loading={submitting}
                    disabled={!isOnline}
                    leftIcon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
                  >
                    {locale === 'kn'
                      ? 'ಖಾತೆ ರಚಿಸಿ ಮತ್ತು ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಿ'
                      : 'Create Account & Accept Invitation'}
                  </Button>
                </form>
              ) : (
                <form
                  onSubmit={(e) => void handleNewAccountFromInvite(e)}
                  className="space-y-4"
                  noValidate
                >
                  <InputField
                    label={locale === 'kn' ? 'ನಿಮ್ಮ ಹೆಸರು' : 'Your name'}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಇಮೇಲ್ ವಿಳಾಸ' : 'Email address'}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  <Button
                    type="submit"
                    size="lg"
                    className="min-h-[56px] w-full"
                    loading={submitting}
                    disabled={!isOnline}
                    leftIcon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
                  >
                    {locale === 'kn'
                      ? 'ಪಾಸ್‌ಕೀ ರಚಿಸಿ ಮತ್ತು ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಿ'
                      : 'Create Passkey & Accept Invitation'}
                  </Button>
                </form>
              )}

              <p className="text-center text-sm text-[var(--gh-ink-soft)]">
                <Link
                  to={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
                  state={{ from: `/invite/${token}` }}
                  className="font-medium text-[var(--gh-accent)] underline-offset-4 hover:underline"
                >
                  {locale === 'kn'
                    ? 'ಈಗಾಗಲೇ ಖಾತೆ ಇದೆಯೇ? ಸೈನ್ ಇನ್ ಮಾಡಿ'
                    : 'Already have an account? Sign in'}
                </Link>
              </p>
            </div>
          )}
        </div>
      )}
    </AuthPageShell>
  );
}
