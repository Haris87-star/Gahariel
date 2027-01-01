import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Copy, Download, FileText, ShieldCheck, Trash2, WifiOff } from 'lucide-react';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import type { Locale } from '@gahariel/schemas';
import { z } from 'zod';
import { OfflineOutboxPanel } from '../../components/OfflineOutboxPanel.js';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId } from '../../lib/moneyInput.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { useContractorNavItems } from './ContractorNav.js';
import { useCustomerNavItems } from './CustomerWorkspacePages.js';
import { routeForRole } from './WorkspaceHubPage.js';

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
  compTier: z.string().nullable().optional(),
  compReason: z.string().nullable().optional(),
  requiresPayment: z.boolean().optional(),
  amountDuePaise: z.number().optional(),
  expiresAt: z.string().nullable().optional(),
  comp_tier: z.string().nullable().optional(),
  comp_reason: z.string().nullable().optional(),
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

function humanizeEntitlementState(state: string, locale: Locale): string {
  const isKn = locale === 'kn';
  switch (state) {
    case 'active':
    case 'paid':
      return isKn ? 'ಸಕ್ರಿಯ ಚಂದಾದಾರಿಕೆ' : 'Active subscription';
    case 'complimentary':
      return isKn ? 'ಆಜೀವ ಪಾಲುದಾರ ಪ್ರವೇಶ' : 'Complimentary access';
    case 'trial':
    case 'trialing':
      return isKn ? 'ಪ್ರಾಯೋಗಿಕ ಅವಧಿ ಸಕ್ರಿಯ' : 'Trial active';
    case 'unentitled':
      return isKn ? 'ಪ್ರಾಯೋಗಿಕ ಅವಧಿ ಲಭ್ಯ' : 'Trial available';
    case 'expired':
    case 'expired_readonly':
      return isKn ? 'ಅವಧಿ ಮುಗಿದಿದೆ' : 'Plan expired';
    case 'suspended':
      return isKn ? 'ಸ್ಥಗಿತಗೊಂಡಿದೆ' : 'Suspended';
    default:
      return isKn ? 'ಖಾತೆ ಸ್ಥಿತಿ' : 'Account plan';
  }
}

function humanizePlanName(planCode: string, locale: Locale): string {
  const isKn = locale === 'kn';
  switch (planCode) {
    case 'complimentary_premium':
      return isKn
        ? 'ಸಂಸ್ಥಾಪಕ ಪಾಲುದಾರ · ಆಜೀವ ಪ್ರವೇಶ (₹0)'
        : 'Founding Partner · Lifetime Access (₹0)';
    case 'individual_contractor':
      return isKn ? 'ವೈಯಕ್ತಿಕ ಗುತ್ತಿಗೆದಾರ' : 'Individual Contractor';
    case 'pilot_free':
    case 'free_pilot':
      return isKn ? 'ಪೈಲಟ್ ಯೋಜನೆ (₹0)' : 'Pilot Plan (₹0)';
    case 'trial_30d':
    case 'trial':
      return isKn ? '30-ದಿನಗಳ ಪ್ರಾಯೋಗಿಕ ಯೋಜನೆ' : '30-Day Trial';
    case 'starter':
      return isKn ? 'ಸ್ಟಾರ್ಟರ್ ಯೋಜನೆ' : 'Starter Plan';
    case 'growth':
    case 'pro':
    case 'professional_contractor':
      return isKn ? 'ವೃತ್ತಿಪರ ಯೋಜನೆ' : 'Professional Plan';
    default:
      return planCode.replace(/_/g, ' ');
  }
}

export default function CommercialPrivacyHubPage() {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const contractorNav = useContractorNavItems(locale);
  const customerNav = useCustomerNavItems(locale);
  const navItems = activeMembership?.roleCode === 'customer' ? customerNav : contractorNav;
  const backTarget = routeForRole(activeMembership?.roleCode);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [entitlement, setEntitlement] = useState<z.infer<typeof entitlementSchema> | null>(null);
  const [policies, setPolicies] = useState<z.infer<typeof policiesSchema>['policies']>([]);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletionDialogOpen, setDeletionDialogOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [entRes, polRes] = await Promise.all([
        activeMembership
          ? apiRequest('/api/v1/billing/entitlements', entitlementSchema)
          : Promise.resolve(null),
        apiRequest('/api/v1/privacy/policies', policiesSchema),
      ]);
      if (entRes) setEntitlement(entRes.data);
      setPolicies(polRes.data.policies);
    } catch (err) {
      setLoadError(
        localizeApiError(
          err,
          locale,
          'Unable to load subscription and privacy details.',
          'ಚಂದಾದಾರಿಕೆ ಮತ್ತು ಗೌಪ್ಯತಾ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [activeMembership, locale]);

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

  const handleCopyExportJson = async () => {
    if (!exportJson || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(exportJson);
      pushToast({
        title: 'Export JSON copied',
        titleKn: 'ರಫ್ತು JSON ನಕಲಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
    } catch {
      pushToast({
        title: 'Unable to copy JSON',
        titleKn: 'JSON ನಕಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        tone: 'attention',
      });
    }
  };

  const handleDownloadExportJson = () => {
    if (!exportJson) return;
    const blob = new Blob([exportJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gahariel-personal-data-export.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AuthenticatedShell
      roleLabel={locale === 'kn' ? 'ಖಾತೆ ಮತ್ತು ಗೌಪ್ಯತೆ' : 'Plan, Sync & Privacy'}
      navItems={navItems}
    >
      <div className="space-y-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={backTarget}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]/60 px-4 py-2 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <ArrowLeft className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಕಾರ್ಯಸ್ಥಳಕ್ಕೆ ಹಿಂತಿರುಗಿ' : 'Back to Workspace'}</span>
          </Link>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/app/exports"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--gh-accent)]/50 px-4 py-2 text-sm text-[var(--gh-accent)] hover:bg-[var(--gh-surface)]"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ದಾಖಲೆ ಮತ್ತು ರಫ್ತು ಕೇಂದ್ರ' : 'Document & Export Centre'}</span>
            </Link>
            <Link
              to="/install"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--gh-accent)]/50 px-4 py-2 text-sm text-[var(--gh-accent)] hover:bg-[var(--gh-surface)]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ಆ್ಯಪ್ ಸ್ಥಾಪನೆ ಮಾರ್ಗದರ್ಶಿ' : 'PWA Install Guide & QR'}</span>
            </Link>
          </div>
        </div>

        {!isOnline ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-[8px] border border-[#8C5610] bg-[rgba(198,139,60,0.14)] p-3.5 text-sm text-[var(--gh-ink)]"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8C5610]" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? 'ನೀವು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿದ್ದೀರಿ. ಬಾಕಿ ಆಫ್‌ಲೈನ್ ಕರಡುಗಳನ್ನು ಕೆಳಗೆ ನೋಡಬಹುದು; ಆದರೆ ಡೇಟಾ ರಫ್ತು, ಪ್ರಾಯೋಗಿಕ ಅವಧಿ ಮತ್ತು ಖಾತೆ ಅಳಿಸುವಿಕೆ ವಿನಂತಿಗಳಿಗೆ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಬೇಕಾಗುತ್ತದೆ.'
                : 'You are offline. You can inspect pending local drafts below, while trial activation, personal data export, and deletion requests require an internet connection.'}
            </span>
          </div>
        ) : null}

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : loadError ? (
          <ErrorState
            title={locale === 'kn' ? 'ವಿವರಗಳು ಲೋಡ್ ಆಗಲಿಲ್ಲ' : 'Unable to load plan & privacy hub'}
            description={loadError}
            retryLabel={locale === 'kn' ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}
            onRetry={() => void loadData()}
          />
        ) : null}

        {/* Subscription & Quota Card */}
        {entitlement && (() => {
          const isFoundingPartner =
            (entitlement.compTier ?? entitlement.comp_tier) === 'lifetime_premium';
          const compReason = entitlement.compReason ?? entitlement.comp_reason ?? null;
          return (
            <SurfaceCard className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--gh-ink)]">
                    <ShieldCheck className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
                    <span>
                      {locale === 'kn' ? 'ಚಂದಾದಾರಿಕೆ ಮತ್ತು ಯೋಜನೆ ಮಿತಿ' : 'Subscription & Project Allowance'}
                    </span>
                  </h2>
                  <p className="mt-1 text-sm text-[var(--gh-ink-soft)]">
                    {isFoundingPartner
                      ? locale === 'kn'
                        ? `ಯೋಜನೆ: ಸಂಸ್ಥಾಪಕ ಪಾಲುದಾರ · ಆಜೀವ ಪ್ರವೇಶ (₹0) · ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು: ${entitlement.active_project_count} / ಅನಿಯಮಿತ`
                        : `Plan: Founding Partner · Lifetime Access (₹0) · Active projects: ${entitlement.active_project_count} / Unlimited`
                      : locale === 'kn'
                        ? `ಯೋಜನೆ: ${humanizePlanName(entitlement.plan_code, locale)} · ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು: ${entitlement.active_project_count} / ${entitlement.active_project_limit ?? 'ಅನಿಯಮಿತ'} · ಬಿಲ್ಲಿಂಗ್ ನಿಷ್ಕ್ರಿಯ (₹0 ಪೈಲಟ್)`
                        : `Plan: ${humanizePlanName(entitlement.plan_code, locale)} · Active projects: ${entitlement.active_project_count} / ${entitlement.active_project_limit ?? 'Unlimited'} · Billing disabled (₹0 pilot)`}
                  </p>
                  {isFoundingPartner && compReason ? (
                    <p className="mt-1 text-xs text-[var(--gh-ink-soft)]">{compReason}</p>
                  ) : !isFoundingPartner && entitlement.trial_ends_at ? (
                    <p className="mt-1 text-xs text-[var(--gh-ink-soft)]">
                      {locale === 'kn' ? 'ಪ್ರಯೋಗ ಮುಕ್ತಾಯ:' : 'Trial ends:'} {entitlement.trial_ends_at.slice(0, 10)} ·{' '}
                      {locale === 'kn'
                        ? 'ಪ್ರಯೋಗಾವಧಿಯಲ್ಲಿ ಪಾವತಿ ವಿಧಾನ ಅಗತ್ಯವಿಲ್ಲ.'
                        : 'No payment method needed during the trial.'}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusIndicator
                    label={
                      isFoundingPartner
                        ? locale === 'kn'
                          ? 'ಸಂಸ್ಥಾಪಕ ಪಾಲುದಾರ · ಆಜೀವ ಪ್ರವೇಶ (₹0)'
                          : 'Founding Partner · Lifetime Access (₹0)'
                        : humanizeEntitlementState(entitlement.effective_state, locale)
                    }
                    tone={isFoundingPartner || entitlement.can_write_mutations ? 'verified' : 'neutral'}
                  />
                  <Link
                    to="/app"
                    className="gh-glass inline-flex min-h-[48px] items-center rounded-[6px] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
                  >
                    {locale === 'kn' ? 'ಕಾರ್ಯಕ್ಷೇತ್ರಕ್ಕೆ ಮುಂದುವರಿಯಿರಿ' : 'Continue to Workspace'}
                  </Link>
                  {!isFoundingPartner &&
                    entitlement.effective_state === 'unentitled' &&
                    !entitlement.trial_already_used &&
                    activeMembership?.roleCode === 'contractor_owner' && (
                      <Button
                        size="md"
                        className="min-h-[48px]"
                        disabled={busy || !isOnline}
                        loading={busy}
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
          );
        })()}

        {/* Offline Outbox Queue */}
        <OfflineOutboxPanel onSynced={() => void loadData()} />

        {/* Data Export & Account Deletion */}
        <SurfaceCard className="space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--gh-ink)]">
            <FileText className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>
              {locale === 'kn' ? 'ಡೇಟಾ ರಫ್ತು ಮತ್ತು ಗೌಪ್ಯತೆ ನಿಯಂತ್ರಣಗಳು' : 'Data Access, Export & Deletion'}
            </span>
          </h2>
          <div className="flex flex-wrap gap-3">
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px] w-full sm:w-auto"
              disabled={busy || !isOnline}
              loading={busy}
              onClick={() => void handleExportPersonal()}
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'ನನ್ನ ಡೇಟಾ ರಫ್ತು ಮಾಡಿ' : 'Export My Data (JSON)'}</span>
            </Button>
            <Button
              size="md"
              variant="secondary"
              className="min-h-[48px] w-full sm:w-auto"
              disabled={busy || !isOnline}
              onClick={() => setDeletionDialogOpen(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>
                {locale === 'kn' ? 'ಖಾತೆ ಅಳಿಸುವಿಕೆ ವಿನಂತಿ (30 ದಿನ)' : 'Request Account Deletion (30d)'}
              </span>
            </Button>
          </div>
          {exportJson && (
            <div className="space-y-2">
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="md"
                  variant="ghost"
                  className="min-h-[44px]"
                  onClick={() => void handleCopyExportJson()}
                  leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'JSON ನಕಲಿಸಿ' : 'Copy JSON'}
                </Button>
                <Button
                  size="md"
                  variant="secondary"
                  className="min-h-[44px]"
                  onClick={handleDownloadExportJson}
                  leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'JSON ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ' : 'Download JSON'}
                </Button>
              </div>
              <pre
                tabIndex={0}
                aria-label="Exported personal data JSON"
                className="max-h-48 overflow-auto rounded-lg border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] p-3 text-xs text-[var(--gh-ink)]"
              >
                {exportJson}
              </pre>
            </div>
          )}
        </SurfaceCard>

        {/* 12 Bilingual Policies */}
        <SurfaceCard className="space-y-3 p-5">
          <h2 className="text-lg font-semibold text-[var(--gh-ink)]">
            {locale === 'kn'
              ? 'ನೀತಿಗಳು ಮತ್ತು ಸಮ್ಮತಿ ದಾಖಲೆಗಳು (12 ಕ್ಷೇತ್ರಗಳು)'
              : 'Legal & Privacy Policies (12 Bilingual Areas)'}
          </h2>
          {policies.length === 0 && !loading ? (
            <EmptyState
              title={locale === 'kn' ? 'ನೀತಿ ದಾಖಲೆಗಳು ಲಭ್ಯವಿಲ್ಲ' : 'No policy records loaded'}
              description={
                locale === 'kn'
                  ? 'ಪ್ರಸ್ತುತ ಗೌಪ್ಯತಾ ನೀತಿ ದಾಖಲೆಗಳನ್ನು ತರಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
                  : 'Privacy policy summaries could not be loaded right now.'
              }
              actionLabel={locale === 'kn' ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}
              onAction={() => void loadData()}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {policies.map((p) => (
                <div key={p.key} className="rounded-lg border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] p-3">
                  <p className="text-sm font-medium text-[var(--gh-ink)]">
                    {locale === 'kn' ? p.titleKn : p.titleEn}
                  </p>
                  <p className="mt-1 text-xs text-[var(--gh-ink-soft)]">
                    {locale === 'kn' ? p.summaryKn : p.summaryEn}
                  </p>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>

      <Dialog
        open={deletionDialogOpen}
        onClose={() => setDeletionDialogOpen(false)}
        title={
          locale === 'kn'
            ? '30-ದಿನಗಳ ಖಾತೆ ಅಳಿಸುವಿಕೆ ವಿನಂತಿ ದೃಢೀಕರಿಸಿ'
            : 'Confirm 30-day account deletion request'
        }
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              className="min-h-[48px]"
              onClick={() => setDeletionDialogOpen(false)}
            >
              {locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-[48px]"
              loading={busy}
              onClick={() => {
                setDeletionDialogOpen(false);
                void handleDeletionRequest();
              }}
            >
              {locale === 'kn' ? 'ವಿನಂತಿ ದಾಖಲಿಸಿ' : 'Confirm Deletion Request'}
            </Button>
          </>
        }
      >
        <p>
          {locale === 'kn'
            ? 'ನಿಮ್ಮ ಖಾತೆ ಅಳಿಸುವಿಕೆ ವಿನಂತಿಯನ್ನು 30-ದಿನಗಳ ಪರಿಶೀಲನಾ ಅವಧಿಗೆ ದಾಖಲಿಸಲಾಗುತ್ತದೆ. ಕಾನೂನುಬದ್ಧವಾಗಿ ಅಗತ್ಯವಿರುವ ಲೆಕ್ಕಪತ್ರ ಮತ್ತು ಒಪ್ಪಂದದ ದಾಖಲೆಗಳನ್ನು ನಿಯಮಾನುಸಾರ ಉಳಿಸಿಕೊಳ್ಳಲಾಗುತ್ತದೆ.'
            : 'Your account deletion request will be logged with a 30-day grace window. Statutory accounting and contract audit records are retained as required by law.'}
        </p>
      </Dialog>
    </AuthenticatedShell>
  );
}
