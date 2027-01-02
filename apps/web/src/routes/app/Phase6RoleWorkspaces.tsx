import { useEffect, useState, type FormEvent } from 'react';
import { CalendarCheck, Camera, CheckCircle2, PackageCheck, Send, Truck, XCircle } from 'lucide-react';
import {
  Button,
  DataTable,
  EmptyState,
  InputField,
  LoadingState,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatTradeLabel } from '@gahariel/schemas';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import {
  formatIstCaptureTimestamp,
  SiteCameraCapture,
  SiteGeoBadge,
  SitePhotoLightbox,
  type SiteLightboxPhoto,
  type UploadedSiteMediaItem,
} from '../../components/SiteCameraCapture.js';
import { apiRequest, clearApiCache } from '../../lib/apiClient.js';
import { createMutationId, todayIsoIst } from '../../lib/moneyInput.js';

const workerOverviewSchema = z.object({
  linkedProfile: z
    .object({
      id: z.string(),
      displayName: z.string(),
      tradeType: z.string(),
      tradeCode: z.string().nullable().optional(),
      tradeCustomLabel: z.string().nullable().optional(),
      engagementType: z.string(),
      dailyRatePaise: z.number(),
    })
    .nullable(),
  shifts: z.array(
    z.object({
      id: z.string(),
      project_id: z.string(),
      project_name: z.string(),
      shift_type: z.string(),
      scheduled_date: z.string(),
      worker_ack_status: z.string(),
      status: z.string(),
      version: z.number(),
    }),
  ),
  leaves: z.array(
    z.object({
      id: z.string(),
      leave_kind: z.string(),
      pay_mode: z.string(),
      start_date: z.string(),
      status: z.string(),
    }),
  ),
  attendance: z.array(
    z.object({
      id: z.string(),
      project_name: z.string(),
      work_date: z.string(),
      shift_slot: z.string(),
      attendance_status: z.string(),
      wage_accrued_paise: z.number(),
    }),
  ),
  settlements: z.array(
    z.object({
      id: z.string(),
      settlement_date: z.string(),
      payout_paise: z.number(),
      closing_outstanding_paise: z.number(),
    }),
  ),
  wageSummary: z.object({
    wagesEarnedPaise: z.number().optional(),
    earnedWagesPaise: z.number().optional(),
    wagesPaidTotalPaise: z.number().optional(),
    paidTotalPaise: z.number().optional(),
    outstandingWagesPaise: z.number(),
    advanceCreditBalancePaise: z.number().optional(),
    unadjustedAdvancePaise: z.number().optional(),
  }),
});

export function WorkerWorkspaceContent({
  locale,
  csrfToken,
  loadingLabel,
}: {
  locale: 'kn' | 'en';
  csrfToken: string | null;
  loadingLabel: string;
}) {
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<z.infer<typeof workerOverviewSchema> | null>(null);
  const [saving, setSaving] = useState(false);

  const [lvKind, setLvKind] = useState<'full_day' | 'half_day' | 'emergency_absence'>('full_day');
  const [lvDate, setLvDate] = useState(todayIsoIst());
  const [lvReason, setLvReason] = useState('');

  async function loadOverview() {
    try {
      const res = await apiRequest('/api/v1/worker/overview', workerOverviewSchema);
      setOverview(res.data);
      setError(null);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load your work summary.',
          'ನಿಮ್ಮ ಕೆಲಸದ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadOverview());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAckShift(
    shiftId: string,
    version: number,
    decision: 'acknowledged' | 'declined',
  ) {
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/shifts/${shiftId}/acknowledge`,
        z.object({ workerAckStatus: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: { expectedVersion: version, decision },
        },
      );
      pushToast({
        title: decision === 'acknowledged' ? 'Shift confirmed' : 'Shift declined',
        titleKn: decision === 'acknowledged' ? 'ಶಿಫ್ಟ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ' : 'ಶಿಫ್ಟ್ ನಿರಾಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadOverview();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update shift confirmation.',
          'ಶಿಫ್ಟ್ ದೃಢೀಕರಣ ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRequestLeave(event: FormEvent) {
    event.preventDefault();
    if (!overview?.linkedProfile) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/leaves', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          workerId: overview.linkedProfile.id,
          leaveKind: lvKind,
          payMode: 'unpaid',
          startDate: lvDate,
          endDate: lvDate,
          startAtUtc: `${lvDate}T00:00:00.000Z`,
          endAtUtc: `${lvDate}T18:30:00.000Z`,
          ...(lvReason.trim() ? { reason: lvReason.trim() } : {}),
          clientMutationId: createMutationId(),
        },
      });
      setLvReason('');
      pushToast({
        title: 'Leave request sent',
        titleKn: 'ರಜೆ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadOverview();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to send leave request.',
          'ರಜೆ ವಿನಂತಿ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRequestCorrection(attendanceId: string) {
    setSaving(true);
    try {
      await apiRequest('/api/v1/attendance/correction-requests', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          attendanceId,
          requestedStatus: 'present',
          requestedShiftUnitsMilli: 1000,
          reason: 'Worker requested attendance review',
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: 'Correction request sent to contractor',
        titleKn: 'ತಿದ್ದುಪಡಿ ವಿನಂತಿಯನ್ನು ಗುತ್ತಿಗೆದಾರರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to send correction request.',
          'ತಿದ್ದುಪಡಿ ವಿನಂತಿ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label={loadingLabel} />;
  if (error) return <StatusIndicator tone="critical" label={error} />;
  if (!overview?.linkedProfile) {
    return (
      <EmptyState
        title={locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಪ್ರೊಫೈಲ್ ಲಿಂಕ್ ಆಗಿಲ್ಲ' : 'Worker profile not linked yet'}
        description={
          locale === 'kn'
            ? 'ನಿಮ್ಮ ಗುತ್ತಿಗೆದಾರರು ನಿಮ್ಮ ಖಾತೆಯನ್ನು ಲಿಂಕ್ ಮಾಡಿದ ನಂತರ ಶಿಫ್ಟ್ ಮತ್ತು ಕೂಲಿ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.'
            : 'Once your contractor links your worker profile, your shifts, attendance, and wage balance will appear here.'
        }
      />
    );
  }

  const earned =
    overview.wageSummary.wagesEarnedPaise ?? overview.wageSummary.earnedWagesPaise ?? 0;
  const paid = overview.wageSummary.wagesPaidTotalPaise ?? overview.wageSummary.paidTotalPaise ?? 0;
  const awaitingShifts = overview.shifts.filter(
    (sh) => sh.status === 'scheduled' && sh.worker_ack_status === 'awaiting',
  );
  const workerTradeLabel = formatTradeLabel(
    overview.linkedProfile.tradeCode ?? overview.linkedProfile.tradeType,
    overview.linkedProfile.tradeCustomLabel,
    locale,
  );

  return (
    <div className="space-y-6">
      {/* Worker Identity & Daily Rate Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-4 py-3 text-[var(--gh-ink)]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-[var(--gh-ink)]">
              {overview.linkedProfile.displayName}
            </p>
            {workerTradeLabel ? <StatusIndicator tone="bronze" label={workerTradeLabel} /> : null}
          </div>
          <p className="text-xs text-[var(--gh-ink-muted)]">
            {workerTradeLabel} · {humanizeStatus(overview.linkedProfile.engagementType, locale).label}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ದಿನದ ದರ' : 'Daily Rate'}
          </p>
          <MoneyAmount
            paise={overview.linkedProfile.dailyRatePaise}
            className="text-base font-semibold text-[var(--gh-ink)]"
          />
        </div>
      </div>

      {/* Urgent Shift Confirmation Banner */}
      {awaitingShifts.length > 0 ? (
        <SurfaceCard elevated>
          <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ತಕ್ಷಣ ದೃಢೀಕರಿಸಿ' : 'Action Required · Confirm Shift'}
          </p>
          <div className="mt-3 space-y-3">
            {awaitingShifts.map((sh) => (
              <div
                key={sh.id}
                className="flex flex-col gap-3 rounded-[6px] border border-[var(--gh-accent)]/50 bg-[var(--gh-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-semibold text-[var(--gh-ink)]">{sh.project_name}</p>
                  <p className="text-sm text-[var(--gh-ink-soft)]">
                    {formatIndiaDate(sh.scheduled_date, locale)} ·{' '}
                    {humanizeStatus(sh.shift_type, locale).label}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <Button
                    size="accessible"
                    loading={saving}
                    leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleAckShift(sh.id, sh.version, 'acknowledged')}
                  >
                    {locale === 'kn' ? 'ಒಪ್ಪಿ' : 'Confirm'}
                  </Button>
                  <Button
                    size="accessible"
                    variant="ghost"
                    loading={saving}
                    leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleAckShift(sh.id, sh.version, 'declined')}
                  >
                    {locale === 'kn' ? 'ಸಾಧ್ಯವಿಲ್ಲ' : 'Decline'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ಗಳಿಸಿದ ಕೂಲಿ' : 'Wages Earned'}
          </p>
          <MoneyAmount paise={earned} className="mt-1 text-2xl font-semibold text-[var(--gh-ink)]" />
        </div>
        <div className="rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ಪಡೆದ ಹಣ / ಮುಂಗಡ' : 'Received / Advance'}
          </p>
          <MoneyAmount paise={paid} className="mt-1 text-2xl font-semibold text-[var(--gh-ink)]" />
        </div>
        <div className="rounded-[8px] border border-[var(--gh-accent)] bg-[var(--gh-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ಬರಬೇಕಾದ ಬಾಕಿ' : 'Balance Receivable'}
          </p>
          <MoneyAmount
            paise={overview.wageSummary.outstandingWagesPaise}
            className="mt-1 text-2xl font-semibold text-[#1E6B47]"
          />
        </div>
      </div>

      {/* Assigned Shifts */}
      <SurfaceCard>
        <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          {locale === 'kn' ? 'ನಿಮ್ಮ ಶಿಫ್ಟ್‌ಗಳು' : 'Your Scheduled Shifts'}
        </h2>
        <div className="mt-3 space-y-3">
          {overview.shifts.length === 0 ? (
            <p className="text-sm text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ಯಾವುದೇ ಶಿಫ್ಟ್ ನಿಯೋಜಿಸಲಾಗಿಲ್ಲ.' : 'No shifts scheduled right now.'}
            </p>
          ) : (
            overview.shifts.map((sh) => {
              const st = humanizeStatus(
                sh.status === 'scheduled' ? sh.worker_ack_status : sh.status,
                locale,
              );
              return (
                <div
                  key={sh.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-4"
                >
                  <div>
                    <p className="font-semibold text-[var(--gh-ink)]">{sh.project_name}</p>
                    <p className="text-sm text-[var(--gh-ink-soft)]">
                      {formatIndiaDate(sh.scheduled_date, locale)} ·{' '}
                      {humanizeStatus(sh.shift_type, locale).label}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusIndicator tone={st.tone} label={st.label} />
                    {sh.status === 'scheduled' && sh.worker_ack_status === 'awaiting' ? (
                      <>
                        <Button
                          size="md"
                          loading={saving}
                          leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void handleAckShift(sh.id, sh.version, 'acknowledged')}
                        >
                          {locale === 'kn' ? 'ಒಪ್ಪಿ' : 'Confirm'}
                        </Button>
                        <Button
                          size="md"
                          variant="ghost"
                          loading={saving}
                          leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void handleAckShift(sh.id, sh.version, 'declined')}
                        >
                          {locale === 'kn' ? 'ಸಾಧ್ಯವಿಲ್ಲ' : 'Decline'}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SurfaceCard>

      {/* Request Leave & Recent Leave Status */}
      <SurfaceCard>
        <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          {locale === 'kn' ? 'ರಜೆ ಕೇಳಿ' : 'Request Leave'}
        </h2>
        <form onSubmit={(e) => void handleRequestLeave(e)} className="mt-3 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <SelectField
              label={locale === 'kn' ? 'ರಜೆ ಪ್ರಕಾರ' : 'Leave Type'}
              value={lvKind}
              onChange={(e) =>
                setLvKind(e.target.value as 'full_day' | 'half_day' | 'emergency_absence')
              }
              options={[
                { value: 'full_day', label: locale === 'kn' ? 'ಪೂರ್ಣ ದಿನ' : 'Full day' },
                { value: 'half_day', label: locale === 'kn' ? 'ಅರ್ಧ ದಿನ' : 'Half day' },
                { value: 'emergency_absence', label: locale === 'kn' ? 'ತುರ್ತು' : 'Emergency' },
              ]}
            />
            <InputField
              label={locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date'}
              type="date"
              value={lvDate}
              onChange={(e) => setLvDate(e.target.value)}
              required
            />
            <InputField
              label={locale === 'kn' ? 'ಕಾರಣ' : 'Reason'}
              value={lvReason}
              onChange={(e) => setLvReason(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            size="accessible"
            loading={saving}
            leftIcon={<CalendarCheck className="h-4 w-4" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ರಜೆ ವಿನಂತಿ ಕಳುಹಿಸಿ' : 'Submit Leave Request'}
          </Button>
        </form>
        {overview.leaves.length > 0 ? (
          <div className="mt-4 space-y-2 border-t border-[var(--gh-hairline)] pt-3">
            <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
              {locale === 'kn' ? 'ರಜೆ ವಿನಂತಿಗಳ ಸ್ಥಿತಿ' : 'Your Leave Requests'}
            </p>
            <ul className="divide-y divide-[var(--gh-hairline)]">
              {overview.leaves.slice(0, 5).map((lv) => {
                const st = humanizeStatus(lv.status, locale);
                return (
                  <li
                    key={lv.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <span className="text-[var(--gh-ink)]">
                      {formatIndiaDate(lv.start_date, locale)} ·{' '}
                      {humanizeStatus(lv.leave_kind, locale).label}
                    </span>
                    <StatusIndicator tone={st.tone} label={st.label} />
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </SurfaceCard>

      {/* Wage Settlements History */}
      {overview.settlements.length > 0 ? (
        <SurfaceCard>
          <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಇತ್ತೀಚಿನ ಕೂಲಿ ಪಾವತಿಗಳು' : 'Recent Wage Payouts'}
          </h2>
          <ul className="mt-3 divide-y divide-[var(--gh-hairline)]">
            {overview.settlements.slice(0, 6).map((stl) => (
              <li
                key={stl.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div>
                  <p className="font-medium text-[var(--gh-ink)]">
                    {formatIndiaDate(stl.settlement_date, locale)}
                  </p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಉಳಿದ ಬಾಕಿ:' : 'Closing balance:'}{' '}
                    <MoneyAmount paise={stl.closing_outstanding_paise} />
                  </p>
                </div>
                <MoneyAmount
                  paise={stl.payout_paise}
                  className="text-base font-semibold text-[#1E6B47]"
                />
              </li>
            ))}
          </ul>
        </SurfaceCard>
      ) : null}

      {/* Attendance & Correction */}
      <div className="space-y-3 md:hidden">
        <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          {locale === 'kn' ? 'ನನ್ನ ಹಾಜರಾತಿ' : 'My Attendance Logs'}
        </h2>
        {overview.attendance.length === 0 ? (
          <p className="text-sm text-[var(--gh-ink-muted)]">
            {locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲೆಗಳಿಲ್ಲ' : 'No attendance logs yet'}
          </p>
        ) : (
          overview.attendance.map((a) => (
            <div
              key={a.id}
              className="flex flex-col gap-2.5 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-[var(--gh-ink)]">{a.project_name}</p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {formatIndiaDate(a.work_date, locale)} ·{' '}
                    {humanizeStatus(a.shift_slot, locale).label}
                  </p>
                </div>
                <MoneyAmount
                  paise={a.wage_accrued_paise}
                  className="font-semibold text-[var(--gh-ink)]"
                />
              </div>
              <div className="flex items-center justify-between border-t border-[var(--gh-hairline)] pt-2">
                <StatusIndicator
                  tone={humanizeStatus(a.attendance_status, locale).tone}
                  label={humanizeStatus(a.attendance_status, locale).label}
                />
                {a.attendance_status !== 'present' ? (
                  <Button
                    size="md"
                    variant="secondary"
                    onClick={() => void handleRequestCorrection(a.id)}
                  >
                    {locale === 'kn' ? 'ತಿದ್ದುಪಡಿ ಕೇಳಿ' : 'Request Review'}
                  </Button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
      <div className="hidden md:block">
        <DataTable
          caption={locale === 'kn' ? 'ನನ್ನ ಹಾಜರಾತಿ' : 'My Attendance Logs'}
          rows={overview.attendance}
          rowKey={(a) => a.id}
          emptyLabel={locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲೆಗಳಿಲ್ಲ' : 'No attendance logs yet'}
          columns={[
            {
              key: 'date',
              header: locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date',
              render: (a) => formatIndiaDate(a.work_date, locale),
            },
            {
              key: 'site',
              header: locale === 'kn' ? 'ಸೈಟ್' : 'Site',
              render: (a) => a.project_name,
            },
            {
              key: 'wage',
              header: locale === 'kn' ? 'ಕೂಲಿ' : 'Wage',
              align: 'right',
              render: (a) => <MoneyAmount paise={a.wage_accrued_paise} />,
            },
            {
              key: 'action',
              header: locale === 'kn' ? 'ತಿದ್ದುಪಡಿ' : 'Review',
              render: (a) =>
                a.attendance_status !== 'present' ? (
                  <Button
                    size="md"
                    variant="ghost"
                    onClick={() => void handleRequestCorrection(a.id)}
                  >
                    {locale === 'kn' ? 'ತಿದ್ದುಪಡಿ ಕೇಳಿ' : 'Request Review'}
                  </Button>
                ) : (
                  <StatusIndicator
                    tone={humanizeStatus(a.attendance_status, locale).tone}
                    label={humanizeStatus(a.attendance_status, locale).label}
                  />
                ),
            },
          ]}
        />
      </div>
    </div>
  );
}

const supervisorPoSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  po_number: z.string(),
  project_name: z.string().optional(),
  status: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      ordered_qty_milli: z.number(),
      delivered_qty_milli: z.number(),
    }),
  ),
});

const workspaceMediaItemSchema = z.object({
  id: z.string(),
  url: z.string(),
  category: z.enum(['site_cover', 'daily_progress', 'delivery_challan', 'expense_bill']),
  entityId: z.string().nullable().optional(),
  caption: z.string().nullable().optional(),
  mimeType: z.string().optional(),
  sizeBytes: z.number(),
  width: z.number().nullable().optional(),
  height: z.number().nullable().optional(),
  uploadedByName: z.string().nullable().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  geoAccuracyM: z.number().nullable().optional(),
  geoLabel: z.string().nullable().optional(),
  capturedAt: z.string().nullable().optional(),
  voiceTranscriptLang: z.enum(['en-IN', 'kn-IN']).nullable().optional(),
  createdAt: z.string(),
});

export function SupervisorWorkspaceContent({
  locale,
  csrfToken,
  projects,
}: {
  locale: 'kn' | 'en';
  csrfToken: string | null;
  projects: readonly { id: string; code: string; name: string }[];
}) {
  const { pushToast } = useToast();
  const [pos, setPos] = useState<z.infer<typeof supervisorPoSchema>[]>([]);
  const [reqProjectId, setReqProjectId] = useState(projects[0]?.id ?? '');
  const [reqMatName, setReqMatName] = useState('');
  const [reqUnit, setReqUnit] = useState('bags');
  const [reqQty, setReqQty] = useState('25');
  const [saving, setSaving] = useState(false);
  const [snapOpen, setSnapOpen] = useState(false);
  const [snapProjectId, setSnapProjectId] = useState(projects[0]?.id ?? '');
  const [challanPoId, setChallanPoId] = useState<string | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [sitePhotos, setSitePhotos] = useState<UploadedSiteMediaItem[]>([]);
  const [lightboxPhoto, setLightboxPhoto] = useState<SiteLightboxPhoto | null>(null);

  const effectiveReqProjectId = reqProjectId || projects[0]?.id || '';
  const effectiveSnapProjectId = snapProjectId || projects[0]?.id || '';

  async function loadSupervisorMedia(projectId: string) {
    if (!projectId) {
      setSitePhotos([]);
      return;
    }
    try {
      const res = await apiRequest(
        `/api/v1/projects/${encodeURIComponent(projectId)}/media`,
        z.object({ media: z.array(workspaceMediaItemSchema) }),
      );
      setSitePhotos(res.data.media);
    } catch {
      // Non-fatal if media query fails or project has none
    }
  }

  async function loadSupervisorData() {
    try {
      const res = await apiRequest(
        '/api/v1/purchase-orders',
        z.object({ purchaseOrders: z.array(supervisorPoSchema) }),
      );
      setPos(res.data.purchaseOrders);
    } catch {
      // Non-fatal if no POs yet
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadSupervisorData());
  }, []);

  useEffect(() => {
    if (effectiveSnapProjectId) {
      void loadSupervisorMedia(effectiveSnapProjectId);
    }
  }, [effectiveSnapProjectId]);

  async function handleRequestMaterial(event: FormEvent) {
    event.preventDefault();
    const qty = Number.parseFloat(reqQty);
    if (!effectiveReqProjectId || !reqMatName.trim() || !Number.isFinite(qty) || qty <= 0) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/material-requests', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          projectId: effectiveReqProjectId,
          materialName: reqMatName.trim(),
          unit: reqUnit.trim(),
          requestedQtyMilli: Math.round(qty * 1000),
          clientMutationId: createMutationId(),
        },
      });
      setReqMatName('');
      pushToast({
        title: 'Material request submitted',
        titleKn: 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to submit material request.',
          'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyDelivery(po: z.infer<typeof supervisorPoSchema>) {
    const items = po.items
      .filter((it) => it.ordered_qty_milli > it.delivered_qty_milli)
      .map((it) => ({
        poItemId: it.id,
        acceptedQtyMilli: it.ordered_qty_milli - it.delivered_qty_milli,
      }));
    if (items.length === 0) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/purchase-orders/${po.id}/deliveries`,
        z.object({ poStatus: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            deliveryDate: todayIsoIst(),
            items,
            notes: 'Supervisor verified receipt',
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: 'Site delivery verified',
        titleKn: 'ಸೈಟ್ ಸಾಮಗ್ರಿ ಸ್ವೀಕೃತಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadSupervisorData();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to verify delivery.', 'ವಿತರಣೆ ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  const pendingDeliveries = pos.filter((p) => p.status !== 'delivered' && p.status !== 'cancelled');
  const verifiedDeliveries = pos.filter((p) => p.status === 'delivered');

  return (
    <div className="space-y-6">
      {/* Field Operations Quick Strip */}
      <div className="grid grid-cols-3 gap-px border border-[var(--gh-hairline)] bg-[rgba(198,164,119,0.16)]">
        <div className="bg-[var(--gh-bg)] px-3 py-3.5">
          <p className="text-[11px] font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ನಿಯೋಜಿತ ಸೈಟ್‌ಗಳು' : 'Assigned Sites'}
          </p>
          <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
            {projects.length}
          </p>
        </div>
        <div className="bg-[var(--gh-bg)] px-3 py-3.5">
          <p className="text-[11px] font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ಬಾಕಿ ಸ್ವೀಕೃತಿ' : 'Pending Receipts'}
          </p>
          <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[#8C5610]">
            {pendingDeliveries.length}
          </p>
        </div>
        <div className="bg-[var(--gh-bg)] px-3 py-3.5">
          <p className="text-[11px] font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ದೃಢೀಕೃತ' : 'Verified'}
          </p>
          <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[#1E6B47]">
            {verifiedDeliveries.length}
          </p>
        </div>
      </div>

      {/* Snap Site Update Camera */}
      {effectiveSnapProjectId ? (
        <SurfaceCard>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಸೈಟ್ ಪ್ರಗತಿ ಫೋಟೋ' : 'Site Photo Update'}
              </h2>
              <p className="text-xs text-[var(--gh-ink-muted)]">
                {locale === 'kn'
                  ? 'ನಿಯೋಜಿತ ಸೈಟ್‌ನ ತಾಜಾ ಪ್ರಗತಿ ಫೋಟೋವನ್ನು ತಕ್ಷಣ ಸೆರೆಹಿಡಿಯಿರಿ.'
                  : 'Capture a compressed site progress photo directly from your phone camera.'}
                {uploadedCount > 0
                  ? ` · ${uploadedCount} ${locale === 'kn' ? 'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ' : 'uploaded today'}`
                  : ''}
              </p>
            </div>
            <Button
              type="button"
              size="accessible"
              variant="primary"
              leftIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setSnapOpen((prev) => !prev)}
            >
              {locale === 'kn' ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Take Site Photo'}
            </Button>
          </div>
          {snapOpen ? (
            <div className="mt-3 space-y-3">
              {projects.length > 1 ? (
                <SelectField
                  label={locale === 'kn' ? 'ಸೈಟ್ ಆಯ್ಕೆ' : 'Site'}
                  value={effectiveSnapProjectId}
                  onChange={(e) => setSnapProjectId(e.target.value)}
                  options={projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
                />
              ) : null}
              <SiteCameraCapture
                projectId={effectiveSnapProjectId}
                category="daily_progress"
                allowedCategories={[
                  'daily_progress',
                  'delivery_challan',
                  'expense_bill',
                  'site_cover',
                ]}
                csrfToken={csrfToken}
                locale={locale}
                onUploaded={(item) => {
                  clearApiCache();
                  setUploadedCount((c) => c + 1);
                  setSnapOpen(false);
                  setSitePhotos((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
                  pushToast({
                    title: 'Site update photo uploaded',
                    titleKn: 'ಸೈಟ್ ಪ್ರಗತಿ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ',
                    tone: 'verified',
                  });
                }}
              />
            </div>
          ) : null}
          {sitePhotos.length > 0 ? (
            <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              {sitePhotos.slice(0, 6).map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() =>
                    setLightboxPhoto({
                      url: photo.url,
                      caption: photo.caption,
                      uploadedByName: photo.uploadedByName,
                      createdAt: photo.createdAt,
                      width: photo.width,
                      height: photo.height,
                      sizeBytes: photo.sizeBytes,
                      latitude: photo.latitude,
                      longitude: photo.longitude,
                      geoAccuracyM: photo.geoAccuracyM,
                      geoLabel: photo.geoLabel,
                      capturedAt: photo.capturedAt,
                      voiceTranscriptLang: photo.voiceTranscriptLang,
                    })
                  }
                  aria-label={
                    photo.caption ?? (locale === 'kn' ? 'ಫೋಟೋ ದೊಡ್ಡದಾಗಿ ನೋಡಿ' : 'Open site photo')
                  }
                  className="group relative aspect-square cursor-zoom-in overflow-hidden rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)]"
                >
                  <img
                    src={photo.url}
                    alt={photo.caption ?? photo.category}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  {typeof photo.latitude === 'number' && typeof photo.longitude === 'number' ? (
                    <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-[#101113]/80 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                      GPS
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
        </SurfaceCard>
      ) : null}

      {/* Pending Site Deliveries — First for immediate on-site verification */}
      {pos.length > 0 ? (
        <SurfaceCard elevated={pendingDeliveries.length > 0}>
          <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಸೈಟ್ ಸಾಮಗ್ರಿ ಸ್ವೀಕೃತಿ ದೃಢೀಕರಣ' : 'Site Delivery Verification'}
          </h2>
          <div className="mt-3 space-y-2.5 md:hidden">
            {pos.map((po) => {
              const s = humanizeStatus(po.status, locale);
              const pendingLines = po.items.filter(
                (it) => it.ordered_qty_milli > it.delivered_qty_milli,
              ).length;
              return (
                <div
                  key={po.id}
                  className="flex flex-col gap-2.5 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-[var(--gh-accent)]">{po.po_number}</p>
                      <p className="text-sm font-medium text-[var(--gh-ink)]">{po.project_name ?? '—'}</p>
                      <p className="text-xs text-[var(--gh-ink-muted)]">
                        {pendingLines} {locale === 'kn' ? 'ಬಾಕಿ ವಸ್ತುಗಳು' : 'items pending'}
                      </p>
                    </div>
                    <StatusIndicator tone={s.tone} label={s.label} />
                  </div>
                  {po.status !== 'delivered' && po.status !== 'cancelled' ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="accessible"
                          loading={saving}
                          leftIcon={<PackageCheck className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void handleVerifyDelivery(po)}
                        >
                          {locale === 'kn' ? 'ಸ್ವೀಕೃತಿ ದೃಢೀಕರಿಸಿ' : 'Verify Receipt'}
                        </Button>
                        <Button
                          type="button"
                          size="md"
                          variant="secondary"
                          leftIcon={<Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />}
                          onClick={() =>
                            setChallanPoId((cur) => (cur === po.id ? null : po.id))
                          }
                        >
                          {locale === 'kn' ? 'ಚಲನ್ ಫೋಟೋ' : 'Attach Challan Photo'}
                        </Button>
                      </div>
                      {challanPoId === po.id ? (
                        <SiteCameraCapture
                          compact
                          projectId={po.project_id}
                          category="delivery_challan"
                          allowedCategories={[
                            'delivery_challan',
                            'daily_progress',
                            'expense_bill',
                            'site_cover',
                          ]}
                          entityId={po.id}
                          csrfToken={csrfToken}
                          locale={locale}
                          onUploaded={(item) => {
                            clearApiCache();
                            setChallanPoId(null);
                            if (po.project_id === effectiveSnapProjectId) {
                              setSitePhotos((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
                            }
                            pushToast({
                              title: 'Challan photo attached',
                              titleKn: 'ಚಲನ್ ಫೋಟೋ ಲಗತ್ತಿಸಲಾಗಿದೆ',
                              tone: 'verified',
                            });
                          }}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="mt-3 hidden md:block">
            <DataTable
              caption={locale === 'kn' ? 'ಬಾಕಿ ಸಾಮಗ್ರಿ ಸ್ವೀಕೃತಿ' : 'Pending Site Deliveries'}
              rows={pos}
              rowKey={(po) => po.id}
              emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ಬಾಕಿ ವಿತರಣೆ ಇಲ್ಲ' : 'No pending deliveries'}
              columns={[
                {
                  key: 'po',
                  header: 'PO',
                  render: (po) => <span className="font-mono">{po.po_number}</span>,
                },
                {
                  key: 'site',
                  header: locale === 'kn' ? 'ಸೈಟ್' : 'Site',
                  render: (po) => po.project_name ?? '—',
                },
                {
                  key: 'items',
                  header: locale === 'kn' ? 'ಬಾಕಿ ವಸ್ತುಗಳು' : 'Remaining Items',
                  render: (po) =>
                    po.items.filter((it) => it.ordered_qty_milli > it.delivered_qty_milli).length,
                },
                {
                  key: 'status',
                  header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                  render: (po) => {
                    const s = humanizeStatus(po.status, locale);
                    return <StatusIndicator tone={s.tone} label={s.label} />;
                  },
                },
                {
                  key: 'verify',
                  header: locale === 'kn' ? 'ದೃಢೀಕರಣ' : 'Verify',
                  render: (po) =>
                    po.status !== 'delivered' && po.status !== 'cancelled' ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="md"
                            loading={saving}
                            leftIcon={<PackageCheck className="h-4 w-4" aria-hidden="true" />}
                            onClick={() => void handleVerifyDelivery(po)}
                          >
                            {locale === 'kn' ? 'ಸ್ವೀಕೃತಿ ದೃಢೀಕರಿಸಿ' : 'Verify Receipt'}
                          </Button>
                          <Button
                            type="button"
                            size="md"
                            variant="secondary"
                            leftIcon={
                              <Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                            }
                            onClick={() =>
                              setChallanPoId((cur) => (cur === po.id ? null : po.id))
                            }
                          >
                            {locale === 'kn' ? 'ಚಲನ್ ಫೋಟೋ' : 'Attach Challan Photo'}
                          </Button>
                        </div>
                        {challanPoId === po.id ? (
                          <SiteCameraCapture
                            compact
                            projectId={po.project_id}
                            category="delivery_challan"
                            allowedCategories={[
                              'delivery_challan',
                              'daily_progress',
                              'expense_bill',
                              'site_cover',
                            ]}
                            entityId={po.id}
                            csrfToken={csrfToken}
                            locale={locale}
                            onUploaded={(item) => {
                              clearApiCache();
                              setChallanPoId(null);
                              if (po.project_id === effectiveSnapProjectId) {
                                setSitePhotos((prev) => [
                                  item,
                                  ...prev.filter((p) => p.id !== item.id),
                                ]);
                              }
                              pushToast({
                                title: 'Challan photo attached',
                                titleKn: 'ಚಲನ್ ಫೋಟೋ ಲಗತ್ತಿಸಲಾಗಿದೆ',
                                tone: 'verified',
                              });
                            }}
                          />
                        ) : null}
                      </div>
                    ) : null,
                },
              ]}
            />
          </div>
        </SurfaceCard>
      ) : null}

      <SurfaceCard>
        <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          {locale === 'kn' ? 'ಸೈಟ್ ಸಾಮಗ್ರಿ ವಿನಂತಿಸಿ' : 'Request Site Material'}
        </h2>
        <form onSubmit={(e) => void handleRequestMaterial(e)} className="mt-3 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <SelectField
              label={locale === 'kn' ? 'ಸೈಟ್' : 'Site'}
              value={effectiveReqProjectId}
              onChange={(e) => setReqProjectId(e.target.value)}
              options={projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
            />
            <InputField
              label={locale === 'kn' ? 'ಸಾಮಗ್ರಿ' : 'Material'}
              placeholder="River Sand"
              value={reqMatName}
              onChange={(e) => setReqMatName(e.target.value)}
              required
            />
            <InputField
              label={locale === 'kn' ? 'ಪ್ರಮಾಣ' : 'Quantity'}
              inputMode="decimal"
              value={reqQty}
              onChange={(e) => setReqQty(e.target.value)}
              required
            />
            <InputField
              label={locale === 'kn' ? 'ಘಟಕ' : 'Unit'}
              value={reqUnit}
              onChange={(e) => setReqUnit(e.target.value)}
              required
            />
          </div>
          <Button
            type="submit"
            size="accessible"
            loading={saving}
            leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ವಿನಂತಿ ಕಳುಹಿಸಿ' : 'Send Material Request'}
          </Button>
        </form>
      </SurfaceCard>
      <SitePhotoLightbox
        photo={lightboxPhoto}
        locale={locale}
        onClose={() => setLightboxPhoto(null)}
      />
    </div>
  );
}

const supplierPoSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  po_number: z.string(),
  project_name: z.string().optional(),
  status: z.string(),
  total_paise: z.number(),
  items: z.array(
    z.object({
      id: z.string(),
      description: z.string(),
      unit: z.string(),
      ordered_qty_milli: z.number(),
      delivered_qty_milli: z.number(),
    }),
  ),
});

export function SupplierWorkspaceContent({
  locale,
  csrfToken,
  loadingLabel,
}: {
  locale: 'kn' | 'en';
  csrfToken: string | null;
  loadingLabel: string;
}) {
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [pos, setPos] = useState<z.infer<typeof supplierPoSchema>[]>([]);
  const [challanNo, setChallanNo] = useState('');
  const [pipelineFilter, setPipelineFilter] = useState<'all' | 'awaiting' | 'delivered'>('all');
  const [saving, setSaving] = useState(false);
  const [challanCapturePoId, setChallanCapturePoId] = useState<string | null>(null);
  const [challanAttachedPoIds, setChallanAttachedPoIds] = useState<Record<string, boolean>>({});
  const [challanPhotos, setChallanPhotos] = useState<UploadedSiteMediaItem[]>([]);
  const [lightboxPhoto, setLightboxPhoto] = useState<SiteLightboxPhoto | null>(null);

  async function loadPos() {
    try {
      const res = await apiRequest(
        '/api/v1/purchase-orders',
        z.object({ purchaseOrders: z.array(supplierPoSchema) }),
      );
      setPos(res.data.purchaseOrders);

      const uniqueProjectIds = Array.from(
        new Set(res.data.purchaseOrders.map((p) => p.project_id).filter(Boolean)),
      );
      if (uniqueProjectIds.length > 0) {
        const mediaResponses = await Promise.all(
          uniqueProjectIds.map((pid) =>
            apiRequest(
              `/api/v1/projects/${encodeURIComponent(pid)}/media?category=delivery_challan`,
              z.object({ media: z.array(workspaceMediaItemSchema) }),
            ).catch(() => ({ data: { media: [] } })),
          ),
        );
        const merged = mediaResponses.flatMap((r) => r.data.media);
        setChallanPhotos(merged);
      } else {
        setChallanPhotos([]);
      }
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to load assigned purchase orders.',
          'ಖರೀದಿ ಆದೇಶಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadPos());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmitDispatch(po: z.infer<typeof supplierPoSchema>) {
    const items = po.items
      .filter((it) => it.ordered_qty_milli > it.delivered_qty_milli)
      .map((it) => ({
        poItemId: it.id,
        acceptedQtyMilli: it.ordered_qty_milli - it.delivered_qty_milli,
      }));
    if (items.length === 0) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/purchase-orders/${po.id}/deliveries`,
        z.object({ verificationStatus: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            deliveryDate: todayIsoIst(),
            items,
            supplierChallanRef: challanNo.trim() || `DC-${po.po_number}`,
            notes: 'Dispatched by supplier',
            clientMutationId: createMutationId(),
          },
        },
      );
      setChallanNo('');
      pushToast({
        title: 'Dispatch challan submitted for site verification',
        titleKn: 'ರವಾನೆ ಚಲನ್ ಸೈಟ್ ದೃಢೀಕರಣಕ್ಕೆ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadPos();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to submit delivery challan.',
          'ರವಾನೆ ಚಲನ್ ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label={loadingLabel} />;

  const awaitingPos = pos.filter((p) => p.status !== 'delivered' && p.status !== 'cancelled');
  const deliveredPos = pos.filter((p) => p.status === 'delivered');
  const totalOrderValuePaise = pos.reduce((sum, p) => sum + p.total_paise, 0);
  const filteredPos =
    pipelineFilter === 'awaiting'
      ? awaitingPos
      : pipelineFilter === 'delivered'
        ? deliveredPos
        : pos;

  return (
    <div className="space-y-6">
      {/* Procurement Pipeline Summary Strip */}
      <div className="grid grid-cols-2 gap-px border border-[var(--gh-hairline)] bg-[rgba(198,164,119,0.16)] sm:grid-cols-4">
        <div className="bg-[var(--gh-bg)] px-3.5 py-4">
          <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ಒಟ್ಟು ಆದೇಶಗಳು' : 'Assigned POs'}
          </p>
          <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
            {pos.length}
          </p>
        </div>
        <div className="bg-[var(--gh-bg)] px-3.5 py-4">
          <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ರವಾನೆಗೆ ಬಾಕಿ' : 'Awaiting Dispatch'}
          </p>
          <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[#8C5610]">
            {awaitingPos.length}
          </p>
        </div>
        <div className="bg-[var(--gh-bg)] px-3.5 py-4">
          <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ವಿತರಿಸಿದ ಆದೇಶ' : 'Delivered'}
          </p>
          <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[#1E6B47]">
            {deliveredPos.length}
          </p>
        </div>
        <div className="bg-[var(--gh-bg)] px-3.5 py-4">
          <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
            {locale === 'kn' ? 'ಆದೇಶ ಮೌಲ್ಯ' : 'Pipeline Value'}
          </p>
          <MoneyAmount
            paise={totalOrderValuePaise}
            className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]"
          />
        </div>
      </div>

      {/* Pipeline Filter & Challan Input */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div
          role="tablist"
          aria-label={locale === 'kn' ? 'ಖರೀದಿ ಆದೇಶ ಫಿಲ್ಟರ್' : 'Procurement pipeline filter'}
          className="flex gap-2 overflow-x-auto"
        >
          {(
            [
              { id: 'all', en: `All (${pos.length})`, kn: `ಎಲ್ಲಾ (${pos.length})` },
              {
                id: 'awaiting',
                en: `Awaiting Dispatch (${awaitingPos.length})`,
                kn: `ಬಾಕಿ ರವಾನೆ (${awaitingPos.length})`,
              },
              {
                id: 'delivered',
                en: `Delivered (${deliveredPos.length})`,
                kn: `ವಿತರಿಸಿದ (${deliveredPos.length})`,
              },
            ] as const
          ).map((tab) => {
            const active = pipelineFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPipelineFilter(tab.id)}
                className={`min-h-[42px] shrink-0 cursor-pointer rounded-[6px] border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[var(--gh-accent)] bg-[var(--gh-surface)] text-[var(--gh-ink)]'
                    : 'border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] text-[var(--gh-ink-muted)] hover:text-[var(--gh-ink)]'
                }`}
              >
                {locale === 'kn' ? tab.kn : tab.en}
              </button>
            );
          })}
        </div>
        <div className="w-full sm:max-w-xs">
          <InputField
            label={
              locale === 'kn' ? 'ಚಲನ್ / ಬಿಲ್ ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)' : 'Delivery Challan / Bill No (optional)'
            }
            placeholder="DC-2026-01"
            value={challanNo}
            onChange={(e) => setChallanNo(e.target.value)}
          />
        </div>
      </div>

      {/* Mobile Stacked PO Cards */}
      <div className="space-y-3 md:hidden">
        {filteredPos.length === 0 ? (
          <p className="text-sm text-[var(--gh-ink-muted)]">
            {locale === 'kn' ? 'ನಿಯೋಜಿತ ಖರೀದಿ ಆದೇಶಗಳಿಲ್ಲ' : 'No purchase orders in this stage'}
          </p>
        ) : (
          filteredPos.map((po) => {
            const s = humanizeStatus(po.status, locale);
            return (
              <SurfaceCard key={po.id}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-[var(--gh-accent)]">{po.po_number}</p>
                    <p className="font-semibold text-[var(--gh-ink)]">{po.project_name ?? '—'}</p>
                  </div>
                  <StatusIndicator tone={s.tone} label={s.label} />
                </div>
                {po.items.length > 0 ? (
                  <ul className="mt-2.5 space-y-1 border-t border-[var(--gh-hairline)] pt-2 text-xs text-[var(--gh-ink-soft)]">
                    {po.items.map((it) => (
                      <li key={it.id} className="flex justify-between gap-2">
                        <span>{it.description}</span>
                        <span className="tabular-nums text-[var(--gh-ink)]">
                          {(it.delivered_qty_milli / 1000).toFixed(1)} /{' '}
                          {(it.ordered_qty_milli / 1000).toFixed(1)} {it.unit}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-3 space-y-2.5 border-t border-[var(--gh-hairline)] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <MoneyAmount
                      paise={po.total_paise}
                      className="font-editorial text-lg font-bold text-[var(--gh-ink)]"
                    />
                    {po.status !== 'delivered' && po.status !== 'cancelled' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="md"
                          variant="secondary"
                          leftIcon={
                            <Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                          }
                          onClick={() =>
                            setChallanCapturePoId((cur) => (cur === po.id ? null : po.id))
                          }
                        >
                          {challanAttachedPoIds[po.id]
                            ? locale === 'kn'
                              ? 'ಚಲನ್ ಲಗತ್ತಿಸಲಾಗಿದೆ'
                              : 'Challan Attached ✓'
                            : locale === 'kn'
                              ? 'ಚಲನ್ ಫೋಟೋ'
                              : 'Snap Challan'}
                        </Button>
                        <Button
                          size="md"
                          loading={saving}
                          leftIcon={<Truck className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void handleSubmitDispatch(po)}
                        >
                          {locale === 'kn' ? 'ರವಾನೆ ವರದಿ' : 'Submit Dispatch'}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  {challanCapturePoId === po.id ? (
                    <SiteCameraCapture
                      compact
                      projectId={po.project_id}
                      category="delivery_challan"
                      allowedCategories={['delivery_challan']}
                      entityId={po.id}
                      csrfToken={csrfToken}
                      locale={locale}
                      onUploaded={(item) => {
                        clearApiCache();
                        setChallanCapturePoId(null);
                        setChallanAttachedPoIds((prev) => ({ ...prev, [po.id]: true }));
                        setChallanPhotos((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
                        pushToast({
                          title: 'Delivery challan photo uploaded',
                          titleKn: 'ವಿತರಣಾ ಚಲನ್ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ',
                          tone: 'verified',
                        });
                      }}
                    />
                  ) : null}
                  {challanPhotos.filter((m) => m.entityId === po.id).length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {challanPhotos
                        .filter((m) => m.entityId === po.id)
                        .map((photo) => (
                          <button
                            key={photo.id}
                            type="button"
                            onClick={() =>
                              setLightboxPhoto({
                                url: photo.url,
                                caption: photo.caption,
                                uploadedByName: photo.uploadedByName,
                                createdAt: photo.createdAt,
                                width: photo.width,
                                height: photo.height,
                                sizeBytes: photo.sizeBytes,
                                latitude: photo.latitude,
                                longitude: photo.longitude,
                                geoAccuracyM: photo.geoAccuracyM,
                                geoLabel: photo.geoLabel,
                                capturedAt: photo.capturedAt,
                                voiceTranscriptLang: photo.voiceTranscriptLang,
                              })
                            }
                            aria-label={
                              photo.caption ??
                              (locale === 'kn' ? 'ಚಲನ್ ಫೋಟೋ ನೋಡಿ' : 'View challan photo')
                            }
                            title={formatIstCaptureTimestamp(
                              photo.capturedAt ?? photo.createdAt,
                              locale,
                            )}
                            className="h-14 w-14 cursor-zoom-in overflow-hidden rounded-[6px] border border-[var(--gh-hairline-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)]"
                          >
                            <img
                              src={photo.url}
                              alt={photo.caption ?? 'Delivery challan'}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      {challanPhotos
                        .filter((m) => m.entityId === po.id)
                        .some((m) => typeof m.latitude === 'number') ? (
                        <SiteGeoBadge
                          latitude={
                            challanPhotos.find(
                              (m) => m.entityId === po.id && typeof m.latitude === 'number',
                            )?.latitude
                          }
                          longitude={
                            challanPhotos.find(
                              (m) => m.entityId === po.id && typeof m.longitude === 'number',
                            )?.longitude
                          }
                          locale={locale}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </SurfaceCard>
            );
          })
        )}
      </div>

      {/* Desktop Procurement Table */}
      <div className="hidden md:block">
        <DataTable
          caption={locale === 'kn' ? 'ನಿಯೋಜಿತ ಖರೀದಿ ಆದೇಶಗಳು' : 'Assigned Purchase Orders'}
          rows={filteredPos}
          rowKey={(po) => po.id}
          emptyLabel={locale === 'kn' ? 'ನಿಯೋಜಿತ ಖರೀದಿ ಆದೇಶಗಳಿಲ್ಲ' : 'No assigned purchase orders yet'}
          columns={[
            {
              key: 'po',
              header: locale === 'kn' ? 'ಆದೇಶ' : 'Order',
              render: (po) => (
                <div>
                  <p className="font-mono text-xs text-[var(--gh-accent)]">{po.po_number}</p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">{po.project_name ?? ''}</p>
                </div>
              ),
            },
            {
              key: 'items',
              header: locale === 'kn' ? 'ಸಾಮಗ್ರಿ ವಿವರ' : 'Line Items',
              render: (po) => (
                <ul className="space-y-0.5 text-xs text-[var(--gh-ink-soft)]">
                  {po.items.slice(0, 3).map((it) => (
                    <li key={it.id}>
                      {it.description} ({(it.delivered_qty_milli / 1000).toFixed(1)}/
                      {(it.ordered_qty_milli / 1000).toFixed(1)} {it.unit})
                    </li>
                  ))}
                  {po.items.length > 3 ? (
                    <li className="text-[var(--gh-ink-muted)]">+{po.items.length - 3} more</li>
                  ) : null}
                </ul>
              ),
            },
            {
              key: 'total',
              header: locale === 'kn' ? 'ಮೊತ್ತ' : 'Amount',
              align: 'right',
              render: (po) => <MoneyAmount paise={po.total_paise} />,
            },
            {
              key: 'status',
              header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
              render: (po) => {
                const s = humanizeStatus(po.status, locale);
                return <StatusIndicator tone={s.tone} label={s.label} />;
              },
            },
            {
              key: 'action',
              header: locale === 'kn' ? 'ರವಾನೆ' : 'Dispatch',
              render: (po) =>
                po.status !== 'delivered' && po.status !== 'cancelled' ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="md"
                        variant="secondary"
                        leftIcon={
                          <Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                        }
                        onClick={() =>
                          setChallanCapturePoId((cur) => (cur === po.id ? null : po.id))
                        }
                      >
                        {challanAttachedPoIds[po.id]
                          ? locale === 'kn'
                            ? 'ಚಲನ್ ಲಗತ್ತಿಸಲಾಗಿದೆ'
                            : 'Challan Attached ✓'
                          : locale === 'kn'
                            ? 'ಚಲನ್ ಫೋಟೋ'
                            : 'Snap Challan'}
                      </Button>
                      <Button
                        size="md"
                        loading={saving}
                        leftIcon={<Truck className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => void handleSubmitDispatch(po)}
                      >
                        {locale === 'kn' ? 'ರವಾನೆ ವರದಿ' : 'Submit Dispatch'}
                      </Button>
                    </div>
                    {challanCapturePoId === po.id ? (
                      <SiteCameraCapture
                        compact
                        projectId={po.project_id}
                        category="delivery_challan"
                        allowedCategories={['delivery_challan']}
                        entityId={po.id}
                        csrfToken={csrfToken}
                        locale={locale}
                        onUploaded={(item) => {
                          clearApiCache();
                          setChallanCapturePoId(null);
                          setChallanAttachedPoIds((prev) => ({ ...prev, [po.id]: true }));
                          setChallanPhotos((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
                          pushToast({
                            title: 'Delivery challan photo uploaded',
                            titleKn: 'ವಿತರಣಾ ಚಲನ್ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ',
                            tone: 'verified',
                          });
                        }}
                      />
                    ) : null}
                    {challanPhotos.filter((m) => m.entityId === po.id).length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {challanPhotos
                          .filter((m) => m.entityId === po.id)
                          .map((photo) => (
                            <button
                              key={photo.id}
                              type="button"
                              onClick={() =>
                                setLightboxPhoto({
                                  url: photo.url,
                                  caption: photo.caption,
                                  uploadedByName: photo.uploadedByName,
                                  createdAt: photo.createdAt,
                                  width: photo.width,
                                  height: photo.height,
                                  sizeBytes: photo.sizeBytes,
                                  latitude: photo.latitude,
                                  longitude: photo.longitude,
                                  geoAccuracyM: photo.geoAccuracyM,
                                  geoLabel: photo.geoLabel,
                                  capturedAt: photo.capturedAt,
                                  voiceTranscriptLang: photo.voiceTranscriptLang,
                                })
                              }
                              aria-label={
                                photo.caption ??
                                (locale === 'kn' ? 'ಚಲನ್ ಫೋಟೋ ನೋಡಿ' : 'View challan photo')
                              }
                              title={formatIstCaptureTimestamp(
                                photo.capturedAt ?? photo.createdAt,
                                locale,
                              )}
                              className="h-12 w-12 cursor-zoom-in overflow-hidden rounded-[6px] border border-[var(--gh-hairline-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)]"
                            >
                              <img
                                src={photo.url}
                                alt={photo.caption ?? 'Delivery challan'}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            </button>
                          ))}
                        {challanPhotos
                          .filter((m) => m.entityId === po.id)
                          .some((m) => typeof m.latitude === 'number') ? (
                          <SiteGeoBadge
                            latitude={
                              challanPhotos.find(
                                (m) => m.entityId === po.id && typeof m.latitude === 'number',
                              )?.latitude
                            }
                            longitude={
                              challanPhotos.find(
                                (m) => m.entityId === po.id && typeof m.longitude === 'number',
                              )?.longitude
                            }
                            locale={locale}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null,
            },
          ]}
        />
      </div>
      <SitePhotoLightbox
        photo={lightboxPhoto}
        locale={locale}
        onClose={() => setLightboxPhoto(null)}
      />
    </div>
  );
}
