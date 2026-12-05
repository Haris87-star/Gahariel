import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowLeft,
  CloudOff,
  Download,
  FileText,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button, StatusIndicator, SurfaceCard, useToast } from '@nirmaan/ui';
import { z } from 'zod';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId } from '../../lib/moneyInput.js';
import {
  listPendingOutboxMutations,
  syncOutboxBatch,
  type OutboxMutationRecord,
} from '../../lib/offlineOutbox.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { useContractorNavItems } from './ContractorNav.js';

const entitlementSchema = z.object({
  tenant_id: z.string(),
  effective_state: z.string(),
  plan_code: z.string(),
  active_project_limit: z.number().nullable(),
  active_project_count: z.number(),
  remaining_project_slots: z.number().nullable(),
  can_write_mutations: z.boolean(),
  trial_already_used: z.boolean().optional(),
  trial_ends_at: z.string().nullable().optional(),
  autopay_enabled: z.boolean().optional(),
  version: z.number().optional(),
});

const policiesSchema = z.object({
  policies: z.array(
    z.object({
      key: z.string(),
      version: z.string(),
      titleEn: z.string(),
      titleKn: z.string(),
      summaryEn: z.string(),
      summaryKn: z.string(),
      content_sha256: z.string(),
    }),
  ),
});

const genericOkSchema = z.unknown();

export default function CommercialPrivacyHubPage() {
  const { user, activeMembership, csrfToken } = useAuth();
  const { locale } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [entitlement, setEntitlement] = useState<z.infer<typeof entitlementSchema> | null>(null);
  const [policies, setPolicies] = useState<z.infer<typeof policiesSchema>['policies']>([]);
  const [pendingOutbox, setPendingOutbox] = useState<OutboxMutationRecord[]>([]);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [entRes, polRes] = await Promise.all([
        activeMembership
          ? apiRequest('/api/v1/billing/entitlements', entitlementSchema)
          : Promise.resolve(null),
        apiRequest('/api/v1/privacy/policies', policiesSchema),
      ]);
      if (entRes) setEntitlement(entRes.data);
      setPolicies(polRes.data.policies);
      if (user && activeMembership) {
        const queued = await listPendingOutboxMutations(user.id, activeMembership.tenantId);
        setPendingOutbox(queued);
      }
    } catch {
      // Handled via empty state
    }
  }, [activeMembership, user]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const handleActivateTrial = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/v1/billing/trial/activate', genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: { confirmedByUser: true, clientMutationId: createMutationId() },
      });
      pushToast({
        title: locale === 'kn' ? '30-ದಿನಗಳ ಪ್ರಾಯೋಗಿಕ ಅವಧಿ ಸಕ್ರಿಯವಾಗಿದೆ' : '30-day free trial activated',
        tone: 'verified',
      });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to activate trial.',
          'ಪ್ರಾಯೋಗಿಕ ಅವಧಿ ಸಕ್ರಿಯಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (!user || !activeMembership || !csrfToken) return;
    setBusy(true);
    try {
      const res = await syncOutboxBatch({
        userId: user.id,
        tenantId: activeMembership.tenantId,
        csrfToken,
      });
      pushToast({
        title: `Synced ${res.synced}, Conflicts ${res.conflicts}, Failed ${res.failed}`,
        tone: res.conflicts > 0 || res.failed > 0 ? 'critical' : 'verified',
      });
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleExportPersonal = async () => {
    setBusy(true);
    try {
      const res = await apiRequest('/api/v1/privacy/export', z.object({ export: z.unknown() }), {
        method: 'POST',
        csrfToken,
        body: { scope: 'personal' },
      });
      setExportJson(JSON.stringify(res.data.export, null, 2));
      pushToast({
        title: locale === 'kn' ? 'ವೈಯಕ್ತಿಕ ಡೇಟಾ ರಫ್ತು ಸಿದ್ಧವಾಗಿದೆ' : 'Personal data export ready',
        tone: 'verified',
      });
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Export failed.', 'ಡೇಟಾ ರಫ್ತು ವಿಫಲವಾಗಿದೆ.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletionRequest = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/v1/privacy/deletion-request', genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          requestKind: 'account_deletion',
          reason: 'User requested account deletion from Privacy Hub',
          confirmedByUser: true,
        },
      });
      pushToast({
        title:
          locale === 'kn'
            ? '30-ದಿನಗಳ ಖಾತೆ ಅಳಿಸುವಿಕೆ ವಿನಂತಿ ದಾಖಲಾಗಿದೆ'
            : '30-day account deletion request recorded',
        tone: 'critical',
      });
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Deletion request failed.', 'ಅಳಿಸುವಿಕೆ ವಿನಂತಿ ವಿಫಲವಾಗಿದೆ.'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthenticatedShell
      roleLabel={locale === 'kn' ? 'ಖಾತೆ ಮತ್ತು ಗೌಪ್ಯತೆ' : 'Plan, Sync & Privacy'}
      navItems={navItems}
    >
      <div className="space-y-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/app/contractor"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#242528] bg-[#242528]/60 px-4 py-2 text-sm text-[#F1EDE6] hover:border-[#C6A477]"
          >
            <ArrowLeft className="h-4 w-4 text-[#C6A477]" />
            <span>{locale === 'kn' ? 'ಕಾರ್ಯಸ್ಥಳಕ್ಕೆ ಹಿಂತಿರುಗಿ' : 'Back to Workspace'}</span>
          </Link>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/app/exports"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#C6A477]/50 px-4 py-2 text-sm text-[#C6A477]"
            >
              <FileText className="h-4 w-4" />
              <span>{locale === 'kn' ? 'ದಾಖಲೆ ಮತ್ತು ರಫ್ತು ಕೇಂದ್ರ' : 'Document & Export Centre'}</span>
            </Link>
            <Link
              to="/install"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#C6A477]/50 px-4 py-2 text-sm text-[#C6A477]"
            >
              <Download className="h-4 w-4" />
              <span>{locale === 'kn' ? 'ಆ್ಯಪ್ ಸ್ಥಾಪನೆ ಮಾರ್ಗದರ್ಶಿ' : 'PWA Install Guide & QR'}</span>
            </Link>
          </div>
        </div>

        {/* Subscription & Quota Card */}
        {entitlement && (
          <SurfaceCard className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold text-[#F1EDE6]">
                  <ShieldCheck className="h-5 w-5 text-[#C6A477]" />
                  <span>
                    {locale === 'kn' ? 'ಚಂದಾದಾರಿಕೆ ಮತ್ತು ಯೋಜನೆ ಮಿತಿ' : 'Subscription & Project Allowance'}
                  </span>
                </h2>
                <p className="mt-1 text-sm text-[#929395]">
                  Plan: {entitlement.plan_code} · Active projects:{' '}
                  {entitlement.active_project_count} /{' '}
                  {entitlement.active_project_limit ?? 'Unlimited'} · Billing disabled (₹0 pilot)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusIndicator
                  label={entitlement.effective_state}
                  tone={entitlement.can_write_mutations ? 'verified' : 'neutral'}
                />
                {entitlement.effective_state === 'unentitled' &&
                  !entitlement.trial_already_used &&
                  activeMembership?.roleCode === 'contractor_owner' && (
                    <Button
                      size="md"
                      className="min-h-[48px]"
                      disabled={busy}
                      onClick={() => void handleActivateTrial()}
                    >
                      {locale === 'kn'
                        ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಾಯೋಗಿಕ ಅವಧಿ ಪ್ರಾರಂಭಿಸಿ'
                        : 'Activate 30-Day Free Trial'}
                    </Button>
                  )}
              </div>
            </div>
          </SurfaceCard>
        )}

        {/* Offline Outbox Queue */}
        <SurfaceCard className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-[#F1EDE6]">
                <CloudOff className="h-5 w-5 text-[#C6A477]" />
                <span>{locale === 'kn' ? 'ಆಫ್‌ಲೈನ್ ಸಿಂಕ್ ಸರತಿ' : 'Offline Outbox Queue'}</span>
              </h2>
              <p className="mt-1 text-sm text-[#929395]">
                {locale === 'kn'
                  ? `ಫೋನ್‌ನಲ್ಲಿ ಉಳಿಸಿದ ಬಾಕಿ ದಾಖಲೆಗಳು: ${pendingOutbox.length}`
                  : `Saved on phone waiting for server confirmation: ${pendingOutbox.length}`}
              </p>
            </div>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleSyncNow()}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              <span>{locale === 'kn' ? 'ಈಗ ಸಿಂಕ್ ಮಾಡಿ' : 'Sync Now'}</span>
            </Button>
          </div>
        </SurfaceCard>

        {/* Data Export & Account Deletion */}
        <SurfaceCard className="p-5 space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[#F1EDE6]">
            <FileText className="h-5 w-5 text-[#C6A477]" />
            <span>
              {locale === 'kn' ? 'ಡೇಟಾ ರಫ್ತು ಮತ್ತು ಗೌಪ್ಯತೆ ನಿಯಂತ್ರಣಗಳು' : 'Data Access, Export & Deletion'}
            </span>
          </h2>
          <div className="flex flex-wrap gap-3">
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleExportPersonal()}
            >
              <Download className="mr-2 h-4 w-4" />
              <span>{locale === 'kn' ? 'ನನ್ನ ಡೇಟಾ ರಫ್ತು ಮಾಡಿ' : 'Export My Data (JSON)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px]"
              disabled={busy}
              onClick={() => void handleDeletionRequest()}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              <span>
                {locale === 'kn' ? 'ಖಾತೆ ಅಳಿಸುವಿಕೆ ವಿನಂತಿ (30 ದಿನ)' : 'Request Account Deletion (30d)'}
              </span>
            </Button>
          </div>
          {exportJson && (
            <pre
              tabIndex={0}
              aria-label="Exported personal data JSON"
              className="max-h-48 overflow-auto rounded-lg border border-[#242528] bg-[#101113] p-3 text-xs text-[#F1EDE6]"
            >
              {exportJson}
            </pre>
          )}
        </SurfaceCard>

        {/* 12 Bilingual Policies */}
        <SurfaceCard className="p-5 space-y-3">
          <h2 className="text-lg font-semibold text-[#F1EDE6]">
            {locale === 'kn'
              ? 'ನೀತಿಗಳು ಮತ್ತು ಸಮ್ಮತಿ ದಾಖಲೆಗಳು (12 ಕ್ಷೇತ್ರಗಳು)'
              : 'Legal & Privacy Policies (12 Bilingual Areas)'}
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {policies.map((p) => (
              <div key={p.key} className="rounded-lg border border-[#242528] bg-[#101113]/60 p-3">
                <p className="text-sm font-medium text-[#F1EDE6]">
                  {locale === 'kn' ? p.titleKn : p.titleEn}
                </p>
                <p className="mt-1 text-xs text-[#929395]">
                  {locale === 'kn' ? p.summaryKn : p.summaryEn}
                </p>
              </div>
            ))}
          </div>
        </SurfaceCard>
      </div>
    </AuthenticatedShell>
  );
}
