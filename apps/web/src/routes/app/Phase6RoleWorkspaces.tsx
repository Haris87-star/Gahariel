import { useEffect, useState, type FormEvent } from 'react';
import { CalendarCheck, CheckCircle2, PackageCheck, Send, Truck, XCircle } from 'lucide-react';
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
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId, todayIsoIst } from '../../lib/moneyInput.js';

const workerOverviewSchema = z.object({
  linkedProfile: z
    .object({
      id: z.string(),
      displayName: z.string(),
      tradeType: z.string(),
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

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4">
          <p className="text-xs font-semibold text-[#C6A477] uppercase">
            {locale === 'kn' ? 'ಗಳಿಸಿದ ಕೂಲಿ' : 'Wages Earned'}
          </p>
          <MoneyAmount paise={earned} className="mt-1 text-2xl font-semibold text-[#F1EDE6]" />
        </div>
        <div className="rounded-[8px] border border-[rgba(198,164,119,0.28)] bg-[#17181B] p-4">
          <p className="text-xs font-semibold text-[#C6A477] uppercase">
            {locale === 'kn' ? 'ಪಡೆದ ಹಣ / ಮುಂಗಡ' : 'Received / Advance'}
          </p>
          <MoneyAmount paise={paid} className="mt-1 text-2xl font-semibold text-[#F1EDE6]" />
        </div>
        <div className="rounded-[8px] border border-[#C6A477] bg-[#17181B] p-4">
          <p className="text-xs font-semibold text-[#C6A477] uppercase">
            {locale === 'kn' ? 'ಬರಬೇಕಾದ ಬಾಕಿ' : 'Balance Receivable'}
          </p>
          <MoneyAmount
            paise={overview.wageSummary.outstandingWagesPaise}
            className="mt-1 text-2xl font-semibold text-[#63c18c]"
          />
        </div>
      </div>

      {/* Assigned Shifts */}
      <SurfaceCard>
        <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
          {locale === 'kn' ? 'ನಿಮ್ಮ ಶಿಫ್ಟ್‌ಗಳು' : 'Your Scheduled Shifts'}
        </h2>
        <div className="mt-3 space-y-3">
          {overview.shifts.length === 0 ? (
            <p className="text-sm text-[#929395]">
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
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[rgba(241,237,230,0.12)] bg-[#101113] p-4"
                >
                  <div>
                    <p className="font-semibold text-[#F1EDE6]">{sh.project_name}</p>
                    <p className="text-sm text-[#b9babd]">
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

      {/* Request Leave */}
      <SurfaceCard>
        <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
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
            loading={saving}
            leftIcon={<CalendarCheck className="h-4 w-4" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ರಜೆ ವಿನಂತಿ ಕಳುಹಿಸಿ' : 'Submit Leave Request'}
          </Button>
        </form>
      </SurfaceCard>

      {/* Attendance & Correction */}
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
          { key: 'site', header: locale === 'kn' ? 'ಸೈಟ್' : 'Site', render: (a) => a.project_name },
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
  );
}

const supervisorPoSchema = z.object({
  id: z.string(),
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

  const effectiveReqProjectId = reqProjectId || projects[0]?.id || '';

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

  return (
    <div className="space-y-6">
      <SurfaceCard>
        <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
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
            loading={saving}
            leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ವಿನಂತಿ ಕಳುಹಿಸಿ' : 'Send Material Request'}
          </Button>
        </form>
      </SurfaceCard>

      {pos.length > 0 ? (
        <DataTable
          caption={locale === 'kn' ? 'ಬಾಕಿ ಸಾಮಗ್ರಿ ಸ್ವೀಕೃತಿ' : 'Pending Site Deliveries'}
          rows={pos}
          rowKey={(po) => po.id}
          emptyLabel={locale === 'kn' ? 'ಯಾವುದೇ ಬಾಕಿ ವಿತರಣೆ ಇಲ್ಲ' : 'No pending deliveries'}
          columns={[
            { key: 'po', header: 'PO', render: (po) => po.po_number },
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
                  <Button
                    size="md"
                    leftIcon={<PackageCheck className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleVerifyDelivery(po)}
                  >
                    {locale === 'kn' ? 'ಸ್ವೀಕೃತಿ ದೃಢೀಕರಿಸಿ' : 'Verify Receipt'}
                  </Button>
                ) : null,
            },
          ]}
        />
      ) : null}
    </div>
  );
}

const supplierPoSchema = z.object({
  id: z.string(),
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
  const [saving, setSaving] = useState(false);

  async function loadPos() {
    try {
      const res = await apiRequest(
        '/api/v1/purchase-orders',
        z.object({ purchaseOrders: z.array(supplierPoSchema) }),
      );
      setPos(res.data.purchaseOrders);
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

  return (
    <div className="space-y-4">
      <InputField
        label={locale === 'kn' ? 'ಚಲನ್ / ಬಿಲ್ ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)' : 'Delivery Challan / Bill No (optional)'}
        placeholder="DC-2026-01"
        value={challanNo}
        onChange={(e) => setChallanNo(e.target.value)}
      />
      <DataTable
        caption={locale === 'kn' ? 'ನಿಯೋಜಿತ ಖರೀದಿ ಆದೇಶಗಳು' : 'Assigned Purchase Orders'}
        rows={pos}
        rowKey={(po) => po.id}
        emptyLabel={locale === 'kn' ? 'ನಿಯೋಜಿತ ಖರೀದಿ ಆದೇಶಗಳಿಲ್ಲ' : 'No assigned purchase orders yet'}
        columns={[
          {
            key: 'po',
            header: locale === 'kn' ? 'ಆದೇಶ' : 'Order',
            render: (po) => (
              <div>
                <p className="font-mono text-xs text-[#C6A477]">{po.po_number}</p>
                <p className="text-xs text-[#929395]">{po.project_name ?? ''}</p>
              </div>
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
                <Button
                  size="md"
                  loading={saving}
                  leftIcon={<Truck className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleSubmitDispatch(po)}
                >
                  {locale === 'kn' ? 'ರವಾನೆ ವರದಿ' : 'Submit Dispatch'}
                </Button>
              ) : null,
          },
        ]}
      />
    </div>
  );
}
