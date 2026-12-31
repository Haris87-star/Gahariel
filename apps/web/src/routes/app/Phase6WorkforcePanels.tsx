import { useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, CheckCircle2, RefreshCw, ShieldAlert, Users, XCircle } from 'lucide-react';
import {
  Button,
  DataTable,
  EmptyState,
  InputField,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { calculateWeeklySettlementSnapshot, formatIndiaDate } from '@gahariel/domain';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import {
  createMutationId,
  parseRupeesToPaise,
  PAYMENT_METHODS,
  todayIsoIst,
} from '../../lib/moneyInput.js';

const shiftRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  project_name: z.string().optional(),
  worker_id: z.string(),
  worker_name: z.string().optional(),
  shift_type: z.string(),
  scheduled_date: z.string(),
  start_at_utc: z.string(),
  end_at_utc: z.string(),
  duration_minutes: z.number(),
  is_cross_midnight: z.number(),
  worker_ack_status: z.string(),
  status: z.string(),
  version: z.number(),
});

const leaveRowSchema = z.object({
  id: z.string(),
  worker_id: z.string(),
  worker_name: z.string().optional(),
  leave_kind: z.string(),
  pay_mode: z.string(),
  start_date: z.string(),
  end_date: z.string(),
  status: z.string(),
  reason: z.string().nullable().optional(),
  version: z.number(),
});

const correctionReqSchema = z.object({
  id: z.string(),
  attendance_id: z.string(),
  worker_id: z.string(),
  worker_name: z.string().optional(),
  work_date: z.string().optional(),
  requested_status: z.string(),
  requested_shift_units_milli: z.number(),
  reason: z.string(),
  status: z.string(),
  version: z.number(),
});

const settlementRowSchema = z.object({
  id: z.string(),
  worker_id: z.string(),
  worker_name: z.string().optional(),
  period_start_date: z.string(),
  period_end_date: z.string(),
  settlement_date: z.string(),
  opening_outstanding_paise: z.number(),
  opening_advance_paise: z.number(),
  period_earned_paise: z.number(),
  period_paid_paise: z.number(),
  closing_outstanding_paise: z.number(),
  closing_advance_paise: z.number(),
  payout_paise: z.number(),
  payment_method: z.string().nullable().optional(),
});

export interface LabourWorkerItem {
  id: string;
  displayName: string;
  phone: string | null;
  tradeType: string;
  assignedProjectId: string | null;
  assignedProjectName: string | null;
  dailyRatePaise: number;
  status: string;
  version: number;
  wageSummary: {
    wagesEarnedPaise: number;
    advancesPaise: number;
    payoutsPaise: number;
    wagesPaidTotalPaise: number;
    outstandingWagesPaise: number;
    advanceCreditBalancePaise: number;
  };
}

export interface LabourProjectItem {
  id: string;
  code: string;
  name: string;
}

interface Phase6WorkforcePanelsProps {
  locale: 'kn' | 'en';
  csrfToken: string | null;
  projects: readonly LabourProjectItem[];
  workers: readonly LabourWorkerItem[];
  mode: 'shifts_leaves' | 'settlements';
  onRefreshParent: () => Promise<void>;
}

function buildShiftUtcPair(
  dateStr: string,
  shiftType: 'morning' | 'evening' | 'night' | 'overnight',
) {
  const [y, m, d] = dateStr.split('-').map((v) => Number.parseInt(v, 10));
  const baseMs = Date.UTC(y || 2026, (m || 1) - 1, d || 1, 0, 0, 0);
  // IST = UTC + 5h30m (330m)
  const istOffsetMs = 330 * 60_000;
  const startLocalHour =
    shiftType === 'morning' ? 8 : shiftType === 'evening' ? 14 : shiftType === 'night' ? 22 : 20;
  const durationHours = shiftType === 'morning' ? 8 : shiftType === 'evening' ? 6 : 8;
  const startUtc = new Date(baseMs + startLocalHour * 3_600_000 - istOffsetMs).toISOString();
  const endUtc = new Date(
    baseMs + (startLocalHour + durationHours) * 3_600_000 - istOffsetMs,
  ).toISOString();
  return { startUtc, endUtc };
}

export function Phase6WorkforcePanels({
  locale,
  csrfToken,
  projects,
  workers,
  mode,
  onRefreshParent,
}: Phase6WorkforcePanelsProps) {
  const { pushToast } = useToast();
  const [shifts, setShifts] = useState<z.infer<typeof shiftRowSchema>[]>([]);
  const [leaves, setLeaves] = useState<z.infer<typeof leaveRowSchema>[]>([]);
  const [corrections, setCorrections] = useState<z.infer<typeof correctionReqSchema>[]>([]);
  const [settlements, setSettlements] = useState<z.infer<typeof settlementRowSchema>[]>([]);
  const [saving, setSaving] = useState(false);

  // Shift form
  const [shProjectId, setShProjectId] = useState(projects[0]?.id ?? '');
  const [shWorkerId, setShWorkerId] = useState(workers[0]?.id ?? '');
  const [shType, setShType] = useState<'morning' | 'evening' | 'night' | 'overnight'>('morning');
  const [shDate, setShDate] = useState(todayIsoIst());
  const [shBufferMin, setShBufferMin] = useState('60');
  const [shDesc, setShDesc] = useState('');
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);

  // Leave form
  const [lvWorkerId, setLvWorkerId] = useState(workers[0]?.id ?? '');
  const [lvKind, setLvKind] = useState<'full_day' | 'half_day' | 'emergency_absence'>('full_day');
  const [lvPayMode, setLvPayMode] = useState<'unpaid' | 'paid_configured'>('unpaid');
  const [lvDate, setLvDate] = useState(todayIsoIst());
  const [lvReason, setLvReason] = useState('');

  // Weekly settlement form
  const [stWorkerId, setStWorkerId] = useState(workers[0]?.id ?? '');
  const [stStartDate, setStStartDate] = useState(todayIsoIst());
  const [stEndDate, setStEndDate] = useState(todayIsoIst());
  const [stDate, setStDate] = useState(todayIsoIst());
  const [stPayoutRupees, setStPayoutRupees] = useState('');
  const [stMethod, setStMethod] = useState<'cash' | 'upi' | 'bank_transfer' | 'cheque'>('cash');
  const [stRef, setStRef] = useState('');

  async function loadPhase6() {
    try {
      const [shRes, lvRes, crRes, stRes] = await Promise.all([
        apiRequest('/api/v1/shifts', z.object({ shifts: z.array(shiftRowSchema) })),
        apiRequest('/api/v1/leaves', z.object({ leaves: z.array(leaveRowSchema) })),
        apiRequest(
          '/api/v1/attendance/correction-requests',
          z.object({ correctionRequests: z.array(correctionReqSchema) }),
        ),
        apiRequest(
          '/api/v1/wages/weekly-settlements',
          z.object({ settlements: z.array(settlementRowSchema) }),
        ),
      ]);
      setShifts(shRes.data.shifts);
      setLeaves(lvRes.data.leaves);
      setCorrections(crRes.data.correctionRequests);
      setSettlements(stRes.data.settlements);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to load schedule records.',
          'ವೇಳಾಪಟ್ಟಿ ದಾಖಲೆಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadPhase6());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const effectiveShProjectId = shProjectId || projects[0]?.id || '';
  const effectiveShWorkerId = shWorkerId || workers[0]?.id || '';
  const effectiveLvWorkerId = lvWorkerId || workers[0]?.id || '';
  const effectiveStWorkerId = stWorkerId || workers[0]?.id || '';

  async function handleScheduleShift(event: FormEvent) {
    event.preventDefault();
    if (!effectiveShProjectId || !effectiveShWorkerId) return;
    setSaving(true);
    setConflictBanner(null);
    const { startUtc, endUtc } = buildShiftUtcPair(shDate, shType);
    const buf = Number.parseInt(shBufferMin, 10);
    try {
      await apiRequest('/api/v1/shifts', z.object({ shiftIds: z.array(z.string()) }), {
        method: 'POST',
        csrfToken,
        body: {
          projectId: effectiveShProjectId,
          workerId: effectiveShWorkerId,
          shiftType: shType,
          scheduledDate: shDate,
          startAtUtc: startUtc,
          endAtUtc: endUtc,
          restBufferMinutes: Number.isFinite(buf) && buf >= 0 ? buf : 0,
          travelBufferMinutes: 0,
          ...(shDesc.trim() ? { workDescription: shDesc.trim() } : {}),
          clientMutationId: createMutationId(),
        },
      });
      setShDesc('');
      pushToast({
        title: 'Shift scheduled',
        titleKn: 'ಶಿಫ್ಟ್ ನಿಗದಿಪಡಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadPhase6();
    } catch (err) {
      const toastData = localizeApiErrorToast(
        err,
        'Shift scheduling blocked.',
        'ಶಿಫ್ಟ್ ನಿಗದಿಗೆ ಅಡ್ಡಿಯಾಗಿದೆ.',
      );
      setConflictBanner(locale === 'kn' ? toastData.titleKn : toastData.title);
      pushToast({ ...toastData, tone: 'critical' });
    } finally {
      setSaving(false);
    }
  }

  async function handleTransferShift(shift: z.infer<typeof shiftRowSchema>) {
    const otherSite = projects.find((p) => p.id !== shift.project_id);
    if (!otherSite) {
      pushToast({
        title: 'Add a second site to transfer shifts.',
        titleKn: 'ವರ್ಗಾವಣೆಗೆ ಕನಿಷ್ಠ ಎರಡು ಸೈಟ್‌ಗಳಿರಬೇಕು.',
        tone: 'attention',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/shifts/${shift.id}/transfer`, z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          expectedVersion: shift.version,
          targetProjectId: otherSite.id,
          transferReason: 'Site crew reallocation',
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: `Shift moved to ${otherSite.name}`,
        titleKn: `ಶಿಫ್ಟ್ ಅನ್ನು ${otherSite.name} ಗೆ ವರ್ಗಾಯಿಸಲಾಗಿದೆ`,
        tone: 'verified',
      });
      await loadPhase6();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to transfer shift.', 'ಶಿಫ್ಟ್ ವರ್ಗಾವಣೆ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateLeave(event: FormEvent) {
    event.preventDefault();
    if (!effectiveLvWorkerId) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/leaves', z.object({ id: z.string() }), {
        method: 'POST',
        csrfToken,
        body: {
          workerId: effectiveLvWorkerId,
          leaveKind: lvKind,
          payMode: lvPayMode,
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
        title: 'Leave request recorded',
        titleKn: 'ರಜೆ ವಿನಂತಿ ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadPhase6();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to record leave.', 'ರಜೆ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDecideLeave(
    leave: z.infer<typeof leaveRowSchema>,
    decision: 'approved' | 'rejected',
  ) {
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/leaves/${leave.id}/decide`,
        z.object({ id: z.string(), status: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: { expectedVersion: leave.version, decision },
        },
      );
      pushToast({
        title: decision === 'approved' ? 'Leave approved' : 'Leave declined',
        titleKn: decision === 'approved' ? 'ರಜೆ ಅನುಮೋದಿಸಲಾಗಿದೆ' : 'ರಜೆ ನಿರಾಕರಿಸಲಾಗಿದೆ',
        tone: decision === 'approved' ? 'verified' : 'attention',
      });
      await Promise.all([loadPhase6(), onRefreshParent()]);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to update leave.', 'ರಜೆ ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDecideCorrection(
    req: z.infer<typeof correctionReqSchema>,
    decision: 'approved' | 'rejected',
  ) {
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/attendance/correction-requests/${req.id}/decide`,
        z.object({ id: z.string(), status: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: { expectedVersion: req.version, decision },
        },
      );
      pushToast({
        title: decision === 'approved' ? 'Attendance correction applied' : 'Request declined',
        titleKn: decision === 'approved' ? 'ಹಾಜರಾತಿ ತಿದ್ದುಪಡಿ ಅನ್ವಯಿಸಲಾಗಿದೆ' : 'ತಿದ್ದುಪಡಿ ವಿನಂತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await Promise.all([loadPhase6(), onRefreshParent()]);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to process correction.',
          'ತಿದ್ದುಪಡಿ ಪ್ರಕ್ರಿಯೆಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  const selectedSettlementWorker = workers.find((w) => w.id === effectiveStWorkerId);
  const proposedPayoutPaise = parseRupeesToPaise(stPayoutRupees) ?? 0;
  const livePreview = selectedSettlementWorker
    ? calculateWeeklySettlementSnapshot({
        openingOutstandingPaise: 0,
        openingAdvancePaise: 0,
        periodEarnedPaise: selectedSettlementWorker.wageSummary.wagesEarnedPaise,
        periodPaidPaise: selectedSettlementWorker.wageSummary.wagesPaidTotalPaise,
        proposedPayoutPaise: Math.max(0, proposedPayoutPaise),
      })
    : null;

  async function handleConfirmSettlement(event: FormEvent) {
    event.preventDefault();
    if (!effectiveStWorkerId) return;
    const payout = parseRupeesToPaise(stPayoutRupees || '0');
    if (payout === null || payout < 0) {
      pushToast({
        title: 'Enter valid settlement payout in Rupees (0 or more).',
        titleKn: 'ಮಾನ್ಯವಾದ ಪಾವತಿ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        '/api/v1/wages/weekly-settlements',
        z.object({ settlements: z.array(z.object({ settlementId: z.string() })) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            periodStartDate: stStartDate,
            periodEndDate: stEndDate,
            settlementDate: stDate,
            items: [
              {
                workerId: effectiveStWorkerId,
                payoutPaise: payout,
                paymentMethod: stMethod,
                ...(stRef.trim() ? { referenceNo: stRef.trim() } : {}),
              },
            ],
            clientMutationId: createMutationId(),
          },
        },
      );
      setStPayoutRupees('');
      setStRef('');
      pushToast({
        title: 'Saturday weekly settlement recorded',
        titleKn: 'ವಾರದ ಕೂಲಿ ತೀರ್ಮಾನ ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      await Promise.all([loadPhase6(), onRefreshParent()]);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to save settlement.', 'ತೀರ್ಮಾನ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  if (mode === 'settlements') {
    return (
      <div className="space-y-6">
        <SurfaceCard>
          <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಶನಿವಾರ ವಾರದ ಕೂಲಿ ತೀರ್ಮಾನ' : 'Saturday Weekly Settlement'}
          </h2>
          <p className="mt-1 text-sm text-[var(--gh-ink-muted)]">
            {locale === 'kn'
              ? 'ಗಳಿಸಿದ ಕೂಲಿಯಿಂದ ಮುಂಗಡ ಮತ್ತು ಪಾವತಿಗಳನ್ನು ಕಳೆದು ನಿಖರ ಬಾಕಿ ಅಥವಾ ಉಳಿದ ಮುಂಗಡವನ್ನು ಲೆಕ್ಕಹಾಕಿ.'
              : 'Reconcile earned wages against advances and cash paid before confirming payout.'}
          </p>
          <form onSubmit={(e) => void handleConfirmSettlement(e)} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SelectField
                label={locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker'}
                value={effectiveStWorkerId}
                onChange={(e) => setStWorkerId(e.target.value)}
                options={workers.map((w) => ({ value: w.id, label: w.displayName }))}
              />
              <InputField
                label={locale === 'kn' ? 'ಪ್ರಾರಂಭ ದಿನಾಂಕ' : 'Period Start'}
                type="date"
                value={stStartDate}
                onChange={(e) => setStStartDate(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ಕೊನೆ ದಿನಾಂಕ' : 'Period End'}
                type="date"
                value={stEndDate}
                onChange={(e) => setStEndDate(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ತೀರ್ಮಾನ ದಿನಾಂಕ' : 'Settlement Date'}
                type="date"
                value={stDate}
                onChange={(e) => setStDate(e.target.value)}
                required
              />
            </div>

            {livePreview && selectedSettlementWorker ? (
              <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-4 sm:grid-cols-4">
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಒಟ್ಟು ಗಳಿಕೆ' : 'Total Earned'}
                  </p>
                  <MoneyAmount
                    paise={selectedSettlementWorker.wageSummary.wagesEarnedPaise}
                    className="mt-1 text-base font-semibold text-[var(--gh-ink)]"
                  />
                </div>
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಮುಂಗಡ / ಪಾವತಿಸಿದ್ದು' : 'Advances & Paid'}
                  </p>
                  <MoneyAmount
                    paise={selectedSettlementWorker.wageSummary.wagesPaidTotalPaise}
                    className="mt-1 text-base font-semibold text-[var(--gh-accent)]"
                  />
                </div>
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಉಳಿಯುವ ಬಾಕಿ' : 'Closing Due'}
                  </p>
                  <MoneyAmount
                    paise={livePreview.closingOutstandingPaise}
                    className="mt-1 text-base font-semibold text-[var(--gh-ink)]"
                  />
                </div>
                <div>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಮುಂದುವರಿಯುವ ಮುಂಗಡ' : 'Carry-Forward Advance'}
                  </p>
                  <MoneyAmount
                    paise={livePreview.closingAdvancePaise}
                    className="mt-1 text-base font-semibold text-[var(--gh-accent)]"
                  />
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <InputField
                label={locale === 'kn' ? 'ಇಂದಿನ ಪಾವತಿ (₹)' : 'Settlement Payout (₹)'}
                inputMode="decimal"
                placeholder="900"
                value={stPayoutRupees}
                onChange={(e) => setStPayoutRupees(e.target.value)}
                required
              />
              <SelectField
                label={locale === 'kn' ? 'ಪಾವತಿ ವಿಧಾನ' : 'Payment Method'}
                value={stMethod}
                onChange={(e) =>
                  setStMethod(e.target.value as 'cash' | 'upi' | 'bank_transfer' | 'cheque')
                }
                options={PAYMENT_METHODS.map((m) => ({ value: m.value, label: m[locale] }))}
              />
              <InputField
                label={locale === 'kn' ? 'ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)' : 'Reference (optional)'}
                value={stRef}
                onChange={(e) => setStRef(e.target.value)}
              />
            </div>

            <Button type="submit" loading={saving}>
              {locale === 'kn' ? 'ವಾರದ ತೀರ್ಮಾನ ದೃಢೀಕರಿಸಿ' : 'Confirm Weekly Settlement'}
            </Button>
          </form>
        </SurfaceCard>

        <section className="space-y-3">
          <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಹಿಂದಿನ ವಾರದ ತೀರ್ಮಾನಗಳು' : 'Recorded Weekly Settlements'}
          </h3>
          {settlements.length === 0 ? (
            <EmptyState
              title={locale === 'kn' ? 'ಇನ್ನೂ ವಾರದ ತೀರ್ಮಾನಗಳಿಲ್ಲ' : 'No weekly settlements yet'}
              description={
                locale === 'kn'
                  ? 'ಶನಿವಾರದ ಕೂಲಿ ತೀರ್ಮಾನಗಳನ್ನು ದೃಢೀಕರಿಸಿದಾಗ ಇಲ್ಲಿ ದಾಖಲಾಗುತ್ತವೆ.'
                  : 'Confirmed Saturday wage settlements appear here.'
              }
            />
          ) : (
            <DataTable
              caption={locale === 'kn' ? 'ವಾರದ ತೀರ್ಮಾನಗಳು' : 'Weekly Settlements'}
              rows={settlements}
              rowKey={(r) => r.id}
              emptyLabel={locale === 'kn' ? 'ದಾಖಲೆಗಳಿಲ್ಲ' : 'No records'}
              columns={[
                {
                  key: 'date',
                  header: locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date',
                  render: (r) => (
                    <span className="font-mono text-xs">
                      {formatIndiaDate(r.settlement_date, locale)}
                    </span>
                  ),
                },
                {
                  key: 'worker',
                  header: locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker',
                  render: (r) => r.worker_name ?? r.worker_id,
                },
                {
                  key: 'payout',
                  header: locale === 'kn' ? 'ಪಾವತಿ' : 'Payout',
                  align: 'right',
                  render: (r) => <MoneyAmount paise={r.payout_paise} />,
                },
                {
                  key: 'closing',
                  header: locale === 'kn' ? 'ಉಳಿದ ಬಾಕಿ / ಮುಂಗಡ' : 'Closing Due / Adv',
                  align: 'right',
                  render: (r) =>
                    r.closing_advance_paise > 0 ? (
                      <span className="text-xs text-[var(--gh-accent)]">
                        {locale === 'kn' ? 'ಮುಂಗಡ: ' : 'Adv: '}
                        <MoneyAmount paise={r.closing_advance_paise} />
                      </span>
                    ) : (
                      <MoneyAmount paise={r.closing_outstanding_paise} />
                    ),
                },
              ]}
            />
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {conflictBanner ? (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-[8px] border border-[#e07060] bg-[var(--gh-surface)] p-4 text-sm text-[#f4b0a6]"
        >
          <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{conflictBanner}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Schedule Shift */}
        <SurfaceCard>
          <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಶಿಫ್ಟ್ ವೇಳಾಪಟ್ಟಿ ನಿಗದಿ' : 'Schedule Worker Shift'}
          </h2>
          <form onSubmit={(e) => void handleScheduleShift(e)} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SelectField
                label={locale === 'kn' ? 'ಸೈಟ್' : 'Site'}
                value={effectiveShProjectId}
                onChange={(e) => setShProjectId(e.target.value)}
                options={projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
              />
              <SelectField
                label={locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker'}
                value={effectiveShWorkerId}
                onChange={(e) => setShWorkerId(e.target.value)}
                options={workers.map((w) => ({ value: w.id, label: w.displayName }))}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <SelectField
                label={locale === 'kn' ? 'ಶಿಫ್ಟ್' : 'Shift'}
                value={shType}
                onChange={(e) =>
                  setShType(e.target.value as 'morning' | 'evening' | 'night' | 'overnight')
                }
                options={[
                  { value: 'morning', label: humanizeStatus('morning', locale).label },
                  { value: 'evening', label: humanizeStatus('evening', locale).label },
                  { value: 'night', label: humanizeStatus('night', locale).label },
                  { value: 'overnight', label: humanizeStatus('overnight', locale).label },
                ]}
              />
              <InputField
                label={locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date'}
                type="date"
                value={shDate}
                onChange={(e) => setShDate(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ವಿಶ್ರಾಂತಿ ಅಂತರ (ನಿಮಿಷ)' : 'Rest Buffer (min)'}
                inputMode="numeric"
                value={shBufferMin}
                onChange={(e) => setShBufferMin(e.target.value)}
              />
            </div>
            <InputField
              label={locale === 'kn' ? 'ಕೆಲಸದ ವಿವರ (ಐಚ್ಛಿಕ)' : 'Task note (optional)'}
              value={shDesc}
              onChange={(e) => setShDesc(e.target.value)}
            />
            <Button
              type="submit"
              loading={saving}
              leftIcon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಶಿಫ್ಟ್ ನಿಗದಿಪಡಿಸಿ' : 'Schedule Shift'}
            </Button>
          </form>
        </SurfaceCard>

        {/* Leave Request */}
        <SurfaceCard>
          <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ರಜೆ ಮತ್ತು ಗೈರು ನಿರ್ವಹಣೆ' : 'Leave & Absence Entry'}
          </h2>
          <form onSubmit={(e) => void handleCreateLeave(e)} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SelectField
                label={locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker'}
                value={effectiveLvWorkerId}
                onChange={(e) => setLvWorkerId(e.target.value)}
                options={workers.map((w) => ({ value: w.id, label: w.displayName }))}
              />
              <InputField
                label={locale === 'kn' ? 'ದಿನಾಂಕ' : 'Leave Date'}
                type="date"
                value={lvDate}
                onChange={(e) => setLvDate(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SelectField
                label={locale === 'kn' ? 'ರಜೆ ಪ್ರಕಾರ' : 'Leave Type'}
                value={lvKind}
                onChange={(e) =>
                  setLvKind(e.target.value as 'full_day' | 'half_day' | 'emergency_absence')
                }
                options={[
                  { value: 'full_day', label: locale === 'kn' ? 'ಪೂರ್ಣ ದಿನ' : 'Full day' },
                  { value: 'half_day', label: locale === 'kn' ? 'ಅರ್ಧ ದಿನ' : 'Half day' },
                  {
                    value: 'emergency_absence',
                    label: locale === 'kn' ? 'ತುರ್ತು ಗೈರು' : 'Emergency absence',
                  },
                ]}
              />
              <SelectField
                label={locale === 'kn' ? 'ವೇತನ ನಿಯಮ' : 'Pay Mode'}
                value={lvPayMode}
                onChange={(e) => setLvPayMode(e.target.value as 'unpaid' | 'paid_configured')}
                options={[
                  { value: 'unpaid', label: humanizeStatus('unpaid', locale).label },
                  {
                    value: 'paid_configured',
                    label: humanizeStatus('paid_configured', locale).label,
                  },
                ]}
              />
            </div>
            <InputField
              label={locale === 'kn' ? 'ಕಾರಣ (ಐಚ್ಛಿಕ)' : 'Reason (optional)'}
              value={lvReason}
              onChange={(e) => setLvReason(e.target.value)}
            />
            <Button
              type="submit"
              variant="secondary"
              loading={saving}
              leftIcon={<Users className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ರಜೆ ದಾಖಲಿಸಿ' : 'Record Leave'}
            </Button>
          </form>
        </SurfaceCard>
      </div>

      {/* Scheduled Shifts Table */}
      <section className="space-y-3">
        <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
          {locale === 'kn'
            ? `ನಿಗದಿತ ಶಿಫ್ಟ್‌ಗಳು (${shifts.length})`
            : `Scheduled Shifts (${shifts.length})`}
        </h3>
        <DataTable
          caption={locale === 'kn' ? 'ಶಿಫ್ಟ್ ಪಟ್ಟಿ' : 'Shift Schedule'}
          rows={shifts}
          rowKey={(r) => r.id}
          emptyLabel={locale === 'kn' ? 'ಇನ್ನೂ ಶಿಫ್ಟ್‌ಗಳಿಲ್ಲ' : 'No shifts scheduled yet'}
          columns={[
            {
              key: 'date',
              header: locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date',
              render: (r) => (
                <div>
                  <span className="font-mono text-xs">
                    {formatIndiaDate(r.scheduled_date, locale)}
                  </span>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {humanizeStatus(r.shift_type, locale).label}
                  </p>
                </div>
              ),
            },
            {
              key: 'worker',
              header: locale === 'kn' ? 'ಕಾರ್ಮಿಕ ಮತ್ತು ಸೈಟ್' : 'Worker & Site',
              render: (r) => (
                <div>
                  <p className="font-medium text-[var(--gh-ink)]">{r.worker_name ?? r.worker_id}</p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">{r.project_name ?? r.project_id}</p>
                </div>
              ),
            },
            {
              key: 'ack',
              header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
              render: (r) => {
                const st = humanizeStatus(
                  r.status === 'scheduled' ? r.worker_ack_status : r.status,
                  locale,
                );
                return <StatusIndicator tone={st.tone} label={st.label} />;
              },
            },
            {
              key: 'actions',
              header: locale === 'kn' ? 'ಕ್ರಿಯೆ' : 'Action',
              render: (r) =>
                r.status === 'scheduled' && projects.length > 1 ? (
                  <Button
                    size="md"
                    variant="ghost"
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => void handleTransferShift(r)}
                  >
                    {locale === 'kn' ? 'ಸೈಟ್ ಬದಲಿಸಿ' : 'Transfer'}
                  </Button>
                ) : null,
            },
          ]}
        />
      </section>

      {/* Pending Leaves & Correction Approvals */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ರಜೆ ವಿನಂತಿಗಳು' : 'Leave Requests'}
          </h3>
          <DataTable
            caption={locale === 'kn' ? 'ರಜೆ ವಿನಂತಿಗಳು' : 'Leave Requests'}
            rows={leaves}
            rowKey={(r) => r.id}
            emptyLabel={locale === 'kn' ? 'ರಜೆ ವಿನಂತಿಗಳಿಲ್ಲ' : 'No leave requests'}
            columns={[
              {
                key: 'worker',
                header: locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker',
                render: (r) => (
                  <div>
                    <p className="font-medium text-[var(--gh-ink)]">{r.worker_name ?? r.worker_id}</p>
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {formatIndiaDate(r.start_date, locale)} ·{' '}
                      {humanizeStatus(r.pay_mode, locale).label}
                    </p>
                  </div>
                ),
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
              {
                key: 'decide',
                header: locale === 'kn' ? 'ನಿರ್ಧಾರ' : 'Decision',
                render: (r) =>
                  r.status === 'pending' ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="md"
                        leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => void handleDecideLeave(r, 'approved')}
                      >
                        {locale === 'kn' ? 'ಒಪ್ಪಿ' : 'Approve'}
                      </Button>
                      <Button
                        size="md"
                        variant="ghost"
                        leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => void handleDecideLeave(r, 'rejected')}
                      >
                        {locale === 'kn' ? 'ಬೇಡ' : 'Decline'}
                      </Button>
                    </div>
                  ) : null,
              },
            ]}
          />
        </section>

        <section className="space-y-3">
          <h3 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಹಾಜರಾತಿ ತಿದ್ದುಪಡಿ ವಿನಂತಿಗಳು' : 'Attendance Correction Requests'}
          </h3>
          <DataTable
            caption={locale === 'kn' ? 'ತಿದ್ದುಪಡಿ ವಿನಂತಿಗಳು' : 'Correction Requests'}
            rows={corrections}
            rowKey={(r) => r.id}
            emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ತಿದ್ದುಪಡಿ ವಿನಂತಿಗಳಿಲ್ಲ' : 'No correction requests'}
            columns={[
              {
                key: 'worker',
                header: locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker',
                render: (r) => (
                  <div>
                    <p className="font-medium text-[var(--gh-ink)]">{r.worker_name ?? r.worker_id}</p>
                    <p className="text-xs text-[var(--gh-ink-muted)]">{r.reason}</p>
                  </div>
                ),
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
              {
                key: 'decide',
                header: locale === 'kn' ? 'ನಿರ್ಧಾರ' : 'Decision',
                render: (r) =>
                  r.status === 'pending' ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="md" onClick={() => void handleDecideCorrection(r, 'approved')}>
                        {locale === 'kn' ? 'ಒಪ್ಪಿ' : 'Approve'}
                      </Button>
                      <Button
                        size="md"
                        variant="ghost"
                        onClick={() => void handleDecideCorrection(r, 'rejected')}
                      >
                        {locale === 'kn' ? 'ಬೇಡ' : 'Decline'}
                      </Button>
                    </div>
                  ) : null,
              },
            ]}
          />
        </section>
      </div>
    </div>
  );
}
