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
  Drawer,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { OfflineOutboxPanel } from '../../components/OfflineOutboxPanel.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { enqueueOfflineMutation, isOfflineNetworkError } from '../../lib/offlineOutbox.js';
import {
  createMutationId,
  parseRupeesToPaise,
  formatWorkerTradeLabel,
  PAYMENT_METHODS,
  todayIsoIst,
  WORKER_TRADES,
} from '../../lib/moneyInput.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';
import { Phase6WorkforcePanels } from './Phase6WorkforcePanels.js';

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
      customTradeLabel: z.string().nullable().optional(),
      customTradeLabelKn: z.string().nullable().optional(),
      secondaryTrades: z.array(z.string()).optional(),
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
  const { user, activeMembership, csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);
  const [outboxTick, setOutboxTick] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<z.infer<typeof projectsMiniSchema>['projects']>([]);
  const [attendanceSheetOpen, setAttendanceSheetOpen] = useState(false);
  const [wageSheetOpen, setWageSheetOpen] = useState(false);
  const [workerSheetOpen, setWorkerSheetOpen] = useState(false);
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
  const [wCustomTradeEn, setWCustomTradeEn] = useState('');
  const [wCustomTradeKn, setWCustomTradeKn] = useState('');
  const [wSecondaryTrades, setWSecondaryTrades] = useState<string[]>([]);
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
  const [activeTab, setActiveTab] = useState<'attendance' | 'shifts_leaves' | 'settlements'>(
    'attendance',
  );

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
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load labour directory.',
          'ಕಾರ್ಮಿಕರ ಪಟ್ಟಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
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
      pushToast({
        title: 'Enter valid daily wage rate in Rupees.',
        titleKn: 'ಮಾನ್ಯವಾದ ದಿನಗೂಲಿ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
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
          ...(wTrade === 'custom' && wCustomTradeEn.trim()
            ? { customTradeLabel: wCustomTradeEn.trim() }
            : {}),
          ...(wTrade === 'custom' && wCustomTradeKn.trim()
            ? { customTradeLabelKn: wCustomTradeKn.trim() }
            : {}),
          ...(wSecondaryTrades.length > 0 ? { secondaryTrades: wSecondaryTrades } : {}),
          ...(wProjectId ? { assignedProjectId: wProjectId } : {}),
          dailyRatePaise: ratePaise,
        },
      });
      setWName('');
      setWPhone('');
      setWCustomTradeEn('');
      setWCustomTradeKn('');
      setWSecondaryTrades([]);
      pushToast({
        title: 'Worker added to directory',
        titleKn: 'ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setWorkerSheetOpen(false);
      await loadLabour();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to add worker.', 'ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleMarkAttendance(event: FormEvent) {
    event.preventDefault();
    if (!attProjectId || !attWorkerId) {
      pushToast({
        title: 'Select both site and worker.',
        titleKn: 'ಸೈಟ್ ಮತ್ತು ಕಾರ್ಮಿಕರನ್ನು ಆಯ್ಕೆ ಮಾಡಿ.',
        tone: 'critical',
      });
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
      pushToast({
        title: 'Attendance & wage accrual recorded',
        titleKn: 'ಹಾಜರಾತಿ ಮತ್ತು ದಿನಗೂಲಿ ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      setAttendanceSheetOpen(false);
      await loadLabour();
    } catch (err) {
      if (user?.id && activeMembership?.tenantId && isOfflineNetworkError(err)) {
        await enqueueOfflineMutation({
          clientMutationId: createMutationId(),
          userId: user.id,
          tenantId: activeMembership.tenantId,
          projectId: attProjectId,
          operation: 'attendance_record',
          payload: {
            workerId: attWorkerId,
            status: attStatus,
          },
          businessDate: attDate,
          status: 'queued',
          confirmedByUser: true,
          schemaVersion: 1,
        });
        setOutboxTick((v) => v + 1);
        pushToast({
          title: 'Attendance saved offline — pending server sync',
          titleKn: 'ಹಾಜರಾತಿ ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ಸಿಂಕ್ ಬಾಕಿ ಇದೆ',
          tone: 'verified',
        });
        setAttendanceSheetOpen(false);
        return;
      }
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to mark attendance.', 'ಹಾಜರಾತಿ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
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
      pushToast({
        title: 'Attendance corrected with audit entry',
        titleKn: 'ಹಾಜರಾತಿ ತಿದ್ದುಪಡಿ ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadLabour();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to correct attendance.',
          'ಹಾಜರಾತಿ ತಿದ್ದುಪಡಿ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  async function handleWagePayment(event: FormEvent) {
    event.preventDefault();
    const amountPaise = parseRupeesToPaise(payRupees);
    if (!payWorkerId || !amountPaise || amountPaise <= 0) {
      pushToast({
        title: 'Select worker and valid amount.',
        titleKn: 'ಕಾರ್ಮಿಕರು ಮತ್ತು ಮಾನ್ಯ ಮೊತ್ತ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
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
        titleKn: payType === 'advance' ? 'ಕಾರ್ಮಿಕರ ಮುಂಗಡ ದಾಖಲಾಗಿದೆ' : 'ಕೂಲಿ ಪಾವತಿ ದಾಖಲಾಗಿದೆ',
        tone: 'verified',
      });
      setWageSheetOpen(false);
      await loadLabour();
    } catch (err) {
      const targetProjectId = attProjectId || projects[0]?.id || '';
      if (
        payType === 'advance' &&
        targetProjectId &&
        user?.id &&
        activeMembership?.tenantId &&
        isOfflineNetworkError(err)
      ) {
        await enqueueOfflineMutation({
          clientMutationId: createMutationId(),
          userId: user.id,
          tenantId: activeMembership.tenantId,
          projectId: targetProjectId,
          operation: 'worker_advance_create',
          payload: {
            workerId: payWorkerId,
            amountPaise,
            paymentMethod: payMethod,
          },
          businessDate: payDate,
          status: 'queued',
          confirmedByUser: true,
          schemaVersion: 1,
        });
        setPayRupees('');
        setPayNotes('');
        setOutboxTick((v) => v + 1);
        pushToast({
          title: 'Worker advance saved offline — pending server sync',
          titleKn: 'ಮುಂಗಡ ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ಸಿಂಕ್ ಬಾಕಿ ಇದೆ',
          tone: 'verified',
        });
        setWageSheetOpen(false);
        return;
      }
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to record wage entry.',
          'ಕೂಲಿ ನಮೂದು ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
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
        <ContextualPageHeader
          eyebrow={
            locale === 'kn'
              ? 'ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ'
              : 'LabourTrack Directory, Attendance & Wages'
          }
          title={locale === 'kn' ? 'ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ಲೆಕ್ಕ' : 'Crew, Attendance & Wages'}
          subtitle={
            locale === 'kn'
              ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸುವಾಗ ಆ ದಿನದ ದರ ಉಳಿಯುತ್ತದೆ. ಎರಡು ಬಾರಿ ಎಣಿಕೆ ತಪ್ಪಿಸಲು ಕೂಲಿ ಪಾವತಿಯನ್ನು ಸಾಮಗ್ರಿ ಖರ್ಚಿನಿಂದ ಪ್ರತ್ಯೇಕವಾಗಿಡಲಾಗಿದೆ.'
              : 'Historical daily rate snapshots are preserved on every attendance log. Wage payouts are separated from material expenses to prevent double counting.'
          }
          imageSrc="/images/sunlit/crew-inspection.webp"
        />

        {wageTotals ? (
          <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[var(--gh-hairline)] sm:grid-cols-4">
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಗಳಿಸಿದ ಕೂಲಿ' : 'Wages Earned'}
              </p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={wageTotals.wagesEarnedPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಪಾವತಿ + ಮುಂಗಡ' : 'Payouts + Advances'}
              </p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                <MoneyAmount paise={wageTotals.wagesPaidTotalPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಕೊಡಬೇಕಾದ ಕೂಲಿ' : 'Wages Payable'}
              </p>
              <p className="mt-1 font-editorial text-2xl font-semibold text-[#C68B3C]">
                <MoneyAmount paise={wageTotals.outstandingWagesPaise} />
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                {locale === 'kn' ? 'ಮುಂಗಡ ಜಮಾ' : 'Advance Credit'}
              </p>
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
            <div className="flex flex-wrap gap-2 border-b border-[var(--gh-hairline)] pb-3">
              <Button
                type="button"
                size="md"
                variant={activeTab === 'attendance' ? 'primary' : 'secondary'}
                onClick={() => setActiveTab('attendance')}
              >
                {locale === 'kn' ? 'ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ' : 'Attendance & Wages'}
              </Button>
              <Button
                type="button"
                size="md"
                variant={activeTab === 'shifts_leaves' ? 'primary' : 'secondary'}
                onClick={() => setActiveTab('shifts_leaves')}
              >
                {locale === 'kn' ? 'ಶಿಫ್ಟ್ ಮತ್ತು ರಜೆ' : 'Shifts & Leaves'}
              </Button>
              <Button
                type="button"
                size="md"
                variant={activeTab === 'settlements' ? 'primary' : 'secondary'}
                onClick={() => setActiveTab('settlements')}
              >
                {locale === 'kn' ? 'ಶನಿವಾರ ವಾರದ ತೀರ್ಮಾನ' : 'Saturday Settlement'}
              </Button>
              <div className="ml-auto flex flex-wrap gap-2">
                <button type="button" onClick={() => setAttendanceSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸಿ' : '+ Record Attendance'}</span></button>
                <button type="button" onClick={() => setWageSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ ದಾಖಲಿಸಿ' : '+ Record Wage Entry'}</span></button>
              </div>
            </div>

            {activeTab !== 'attendance' ? (
              <Phase6WorkforcePanels
                locale={locale}
                csrfToken={csrfToken}
                projects={projects}
                workers={workers}
                mode={activeTab}
                onRefreshParent={loadLabour}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  {/* Attendance Card */}
                  <Drawer
                    open={attendanceSheetOpen}
                    onClose={() => setAttendanceSheetOpen(false)}
                    title={locale === 'kn' ? 'ದೈನಂದಿನ ಹಾಜರಾತಿ ಗುರುತಿಸಿ' : 'Mark Site Attendance'}
                    closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                    size="md"
                  >
                    <form
                      onSubmit={(e) => void handleMarkAttendance(e)}
                      className="space-y-3"
                      noValidate
                    >
                      <SelectField
                        label={locale === 'kn' ? 'ಸೈಟ್' : 'Site'}
                        value={attProjectId}
                        onChange={(e) => setAttProjectId(e.target.value)}
                        options={projects.map((p) => ({
                          value: p.id,
                          label: `${p.name} (${p.code})`,
                        }))}
                        required
                      />
                      <SelectField
                        label={locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker'}
                        value={attWorkerId}
                        onChange={(e) => setAttWorkerId(e.target.value)}
                        options={workers.map((w) => ({
                          value: w.id,
                          label: `${w.displayName} (${formatWorkerTradeLabel(w, locale)})`,
                        }))}
                        required
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <InputField
                          label={locale === 'kn' ? 'ಕೆಲಸದ ದಿನಾಂಕ' : 'Work Date'}
                          type="date"
                          value={attDate}
                          onChange={(e) => setAttDate(e.target.value)}
                          required
                        />
                        <SelectField
                          label={locale === 'kn' ? 'ಹಾಜರಾತಿ ಸ್ಥಿತಿ' : 'Attendance Status'}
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
                        {locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸಿ' : 'Record Attendance'}
                      </Button>
                    </form>
                  </Drawer>

                  {/* Wage Payout / Advance Card */}
                  <Drawer
                    open={wageSheetOpen}
                    onClose={() => setWageSheetOpen(false)}
                    title={locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ / ಮುಂಗಡ' : 'Record Wage Payout or Advance'}
                    closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                    size="md"
                  >
                    <form
                      onSubmit={(e) => void handleWagePayment(e)}
                      className="space-y-3"
                      noValidate
                    >
                      <SelectField
                        label={locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker'}
                        value={payWorkerId}
                        onChange={(e) => setPayWorkerId(e.target.value)}
                        options={workers.map((w) => ({ value: w.id, label: w.displayName }))}
                        required
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <SelectField
                          label={locale === 'kn' ? 'ನಮೂದು ವಿಧ' : 'Entry Type'}
                          value={payType}
                          onChange={(e) => setPayType(e.target.value as 'advance' | 'payout')}
                          options={[
                            {
                              value: 'payout',
                              label: locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ' : 'Wage payout',
                            },
                            {
                              value: 'advance',
                              label: locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಮುಂಗಡ' : 'Worker advance',
                            },
                          ]}
                        />
                        <SelectField
                          label={locale === 'kn' ? 'ವಿಧಾನ' : 'Method'}
                          value={payMethod}
                          onChange={(e) =>
                            setPayMethod(
                              e.target.value as 'cash' | 'upi' | 'bank_transfer' | 'cheque',
                            )
                          }
                          options={PAYMENT_METHODS.map((m) => ({
                            value: m.value,
                            label: m[locale],
                          }))}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <InputField
                          label={locale === 'kn' ? 'ಮೊತ್ತ (₹)' : 'Amount (₹)'} className="font-mono tabular-nums"
                          inputMode="decimal"
                          placeholder="1800"
                          value={payRupees}
                          onChange={(e) => setPayRupees(e.target.value)}
                          required
                        />
                        <InputField
                          label={locale === 'kn' ? 'ಪಾವತಿ ದಿನಾಂಕ' : 'Payment Date'}
                          type="date"
                          value={payDate}
                          onChange={(e) => setPayDate(e.target.value)}
                          required
                        />
                      </div>
                      <InputField
                        label={locale === 'kn' ? 'ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)' : 'Notes (optional)'}
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                      />
                      <Button
                        type="submit"
                        loading={saving}
                        leftIcon={<IndianRupee className="h-4 w-4" aria-hidden="true" />}
                      >
                        {locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ ಉಳಿಸಿ' : 'Record Wage Entry'}
                      </Button>
                    </form>
                  </Drawer>
                </div>

                {/* Worker Directory Table & Create Form */}
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn'
                        ? `ಕಾರ್ಮಿಕರ ಪಟ್ಟಿ (${workers.length})`
                        : `Worker Roster (${workers.length})`}
                    </h2>
                    <button type="button" onClick={() => setWorkerSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಿ' : '+ Add Worker'}</span></button>
                  </div>
                  {workers.length === 0 ? (
                    <EmptyState
                      title={locale === 'kn' ? 'ಪಟ್ಟಿಯಲ್ಲಿ ಕಾರ್ಮಿಕರಿಲ್ಲ' : 'No workers in directory'}
                      description={
                        locale === 'kn'
                          ? 'ಮೇಸ್ತ್ರಿ, ಸಹಾಯಕರು ಅಥವಾ ಕೆಲಸಗಾರರನ್ನು ಕೆಳಗೆ ಸೇರಿಸಿ (ಲಾಗಿನ್ ಅಗತ್ಯವಿಲ್ಲ).'
                          : 'Add masons, helpers, carpenters, or trade crew below (no login required).'
                      }
                    />
                  ) : (
                    <DataTable
                      caption={locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಪಟ್ಟಿ' : 'Worker Directory'}
                      rows={workers}
                      rowKey={(r) => r.id}
                      emptyLabel={locale === 'kn' ? 'ಕಾರ್ಮಿಕರಿಲ್ಲ' : 'No workers'}
                      columns={[
                        {
                          key: 'name',
                          header: locale === 'kn' ? 'ಕಾರ್ಮಿಕ' : 'Worker',
                          render: (r) => (
                            <div>
                              <p className="font-semibold text-[var(--gh-ink)]">{r.displayName}</p>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {formatWorkerTradeLabel(r, locale)}
                                {r.assignedProjectName ? ` · ${r.assignedProjectName}` : ''}
                              </p>
                            </div>
                          ),
                        },
                        {
                          key: 'rate',
                          header: locale === 'kn' ? 'ದಿನದ ಕೂಲಿ' : 'Daily Rate',
                          align: 'right',
                          render: (r) => <MoneyAmount paise={r.dailyRatePaise} />,
                        },
                        {
                          key: 'earned',
                          header: locale === 'kn' ? 'ಗಳಿಸಿದ್ದು' : 'Earned',
                          align: 'right',
                          render: (r) => <MoneyAmount paise={r.wageSummary.wagesEarnedPaise} />,
                        },
                        {
                          key: 'paid',
                          header: locale === 'kn' ? 'ಪಾವತಿ + ಮುಂಗಡ' : 'Paid + Adv.',
                          align: 'right',
                          render: (r) => <MoneyAmount paise={r.wageSummary.wagesPaidTotalPaise} />,
                        },
                        {
                          key: 'due',
                          header: locale === 'kn' ? 'ಬಾಕಿ / ಮುಂಗಡ' : 'Due / Adv. Credit',
                          align: 'right',
                          render: (r) => (
                            <div className="space-y-0.5 text-right">
                              <MoneyAmount paise={r.wageSummary.outstandingWagesPaise} />
                              {r.wageSummary.advanceCreditBalancePaise > 0 ? (
                                <p className="text-[11px] text-[#f0b65a]">
                                  {locale === 'kn' ? 'ಮುಂಗಡ ಬಾಕಿ:' : 'Adv:'}{' '}
                                  <MoneyAmount paise={r.wageSummary.advanceCreditBalancePaise} />
                                </p>
                              ) : null}
                            </div>
                          ),
                        },
                      ]}
                    />
                  )}

                  <Drawer
                    open={workerSheetOpen}
                    onClose={() => setWorkerSheetOpen(false)}
                    title={locale === 'kn' ? 'ಹೊಸ ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಿ' : 'Add Worker to Directory'}
                    closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                    size="lg"
                  >
                    <form
                      onSubmit={(e) => void handleAddWorker(e)}
                      className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4"
                      noValidate
                    >
                      <InputField
                        label={locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಹೆಸರು' : 'Worker Name'}
                        placeholder={locale === 'kn' ? 'ಮಂಜುನಾಥ್ ಕೆ' : 'Manjunath K'}
                        value={wName}
                        onChange={(e) => setWName(e.target.value)}
                        required
                      />
                      <SelectField
                        label={locale === 'kn' ? 'ಕೆಲಸ / ಕೌಶಲ್ಯ' : 'Trade / Skill'}
                        value={wTrade}
                        onChange={(e) => setWTrade(e.target.value)}
                        options={WORKER_TRADES.map((tr) => ({
                          value: tr.value,
                          label: tr[locale],
                        }))}
                      />
                      <InputField
                        label={locale === 'kn' ? 'ದಿನದ ಕೂಲಿ (₹)' : 'Daily Wage (₹)'} className="font-mono tabular-nums"
                        inputMode="decimal"
                        value={wDailyRupees}
                        onChange={(e) => setWDailyRupees(e.target.value)}
                        required
                      />
                      <SelectField
                        label={locale === 'kn' ? 'ಪ್ರಮುಖ ಸೈಟ್' : 'Default Site'}
                        value={wProjectId}
                        onChange={(e) => setWProjectId(e.target.value)}
                        options={[
                          {
                            value: '',
                            label: locale === 'kn' ? 'ಯಾವುದೇ ಸೈಟ್' : 'Unassigned / Any',
                          },
                          ...projects.map((p) => ({ value: p.id, label: p.name })),
                        ]}
                      />
                      {wTrade === 'custom' ? (
                        <div className="grid grid-cols-1 gap-3 sm:col-span-4 sm:grid-cols-2">
                          <InputField
                            label={locale === 'kn' ? 'ಕಸ್ಟಮ್ ಕೆಲಸ (ಇಂಗ್ಲಿಷ್)' : 'Custom Trade (English)'}
                            value={wCustomTradeEn}
                            onChange={(e) => setWCustomTradeEn(e.target.value)}
                            placeholder="e.g. Stone Cladding Specialist"
                            required
                          />
                          <InputField
                            label={locale === 'kn' ? 'ಕಸ್ಟಮ್ ಕೆಲಸ (ಕನ್ನಡ)' : 'Custom Trade (Kannada)'}
                            value={wCustomTradeKn}
                            onChange={(e) => setWCustomTradeKn(e.target.value)}
                            placeholder="ಉದಾ: ಕಲ್ಲು ಜೋಡಣೆ ತಜ್ಞ"
                          />
                        </div>
                      ) : null}
                      <details className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3 sm:col-span-4">
                        <summary className="cursor-pointer text-xs font-semibold text-[var(--gh-accent)]">
                          {locale === 'kn'
                            ? `ಹೆಚ್ಚುವರಿ ಕೌಶಲ್ಯಗಳು (ಐಚ್ಛಿಕ${wSecondaryTrades.length > 0 ? ` · ${wSecondaryTrades.length}` : ''})`
                            : `Additional Skills (optional multi-skill${wSecondaryTrades.length > 0 ? ` · ${wSecondaryTrades.length} selected` : ''})`}
                        </summary>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {WORKER_TRADES.filter(
                            (tr) =>
                              tr.value !== wTrade && tr.value !== 'custom' && tr.value !== 'other',
                          ).map((tr) => {
                            const activeSkill = wSecondaryTrades.includes(tr.value);
                            return (
                              <button
                                key={tr.value}
                                type="button"
                                onClick={() =>
                                  setWSecondaryTrades((prev) =>
                                    prev.includes(tr.value)
                                      ? prev.filter((x) => x !== tr.value)
                                      : prev.length < 6
                                        ? [...prev, tr.value]
                                        : prev,
                                  )
                                }
                                className={`min-h-[36px] cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs ${
                                  activeSkill
                                    ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] font-semibold text-[var(--gh-ink)]'
                                    : 'border-[rgba(198,164,119,0.25)] bg-[var(--gh-surface)] text-[var(--gh-ink-soft)]'
                                }`}
                              >
                                {tr[locale]}
                              </button>
                            );
                          })}
                        </div>
                      </details>
                      <div className="sm:col-span-4 sm:flex sm:justify-end">
                        <Button
                          type="submit"
                          loading={saving}
                          className="w-full sm:w-auto"
                          leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                        >
                          {locale === 'kn' ? 'ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಿ' : 'Add Worker'}
                        </Button>
                      </div>
                    </form>
                  </Drawer>
                </section>

                {/* Recent Attendance Logs with Corrections */}
                <section className="space-y-3">
                  <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಇತ್ತೀಚಿನ ಹಾಜರಾತಿ ದಾಖಲೆಗಳು' : 'Recent Attendance Logs'}
                  </h2>
                  {attendance.length === 0 ? (
                    <EmptyState
                      title={locale === 'kn' ? 'ಇನ್ನೂ ಹಾಜರಾತಿ ದಾಖಲೆಗಳಿಲ್ಲ' : 'No attendance logs yet'}
                      description={
                        locale === 'kn'
                          ? 'ದಾಖಲಿಸಿದ ದೈನಂದಿನ ಹಾಜರಾತಿ ಮತ್ತು ಗಳಿಸಿದ ಕೂಲಿ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.'
                          : 'Recorded daily attendance and accrued wages appear here.'
                      }
                    />
                  ) : (
                    <DataTable
                      caption={locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲೆಗಳು' : 'Attendance Logs'}
                      rows={attendance}
                      rowKey={(r) => r.id}
                      emptyLabel={locale === 'kn' ? 'ದಾಖಲೆಗಳಿಲ್ಲ' : 'No logs'}
                      columns={[
                        {
                          key: 'date',
                          header: locale === 'kn' ? 'ದಿನಾಂಕ' : 'Date',
                          render: (r) => (
                            <span className="font-mono text-xs">
                              {formatIndiaDate(r.workDate, locale)}
                            </span>
                          ),
                        },
                        {
                          key: 'worker',
                          header: locale === 'kn' ? 'ಕಾರ್ಮಿಕ ಮತ್ತು ಸೈಟ್' : 'Worker & Site',
                          render: (r) => (
                            <div>
                              <p className="font-medium text-[var(--gh-ink)]">{r.workerName}</p>
                              <p className="text-xs text-[var(--gh-ink-muted)]">{r.projectName}</p>
                            </div>
                          ),
                        },
                        {
                          key: 'wage',
                          header: locale === 'kn' ? 'ಗಳಿಸಿದ ಕೂಲಿ' : 'Accrued Wage',
                          align: 'right',
                          render: (r) => <MoneyAmount paise={r.wageAccruedPaise} />,
                        },
                        {
                          key: 'status',
                          header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                          render: (r) => {
                            const st = humanizeStatus(r.attendanceStatus, locale);
                            return <StatusIndicator tone={st.tone} label={st.label} />;
                          },
                        },
                        {
                          key: 'correct',
                          header: locale === 'kn' ? 'ತಿದ್ದುಪಡಿ' : 'Correct',
                          render: (r) => (
                            <div className="flex flex-wrap gap-1.5">
                              {r.attendanceStatus !== 'half_day' ? (
                                <Button
                                  size="md"
                                  variant="ghost"
                                  leftIcon={
                                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                  }
                                  onClick={() => void handleCorrectAttendance(r.id, 'half_day')}
                                >
                                  {locale === 'kn' ? 'ಅರ್ಧ ದಿನ' : 'Half Day'}
                                </Button>
                              ) : null}
                              {r.attendanceStatus !== 'present' ? (
                                <Button
                                  size="md"
                                  variant="ghost"
                                  onClick={() => void handleCorrectAttendance(r.id, 'present')}
                                >
                                  {locale === 'kn' ? 'ಪೂರ್ಣ ದಿನ' : 'Full Day'}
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
          </>
        )}

        <OfflineOutboxPanel refreshTrigger={outboxTick} onSynced={() => void loadLabour()} />
      </div>
    </AuthenticatedShell>
  );
}
