import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, PackagePlus, XCircle } from 'lucide-react';
import { Button, InputField, SelectField, StatusIndicator, SurfaceCard, useToast } from '@gahariel/ui';
import { formatTradeLabel, type Locale } from '@gahariel/schemas';
import { formatIndiaDate } from '@gahariel/domain';
import { z } from 'zod';
import { localizeApiError, localizeApiErrorToast } from '../i18n/errorMessages.js';
import { humanizeRole, humanizeStatus } from '../i18n/statusLabels.js';
import { apiRequest, clearApiCache } from '../lib/apiClient.js';
import { createMutationId } from '../lib/moneyInput.js';

const materialRequestRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  project_name: z.string().optional(),
  material_name: z.string(),
  unit: z.string(),
  requested_qty_milli: z.number(),
  urgency: z.string(),
  reason: z.string().nullable().optional(),
  status: z.string(),
  requested_by: z.string(),
  requested_by_name: z.string().nullable().optional(),
  requested_by_role: z.string().nullable().optional(),
  requested_by_trade: z.string().nullable().optional(),
  requested_by_trade_custom_label: z.string().nullable().optional(),
  rejection_reason: z.string().nullable().optional(),
  version: z.number(),
  created_at: z.string(),
});

const materialRequestsListSchema = z.object({
  requests: z.array(materialRequestRowSchema),
});

export function SiteMaterialRequestsCard({
  projectId,
  mode,
  csrfToken,
  locale,
  isOnline,
}: {
  projectId: string;
  mode: 'contractor' | 'customer';
  csrfToken: string | null;
  locale: Locale;
  isOnline: boolean;
}) {
  const { pushToast } = useToast();
  const [requests, setRequests] = useState<z.infer<typeof materialRequestRowSchema>[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [formOpen, setFormOpen] = useState(mode === 'customer');
  const [materialName, setMaterialName] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [unit, setUnit] = useState('bags');
  const [urgency, setUrgency] = useState<'normal' | 'urgent'>('normal');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    try {
      const res = await apiRequest(
        `/api/v1/material-requests?projectId=${encodeURIComponent(projectId)}`,
        materialRequestsListSchema,
      );
      setRequests(res.data.requests);
    } catch {
      // Keep UI functional offline or during transient failures
    } finally {
      setLoadingList(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const trimmedName = materialName.trim();
    const parsedQty = Number.parseFloat(qtyText);
    const trimmedUnit = unit.trim() || 'units';

    if (trimmedName.length < 2) {
      setFormError(
        locale === 'kn'
          ? 'ದಯವಿಟ್ಟು ಸಾಮಗ್ರಿಯ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಉದಾ. ಸಿಮೆಂಟ್, ಟೈಲ್ಸ್).'
          : 'Please enter the material name (at least 2 characters).',
      );
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError(
        locale === 'kn' ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಪ್ರಮಾಣವನ್ನು ನಮೂದಿಸಿ.' : 'Please enter a valid quantity.',
      );
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/v1/material-requests', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          projectId,
          materialName: trimmedName,
          unit: trimmedUnit,
          requestedQtyMilli: Math.max(1, Math.round(parsedQty * 1000)),
          urgency,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          clientMutationId: createMutationId(),
        },
      });
      clearApiCache();
      setMaterialName('');
      setQtyText('1');
      setReason('');
      setUrgency('normal');
      if (mode === 'contractor') setFormOpen(false);
      pushToast({
        title: 'Material request submitted',
        titleKn: 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadRequests();
    } catch (err) {
      setFormError(
        localizeApiError(
          err,
          locale,
          'Unable to submit material request.',
          'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecision(
    req: z.infer<typeof materialRequestRowSchema>,
    decision: 'approved' | 'rejected',
  ) {
    setDecidingId(req.id);
    try {
      await apiRequest(
        `/api/v1/material-requests/${req.id}/decide`,
        z.object({ id: z.string(), status: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: req.version,
            decision,
          },
        },
      );
      clearApiCache();
      pushToast({
        title: decision === 'approved' ? 'Material request approved' : 'Material request declined',
        titleKn:
          decision === 'approved' ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಅನುಮೋದಿಸಲಾಗಿದೆ' : 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ',
        tone: decision === 'approved' ? 'verified' : 'info',
      });
      await loadRequests();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update request status.',
          'ವಿನಂತಿ ಸ್ಥಿತಿ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setDecidingId(null);
    }
  }

  return (
    <SurfaceCard elevated={mode === 'contractor'}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gh-hairline)] pb-4">
        <div className="space-y-1">
          <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)] sm:text-2xl">
            {mode === 'customer'
              ? locale === 'kn'
                ? 'ಸೈಟ್ ಸಾಮಗ್ರಿ ವಿನಂತಿಸಿ'
                : 'Request Site Material'
              : locale === 'kn'
                ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿಗಳು'
                : 'Material Requests'}
          </h2>
          <p className="text-xs text-[var(--gh-ink-soft)]">
            {mode === 'customer'
              ? locale === 'kn'
                ? 'ಟೈಲ್ಸ್, ಪೇಂಟ್ ಅಥವಾ ವಿಶೇಷ ಸಾಮಗ್ರಿ ಆಯ್ಕೆಗಳನ್ನು ನಿಮ್ಮ ಗುತ್ತಿಗೆದಾರರಿಗೆ ಕಳುಹಿಸಿ.'
                : 'Request tile, paint, electrical fitting, or custom material preferences directly with your contractor.'
              : locale === 'kn'
                ? 'ಮೇಲ್ವಿಚಾರಕರು, ಕಾರ್ಮಿಕರು ಮತ್ತು ಮನೆ ಮಾಲೀಕರಿಂದ ಬಂದ ವಿನಂತಿಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಅಥವಾ ನೀವೇ ಹೊಸ ವಿನಂತಿ ಸೇರಿಸಿ.'
                : 'Track incoming requisitions from supervisors, crew, and homeowners, or log a new site material request.'}
          </p>
        </div>

        {mode === 'contractor' ? (
          <Button
            type="button"
            size="md"
            variant={formOpen ? 'secondary' : 'primary'}
            leftIcon={<PackagePlus className="h-4 w-4" aria-hidden="true" />}
            onClick={() => setFormOpen((prev) => !prev)}
          >
            {formOpen
              ? locale === 'kn'
                ? 'ಫಾರ್ಮ್ ಮುಚ್ಚಿ'
                : 'Close Form'
              : locale === 'kn'
                ? '+ ಸೈಟ್ ಸಾಮಗ್ರಿ ವಿನಂತಿಸಿ'
                : '+ Request Site Material'}
          </Button>
        ) : null}
      </div>

      {formOpen ? (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4 border-b border-[var(--gh-hairline)] pb-5" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <InputField
                label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಹೆಸರು' : 'Material Item'}
                placeholder={
                  mode === 'customer'
                    ? locale === 'kn'
                      ? 'ಉದಾ. ಇಟಾಲಿಯನ್ ಟೈಲ್ಸ್ / ಪೇಂಟ್ ಶೇಡ್'
                      : 'e.g. Bathroom Wall Tiles / Emulsion Paint'
                    : locale === 'kn'
                      ? 'ಉದಾ. 53 ಗ್ರೇಡ್ ಸಿಮೆಂಟ್ / ಸ್ಟೀಲ್'
                      : 'e.g. OPC 53 Cement / TMT Steel'
                }
                value={materialName}
                onChange={(e) => setMaterialName(e.target.value)}
                required
              />
            </div>
            <InputField
              label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Quantity'}
              inputMode="decimal"
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value)}
              required
            />
            <SelectField
              label={locale === 'kn' ? 'ಘಟಕ' : 'Unit'}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              options={[
                { value: 'bags', label: locale === 'kn' ? 'ಚೀಲಗಳು (bags)' : 'bags' },
                { value: 'sqft', label: 'sqft' },
                { value: 'kg', label: 'kg' },
                { value: 'nos', label: locale === 'kn' ? 'ಸಂಖ್ಯೆ (nos)' : 'nos' },
                { value: 'litres', label: locale === 'kn' ? 'ಲೀಟರ್ (litres)' : 'litres' },
                { value: 'boxes', label: locale === 'kn' ? 'ಬಾಕ್ಸ್ (boxes)' : 'boxes' },
                { value: 'loads', label: locale === 'kn' ? 'ಲೋಡ್ (loads)' : 'loads' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <InputField
                label={
                  locale === 'kn' ? 'ಟಿಪ್ಪಣಿ / ಬ್ರ್ಯಾಂಡ್ ಆದ್ಯತೆ (ಐಚ್ಛಿಕ)' : 'Notes / Preference (optional)'
                }
                placeholder={
                  mode === 'customer'
                    ? locale === 'kn'
                      ? 'ಉದಾ. ಮಾಸ್ಟರ್ ಬಾತ್‌ರೂಮ್‌ಗೆ ಮ್ಯಾಟ್ ಫಿನಿಶ್ ಬೇಕು'
                      : 'e.g. Prefer Kajaria matte finish for master bathroom'
                    : locale === 'kn'
                      ? 'ಉದಾ. ನಾಳೆ ಬೆಳಗ್ಗೆ 9 ಗಂಟೆಗೆ ಸೈಟ್‌ಗೆ ಬೇಕು'
                      : 'e.g. Needed before slab pouring tomorrow morning'
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            {mode === 'contractor' ? (
              <SelectField
                label={locale === 'kn' ? 'ತುರ್ತು ಮಟ್ಟ' : 'Urgency'}
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as 'normal' | 'urgent')}
                options={[
                  { value: 'normal', label: locale === 'kn' ? 'ಸಾಮಾನ್ಯ' : 'Normal' },
                  { value: 'urgent', label: locale === 'kn' ? 'ತುರ್ತು' : 'Urgent' },
                ]}
              />
            ) : null}
          </div>

          {formError ? (
            <p role="alert" className="text-sm font-medium text-[var(--gh-danger)]">
              {formError}
            </p>
          ) : null}

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            disabled={!isOnline}
            leftIcon={<PackagePlus className="h-4 w-4" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಕಳುಹಿಸಿ' : 'Submit Material Request'}
          </Button>
        </form>
      ) : null}

      <div className="mt-4">
        {loadingList ? (
          <p className="text-xs text-[var(--gh-ink-muted)]">
            {locale === 'kn' ? 'ವಿನಂತಿಗಳು ಲೋಡ್ ಆಗುತ್ತಿವೆ...' : 'Loading material requests...'}
          </p>
        ) : requests.length === 0 ? (
          <p className="text-sm text-[var(--gh-ink-muted)]">
            {mode === 'customer'
              ? locale === 'kn'
                ? 'ನೀವು ಇನ್ನೂ ಯಾವುದೇ ಸಾಮಗ್ರಿ ವಿನಂತಿಯನ್ನು ಕಳುಹಿಸಿಲ್ಲ.'
                : 'No material requests submitted yet for this site.'
              : locale === 'kn'
                ? 'ಈ ಸೈಟ್‌ಗೆ ಇನ್ನೂ ಯಾವುದೇ ಸಾಮಗ್ರಿ ವಿನಂತಿಗಳಿಲ್ಲ.'
                : 'No material requests logged for this site yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-[var(--gh-hairline)]">
            {requests.map((req) => {
              const statusInfo = humanizeStatus(req.status, locale);
              const qtyDisplay = (req.requested_qty_milli / 1000).toLocaleString('en-IN');
              const requesterRoleText = req.requested_by_role
                ? humanizeRole(req.requested_by_role, locale)
                : null;
              const requesterTradeText = req.requested_by_trade
                ? formatTradeLabel(
                    req.requested_by_trade,
                    req.requested_by_trade_custom_label,
                    locale,
                  )
                : null;
              return (
                <li
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--gh-ink)]">{req.material_name}</span>
                      <span className="rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-2 py-0.5 font-mono text-xs tabular-nums text-[var(--gh-ink)]">
                        {qtyDisplay} {req.unit}
                      </span>
                      {req.urgency === 'urgent' ? (
                        <StatusIndicator
                          tone="critical"
                          label={locale === 'kn' ? 'ತುರ್ತು' : 'Urgent'}
                        />
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--gh-ink-soft)]">
                      {mode === 'contractor' ? (
                        <>
                          {req.requested_by_name ?? (locale === 'kn' ? 'ಸದಸ್ಯ' : 'Member')}
                          {requesterTradeText
                            ? ` · ${requesterTradeText}`
                            : requesterRoleText
                              ? ` (${requesterRoleText})`
                              : ''}
                          {' · '}
                        </>
                      ) : null}
                      {formatIndiaDate(req.created_at, locale)}
                      {req.reason ? ` · ${req.reason}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusIndicator tone={statusInfo.tone} label={statusInfo.label} />
                    {mode === 'contractor' && req.status === 'submitted' ? (
                      <>
                        <Button
                          type="button"
                          size="md"
                          variant="secondary"
                          loading={decidingId === req.id}
                          leftIcon={
                            <CheckCircle2 className="h-4 w-4 text-[#1E6B47]" aria-hidden="true" />
                          }
                          onClick={() => void handleDecision(req, 'approved')}
                        >
                          {locale === 'kn' ? 'ಅನುಮೋದಿಸಿ' : 'Approve'}
                        </Button>
                        <Button
                          type="button"
                          size="md"
                          variant="danger"
                          loading={decidingId === req.id}
                          leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void handleDecision(req, 'rejected')}
                        >
                          {locale === 'kn' ? 'ನಿರಾಕರಿಸಿ' : 'Reject'}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SurfaceCard>
  );
}
