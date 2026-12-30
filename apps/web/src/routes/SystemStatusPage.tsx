import { useCallback, useEffect, useState } from 'react';
import { Activity, Building2, RefreshCw, ShieldCheck } from 'lucide-react';
import { z } from 'zod';
import {
  healthResponseDataSchema,
  storageCapabilitiesSchema,
  versionResponseDataSchema,
  type HealthResponseData,
  type StorageCapabilities,
  type VersionResponseData,
} from '@gahariel/schemas';
import { Button, ErrorState, StatusIndicator, SurfaceCard, type NavItem } from '@gahariel/ui';
import { SkeletonCard } from '../components/AppStateViews.js';
import { localizeApiError } from '../i18n/errorMessages.js';
import { humanizeStatus } from '../i18n/statusLabels.js';
import { apiRequest } from '../lib/apiClient.js';
import { usePreferences } from '../state/PreferencesContext.js';
import { AuthenticatedShell } from './app/AppShellGuards.js';

const systemCheckResponseSchema = z.object({
  health: healthResponseDataSchema,
  version: versionResponseDataSchema,
  storage: storageCapabilitiesSchema,
});

export default function SystemStatusPage() {
  const { locale, isOnline, t } = usePreferences();
  const isKn = locale === 'kn';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponseData | null>(null);
  const [version, setVersion] = useState<VersionResponseData | null>(null);
  const [storage, setStorage] = useState<StorageCapabilities | null>(null);

  const fetchAllStatus = useCallback(async () => {
    const res = await apiRequest('/api/v1/admin/system-check', systemCheckResponseSchema);
    return res.data;
  }, []);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAllStatus();
      setHealth(result.health);
      setVersion(result.version);
      setStorage(result.storage);
    } catch (err) {
      setError(
        localizeApiError(err, locale, t.statusPage.apiUnreachable, t.statusPage.apiUnreachable),
      );
    } finally {
      setLoading(false);
    }
  }, [fetchAllStatus, locale, t.statusPage.apiUnreachable]);

  useEffect(() => {
    let active = true;
    void fetchAllStatus()
      .then((result) => {
        if (!active) return;
        setHealth(result.health);
        setVersion(result.version);
        setStorage(result.storage);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          localizeApiError(err, locale, t.statusPage.apiUnreachable, t.statusPage.apiUnreachable),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAllStatus, locale, t.statusPage.apiUnreachable]);

  const navItems: NavItem[] = [
    {
      to: '/app/admin',
      label: isKn ? 'ಆಡಳಿತ ಕೇಂದ್ರ' : 'Command Centre',
      icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
    {
      to: '/app/admin/system-status',
      label: isKn ? 'ಸಿಸ್ಟಮ್ ಪರಿಶೀಲನೆ' : 'System Check',
      icon: <Activity className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
    {
      to: '/app?manage=1',
      label: isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರಗಳು' : 'Workspaces',
      icon: <Building2 className="h-5 w-5" aria-hidden="true" />,
      end: true,
    },
  ];

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.admin} navItems={navItems}>
      <div className="space-y-6">
        {/* Sunlit Liquid Glass hero — replaces the old pitch-black banner */}
        <section className="gh-glass-strong rounded-[18px] border-l-4 border-l-[var(--gh-accent)] p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 max-w-3xl">
              <p className="text-xs font-semibold tracking-[0.18em] text-[var(--gh-accent)] uppercase">
                {isKn
                  ? 'ಸ್ಥಾಪಕ-ಮಾತ್ರ ಮೂಲಸೌಕರ್ಯ ಪರಿಶೀಲನೆ'
                  : 'Founder-only Infrastructure Diagnostics'}
              </p>
              <h1 className="mt-2 font-editorial text-3xl font-semibold text-[var(--gh-ink)] sm:text-4xl">
                {t.statusPage.title}
              </h1>
              <p className="mt-2 text-[15px] leading-relaxed text-[var(--gh-ink-soft)]">
                {t.statusPage.subtitle}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={loading}
              onClick={() => void handleRefresh()}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              className="shrink-0"
            >
              {t.statusPage.refreshLabel}
            </Button>
          </div>
        </section>

        <div className="space-y-6">
          {loading ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <SkeletonCard lines={3} />
              <SkeletonCard lines={3} />
            </div>
          ) : null}
          {error ? (
            <ErrorState
              title={t.statusPage.errorTitle}
              description={`${t.statusPage.errorBody} (${error})`}
              retryLabel={t.statusPage.refreshLabel}
              onRetry={() => void handleRefresh()}
            />
          ) : null}

          {!loading && !error && health && version && storage ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <SurfaceCard>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {t.statusPage.apiHealthTitle}
                  </h2>
                  <StatusIndicator
                    tone={health.status === 'ok' ? 'verified' : 'attention'}
                    label={humanizeStatus(health.status, locale).label}
                  />
                </div>
                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="flex items-start justify-between gap-4">
                    <dt className="shrink-0 font-medium text-[var(--gh-ink-muted)]">
                      {t.statusPage.serviceLabel}
                    </dt>
                    <dd className="min-w-0 text-right font-mono break-words text-[var(--gh-ink)]">
                      {health.service}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <dt className="shrink-0 font-medium text-[var(--gh-ink-muted)]">
                      {t.statusPage.environmentLabel}
                    </dt>
                    <dd className="min-w-0 text-right font-mono break-words text-[var(--gh-ink)]">
                      {health.environment}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <dt className="shrink-0 font-medium text-[var(--gh-ink-muted)]">
                      {t.statusPage.dbConfiguredLabel}
                    </dt>
                    <dd className="min-w-0 text-right font-mono break-words text-[var(--gh-ink)]">
                      {health.database.configured ? t.statusPage.yesLabel : t.statusPage.noLabel} (
                      {health.database.status === 'connected'
                        ? t.statusPage.dbConnected
                        : health.database.status === 'error'
                          ? t.statusPage.dbError
                          : t.statusPage.dbNotConfigured}
                      )
                    </dd>
                  </div>
                </dl>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {t.statusPage.apiVersionTitle}
                  </h2>
                  <StatusIndicator tone="bronze" label={version.phase} />
                </div>
                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="flex items-start justify-between gap-4">
                    <dt className="shrink-0 font-medium text-[var(--gh-ink-muted)]">
                      {t.statusPage.versionLabel}
                    </dt>
                    <dd className="min-w-0 text-right font-mono break-words text-[var(--gh-ink)]">
                      {version.version}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <dt className="shrink-0 font-medium text-[var(--gh-ink-muted)]">
                      {t.statusPage.runtimeLabel}
                    </dt>
                    <dd className="min-w-0 text-right font-mono break-words text-[var(--gh-ink)]">
                      {version.runtime}
                    </dd>
                  </div>
                </dl>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {t.statusPage.storageBoundaryTitle}
                  </h2>
                  <StatusIndicator
                    tone="attention"
                    label={humanizeStatus(storage.mode, locale).label}
                  />
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                  {locale === 'kn' && storage.mode === 'deferred'
                    ? t.statusPage.storageDeferredNote
                    : storage.note}
                </p>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {t.statusPage.pwaStateTitle}
                  </h2>
                  <StatusIndicator
                    tone={isOnline ? 'verified' : 'attention'}
                    label={isOnline ? t.meta.onlineStatus : t.meta.offlineStatus}
                  />
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                  {isOnline ? t.landing.heroNote : t.meta.offlineHonestBanner}
                </p>
              </SurfaceCard>
            </div>
          ) : null}
        </div>
      </div>
    </AuthenticatedShell>
  );
}
