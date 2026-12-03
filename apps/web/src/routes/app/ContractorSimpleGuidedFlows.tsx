import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  BrickWall,
  Building2,
  Check,
  Delete,
  GitBranch,
  Hammer,
  HardHat,
  IndianRupee,
  Layers,
  Mic,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import { Button, Dialog, MoneyAmount, SurfaceCard, useToast } from '@nirmaan/ui';
import { z } from 'zod';
import { localizeApiError } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import {
  createMutationId,
  EXPENSE_CATEGORIES,
  parseRupeesToPaise,
  todayIsoIst,
} from '../../lib/moneyInput.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { useContractorNavItems } from './ContractorNav.js';

type ActiveSimpleFlow =
  null | 'voice' | 'expense' | 'payment' | 'sites' | 'attendance' | 'wages' | 'accounts' | 'photos';

export interface SimpleProjectItem {
  id: string;
  code: string;
  name: string;
  city: string;
  outstandingCustomerBalancePaise?: number;
}

export interface SimpleWorkerItem {
  id: string;
  displayName: string;
  tradeType: string;
  dailyRatePaise: number;
  wageSummary: {
    outstandingWagesPaise: number;
  };
}

export interface SimpleFinancialSnapshot {
  paymentsReceivedPaise: number;
  expensesIncurredPaise: number;
  outstandingWagesPaise: number;
  outstandingCustomerBalancePaise: number;
}

/** Oversized high-contrast numeric keypad tailored for non-typing site contractors. */
function BigNumericKeypad({
  value,
  onChange,
  label,
  backspaceLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  backspaceLabel: string;
}) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'];

  return (
    <div className="space-y-3">
      <div className="rounded-[8px] border-2 border-[#C6A477] bg-[#101113] px-4 py-3 text-right">
        <p className="text-left text-xs font-semibold text-[#C6A477] uppercase">{label}</p>
        <p
          aria-live="polite"
          className="mt-1 font-editorial text-3xl font-bold tabular-nums text-[#F1EDE6]"
        >
          ₹{value || '0'}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              if (value.length >= 8) return;
              onChange(value === '0' ? k : `${value}${k}`);
            }}
            className="flex min-h-[56px] cursor-pointer items-center justify-center rounded-[6px] border border-[rgba(198,164,119,0.35)] bg-[#17181B] text-xl font-bold text-[#F1EDE6] hover:border-[#C6A477] hover:bg-[#242528]"
          >
            {k}
          </button>
        ))}
        <button
          type="button"
          aria-label={backspaceLabel}
          onClick={() => onChange(value.slice(0, -1))}
          className="flex min-h-[56px] cursor-pointer items-center justify-center rounded-[6px] border border-[rgba(181,75,75,0.5)] bg-[#17181B] text-[#ff9393] hover:bg-[#242528]"
        >
          <Delete className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function ContractorSimpleGuidedView({
  tenantName,
  projects,
  workers,
  summary,
  onMutated,
}: {
  tenantName: string;
  projects: SimpleProjectItem[];
  workers: SimpleWorkerItem[];
  summary: SimpleFinancialSnapshot;
  onMutated: () => Promise<void>;
}) {
  const { csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const navItems = useContractorNavItems(locale);

  const [flow, setFlow] = useState<ActiveSimpleFlow>(null);
  const [selectedSiteId, setSelectedSiteId] = useState(projects[0]?.id ?? '');
  const [selectedExpCat, setSelectedExpCat] = useState('cement');
  const [amountDigits, setAmountDigits] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'upi'>('cash');
  const [selectedWorkerId, setSelectedWorkerId] = useState(workers[0]?.id ?? '');
  const [attStatus, setAttStatus] = useState<'present' | 'half_day' | 'absent'>('present');
  const [confirmReady, setConfirmReady] = useState(false);
  const [flowMutationId, setFlowMutationId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const effectiveSiteId = selectedSiteId || projects[0]?.id || '';
  const effectiveWorkerId = selectedWorkerId || workers[0]?.id || '';

  function openFlow(next: ActiveSimpleFlow) {
    setAmountDigits('');
    setConfirmReady(false);
    setFlowMutationId(createMutationId());
    if (!selectedSiteId && projects[0]) setSelectedSiteId(projects[0].id);
    if (!selectedWorkerId && workers[0]) setSelectedWorkerId(workers[0].id);
    setFlow(next);
  }

  async function submitSimpleExpense() {
    if (submitting) return;
    const amountPaise = parseRupeesToPaise(amountDigits);
    if (!effectiveSiteId || !amountPaise || amountPaise <= 0) {
      pushToast({
        title: locale === 'kn' ? 'ಸೈಟ್ ಮತ್ತು ಮೊತ್ತವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ' : 'Select site and amount',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      const catLabel =
        EXPENSE_CATEGORIES.find((c) => c.value === selectedExpCat)?.kn ?? selectedExpCat;
      await apiRequest(
        `/api/v1/projects/${effectiveSiteId}/expenses`,
        z.object({ expense: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            expenseScope: 'project',
            projectId: effectiveSiteId,
            category: selectedExpCat,
            description: locale === 'kn' ? `${catLabel} ಖರ್ಚು` : `${selectedExpCat} purchase`,
            paymentMethod: payMethod,
            amountPaise,
            taxPaise: 0,
            expenseDate: todayIsoIst(),
            paymentState: 'paid',
            confirmedByUser: true,
            clientMutationId: flowMutationId || createMutationId(),
          },
        },
      );
      pushToast({
        title: locale === 'kn' ? 'ಖರ್ಚು ಉಳಿಸಲಾಗಿದೆ!' : 'Expense saved',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        title: localizeApiError(err, locale, 'Unable to save expense', 'ಖರ್ಚು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ'),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitSimplePayment() {
    const amountPaise = parseRupeesToPaise(amountDigits);
    if (!effectiveSiteId || !amountPaise || amountPaise <= 0) {
      pushToast({
        title: locale === 'kn' ? 'ಸೈಟ್ ಮತ್ತು ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ' : 'Select site and amount',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/projects/${effectiveSiteId}/payments`,
        z.object({ payment: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            direction: 'customer_payment',
            paymentKind: 'progress',
            method: payMethod,
            status: 'confirmed',
            amountPaise,
            receivedAt: todayIsoIst(),
            clientMutationId: flowMutationId || createMutationId(),
          },
        },
      );
      pushToast({
        title: locale === 'kn' ? 'ಬಂದ ಹಣ ಉಳಿಸಲಾಗಿದೆ!' : 'Payment recorded',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        title: localizeApiError(err, locale, 'Unable to save payment', 'ಪಾವತಿ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ'),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitSimpleAttendance() {
    if (!effectiveSiteId || !effectiveWorkerId) {
      pushToast({
        title: locale === 'kn' ? 'ಸೈಟ್ ಮತ್ತು ಕೆಲಸಗಾರರನ್ನು ಆಯ್ಕೆ ಮಾಡಿ' : 'Select site and worker',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/projects/${effectiveSiteId}/attendance`,
        z.object({ attendance: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            workerId: effectiveWorkerId,
            workDate: todayIsoIst(),
            attendanceStatus: attStatus,
            clientMutationId: createMutationId(),
          },
        },
      );
      pushToast({
        title: locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲಾಗಿದೆ!' : 'Attendance saved',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        title: localizeApiError(
          err,
          locale,
          'Unable to save attendance',
          'ಹಾಜರಾತಿ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitSimpleWagePay() {
    const amountPaise = parseRupeesToPaise(amountDigits);
    if (!effectiveWorkerId || !amountPaise || amountPaise <= 0) {
      pushToast({
        title: locale === 'kn' ? 'ಕಾರ್ಮಿಕರು ಮತ್ತು ಮೊತ್ತವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ' : 'Select worker and rupee amount',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/v1/wages/entries', z.object({ entry: z.object({ id: z.string() }) }), {
        method: 'POST',
        csrfToken,
        body: {
          workerId: effectiveWorkerId,
          entryType: 'payout',
          amountPaise,
          paymentMethod: payMethod,
          entryDate: todayIsoIst(),
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ ಉಳಿಸಲಾಗಿದೆ!' : 'Wage payout saved',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        title: localizeApiError(
          err,
          locale,
          'Unable to record wage payout',
          'ಕೂಲಿ ಪಾವತಿ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const simpleTiles = [
    {
      key: 'expense' as const,
      label: t.simplified.actions.expenses.title,
      icon: <Wallet className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
    },
    {
      key: 'payment' as const,
      label: t.simplified.actions.payments.title,
      icon: <IndianRupee className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
    },
    {
      key: 'wages' as const,
      label: t.simplified.actions.workers.title,
      icon: <HardHat className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
    },
    {
      key: 'attendance' as const,
      label: locale === 'kn' ? 'ಹಾಜರಾತಿ' : 'Attendance',
      icon: <Hammer className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
    },
    {
      key: 'sites' as const,
      label: locale === 'kn' ? 'ಸೈಟ್‌ಗಳು' : 'Sites',
      icon: <Building2 className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
    },
    {
      key: 'accounts' as const,
      label: t.simplified.actions.listenAccounts.title,
      icon: <Volume2 className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />,
    },
  ];

  const simpleExpenseQuickCats = [
    { value: 'cement', kn: 'ಸಿಮೆಂಟ್', en: 'Cement' },
    { value: 'steel', kn: 'ಕಬ್ಬಿಣ', en: 'Steel' },
    { value: 'sand', kn: 'ಮರಳು', en: 'Sand' },
    { value: 'bricks_blocks', kn: 'ಇಟ್ಟಿಗೆ', en: 'Bricks' },
    { value: 'transport', kn: 'ಸಾಗಣೆ', en: 'Transport' },
    { value: 'other', kn: 'ಇತರ', en: 'Other' },
  ];

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractorSimple} navItems={navItems}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(198,164,119,0.2)] pb-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-[#C6A477] uppercase">
              {tenantName} · {projects.length}{' '}
              {locale === 'kn' ? 'ಸೈಟ್' : projects.length === 1 ? 'Site' : 'Sites'}
            </p>
            <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {t.simplified.heading}
            </h1>
          </div>
          <Link
            to="/app/contractor"
            className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[rgba(198,164,119,0.45)] bg-[#17181B] px-4 py-2 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
          >
            {t.shells.professionalSwitch}
          </Link>
        </div>

        {/* Prominent Centered Microphone Entry Point (Honest Phase 7 Preview Note) */}
        <div className="flex flex-col items-center justify-center rounded-[8px] border border-[#C6A477] bg-[#17181B] px-5 py-6 text-center">
          <button
            type="button"
            onClick={() => openFlow('voice')}
            aria-label={t.simplified.voiceButtonLabel}
            className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-full border-2 border-[#C6A477] bg-[#C6A477] text-[#101113] transition-transform hover:scale-[1.03]"
          >
            <Mic className="h-9 w-9" aria-hidden="true" />
          </button>
          <p className="mt-3 text-xl font-bold text-[#F1EDE6]">{t.simplified.voiceButtonLabel}</p>
          <p className="mt-1 max-w-sm text-sm text-[#b9babd]">
            {locale === 'kn'
              ? 'ದೊಡ್ಡ ಬಟನ್ ಮತ್ತು ಸಂಖ್ಯಾ ಕೀಪ್ಯಾಡ್ ಮೂಲಕ ಖರ್ಚು, ಪಾವತಿ ಮತ್ತು ಹಾಜರಾತಿ ಈಗಲೇ ದಾಖಲಿಸಿ.'
              : 'Record expenses, money received, and worker attendance right now using big icon taps and the number keypad.'}
          </p>
        </div>

        {/* Clean 2-Column Large Icon Action Grid */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {simpleTiles.map((tile) => (
            <button
              key={tile.key}
              type="button"
              onClick={() => openFlow(tile.key)}
              className="flex min-h-[100px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[8px] border border-[rgba(198,164,119,0.32)] bg-[#17181B] p-4 text-center transition-colors hover:border-[#C6A477] hover:bg-[#242528]"
            >
              <span>{tile.icon}</span>
              <span className="text-base font-bold text-[#F1EDE6] sm:text-lg">{tile.label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => void navigate('/app/contractor/scopelock')}
            className="flex min-h-[100px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[8px] border border-[rgba(198,164,119,0.32)] bg-[#17181B] p-4 text-center transition-colors hover:border-[#C6A477] hover:bg-[#242528]"
          >
            <span>
              <GitBranch className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />
            </span>
            <span className="text-base font-bold text-[#F1EDE6] sm:text-lg">
              {locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ' : 'Work Changes'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void navigate('/app/contractor/profitguard')}
            className="flex min-h-[100px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[8px] border border-[rgba(198,164,119,0.32)] bg-[#17181B] p-4 text-center transition-colors hover:border-[#C6A477] hover:bg-[#242528]"
          >
            <span>
              <Layers className="h-8 w-8 text-[#C6A477]" aria-hidden="true" />
            </span>
            <span className="text-base font-bold text-[#F1EDE6] sm:text-lg">
              {locale === 'kn' ? 'ಲಾಭ-ವೆಚ್ಚ ಎಚ್ಚರಿಕೆ' : 'Profit & Warnings'}
            </span>
          </button>
        </div>
      </div>

      {/* Honest VoiceOS Phase 7 Dialog */}
      <Dialog
        open={flow === 'voice'}
        onClose={() => setFlow(null)}
        title={t.simplified.voicePlannedDialogTitle}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
        footer={
          <div className="flex flex-wrap gap-2">
            <Button size="accessible" onClick={() => openFlow('expense')}>
              {locale === 'kn' ? 'ಖರ್ಚು ಸೇರಿಸಿ' : 'Add Expense Now'}
            </Button>
            <Button size="accessible" variant="secondary" onClick={() => setFlow(null)}>
              {locale === 'kn' ? 'ಸರಿ' : 'Close'}
            </Button>
          </div>
        }
      >
        <p className="text-base leading-relaxed text-[#F1EDE6]">
          {t.simplified.voicePlannedDialogBody}
        </p>
      </Dialog>

      {/* Guided Expense Entry */}
      <Dialog
        open={flow === 'expense'}
        onClose={() => setFlow(null)}
        title={locale === 'kn' ? 'ಖರ್ಚು ಸೇರಿಸಿ' : 'Guided Expense Entry'}
        closeLabel={locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
      >
        {projects.length === 0 ? (
          <p className="text-sm text-[#F1EDE6]">
            {locale === 'kn' ? 'ಮೊದಲು ಸೈಟ್ ಸೇರಿಸಿ.' : 'Register a site in Operations first.'}
          </p>
        ) : confirmReady ? (
          <div className="space-y-4">
            <SurfaceCard elevated>
              <p className="text-base font-semibold text-[#F1EDE6]">
                {projects.find((p) => p.id === effectiveSiteId)?.name}
              </p>
              <p className="text-sm text-[#C6A477]">
                {simpleExpenseQuickCats.find((c) => c.value === selectedExpCat)?.[locale]} ·{' '}
                {payMethod.toUpperCase()}
              </p>
              <p className="mt-2 font-editorial text-3xl font-bold text-[#F1EDE6]">
                <MoneyAmount paise={parseRupeesToPaise(amountDigits) ?? 0} />
              </p>
            </SurfaceCard>
            <div className="grid grid-cols-2 gap-3">
              <Button
                type="button"
                size="accessible"
                variant="secondary"
                leftIcon={<X className="h-5 w-5" aria-hidden="true" />}
                onClick={() => setConfirmReady(false)}
              >
                {locale === 'kn' ? 'ಬದಲಿಸಿ' : 'Fix'}
              </Button>
              <Button
                type="button"
                size="accessible"
                loading={submitting}
                disabled={!isOnline}
                leftIcon={<Check className="h-5 w-5" aria-hidden="true" />}
                onClick={() => void submitSimpleExpense()}
              >
                {locale === 'kn' ? 'ಹೌದು, ಉಳಿಸಿ' : 'Save'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedSiteId(p.id)}
                  className={`min-h-[48px] cursor-pointer rounded-[6px] border px-3 py-2 text-sm font-semibold ${
                    effectiveSiteId === p.id
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#F1EDE6]'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {simpleExpenseQuickCats.map((cat) => (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => setSelectedExpCat(cat.value)}
                  className={`flex min-h-[52px] cursor-pointer items-center justify-center gap-1 rounded-[6px] border px-2 text-sm font-semibold ${
                    selectedExpCat === cat.value
                      ? 'border-[#C6A477] bg-[#242528] text-[#F1EDE6] ring-1 ring-[#C6A477]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#b9babd]'
                  }`}
                >
                  <BrickWall className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                  <span>{cat[locale]}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['cash', 'upi'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayMethod(m)}
                  className={`min-h-[48px] cursor-pointer rounded-[6px] border text-sm font-bold ${
                    payMethod === m
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#F1EDE6]'
                  }`}
                >
                  {m === 'cash' ? (locale === 'kn' ? 'ನಗದು' : 'Cash') : 'UPI'}
                </button>
              ))}
            </div>
            <BigNumericKeypad
              value={amountDigits}
              onChange={setAmountDigits}
              label={locale === 'kn' ? 'ಖರ್ಚಿನ ಮೊತ್ತ (₹)' : 'Expense Amount (₹)'}
              backspaceLabel={locale === 'kn' ? 'ಅಳಿಸಿ' : 'Backspace'}
            />
            <Button
              type="button"
              size="accessible"
              className="w-full"
              disabled={!amountDigits || amountDigits === '0'}
              onClick={() => setConfirmReady(true)}
            >
              {locale === 'kn' ? 'ಮುಂದೆ — ಪರಿಶೀಲಿಸಿ' : 'Review & Confirm'}
            </Button>
          </div>
        )}
      </Dialog>

      {/* Guided Customer Money Received */}
      <Dialog
        open={flow === 'payment'}
        onClose={() => setFlow(null)}
        title={locale === 'kn' ? 'ಗ್ರಾಹಕರಿಂದ ಬಂದ ಹಣ' : 'Record Received Money'}
        closeLabel={locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
      >
        {projects.length === 0 ? (
          <p className="text-sm text-[#F1EDE6]">
            {locale === 'kn' ? 'ಮೊದಲು ಸೈಟ್ ಸೇರಿಸಿ.' : 'Register a site first.'}
          </p>
        ) : confirmReady ? (
          <div className="space-y-4">
            <SurfaceCard elevated>
              <p className="text-base font-semibold text-[#F1EDE6]">
                {projects.find((p) => p.id === effectiveSiteId)?.name}
              </p>
              <p className="mt-2 font-editorial text-3xl font-bold text-[#63c18c]">
                <MoneyAmount paise={parseRupeesToPaise(amountDigits) ?? 0} />
              </p>
            </SurfaceCard>
            <div className="grid grid-cols-2 gap-3">
              <Button size="accessible" variant="secondary" onClick={() => setConfirmReady(false)}>
                {locale === 'kn' ? 'ಬದಲಿಸಿ' : 'Fix'}
              </Button>
              <Button
                size="accessible"
                loading={submitting}
                disabled={!isOnline}
                onClick={() => void submitSimplePayment()}
              >
                {locale === 'kn' ? 'ಹೌದು, ಉಳಿಸಿ' : 'Save'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedSiteId(p.id)}
                  className={`min-h-[48px] cursor-pointer rounded-[6px] border px-3 py-2 text-sm font-semibold ${
                    effectiveSiteId === p.id
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#F1EDE6]'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <BigNumericKeypad
              value={amountDigits}
              onChange={setAmountDigits}
              label={locale === 'kn' ? 'ಬಂದ ಹಣ (₹)' : 'Received Amount (₹)'}
              backspaceLabel={locale === 'kn' ? 'ಅಳಿಸಿ' : 'Backspace'}
            />
            <Button
              type="button"
              size="accessible"
              className="w-full"
              disabled={!amountDigits || amountDigits === '0'}
              onClick={() => setConfirmReady(true)}
            >
              {locale === 'kn' ? 'ಮುಂದೆ — ಪರಿಶೀಲಿಸಿ' : 'Review & Confirm'}
            </Button>
          </div>
        )}
      </Dialog>

      {/* Guided Worker Attendance */}
      <Dialog
        open={flow === 'attendance'}
        onClose={() => setFlow(null)}
        title={locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸಿ' : 'Mark Worker Attendance'}
        closeLabel={locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
      >
        {workers.length === 0 || projects.length === 0 ? (
          <p className="text-sm text-[#F1EDE6]">
            {locale === 'kn'
              ? 'ಮೊದಲು ಸೈಟ್ ಮತ್ತು ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಿ.'
              : 'Add a site and worker in LabourTrack first.'}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedSiteId(p.id)}
                  className={`min-h-[48px] cursor-pointer rounded-[6px] border px-3 py-2 text-sm font-semibold ${
                    effectiveSiteId === p.id
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#F1EDE6]'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {workers.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedWorkerId(w.id)}
                  className={`min-h-[52px] cursor-pointer rounded-[6px] border px-3 py-2 text-left text-sm font-semibold ${
                    effectiveWorkerId === w.id
                      ? 'border-[#C6A477] bg-[#242528] text-[#F1EDE6] ring-1 ring-[#C6A477]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#b9babd]'
                  }`}
                >
                  {w.displayName} · <MoneyAmount paise={w.dailyRatePaise} />
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'present', kn: 'ಪೂರ್ಣ ದಿನ', en: 'Present' },
                  { id: 'half_day', kn: 'ಅರ್ಧ ದಿನ', en: 'Half Day' },
                  { id: 'absent', kn: 'ಗೈರು', en: 'Absent' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAttStatus(opt.id)}
                  className={`min-h-[56px] cursor-pointer rounded-[6px] border text-sm font-bold ${
                    attStatus === opt.id
                      ? 'border-[#C6A477] bg-[#C6A477] text-[#101113]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#F1EDE6]'
                  }`}
                >
                  {opt[locale]}
                </button>
              ))}
            </div>
            <Button
              type="button"
              size="accessible"
              className="w-full"
              loading={submitting}
              disabled={!isOnline}
              onClick={() => void submitSimpleAttendance()}
            >
              {locale === 'kn' ? 'ಹೌದು, ಹಾಜರಾತಿ ಉಳಿಸಿ' : 'Save Attendance'}
            </Button>
          </div>
        )}
      </Dialog>

      {/* Worker Wage Balances & Quick Payout */}
      <Dialog
        open={flow === 'wages'}
        onClose={() => setFlow(null)}
        title={locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಬಾಕಿ ಮತ್ತು ಪಾವತಿ' : 'Worker Wages & Payout'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        {workers.length === 0 ? (
          <p className="text-sm text-[#F1EDE6]">
            {locale === 'kn' ? 'ಇನ್ನೂ ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಿಲ್ಲ.' : 'No workers added yet.'}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2">
              {workers.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedWorkerId(w.id)}
                  className={`flex min-h-[52px] cursor-pointer items-center justify-between rounded-[6px] border px-3 py-2 text-sm font-semibold ${
                    effectiveWorkerId === w.id
                      ? 'border-[#C6A477] bg-[#242528] text-[#F1EDE6] ring-1 ring-[#C6A477]'
                      : 'border-[rgba(241,237,230,0.2)] bg-[#101113] text-[#b9babd]'
                  }`}
                >
                  <span>{w.displayName}</span>
                  <span className="text-[#C68B3C]">
                    {locale === 'kn' ? 'ಬಾಕಿ: ' : 'Due: '}
                    <MoneyAmount paise={w.wageSummary.outstandingWagesPaise} />
                  </span>
                </button>
              ))}
            </div>
            <BigNumericKeypad
              value={amountDigits}
              onChange={setAmountDigits}
              label={locale === 'kn' ? 'ಕೊಟ್ಟ ಹಣ (₹)' : 'Payout Amount (₹)'}
              backspaceLabel={locale === 'kn' ? 'ಅಳಿಸಿ' : 'Backspace'}
            />
            <Button
              type="button"
              size="accessible"
              className="w-full"
              loading={submitting}
              disabled={!amountDigits || amountDigits === '0' || !isOnline}
              onClick={() => void submitSimpleWagePay()}
            >
              {locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ ಉಳಿಸಿ' : 'Save Wage Payout'}
            </Button>
          </div>
        )}
      </Dialog>

      {/* Sites Quick View */}
      <Dialog
        open={flow === 'sites'}
        onClose={() => setFlow(null)}
        title={locale === 'kn' ? 'ನನ್ನ ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು' : 'My Construction Sites'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        {projects.length === 0 ? (
          <p className="text-sm text-[#F1EDE6]">
            {locale === 'kn' ? 'ಇನ್ನೂ ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳಿಲ್ಲ.' : 'No active sites yet.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {projects.map((p) => (
              <li key={p.id}>
                <Link
                  to={`/app/contractor/projects/${p.id}`}
                  className="flex min-h-[56px] items-center justify-between rounded-[6px] border border-[rgba(198,164,119,0.3)] bg-[#101113] px-4 py-3 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
                >
                  <span>
                    {p.name} ({p.city})
                  </span>
                  {typeof p.outstandingCustomerBalancePaise === 'number' ? (
                    <span className="text-[#C6A477]">
                      <MoneyAmount paise={p.outstandingCustomerBalancePaise} />
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Dialog>

      {/* Listen to Accounts Summary */}
      <Dialog
        open={flow === 'accounts'}
        onClose={() => setFlow(null)}
        title={t.simplified.actions.listenAccounts.title}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        <div className="space-y-3 text-base text-[#F1EDE6]">
          <p className="text-xs text-[#929395]">
            {locale === 'kn'
              ? 'ಧ್ವನಿ ಓದುವಿಕೆ ಮುಂದಿನ ನವೀಕರಣದಲ್ಲಿ ಸೇರುತ್ತದೆ; ಈಗ ನಿಖರ ಲೆಕ್ಕವನ್ನು ಇಲ್ಲಿ ನೋಡಿ:'
              : 'Spoken Kannada audio playback arrives in a future update; live account summary:'}
          </p>
          <p>
            {locale === 'kn' ? 'ಒಟ್ಟು ಬಂದ ಹಣ: ' : 'Money received: '}
            <strong className="text-[#63c18c]">
              <MoneyAmount paise={summary.paymentsReceivedPaise} />
            </strong>
          </p>
          <p>
            {locale === 'kn' ? 'ಒಟ್ಟು ಖರ್ಚು: ' : 'Total expenses: '}
            <strong>
              <MoneyAmount paise={summary.expensesIncurredPaise} />
            </strong>
          </p>
          <p>
            {locale === 'kn' ? 'ಗ್ರಾಹಕರಿಂದ ಬಾಕಿ: ' : 'Homeowner balance: '}
            <strong className="text-[#C6A477]">
              <MoneyAmount paise={summary.outstandingCustomerBalancePaise} />
            </strong>
          </p>
          <p>
            {locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಬಾಕಿ ಕೂಲಿ: ' : 'Worker wages due: '}
            <strong className="text-[#C68B3C]">
              <MoneyAmount paise={summary.outstandingWagesPaise} />
            </strong>
          </p>
        </div>
      </Dialog>
    </AuthenticatedShell>
  );
}
