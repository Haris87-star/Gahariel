import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Building2, Plus, ShieldCheck } from 'lucide-react';
import { Button, InputField, StatusIndicator, SurfaceCard } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { humanizeRole, humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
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

  async function handleCreateBusiness(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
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
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ನಿಮ್ಮ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆ ಕಾರ್ಯಕ್ಷೇತ್ರಗಳು' : 'Construction Business Workspaces'}
          </h1>
          <p className="mt-2 text-[15px] text-[#b9babd]">
            {locale === 'kn'
              ? 'ಹೊಸ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಯನ್ನು ಪ್ರಾರಂಭಿಸಿ ಅಥವಾ ಅಸ್ತಿತ್ವದಲ್ಲಿರುವ ಕಾರ್ಯಕ್ಷೇತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ.'
              : 'Select an existing workspace or register an independent contracting business under your account.'}
          </p>
        </div>

        {memberships.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {memberships.map((m) => (
              <SurfaceCard key={m.tenantId} elevated={m.tenantId === activeMembership?.tenantId}>
                <div className="space-y-1">
                  <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                    {m.tenantName}
                  </h2>
                  <p className="text-sm text-[#b9babd]">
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
                    onClick={() => {
                      void navigate(routeForRole(m.roleCode));
                    }}
                  >
                    {locale === 'kn' ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ' : 'Open Workspace'}
                  </Button>
                </div>
              </SurfaceCard>
            ))}
          </div>
        ) : null}

        <SurfaceCard elevated>
          <div className="space-y-1">
            <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ಹೊಸ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆ ರಚಿಸಿ' : 'Create Contracting Business'}
            </h2>
            <p className="text-sm text-[#b9babd]">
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
                className="rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3.5 text-sm font-medium text-[#ff9393]"
              >
                {errorMessage}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs text-[#929395]">
                <ShieldCheck className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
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
