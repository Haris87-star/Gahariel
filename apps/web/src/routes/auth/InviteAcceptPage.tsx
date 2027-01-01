import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import {
  Building2,
  CheckCircle2,
  Hammer,
  HardHat,
  Home,
  KeyRound,
  Package,
  Wallet,
} from 'lucide-react';
import { Button, InputField, LoadingState, StatusIndicator } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { humanizeRole } from '../../i18n/statusLabels.js';
import { apiRequest, webauthnOptionsResponseSchema } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthPageShell } from './AuthPageShell.js';

const invitationPreviewSchema = z.object({
  tenantName: z.string(),
  projectName: z.string().nullable(),
  roleCode: z.string(),
  recipientName: z.string().nullable(),
  requiresEmailMatch: z.boolean(),
  targetEmailHint: z.string().nullable(),
  expiresAt: z.string(),
});

const acceptInviteSchema = z.object({
  accepted: z.boolean(),
  tenantId: z.string(),
  roleCode: z.string(),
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
    case 'worker':
      return {
        icon: <Hammer className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಸೈಟ್ ಕಾರ್ಮಿಕ' : 'Site Worker',
      };
    case 'supervisor':
      return {
        icon: <HardHat className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕ' : 'Site Supervisor',
      };
    case 'supplier':
      return {
        icon: <Package className="h-7 w-7 text-[var(--gh-accent)]" aria-hidden="true" />,
        label: locale === 'kn' ? 'ಸರಬರಾಜುದಾರ' : 'Supplier',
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
  const [email, setEmail] = useState('');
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

  async function handleAcceptAuthenticated() {
    setActionError(null);
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/invitations/${encodeURIComponent(token)}/accept`,
        acceptInviteSchema,
        {
          method: 'POST',
          body: {},
          csrfToken,
        },
      );
      await refreshAuth();
      void navigate('/app', { replace: true });
    } catch (err) {
      setActionError(
        localizeApiError(err, locale, 'Unable to accept invitation.', 'ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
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
              void navigate('/app', { replace: true });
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
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--gh-accent)]">
                  {humanizeRole(invite.roleCode, locale)}
                </p>
                <h2 className="text-xl font-semibold text-[var(--gh-ink)]">{invite.tenantName}</h2>
                <p className="text-sm text-[var(--gh-ink-soft)]">
                  {invite.projectName ?? (locale === 'kn' ? 'ಸಂಸ್ಥೆಯ ಸದಸ್ಯತ್ವ' : 'Organization access')}
                  {invite.targetEmailHint ? ` · ${invite.targetEmailHint}` : ''}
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
              <p className="text-center text-sm text-[var(--gh-ink-soft)]">
                {locale === 'kn' ? 'ಈಗಾಗಲೇ ಖಾತೆ ಇದೆಯೇ?' : 'Already have a passkey?'}{' '}
                <Link
                  to="/login"
                  state={{ from: `/invite/${token}` }}
                  className="text-[var(--gh-accent)] underline-offset-4 hover:underline"
                >
                  {locale === 'kn' ? 'ಮೊದಲು ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign in first'}
                </Link>
              </p>
            </form>
          )}
        </div>
      )}
    </AuthPageShell>
  );
}
