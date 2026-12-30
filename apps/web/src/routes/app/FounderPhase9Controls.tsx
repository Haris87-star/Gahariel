import { useCallback, useEffect, useState } from 'react';
import { Button, InputField, StatusIndicator, SurfaceCard, useToast } from '@gahariel/ui';
import { z } from 'zod';
import { apiRequest } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';

const subListSchema = z.object({
  tenants: z.array(
    z.object({
      tenant_id: z.string(),
      tenant_name: z.string(),
      tenant_slug: z.string(),
      tenant_status: z.string(),
      plan_code: z.string().nullable(),
      entitlement_state: z.string().nullable(),
      is_lifetime_complimentary: z.number().nullable(),
      active_project_limit: z.number().nullable(),
      active_projects: z.number(),
      version: z.number().nullable(),
    }),
  ),
});

const impactSchema = z.object({
  verified_traction: z.object({
    active_businesses: z.number().nullable(),
    active_projects: z.number().nullable(),
    canonical_worker_participation: z.number().nullable(),
    eligible_construction_value_paise: z.number(),
    verified_company_revenue_paise: z.number(),
    offline_sync_health: z.object({
      total_items: z.number(),
      synced_items: z.number(),
      conflict_items: z.number(),
    }),
  }),
});

const cloudHealthSchema = z.object({
  d1_tables: z.number(),
  d1_migrations_applied: z.number(),
  free_tier_thresholds: z.object({
    warning_percent: z.number(),
    critical_percent: z.number(),
  }),
  recent_security_events: z.array(
    z.object({
      id: z.string(),
      event_type: z.string(),
      severity: z.string(),
      route: z.string(),
      created_at: z.string(),
    }),
  ),
});

export function FounderPhase9Controls({
  onStepUpRequired,
}: {
  onStepUpRequired: () => Promise<boolean>;
}) {
  const { csrfToken } = useAuth();
  const { locale } = usePreferences();
  const { pushToast } = useToast();
  const isKn = locale === 'kn';

  const [query, setQuery] = useState('');
  const [tenants, setTenants] = useState<z.infer<typeof subListSchema>['tenants']>([]);
  const [impact, setImpact] = useState<z.infer<typeof impactSchema> | null>(null);
  const [cloud, setCloud] = useState<z.infer<typeof cloudHealthSchema> | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, i, c] = await Promise.all([
        apiRequest(`/api/v1/admin/subscriptions?q=${encodeURIComponent(query)}`, subListSchema),
        apiRequest('/api/v1/admin/impact-analytics', impactSchema),
        apiRequest('/api/v1/admin/cloud-health', cloudHealthSchema),
      ]);
      setTenants(s.data.tenants);
      setImpact(i.data);
      setCloud(c.data);
    } catch {
      // Ignore transient load errors
    }
  }, [query]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const handleGrantLifetime = async (tenantId: string, currentVersion: number | null) => {
    const ok = await onStepUpRequired();
    if (!ok) return;
    try {
      await apiRequest(`/api/v1/admin/tenants/${tenantId}/entitlements`, z.unknown(), {
        method: 'PUT',
        csrfToken,
        body: {
          planCode: 'complimentary_premium',
          entitlementState: 'complimentary',
          isLifetimeComplimentary: true,
          activeProjectLimit: null,
          reason: 'Founder authorized lifetime complimentary premium grant via Command Centre',
          expectedVersion: currentVersion ?? 0,
          confirmedByUser: true,
        },
      });
      pushToast({
        title: isKn ? 'ಉಚಿತ ಪ್ರೀಮಿಯಂ ಅನುಮತಿ ನೀಡಲಾಗಿದೆ' : 'Lifetime complimentary grant applied',
        tone: 'verified',
      });
      await load();
    } catch {
      pushToast({
        title: isKn ? 'ಅನುಮತಿ ನವೀಕರಣ ವಿಫಲವಾಗಿದೆ' : 'Unable to update tenant entitlement',
        tone: 'critical',
      });
    }
  };

  return (
    <section className="space-y-4">
      <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
        {isKn
          ? 'ವಾಣಿಜ್ಯ ಚಂದಾದಾರಿಕೆಗಳು, ಪ್ರಭಾವ ವಿಶ್ಲೇಷಣೆ ಮತ್ತು ಕ್ಲೌಡ್ ಆರೋಗ್ಯ'
          : 'Commercial Entitlements, Impact Analytics & Cloud Health'}
      </h2>

      {impact && cloud && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <SurfaceCard className="p-4">
            <p className="text-xs leading-relaxed text-[var(--gh-ink-muted)]">
              Verified Traction (Small Cohort &lt;5 Suppressed)
            </p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--gh-ink)]">
              Businesses: {impact.verified_traction.active_businesses ?? 'Suppressed (<5)'} ·
              Projects: {impact.verified_traction.active_projects ?? 'Suppressed (<5)'}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--gh-ink-muted)]">
              Verified Revenue: ₹{impact.verified_traction.verified_company_revenue_paise / 100}{' '}
              (Billing Disabled)
            </p>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <p className="text-xs leading-relaxed text-[var(--gh-ink-muted)]">Offline Sync Health</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--gh-ink)]">
              Synced {impact.verified_traction.offline_sync_health.synced_items} /{' '}
              {impact.verified_traction.offline_sync_health.total_items} items · Conflicts:{' '}
              {impact.verified_traction.offline_sync_health.conflict_items}
            </p>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <p className="text-xs leading-relaxed text-[var(--gh-ink-muted)]">D1 &amp; Security Monitoring</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--gh-ink)]">
              Tables: {cloud.d1_tables} · Migrations: {cloud.d1_migrations_applied}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--gh-ink-muted)]">
              Quota Alerts: {cloud.free_tier_thresholds.warning_percent}% warn /{' '}
              {cloud.free_tier_thresholds.critical_percent}% crit · Events:{' '}
              {cloud.recent_security_events.length}
            </p>
          </SurfaceCard>
        </div>
      )}

      <SurfaceCard className="space-y-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <InputField
              label={isKn ? 'ಸಂಸ್ಥೆ ಹುಡುಕಿ' : 'Search Tenant Entitlements'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Button size="md" variant="secondary" onClick={() => void load()}>
            {isKn ? 'ಹುಡುಕಿ' : 'Refresh'}
          </Button>
        </div>
        <div className="space-y-2">
          {tenants.map((t) => (
            <div
              key={t.tenant_id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] p-3 transition-colors hover:border-[var(--gh-hairline-strong)]"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--gh-ink)]">
                  {t.tenant_name}{' '}
                  <span className="font-mono text-xs leading-relaxed text-[var(--gh-ink-muted)]">({t.tenant_id})</span>
                </p>
                <p className="text-xs leading-relaxed text-[var(--gh-ink-muted)]">
                  Plan: {t.plan_code ?? 'unentitled'} · Active Projects: {t.active_projects}/
                  {t.active_project_limit ?? '∞'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusIndicator
                  label={t.entitlement_state ?? 'unentitled'}
                  tone={
                    t.entitlement_state === 'complimentary' || t.entitlement_state === 'paid'
                      ? 'verified'
                      : 'neutral'
                  }
                />
                <Button
                  size="md"
                  variant="secondary"
                  onClick={() => void handleGrantLifetime(t.tenant_id, t.version)}
                >
                  Grant Complimentary
                </Button>
              </div>
            </div>
          ))}
        </div>
      </SurfaceCard>
    </section>
  );
}
