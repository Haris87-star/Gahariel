import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CheckCircle2, ShieldCheck, Sparkles } from 'lucide-react';
import { Button, StatusIndicator, SurfaceCard, useToast } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../i18n/errorMessages.js';
import { apiRequest } from '../lib/apiClient.js';
import { useAuth } from '../state/AuthContext.js';
import { usePreferences } from '../state/PreferencesContext.js';

const entitlementStatusSchema = z.object({
  tenant_id: z.string(),
  effective_state: z.string(),
  plan_code: z.string(),
  active_project_limit: z.number().nullable(),
  active_project_count: z.number(),
  remaining_project_slots: z.number().nullable(),
  can_write_mutations: z.boolean(),
  can_read_and_export: z.boolean(),
  requires_renewal: z.boolean(),
  trial_already_used: z.boolean().optional(),
  trial_ends_at: z.string().nullable().optional(),
  compTier: z.string().nullable().optional(),
  compReason: z.string().nullable().optional(),
  requiresPayment: z.boolean().optional(),
  amountDuePaise: z.number().optional(),
  expiresAt: z.string().nullable().optional(),
  comp_tier: z.string().nullable().optional(),
  comp_reason: z.string().nullable().optional(),
});

const trialActivateResponseSchema = z.object({
  tenant_id: z.string(),
  entitlement_state: z.string(),
  active_project_limit: z.number(),
  trial_ends_at: z.string(),
});

export function TrialOnboardingCard({ onActivated }: { onActivated?: () => void }) {
  const { locale, isOnline } = usePreferences();
  const { activeMembership, csrfToken } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const isKn = locale === 'kn';

  const [status, setStatus] = useState<z.infer<typeof entitlementStatusSchema> | null>(null);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justActivated, setJustActivated] = useState(false);

  const loadEntitlement = useCallback(async () => {
    if (!activeMembership?.tenantId) {
      setLoading(false);
      return;
    }
    try {
      setError(null);
      const res = await apiRequest('/api/v1/billing/entitlements', entitlementStatusSchema);
      setStatus(res.data);
    } catch {
      // Keep quiet on transient background checks so normal workspace never breaks
    } finally {
      setLoading(false);
    }
  }, [activeMembership?.tenantId]);

  useEffect(() => {
    if (!activeMembership?.tenantId) return;
    let active = true;
    void apiRequest('/api/v1/billing/entitlements', entitlementStatusSchema)
      .then((res) => {
        if (!active) return;
        setStatus(res.data);
      })
      .catch(() => {
        // Keep quiet on transient background checks so normal workspace never breaks
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeMembership?.tenantId]);

  async function handleActivateTrial() {
    if (!csrfToken) return;
    setError(null);
    setActivating(true);
    try {
      await apiRequest('/api/v1/billing/trial/activate', trialActivateResponseSchema, {
        method: 'POST',
        csrfToken,
        body: {
          confirmedByUser: true,
          clientMutationId: `trial_act_${crypto.randomUUID()}`,
        },
      });
      await loadEntitlement();
      setJustActivated(true);
      pushToast({
        tone: 'verified',
        title: isKn ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಸಕ್ರಿಯಗೊಂಡಿದೆ' : '30-day free trial activated',
        description: isKn
          ? 'ಈಗ ನೀವು ಸೈಟ್‌ಗಳು, ಗ್ರಾಹಕರು, ಕಾರ್ಮಿಕರು ಮತ್ತು ಖರ್ಚುಗಳನ್ನು ಸೇರಿಸಬಹುದು.'
          : 'You can now add sites, customers, workers, and expenses.',
      });
      onActivated?.();
      navigate('/app/billing', { replace: true });
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Could not activate the free trial right now. Please try again.',
          'ಉಚಿತ ಪ್ರಯೋಗವನ್ನು ಈಗ ಸಕ್ರಿಯಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        ),
      );
    } finally {
      setActivating(false);
    }
  }

  if (loading || !status) return null;

  const isFoundingPartner =
    (status.compTier ?? status.comp_tier) === 'lifetime_premium';
  const compReason = status.compReason ?? status.comp_reason ?? null;

  if (isFoundingPartner) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
          <StatusIndicator
            tone="verified"
            label={
              isKn
                ? 'ಸಂಸ್ಥಾಪಕ ಪಾಲುದಾರ · ಆಜೀವ ಪ್ರವೇಶ (₹0)'
                : 'Founding Partner · Lifetime Access (₹0)'
            }
          />
          {compReason ? (
            <span className="text-xs text-[var(--gh-ink-soft)]">{compReason}</span>
          ) : null}
        </div>
        <Link
          to="/app/billing"
          className="text-xs font-medium text-[var(--gh-accent)] underline underline-offset-4"
        >
          {isKn ? 'ಯೋಜನೆ ಮತ್ತು ಗೌಪ್ಯತೆ' : 'Plan & Privacy'}
        </Link>
      </div>
    );
  }

  if (justActivated) {
    return (
      <div
        role="status"
        className="flex items-center gap-3 rounded-[8px] border border-[rgba(99,193,140,0.45)] bg-[rgba(99,193,140,0.1)] p-4 text-sm text-[var(--gh-ink)]"
      >
        <CheckCircle2 className="h-5 w-5 shrink-0 text-[#1E6B47]" aria-hidden="true" />
        <span>
          {isKn
            ? 'ನಿಮ್ಮ 30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಸಕ್ರಿಯವಾಗಿದೆ (5 ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳವರೆಗೆ, ಕಾರ್ಡ್ ಅಗತ್ಯವಿಲ್ಲ).'
            : 'Your 30-day card-free trial is active (up to 5 active construction sites, no card required).'}{' '}
          <Link
            to="/app/billing"
            className="font-semibold text-[var(--gh-accent)] underline underline-offset-4"
          >
            {isKn ? 'ಪಾವತಿ ಮತ್ತು ಬಿಲ್ಲಿಂಗ್ ನೋಡಿ' : 'View payments & billing'}
          </Link>
        </span>
      </div>
    );
  }

  // Only show onboarding banner when workspace cannot yet write mutations
  if (status.can_write_mutations) return null;

  const isOwner = activeMembership?.roleCode === 'contractor_owner';
  const trialAvailable = status.effective_state === 'unentitled' && !status.trial_already_used;

  return (
    <SurfaceCard className="border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-5 sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
            <span className="text-xs font-semibold tracking-widest text-[var(--gh-accent)] uppercase">
              {trialAvailable
                ? isKn
                  ? 'ನಿಮ್ಮ ಖಾತೆ ಸಿದ್ಧವಾಗಿದೆ — ಕೊನೆಯ ಹಂತ'
                  : 'Account Ready — Final Step'
                : isKn
                  ? 'ವ್ಯವಹಾರದ ಪ್ರವೇಶ ಸ್ಥಿತಿ'
                  : 'Workspace Access Status'}
            </span>
            <StatusIndicator
              tone={trialAvailable ? 'neutral' : 'attention'}
              label={
                trialAvailable
                  ? isKn
                    ? 'ಪ್ರಯೋಗ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ'
                    : 'Trial Not Started'
                  : isKn
                    ? 'ಓದಲು ಮತ್ತು ರಫ್ತು ಮಾತ್ರ'
                    : 'Read & Export Only'
              }
            />
          </div>

          <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
            {trialAvailable
              ? isKn
                ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗವನ್ನು ಪ್ರಾರಂಭಿಸಿ'
                : 'Start your 30-day card-free trial'
              : isKn
                ? 'ಈ ವ್ಯವಹಾರದ ಉಚಿತ ಪ್ರಯೋಗ ಅವಧಿ ಮುಗಿದಿದೆ'
                : 'Trial period already used for this business'}
          </h2>

          <p className="max-w-2xl text-sm leading-relaxed text-[var(--gh-ink-soft)]">
            {trialAvailable
              ? isKn
                ? 'ಖಾತೆ ತೆರೆಯುವುದು ಪೂರ್ಣಗೊಂಡಿದೆ. ಹೊಸ ಸೈಟ್‌ಗಳು, ಗ್ರಾಹಕರು, ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಖರ್ಚುಗಳನ್ನು ಸೇರಿಸಲು ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ. ಯಾವುದೇ ಪಾವತಿ ಕಾರ್ಡ್ ಅಗತ್ಯವಿಲ್ಲ. 5 ಸಕ್ರಿಯ ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳವರೆಗೆ ಲಭ್ಯ. ಒಂದು ವ್ಯವಹಾರಕ್ಕೆ ಒಂದು ಬಾರಿ.'
                : 'Your account and workspace are created. Activate your optional 30-day free trial below to start adding sites, customers, workers, attendance, and expenses. No payment card required. Includes up to 5 active construction sites (one trial per business).'
              : isKn
                ? 'ನಿಮ್ಮ ಹಿಂದಿನ ದಾಖಲೆಗಳು ಸುರಕ್ಷಿತವಾಗಿವೆ ಮತ್ತು ಓದಲು ಹಾಗೂ ರಫ್ತು ಮಾಡಲು ಲಭ್ಯವಿವೆ.'
                : 'Your existing records remain safe and available for reading and export.'}
          </p>

          {trialAvailable ? (
            <div className="flex items-center gap-2 pt-1 text-xs text-[var(--gh-ink-soft)]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
              <span>
                {isKn
                  ? 'ನೀವು ಕ್ಲಿಕ್ ಮಾಡಿದ ನಂತರ ಮಾತ್ರ ಪ್ರಯೋಗ ಪ್ರಾರಂಭವಾಗುತ್ತದೆ.'
                  : 'Your trial only starts after you explicitly confirm below.'}
              </span>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="mt-2 rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-3 text-sm font-medium text-[var(--nn-status-critical)]"
            >
              {error}
            </div>
          ) : null}
        </div>

        {trialAvailable && isOwner ? (
          <div className="shrink-0">
            <Button
              size="lg"
              className="min-h-[48px] w-full lg:w-auto"
              loading={activating}
              disabled={!isOnline || !csrfToken}
              onClick={() => void handleActivateTrial()}
            >
              {isKn ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಪ್ರಾರಂಭಿಸಿ' : 'Activate 30-Day Free Trial'}
            </Button>
          </div>
        ) : trialAvailable && !isOwner ? (
          <p className="text-xs text-[var(--gh-ink-soft)]">
            {isKn
              ? 'ಉಚಿತ ಪ್ರಯೋಗವನ್ನು ಪ್ರಾರಂಭಿಸಲು ವ್ಯಾಪಾರ ಮಾಲೀಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.'
              : 'Ask your business owner to activate the 30-day free trial.'}
          </p>
        ) : null}
      </div>
    </SurfaceCard>
  );
}
