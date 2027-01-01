import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Building2, Plus, ShieldCheck, WifiOff } from 'lucide-react';
import { Button, EmptyState, InputField, StatusIndicator, SurfaceCard } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { humanizeRole, humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest, clearApiCache } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';

const createBusinessResponseSchema = z.object({
  tenantId: z.string(),
  slug: z.string(),
  name: z.string(),
  city: z.string(),
  roleCode: z.string(),
});

const switchWorkspaceResponseSchema = z.object({
  activeMembership: z.object({
    tenantId: z.string(),
    tenantName: z.string(),
    roleCode: z.string(),
  }),
});

export function routeForRole(roleCode: string | undefined): string {
  switch (roleCode) {
    case 'contractor_owner':
    case 'contractor_manager':
      return '/app/contractor';
    case 'customer':
      return '/app/customer';
    case 'worker_subcontractor':
      return '/app/worker';
    case 'supervisor_engineer':
      return '/app/supervisor';
    case 'supplier':
      return '/app/supplier';
    case 'accountant':
      return '/app/accountant';
    default:
      return '/app?manage=1';
  }
}

export default function WorkspaceHubPage() {
  const { user, activeMembership, memberships, csrfToken, refreshAuth } = useAuth();
  const { locale, isOnline } = usePreferences();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const manageMode = searchParams.get('manage') === '1';

  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [legalName, setLegalName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [switchingTenantId, setSwitchingTenantId] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const mutationIdRef = useRef<string>(crypto.randomUUID());

  if (!manageMode) {
    if (activeMembership) {
      return <Navigate to={routeForRole(activeMembership.roleCode)} replace />;
    }
    if (user?.isPlatformAdmin && memberships.length === 0) {
      return <Navigate to="/app/admin" replace />;
    }
  }

  async function handleOpenWorkspace(tenantId: string, roleCode: string) {
    setSwitchError(null);
    if (tenantId === activeMembership?.tenantId) {
      void navigate(routeForRole(roleCode));
      return;
    }
    if (!isOnline) {
      setSwitchError(
        locale === 'kn'
          ? 'ಬೇರೆ ಕಾರ್ಯಕ್ಷೇತ್ರಕ್ಕೆ ಬದಲಾಯಿಸಲು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ.'
          : 'An internet connection is required to switch to another workspace.',
      );
      return;
    }
    setSwitchingTenantId(tenantId);
    try {
      await apiRequest('/api/v1/workspaces/switch', switchWorkspaceResponseSchema, {
        method: 'POST',
        body: { tenantId },
        csrfToken,
      });
      clearApiCache();
      await refreshAuth();
      void navigate(routeForRole(roleCode));
    } catch (err) {
      setSwitchError(
        localizeApiError(
          err,
          locale,
          'Unable to switch workspace.',
          'ಕಾರ್ಯಕ್ಷೇತ್ರವನ್ನು ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSwitchingTenantId(null);
    }
  }

  async function handleCreateBusiness(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    if (name.trim().length < 2) {
      setErrorMessage(
        locale === 'kn'
          ? 'ದಯವಿಟ್ಟು ವ್ಯವಹಾರದ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳು).'
          : 'Please enter a business name (at least 2 characters).',
      );
      return;
    }
    setSubmitting(true);

    try {
      await apiRequest('/api/v1/businesses', createBusinessResponseSchema, {
        method: 'POST',
        body: {
          name: name.trim(),
          city: city.trim() || 'Bengaluru',
          ...(legalName.trim() ? { legalName: legalName.trim() } : {}),
          clientMutationId: mutationIdRef.current,
        },
        csrfToken,
      });

      mutationIdRef.current = crypto.randomUUID();
      await refreshAuth();
      void navigate('/app/contractor', { replace: true });
    } catch (err) {
      setErrorMessage(
        localizeApiError(
          err,
          locale,
          'Unable to create business workspace.',
          'ವ್ಯವಹಾರವನ್ನು ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthenticatedShell
      roleLabel={locale === 'kn' ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ಕೇಂದ್ರ' : 'Workspace Hub'}
      navItems={[
        {
          to: '/app?manage=1',
          label: locale === 'kn' ? 'ವ್ಯವಹಾರಗಳು' : 'Businesses',
          icon: <Building2 className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-8">
        <ContextualPageHeader
          eyebrow={locale === 'kn' ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ಕೇಂದ್ರ' : 'Workspace Hub'}
          title={
            locale === 'kn' ? 'ನಿಮ್ಮ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆ ಕಾರ್ಯಕ್ಷೇತ್ರಗಳು' : 'Construction Business Workspaces'
          }
          subtitle={
            locale === 'kn'
              ? 'ಹೊಸ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಯನ್ನು ಪ್ರಾರಂಭಿಸಿ ಅಥವಾ ಅಸ್ತಿತ್ವದಲ್ಲಿರುವ ಕಾರ್ಯಕ್ಷೇತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ.'
              : 'Select an existing workspace or register an independent contracting business under your account.'
          }
          imageSrc="/images/sunlit/site-construction.webp"
        />

        {!isOnline ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-[8px] border border-[#8C5610] bg-[rgba(198,139,60,0.14)] p-3.5 text-sm text-[var(--gh-ink)]"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8C5610]" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? 'ನೀವು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿದ್ದೀರಿ. ಹೊಸ ಸಂಸ್ಥೆ ರಚಿಸಲು ಅಥವಾ ಬೇರೆ ಕಾರ್ಯಕ್ಷೇತ್ರಕ್ಕೆ ಬದಲಾಯಿಸಲು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ.'
                : 'You are offline. Creating a new business or switching to another workspace requires an internet connection.'}
            </span>
          </div>
        ) : null}

        {switchError ? (
          <div
            role="alert"
            className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
          >
            {switchError}
          </div>
        ) : null}

        {memberships.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {memberships.map((m) => {
              const isCurrent = m.tenantId === activeMembership?.tenantId;
              return (
                <SurfaceCard key={m.tenantId} elevated={isCurrent}>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                        {m.tenantName}
                      </h2>
                      {isCurrent ? (
                        <StatusIndicator
                          tone="bronze"
                          label={locale === 'kn' ? 'ಪ್ರಸ್ತುತ' : 'Current'}
                        />
                      ) : null}
                    </div>
                    <p className="text-sm text-[var(--gh-ink-soft)]">
                      {m.tenantSlug} · {humanizeRole(m.roleCode, locale)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                    <StatusIndicator
                      tone={m.tenantStatus === 'active' ? 'verified' : 'critical'}
                      label={humanizeStatus(m.tenantStatus, locale).label}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      className="min-h-[48px]"
                      loading={switchingTenantId === m.tenantId}
                      disabled={switchingTenantId !== null || (!isCurrent && !isOnline)}
                      onClick={() => void handleOpenWorkspace(m.tenantId, m.roleCode)}
                    >
                      {locale === 'kn' ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ' : 'Open Workspace'}
                    </Button>
                  </div>
                </SurfaceCard>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title={locale === 'kn' ? 'ಇನ್ನೂ ಯಾವುದೇ ಕಾರ್ಯಕ್ಷೇತ್ರ ಸೇರಿಲ್ಲ' : 'No workspaces joined yet'}
            description={
              locale === 'kn'
                ? 'ಹೊಸ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಯನ್ನು ಕೆಳಗೆ ನೋಂದಾಯಿಸಿ ಅಥವಾ ನಿಮ್ಮ ಗುತ್ತಿಗೆದಾರರಿಂದ ಆಹ್ವಾನ ಲಿಂಕ್ ಸ್ವೀಕರಿಸಿ.'
                : 'Register a new contracting business below, or accept an invitation link from your contractor.'
            }
            {...(user?.isPlatformAdmin
              ? {
                  actionLabel: locale === 'kn' ? 'ಸ್ಥಾಪಕ ಕೇಂದ್ರ ತೆರೆಯಿರಿ' : 'Open Founder Command Centre',
                  onAction: () => void navigate('/app/admin'),
                }
              : {})}
          />
        )}

        <SurfaceCard elevated>
          <div className="space-y-1">
            <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? 'ಹೊಸ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆ ರಚಿಸಿ' : 'Create Contracting Business'}
            </h2>
            <p className="text-sm text-[var(--gh-ink-soft)]">
              {locale === 'kn'
                ? 'ಪ್ರತಿ ಸಂಸ್ಥೆಯು ಪ್ರತ್ಯೇಕ ಟೆನೆಂಟ್ ಡೇಟಾ ಮತ್ತು ಪಾತ್ರಾಧಾರಿತ ಪ್ರವೇಶವನ್ನು ಹೊಂದಿರುತ್ತದೆ.'
                : 'Each business gets isolated tenant records, role-based access, and idempotent creation.'}
            </p>
          </div>
          <form
            onSubmit={(e) => void handleCreateBusiness(e)}
            className="space-y-4 pt-4"
            noValidate
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <InputField
                label={locale === 'kn' ? 'ವ್ಯವಹಾರದ ಹೆಸರು' : 'Business name'}
                placeholder={locale === 'kn' ? 'ಕಾವೇರಿ ಬಿಲ್ಡರ್ಸ್' : 'Kaveri Builders'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ನಗರ' : 'City'}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                required
              />
            </div>

            <InputField
              label={
                locale === 'kn'
                  ? 'ಕಾನೂನುಬದ್ಧ ನೋಂದಾಯಿತ ಹೆಸರು (ಐಚ್ಛಿಕ)'
                  : 'Registered legal name (optional)'
              }
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
            />

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[var(--gh-danger)]"
              >
                {errorMessage}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--gh-ink-muted)]">
                <ShieldCheck className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                {locale === 'kn' ? 'ಸುರಕ್ಷಿತ ಏಕ-ಬಾರಿಯ ದಾಖಲಾತಿ' : 'Protected single submission'}
              </span>
              <Button
                type="submit"
                loading={submitting}
                disabled={!isOnline}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'ವ್ಯವಹಾರ ಪ್ರಾರಂಭಿಸಿ' : 'Create Business Workspace'}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      </div>
    </AuthenticatedShell>
  );
}
