import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw } from 'lucide-react';
import type {
  HealthResponseData,
  StorageCapabilities,
  VersionResponseData,
} from '@gahariel/schemas';
import {
  Button,
  ContrastToggle,
  ErrorState,
  LanguageSelector,
  LoadingState,
  GaharielWordmark,
  StatusIndicator,
  SurfaceCard,
} from '@gahariel/ui';
import { localizeApiError } from '../i18n/errorMessages.js';
import { humanizeStatus } from '../i18n/statusLabels.js';
import { fetchApiHealth, fetchApiVersion, fetchStorageStatus } from '../lib/apiClient.js';
import { usePreferences } from '../state/PreferencesContext.js';

export default function SystemStatusPage() {
  const { locale, contrast, isOnline, t, setLocale, toggleContrast } = usePreferences();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponseData | null>(null);
  const [version, setVersion] = useState<VersionResponseData | null>(null);
  const [storage, setStorage] = useState<StorageCapabilities | null>(null);

  const fetchAllStatus = useCallback(async () => {
    const [h, v, s] = await Promise.all([
      fetchApiHealth(),
      fetchApiVersion(),
      fetchStorageStatus(),
    ]);
    return { health: h.data, version: v.data, storage: s.data };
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

  return (
    <div className="min-h-screen bg-[#101113] text-[#F1EDE6]">
      <header className="border-b border-[rgba(198,164,119,0.22)] px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <Link to="/" className="rounded-[4px]">
            <GaharielWordmark compact />
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <LanguageSelector
              locale={locale}
              onChange={setLocale}
              label={t.meta.languageGroupLabel}
            />
            <ContrastToggle
              contrast={contrast}
              onToggle={toggleContrast}
              label={t.meta.highContrastLabel}
              activeLabel={t.meta.highContrastActiveLabel}
            />
            <Link
              to="/"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(241,237,230,0.25)] px-4 py-2 text-sm font-medium text-[#F1EDE6] hover:border-[#C6A477]"
            >
              {t.shells.backHome}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.statusPage.title}
            </h1>
            <p className="mt-1 text-base text-[#b9babd]">{t.statusPage.subtitle}</p>
          </div>
          <Button
            variant="secondary"
            onClick={() => void handleRefresh()}
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            {t.statusPage.refreshLabel}
          </Button>
        </div>

        <div className="mt-8 space-y-6">
          {loading ? <LoadingState label={t.statusPage.loadingLabel} /> : null}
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
                  <h2 className="text-lg font-semibold text-[#F1EDE6]">
                    {t.statusPage.apiHealthTitle}
                  </h2>
                  <StatusIndicator
                    tone={health.status === 'ok' ? 'verified' : 'attention'}
                    label={humanizeStatus(health.status, locale).label}
                  />
                </div>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-[#929395]">{t.statusPage.serviceLabel}</dt>
                    <dd className="font-mono text-[#F1EDE6]">{health.service}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-[#929395]">{t.statusPage.environmentLabel}</dt>
                    <dd className="font-mono text-[#F1EDE6]">{health.environment}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-[#929395]">{t.statusPage.dbConfiguredLabel}</dt>
                    <dd className="font-mono text-[#F1EDE6]">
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
                  <h2 className="text-lg font-semibold text-[#F1EDE6]">
                    {t.statusPage.apiVersionTitle}
                  </h2>
                  <StatusIndicator tone="bronze" label={version.phase} />
                </div>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-[#929395]">{t.statusPage.versionLabel}</dt>
                    <dd className="font-mono text-[#F1EDE6]">{version.version}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-[#929395]">{t.statusPage.runtimeLabel}</dt>
                    <dd className="font-mono text-[#F1EDE6]">{version.runtime}</dd>
                  </div>
                </dl>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold text-[#F1EDE6]">
                    {t.statusPage.storageBoundaryTitle}
                  </h2>
                  <StatusIndicator
                    tone="attention"
                    label={humanizeStatus(storage.mode, locale).label}
                  />
                </div>
                <p className="mt-3 text-sm text-[#b9babd]">
                  {locale === 'kn' && storage.mode === 'deferred'
                    ? t.statusPage.storageDeferredNote
                    : storage.note}
                </p>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold text-[#F1EDE6]">
                    {t.statusPage.pwaStateTitle}
                  </h2>
                  <StatusIndicator
                    tone={isOnline ? 'verified' : 'attention'}
                    label={isOnline ? t.meta.onlineStatus : t.meta.offlineStatus}
                  />
                </div>
                <p className="mt-3 text-sm text-[#b9babd]">
                  {isOnline ? t.landing.heroNote : t.meta.offlineHonestBanner}
                </p>
              </SurfaceCard>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
