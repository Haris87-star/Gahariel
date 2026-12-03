import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { HardHat, IndianRupee, RefreshCw, UserPlus } from 'lucide-react';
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
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest, ClientApiError } from '../../lib/apiClient.js';
import {
  createMutationId,
  labelFromCatalog,
  parseRupeesToPaise,
  PAYMENT_METHODS,
  todayIsoIst,
  WORKER_TRADES,
} from '../../lib/moneyInput.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const projectsMiniSchema = z.object({
  projects: z.array(z.object({ id: z.string(), code: z.string(), name: z.string() })),
});

const workersResponseSchema = z.object({
  workers: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      phone: z.string().nullable(),
      tradeType: z.string(),
      assignedProjectId: z.string().nullable(),
      assignedProjectName: z.string().nullable(),
      dailyRatePaise: z.number(),
      status: z.string(),
      version: z.number(),
      wageSummary: z.object({
        wagesEarnedPaise: z.number(),
        advancesPaise: z.number(),
        payoutsPaise: z.number(),
        wagesPaidTotalPaise: z.number(),
        outstandingWagesPaise: z.number(),
        advanceCreditBalancePaise: z.number(),
      }),
    }),
  ),
});

const attendanceResponseSchema = z.object({
  attendance: z.array(
    z.object({
      id: z.string(),
      projectId: z.string(),
      projectName: z.string(),
      workerId: z.string(),
      workerName: z.string(),
      tradeType: z.string(),
      workDate: z.string(),
      attendanceStatus: z.enum(['present', 'half_day', 'absent']),
      shiftUnitsMilli: z.number(),
      dailyRateSnapshotPaise: z.number(),
      wageAccruedPaise: z.number(),
    }),
  ),
});

const wagesSummaryResponseSchema = z.object({
  totals: z.object({
    wagesEarnedPaise: z.number(),
    advancesPaise: z.number(),
    payoutsPaise: z.number(),
    wagesPaidTotalPaise: z.number(),
    outstandingWagesPaise: z.number(),
    advanceCreditBalancePaise: z.number(),
  }),
});

export default function ContractorLabourPage() {
  const [searchParams] = useSearchParams();
  const { csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [workers, setWorkers] = useState<z.infer<typeof workersResponseSchema>['workers']>([]);
  const [attendance, setAttendance] = useState<
    z.infer<typeof attendanceResponseSchema>['attendance']
  >([]);
  const [wageTotals, setWageTotals] = useState<
    z.infer<typeof wagesSummaryResponseSchema>['totals'] | null
  >(null);

  // Worker directory create form
  const [wName, setWName] = useState('');
  const [wPhone, setWPhone] = useState('');
  const [wTrade, setWTrade] = useState('mason');
  const [wProjectId, setWProjectId] = useState(searchParams.get('projectId') ?? '');
  const [wDailyRupees, setWDailyRupees] = useState('900');

  // Attendance marking form
  const [attProjectId, setAttProjectId] = useState(searchParams.get('projectId') ?? '');
  const [attWorkerId, setAttWorkerId] = useState('');
  const [attDate, setAttDate] = useState(todayIsoIst());
  const [attStatus, setAttStatus] = useState<'present' | 'half_day' | 'absent'>('present');

  // Wage Advance / Payout form
  const [payWorkerId, setPayWorkerId] = useState('');
  const [payType, setPayType] = useState<'advance' | 'payout'>('payout');
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'bank_transfer' | 'cheque'>('cash');
  const [payRupees, setPayRupees] = useState('');
  const [payDate, setPayDate] = useState(todayIsoIst());
  const [payNotes, setPayNotes] = useState('');

  const [saving, setSaving] = useState(false);

  async function loadLabour() {
    try {
      const pid = searchParams.get('projectId');
      const [pRes, wRes, aRes, sRes] = await Promise.all([
        apiRequest('/api/v1/projects', projectsMiniSchema),
        apiRequest('/api/v1/workers', workersResponseSchema),
        apiRequest(`/api/v1/attendance${pid ? `?projectId=${pid}` : ''}`, attendanceResponseSchema),
        apiRequest('/api/v1/wages/summary', wagesSummaryResponseSchema),
      ]);
      setError(null);
      setProjects(pRes.data.projects);
      setWorkers(wRes.data.workers);
      setAttendance(aRes.data.attendance);
      setWageTotals(sRes.data.totals);
      if (!attProjectId && pRes.data.projects[0]) setAttProjectId(pRes.data.projects[0].id);
      if (!attWorkerId && wRes.data.workers[0]) setAttWorkerId(wRes.data.workers[0].id);
      if (!payWorkerId && wRes.data.workers[0]) setPayWorkerId(wRes.data.workers[0].id);
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : 'Unable to load labour directory.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadLabour());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAddWorker(event: FormEvent) {
    event.preventDefault();
    const ratePaise = parseRupeesToPaise(wDailyRupees);
    if (ratePaise === null || ratePaise < 0) {
      pushToast({ title: 'Enter valid daily wage rate in Rupees.', tone: 'critical' });
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/v1/workers', z.object({ worker: z.object({ id: z.string() }) }), {
        method: 'POST',
        csrfToken,
        body: {
          displayName: wName.trim(),
          ...(wPhone.trim() ? { phone: wPhone.trim() } : {}),
          tradeType: wTrade,
          ...(wProjectId ? { assignedProjectId: wProjectId } : {}),
          dailyRatePaise: ratePaise,
        },
      });
      setWName('');
      setWPhone('');
      pushToast({ title: 'Worker added to directory', tone: 'verified' });
      await loadLabour();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to add worker.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleMarkAttendance(event: FormEvent) {
    event.preventDefault();
    if (!attProjectId || !attWorkerId) {
      pushToast({ title: 'Select both site and worker.', tone: 'critical' });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/projects/${attProjectId}/attendance`,
        z.object({ attendance: z.object({ id: z.string(), wageAccruedPaise: z.number() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            workerId: attWorkerId,
            workDate: attDate,
            attendanceStatus: attStatus,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({ title: 'Attendance & wage accrual recorded', tone: 'verified' });
      await loadLabour();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to mark attendance.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCorrectAttendance(
    attendanceId: string,
    nextStatus: 'present' | 'half_day' | 'absent',
  ) {
    try {
      await apiRequest(
        `/api/v1/attendance/${attendanceId}/correct`,
        z.object({ attendanceId: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: {
            attendanceStatus: nextStatus,
            reason: 'Supervisor / contractor verified shift correction',
          },
        },
      );
      pushToast({ title: 'Attendance corrected with audit entry', tone: 'verified' });
      await loadLabour();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to correct attendance.',
        tone: 'critical',
      });
    }
  }

  async function handleWagePayment(event: FormEvent) {
    event.preventDefault();
    const amountPaise = parseRupeesToPaise(payRupees);
    if (!payWorkerId || !amountPaise || amountPaise <= 0) {
      pushToast({ title: 'Select worker and valid amount.', tone: 'critical' });
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/v1/wages/entries', z.object({ entry: z.object({ id: z.string() }) }), {
        method: 'POST',
        csrfToken,
        body: {
          workerId: payWorkerId,
          entryType: payType,
          amountPaise,
          paymentMethod: payMethod,
          entryDate: payDate,
          ...(payNotes.trim() ? { notes: payNotes.trim() } : {}),
          clientMutationId: createMutationId(),
        },
      });
      setPayRupees('');
      setPayNotes('');
      pushToast({
        title: payType === 'advance' ? 'Worker advance recorded' : 'Wage payout recorded',
        tone: 'verified',
      });
      await loadLabour();
    } catch (err) {
      pushToast({
        title: err instanceof ClientApiError ? err.message : 'Unable to record wage entry.',
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <div className="border-b border-[rgba(198,164,119,0.2)] pb-4">
          <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
            LabourTrack Directory, Attendance & Wages
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
            {locale === 'kn' ? 'ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ಲೆಕ್ಕ' : 'Crew, Attendance & Wages'}
          </h1>
          <p className="mt-1 text-xs text-[#929395]">
            Historical daily rate snapshots are preserved on every attendance log. Wage payouts are
            separated from material expenses to prevent double counting.
          </p>
        </div>

        {wageTotals ? (
          <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[rgba(198,164,119,0.18)] sm:grid-cols-4">
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Wages Earned</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={wageTotals.wagesEarnedPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Payouts + Advances</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#F1EDE6]">
                <MoneyAmount paise={wageTotals.wagesPaidTotalPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Wages Payable</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#C68B3C]">
                <MoneyAmount paise={wageTotals.outstandingWagesPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[#C6A477] uppercase">Advance Credit</p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#63c18c]">
                <MoneyAmount paise={wageTotals.advanceCreditBalancePaise} />
              </p>
            </div>
          </div>
        ) : null}

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Attendance Card */}
              <SurfaceCard elevated>
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ದೈನಂದಿನ ಹಾಜರಾತಿ ಗುರುತಿಸಿ' : 'Mark Site Attendance'}
                </h2>
                <form
                  onSubmit={(e) => void handleMarkAttendance(e)}
                  className="mt-4 space-y-3"
                  noValidate
                >
                  <SelectField
                    label="Site"
                    value={attProjectId}
                    onChange={(e) => setAttProjectId(e.target.value)}
                    options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                    required
                  />
                  <SelectField
                    label="Worker"
                    value={attWorkerId}
                    onChange={(e) => setAttWorkerId(e.target.value)}
                    options={workers.map((w) => ({
                      value: w.id,
                      label: `${w.displayName} (${labelFromCatalog(WORKER_TRADES, w.tradeType, locale)})`,
                    }))}
                    required
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <InputField
                      label="Work Date"
                      type="date"
                      value={attDate}
                      onChange={(e) => setAttDate(e.target.value)}
                      required
                    />
                    <SelectField
                      label="Attendance Status"
                      value={attStatus}
                      onChange={(e) =>
                        setAttStatus(e.target.value as 'present' | 'half_day' | 'absent')
                      }
                      options={[
                        { value: 'present', label: humanizeStatus('present', locale).label },
                        { value: 'half_day', label: humanizeStatus('half_day', locale).label },
                        { value: 'absent', label: humanizeStatus('absent', locale).label },
                      ]}
                    />
                  </div>
                  <Button
                    type="submit"
                    loading={saving}
                    leftIcon={<HardHat className="h-4 w-4" aria-hidden="true" />}
                  >
                    Record Attendance
                  </Button>
                </form>
              </SurfaceCard>

              {/* Wage Payout / Advance Card */}
              <SurfaceCard elevated>
                <h2 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ / ಮುಂಗಡ' : 'Record Wage Payout or Advance'}
                </h2>
                <form
                  onSubmit={(e) => void handleWagePayment(e)}
                  className="mt-4 space-y-3"
                  noValidate
                >
                  <SelectField
                    label="Worker"
                    value={payWorkerId}
                    onChange={(e) => setPayWorkerId(e.target.value)}
                    options={workers.map((w) => ({ value: w.id, label: w.displayName }))}
                    required
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <SelectField
                      label="Entry Type"
                      value={payType}
                      onChange={(e) => setPayType(e.target.value as 'advance' | 'payout')}
                      options={[
                        { value: 'payout', label: 'Wage payout' },
                        { value: 'advance', label: 'Worker advance' },
                      ]}
                    />
                    <SelectField
                      label="Method"
                      value={payMethod}
                      onChange={(e) =>
                        setPayMethod(e.target.value as 'cash' | 'upi' | 'bank_transfer' | 'cheque')
                      }
                      options={PAYMENT_METHODS.map((m) => ({ value: m.value, label: m[locale] }))}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <InputField
                      label="Amount (₹)"
                      inputMode="decimal"
                      placeholder="1800"
                      value={payRupees}
                      onChange={(e) => setPayRupees(e.target.value)}
                      required
                    />
                    <InputField
                      label="Payment Date"
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      required
                    />
                  </div>
                  <InputField
                    label="Notes (optional)"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                  />
                  <Button
                    type="submit"
                    loading={saving}
                    leftIcon={<IndianRupee className="h-4 w-4" aria-hidden="true" />}
                  >
                    Record Wage Entry
                  </Button>
                </form>
              </SurfaceCard>
            </div>

            {/* Worker Directory Table & Create Form */}
            <section className="space-y-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                Worker Roster ({workers.length})
              </h2>
              {workers.length === 0 ? (
                <EmptyState
                  title="No workers in directory"
                  description="Add masons, helpers, carpenters, or trade crew below (no login required)."
                />
              ) : (
                <DataTable
                  caption="Worker Directory"
                  rows={workers}
                  rowKey={(r) => r.id}
                  emptyLabel="No workers"
                  columns={[
                    {
                      key: 'name',
                      header: 'Worker',
                      render: (r) => (
                        <div>
                          <p className="font-semibold text-[#F1EDE6]">{r.displayName}</p>
                          <p className="text-xs text-[#929395]">
                            {labelFromCatalog(WORKER_TRADES, r.tradeType, locale)}
                            {r.assignedProjectName ? ` · ${r.assignedProjectName}` : ''}
                          </p>
                        </div>
                      ),
                    },
                    {
                      key: 'rate',
                      header: 'Daily Rate',
                      align: 'right',
                      render: (r) => <MoneyAmount paise={r.dailyRatePaise} />,
                    },
                    {
                      key: 'earned',
                      header: 'Earned',
                      align: 'right',
                      render: (r) => <MoneyAmount paise={r.wageSummary.wagesEarnedPaise} />,
                    },
                    {
                      key: 'paid',
                      header: 'Paid + Adv.',
                      align: 'right',
                      render: (r) => <MoneyAmount paise={r.wageSummary.wagesPaidTotalPaise} />,
                    },
                    {
                      key: 'due',
                      header: 'Balance Due',
                      align: 'right',
                      render: (r) => <MoneyAmount paise={r.wageSummary.outstandingWagesPaise} />,
                    },
                  ]}
                />
              )}

              <SurfaceCard>
                <h3 className="font-editorial text-xl font-semibold text-[#F1EDE6]">
                  Add Worker to Directory
                </h3>
                <form
                  onSubmit={(e) => void handleAddWorker(e)}
                  className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-5"
                  noValidate
                >
                  <InputField
                    label="Worker Name"
                    placeholder="Manjunath K"
                    value={wName}
                    onChange={(e) => setWName(e.target.value)}
                    required
                  />
                  <SelectField
                    label="Trade / Skill"
                    value={wTrade}
                    onChange={(e) => setWTrade(e.target.value)}
                    options={WORKER_TRADES.map((tr) => ({ value: tr.value, label: tr[locale] }))}
                  />
                  <InputField
                    label="Daily Wage (₹)"
                    inputMode="decimal"
                    value={wDailyRupees}
                    onChange={(e) => setWDailyRupees(e.target.value)}
                    required
                  />
                  <SelectField
                    label="Default Site"
                    value={wProjectId}
                    onChange={(e) => setWProjectId(e.target.value)}
                    options={[
                      { value: '', label: 'Unassigned / Any' },
                      ...projects.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                  />
                  <div className="flex items-end">
                    <Button
                      type="submit"
                      loading={saving}
                      className="w-full"
                      leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                    >
                      Add Worker
                    </Button>
                  </div>
                </form>
              </SurfaceCard>
            </section>

            {/* Recent Attendance Logs with Corrections */}
            <section className="space-y-3">
              <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                Recent Attendance Logs
              </h2>
              {attendance.length === 0 ? (
                <EmptyState
                  title="No attendance logs yet"
                  description="Recorded daily attendance and accrued wages appear here."
                />
              ) : (
                <DataTable
                  caption="Attendance Logs"
                  rows={attendance}
                  rowKey={(r) => r.id}
                  emptyLabel="No logs"
                  columns={[
                    {
                      key: 'date',
                      header: 'Date',
                      render: (r) => <span className="font-mono text-xs">{r.workDate}</span>,
                    },
                    {
                      key: 'worker',
                      header: 'Worker & Site',
                      render: (r) => (
                        <div>
                          <p className="font-medium text-[#F1EDE6]">{r.workerName}</p>
                          <p className="text-xs text-[#929395]">{r.projectName}</p>
                        </div>
                      ),
                    },
                    {
                      key: 'wage',
                      header: 'Accrued Wage',
                      align: 'right',
                      render: (r) => <MoneyAmount paise={r.wageAccruedPaise} />,
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (r) => {
                        const st = humanizeStatus(r.attendanceStatus, locale);
                        return <StatusIndicator tone={st.tone} label={st.label} />;
                      },
                    },
                    {
                      key: 'correct',
                      header: 'Correct',
                      render: (r) => (
                        <div className="flex flex-wrap gap-1.5">
                          {r.attendanceStatus !== 'half_day' ? (
                            <Button
                              size="md"
                              variant="ghost"
                              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                              onClick={() => void handleCorrectAttendance(r.id, 'half_day')}
                            >
                              Half Day
                            </Button>
                          ) : null}
                          {r.attendanceStatus !== 'present' ? (
                            <Button
                              size="md"
                              variant="ghost"
                              onClick={() => void handleCorrectAttendance(r.id, 'present')}
                            >
                              Full Day
                            </Button>
                          ) : null}
                        </div>
                      ),
                    },
                  ]}
                />
              )}
            </section>
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
