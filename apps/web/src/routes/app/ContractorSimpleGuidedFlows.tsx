import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  BrickWall,
  Building2,
  Check,
  Delete,
  FileSpreadsheet,
  GitBranch,
  Hammer,
  HardHat,
  IndianRupee,
  Layers,
  Megaphone,
  Mic,
  UserCheck,
  Users,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import { Button, Dialog, MoneyAmount, SurfaceCard, useToast } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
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
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { useContractorNavItems } from './ContractorNav.js';

type ActiveSimpleFlow =
  | null
  | 'voice'
  | 'expense'
  | 'payment'
  | 'sites'
  | 'attendance'
  | 'wages'
  | 'accounts'
  | 'photos'
  | 'warranty';

type SimpleCategory = null | 'projects' | 'workers' | 'money' | 'customers';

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
      <div className="rounded-[8px] border-2 border-[var(--gh-accent)] bg-[var(--gh-bg)] px-4 py-3 text-right">
        <p className="text-left text-xs font-semibold text-[var(--gh-accent)] uppercase">{label}</p>
        <p
          aria-live="polite"
          className="mt-1 font-editorial text-3xl font-bold tabular-nums text-[var(--gh-ink)]"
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
            className="flex min-h-[56px] cursor-pointer items-center justify-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-xl font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)] hover:bg-[var(--gh-bg-soft)]"
          >
            {k}
          </button>
        ))}
        <button
          type="button"
          aria-label={backspaceLabel}
          onClick={() => onChange(value.slice(0, -1))}
          className="flex min-h-[56px] cursor-pointer items-center justify-center rounded-[6px] border border-[rgba(181,75,75,0.5)] bg-[var(--gh-surface)] text-[var(--gh-danger)] hover:bg-[var(--gh-bg-soft)]"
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
  const [activeCategory, setActiveCategory] = useState<SimpleCategory>(null);
  const [selectedSiteId, setSelectedSiteId] = useState(projects[0]?.id ?? '');
  const [selectedExpCat, setSelectedExpCat] = useState('cement');
  const [amountDigits, setAmountDigits] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'upi'>('cash');
  const [selectedWorkerId, setSelectedWorkerId] = useState(workers[0]?.id ?? '');
  const [attStatus, setAttStatus] = useState<'present' | 'half_day' | 'absent'>('present');
  const [confirmReady, setConfirmReady] = useState(false);
  const [flowMutationId, setFlowMutationId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [warrantyDesc, setWarrantyDesc] = useState('');

  const effectiveSiteId = selectedSiteId || projects[0]?.id || '';
  const effectiveWorkerId = selectedWorkerId || workers[0]?.id || '';

  function openFlow(next: ActiveSimpleFlow) {
    setActiveCategory(null);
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
        title: 'Select site and amount',
        titleKn: 'ಸೈಟ್ ಮತ್ತು ಮೊತ್ತವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ',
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
        title: 'Expense saved',
        titleKn: 'ಖರ್ಚು ಉಳಿಸಲಾಗಿದೆ!',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to save expense', 'ಖರ್ಚು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ'),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitSimpleWarranty() {
    const costPaise = parseRupeesToPaise(amountDigits || '0');
    if (!effectiveSiteId || costPaise === null || costPaise < 0) {
      pushToast({
        title: 'Select site and valid cost',
        titleKn: 'ಸೈಟ್ ಮತ್ತು ಸರಿಯಾದ ವೆಚ್ಚವನ್ನು ನಮೂದಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/projects/${effectiveSiteId}/warranty-defects`,
        z.object({ record: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            recordKind: 'contractor_defect_correction',
            description:
              warrantyDesc.trim() ||
              (locale === 'kn' ? 'ಸೈಟ್ ದೋಷ ಸರಿಪಡಿಸುವಿಕೆ' : 'Site defect rectification'),
            contractorCostPaise: costPaise,
            customerChargePaise: 0,
            recordedDate: todayIsoIst(),
            paymentMethod: 'cash',
            confirmedByUser: true,
            clientMutationId: flowMutationId || createMutationId(),
          },
        },
      );
      pushToast({
        title: 'Warranty / defect record saved',
        titleKn: 'ವಾರಂಟಿ / ದೋಷ ದಾಖಲೆ ಉಳಿಸಲಾಗಿದೆ!',
        tone: 'verified',
      });
      setWarrantyDesc('');
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to save warranty record',
          'ವಾರಂಟಿ ದಾಖಲೆ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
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
        title: 'Select site and amount',
        titleKn: 'ಸೈಟ್ ಮತ್ತು ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ',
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
        title: 'Payment recorded',
        titleKn: 'ಬಂದ ಹಣ ಉಳಿಸಲಾಗಿದೆ!',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to save payment', 'ಪಾವತಿ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ'),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitSimpleAttendance() {
    if (!effectiveSiteId || !effectiveWorkerId) {
      pushToast({
        title: 'Select site and worker',
        titleKn: 'ಸೈಟ್ ಮತ್ತು ಕೆಲಸಗಾರರನ್ನು ಆಯ್ಕೆ ಮಾಡಿ',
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
        title: 'Attendance saved',
        titleKn: 'ಹಾಜರಾತಿ ದಾಖಲಾಗಿದೆ!',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to save attendance', 'ಹಾಜರಾತಿ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ'),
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
        title: 'Select worker and rupee amount',
        titleKn: 'ಕಾರ್ಮಿಕರು ಮತ್ತು ಮೊತ್ತವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ',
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
        title: 'Wage payout saved',
        titleKn: 'ಕೂಲಿ ಪಾವತಿ ಉಳಿಸಲಾಗಿದೆ!',
        tone: 'verified',
      });
      setFlow(null);
      await onMutated();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to record wage payout',
          'ಕೂಲಿ ಪಾವತಿ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const primaryCategories = [
    {
      key: 'projects' as const,
      label: locale === 'kn' ? 'ಯೋಜನೆಗಳು' : 'Projects',
      hint: locale === 'kn' ? 'ಸೈಟ್, ಪ್ರಗತಿ, ಬದಲಾವಣೆ' : 'Sites, updates & changes',
      icon: <Building2 className="h-9 w-9 text-[var(--gh-accent)]" aria-hidden="true" />,
    },
    {
      key: 'workers' as const,
      label: locale === 'kn' ? 'ಕಾರ್ಮಿಕರು' : 'Workers',
      hint: locale === 'kn' ? 'ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ' : 'Attendance & daily wages',
      icon: <HardHat className="h-9 w-9 text-[var(--gh-accent)]" aria-hidden="true" />,
    },
    {
      key: 'money' as const,
      label: locale === 'kn' ? 'ಹಣ' : 'Money',
      hint: locale === 'kn' ? 'ಖರ್ಚು, ಬಂದ ಹಣ, ಲೆಕ್ಕ' : 'Expenses, receipts & summary',
      icon: <IndianRupee className="h-9 w-9 text-[var(--gh-accent)]" aria-hidden="true" />,
    },
    {
      key: 'customers' as const,
      label: locale === 'kn' ? 'ಗ್ರಾಹಕರು' : 'Customers',
      hint: locale === 'kn' ? 'ಕೊಟೇಷನ್, ಆಹ್ವಾನ, ವಿಚಾರಣೆ' : 'Quotes, invites & enquiries',
      icon: <Users className="h-9 w-9 text-[var(--gh-accent)]" aria-hidden="true" />,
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
        <ContextualPageHeader
          eyebrow={`${tenantName} · ${projects.length} ${locale === 'kn' ? 'ಸೈಟ್' : projects.length === 1 ? 'Site' : 'Sites'}`}
          title={t.simplified.heading}
          subtitle={
            locale === 'kn'
              ? 'ದೈನಂದಿನ ಹಾಜರಾತಿ, ಖರ್ಚು ಮತ್ತು ಪಾವತಿಗಳ ಸರಳ ಮಾರ್ಗದರ್ಶಿ.'
              : 'Calm, guided daily site operations with voice and quick-touch actions.'
          }
          imageSrc="/images/sunlit/site-construction.webp"
          actions={
            <Link
              to="/app/contractor"
              className="inline-flex min-h-[48px] items-center rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] backdrop-blur-sm hover:border-[var(--gh-accent)]"
            >
              {t.shells.professionalSwitch}
            </Link>
          }
        />

        {/* Calm Daily Business Summary Strip + Spoken Read-Back Entry */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)]/80 px-4 py-3.5 backdrop-blur-md">
          <div className="flex flex-wrap gap-5 text-sm">
            <div>
              <p className="text-xs text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಬಂದ ಹಣ' : 'Received'}</p>
              <p className="font-editorial text-xl font-bold text-[#1E6B47]">
                <MoneyAmount paise={summary.paymentsReceivedPaise} />
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಖರ್ಚು' : 'Expenses'}</p>
              <p className="font-editorial text-xl font-bold text-[var(--gh-ink)]">
                <MoneyAmount paise={summary.expensesIncurredPaise} />
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಬಾಕಿ ಕೂಲಿ' : 'Wages Due'}</p>
              <p className="font-editorial text-xl font-bold text-[#8C5610]">
                <MoneyAmount paise={summary.outstandingWagesPaise} />
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="accessible"
            onClick={() => openFlow('accounts')}
            leftIcon={<Volume2 className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />}
          >
            {t.simplified.actions.listenAccounts.title}
          </Button>
        </div>

        {/* Single Prominent Centered VoiceOS Entry Point */}
        <div className="flex flex-col items-center justify-center rounded-[8px] border border-[var(--gh-accent)] bg-[var(--gh-surface)]/80 px-5 py-6 text-center backdrop-blur-md">
          <button
            type="button"
            onClick={() => void navigate('/app/contractor/voice')}
            aria-label={t.simplified.voiceButtonLabel}
            className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-full border-2 border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)] transition-transform hover:scale-[1.03]"
          >
            <Mic className="h-9 w-9" aria-hidden="true" />
          </button>
          <p className="mt-3 text-xl font-bold text-[var(--gh-ink)]">{t.simplified.voiceButtonLabel}</p>
          <p className="mt-1 max-w-sm text-sm text-[var(--gh-ink-soft)]">
            {locale === 'kn'
              ? 'ಕೆಳಗಿನ 4 ಮುಖ್ಯ ವಿಭಾಗಗಳಲ್ಲಿ ಒಂದನ್ನು ಒತ್ತಿ ಅಥವಾ ಮಾತನಾಡಿ ದಾಖಲಿಸಿ.'
              : 'Tap speak or pick one of the four clear categories below.'}
          </p>
        </div>

        {/* Clean 2x2 Grid of Strictly 4 Primary Categories */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {primaryCategories.map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => setActiveCategory(cat.key)}
              className="flex min-h-[124px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[8px] border border-[rgba(198,164,119,0.36)] bg-[var(--gh-surface)] p-4 text-center transition-colors hover:border-[var(--gh-accent)] hover:bg-[var(--gh-bg-soft)]"
            >
              <span>{cat.icon}</span>
              <span className="text-lg font-bold text-[var(--gh-ink)] sm:text-xl">{cat.label}</span>
              <span className="text-xs text-[var(--gh-ink-muted)]">{cat.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Category Contextual Sheets (Progressive Disclosure — 1 Tap Into Action) */}
      <Dialog
        open={activeCategory === 'projects'}
        onClose={() => setActiveCategory(null)}
        title={locale === 'kn' ? 'ಯೋಜನೆಗಳು ಮತ್ತು ಸೈಟ್ ಕೆಲಸ' : 'Projects & Site Work'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={() => openFlow('sites')}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <Building2 className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>
              {locale === 'kn' ? 'ನನ್ನ ಸೈಟ್‌ಗಳು ಮತ್ತು ವರದಿ ಪ್ರಕಟಿಸಿ' : 'My Sites & Progress Updates'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveCategory(null);
              void navigate('/app/contractor/scopelock');
            }}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <GitBranch className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ (ScopeLock)' : 'Work Changes (ScopeLock)'}</span>
          </button>
          <button
            type="button"
            onClick={() => openFlow('warranty')}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <Hammer className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? 'ವಾರಂಟಿ / ದೋಷ ದುರಸ್ತಿ ದಾಖಲಿಸಿ (₹0 ಗ್ರಾಹಕ ಶುಲ್ಕ)'
                : 'Record Warranty / Defect Repair (₹0 Customer Charge)'}
            </span>
          </button>
        </div>
      </Dialog>

      <Dialog
        open={activeCategory === 'workers'}
        onClose={() => setActiveCategory(null)}
        title={locale === 'kn' ? 'ಕಾರ್ಮಿಕರು ಮತ್ತು ಕೂಲಿ' : 'Workers & Daily Wages'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={() => openFlow('attendance')}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <Hammer className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸಿ' : 'Mark Today Attendance'}</span>
          </button>
          <button
            type="button"
            onClick={() => openFlow('wages')}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <HardHat className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಕೂಲಿ ಪಾವತಿ ಮಾಡಿ' : 'Pay Worker Wages'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveCategory(null);
              void navigate('/app/contractor/labour');
            }}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <Users className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಪಟ್ಟಿ' : 'Workers Directory'}</span>
          </button>
        </div>
      </Dialog>

      <Dialog
        open={activeCategory === 'money'}
        onClose={() => setActiveCategory(null)}
        title={locale === 'kn' ? 'ಹಣ, ಖರ್ಚು ಮತ್ತು ಪಾವತಿ' : 'Money, Expenses & Receipts'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={() => openFlow('expense')}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-accent)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
          >
            <Wallet className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{t.simplified.actions.expenses.title}</span>
          </button>
          <button
            type="button"
            onClick={() => openFlow('payment')}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <IndianRupee className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{t.simplified.actions.payments.title}</span>
          </button>
          <button
            type="button"
            onClick={() => openFlow('accounts')}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <Volume2 className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{t.simplified.actions.listenAccounts.title}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveCategory(null);
              void navigate('/app/contractor/profitguard');
            }}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <Layers className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಲಾಭ-ವೆಚ್ಚ ಎಚ್ಚರಿಕೆ' : 'Profit & Warnings'}</span>
          </button>
        </div>
      </Dialog>

      <Dialog
        open={activeCategory === 'customers'}
        onClose={() => setActiveCategory(null)}
        title={locale === 'kn' ? 'ಗ್ರಾಹಕರು, ಕೊಟೇಷನ್ ಮತ್ತು ವಿಚಾರಣೆ' : 'Customers, Quotes & Enquiries'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveCategory(null);
              void navigate('/app/contractor/customers');
            }}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <UserCheck className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>
              {locale === 'kn' ? 'ಗ್ರಾಹಕರ ಪಟ್ಟಿ ಮತ್ತು ಆಹ್ವಾನ' : 'Customers & Invite Homeowner'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveCategory(null);
              void navigate('/app/contractor/quotes');
            }}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <FileSpreadsheet className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಕೊಟೇಷನ್ ಮತ್ತು ಒಪ್ಪಂದ' : 'Quotations & Agreements'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveCategory(null);
              void navigate('/app/contractor/leads');
            }}
            className="flex min-h-[58px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-left text-base font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <Megaphone className="h-6 w-6 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
            <span>
              {locale === 'kn' ? 'ಹೊಸ ವಿಚಾರಣೆಗಳು ಮತ್ತು ವ್ಯಾಪಾರ ಪುಟ' : 'Enquiries & Business Page'}
            </span>
          </button>
        </div>
      </Dialog>

      {/* VoiceOS is routed directly to /app/contractor/voice */}

      {/* Guided Expense Entry */}
      <Dialog
        open={flow === 'expense'}
        onClose={() => setFlow(null)}
        title={locale === 'kn' ? 'ಖರ್ಚು ಸೇರಿಸಿ' : 'Guided Expense Entry'}
        closeLabel={locale === 'kn' ? 'ರದ್ದು' : 'Cancel'}
      >
        {projects.length === 0 ? (
          <p className="text-sm text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಮೊದಲು ಸೈಟ್ ಸೇರಿಸಿ.' : 'Register a site in Operations first.'}
          </p>
        ) : confirmReady ? (
          <div className="space-y-4">
            <SurfaceCard elevated>
              <p className="text-base font-semibold text-[var(--gh-ink)]">
                {projects.find((p) => p.id === effectiveSiteId)?.name}
              </p>
              <p className="text-sm text-[var(--gh-accent)]">
                {simpleExpenseQuickCats.find((c) => c.value === selectedExpCat)?.[locale]} ·{' '}
                {payMethod.toUpperCase()}
              </p>
              <p className="mt-2 font-editorial text-3xl font-bold text-[var(--gh-ink)]">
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink)]'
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-surface)] text-[var(--gh-ink)] ring-1 ring-[#C6A477]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink-soft)]'
                  }`}
                >
                  <BrickWall className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink)]'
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
          <p className="text-sm text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಮೊದಲು ಸೈಟ್ ಸೇರಿಸಿ.' : 'Register a site first.'}
          </p>
        ) : confirmReady ? (
          <div className="space-y-4">
            <SurfaceCard elevated>
              <p className="text-base font-semibold text-[var(--gh-ink)]">
                {projects.find((p) => p.id === effectiveSiteId)?.name}
              </p>
              <p className="mt-2 font-editorial text-3xl font-bold text-[#1E6B47]">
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink)]'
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
          <p className="text-sm text-[var(--gh-ink)]">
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink)]'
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-surface)] text-[var(--gh-ink)] ring-1 ring-[#C6A477]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink-soft)]'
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink)]'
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
          <p className="text-sm text-[var(--gh-ink)]">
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
                      ? 'border-[var(--gh-accent)] bg-[var(--gh-surface)] text-[var(--gh-ink)] ring-1 ring-[#C6A477]'
                      : 'border-[var(--gh-hairline)] bg-[var(--gh-bg)] text-[var(--gh-ink-soft)]'
                  }`}
                >
                  <span>{w.displayName}</span>
                  <span className="text-[#8C5610]">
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
          <p className="text-sm text-[var(--gh-ink)]">
            {locale === 'kn' ? 'ಇನ್ನೂ ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳಿಲ್ಲ.' : 'No active sites yet.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {projects.map((p) => (
              <li key={p.id}>
                <Link
                  to={`/app/contractor/projects/${p.id}`}
                  className="flex min-h-[56px] items-center justify-between rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-4 py-3 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                >
                  <span>
                    {p.name} ({p.city})
                  </span>
                  {typeof p.outstandingCustomerBalancePaise === 'number' ? (
                    <span className="text-[var(--gh-accent)]">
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
        <div className="space-y-3 text-base text-[var(--gh-ink)]">
          <p className="text-xs text-[var(--gh-ink-muted)]">
            {locale === 'kn'
              ? 'ಧ್ವನಿ ಓದುವಿಕೆ ಮುಂದಿನ ನವೀಕರಣದಲ್ಲಿ ಸೇರುತ್ತದೆ; ಈಗ ನಿಖರ ಲೆಕ್ಕವನ್ನು ಇಲ್ಲಿ ನೋಡಿ:'
              : 'Spoken Kannada audio playback arrives in a future update; live account summary:'}
          </p>
          <p>
            {locale === 'kn' ? 'ಒಟ್ಟು ಬಂದ ಹಣ: ' : 'Money received: '}
            <strong className="text-[#1E6B47]">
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
            <strong className="text-[var(--gh-accent)]">
              <MoneyAmount paise={summary.outstandingCustomerBalancePaise} />
            </strong>
          </p>
          <p>
            {locale === 'kn' ? 'ಕಾರ್ಮಿಕರ ಬಾಕಿ ಕೂಲಿ: ' : 'Worker wages due: '}
            <strong className="text-[#8C5610]">
              <MoneyAmount paise={summary.outstandingWagesPaise} />
            </strong>
          </p>
        </div>
      </Dialog>

      {/* Guided Warranty / Defect Correction Flow */}
      <Dialog
        open={flow === 'warranty'}
        onClose={() => setFlow(null)}
        title={locale === 'kn' ? 'ವಾರಂಟಿ / ದೋಷ ದುರಸ್ತಿ ದಾಖಲಿಸಿ' : 'Record Warranty / Defect Correction'}
        closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {projects.slice(0, 4).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedSiteId(p.id)}
                className={`min-h-[48px] cursor-pointer rounded-[6px] border px-3 py-2 text-left text-sm font-semibold ${
                  effectiveSiteId === p.id
                    ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                    : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] text-[var(--gh-ink)]'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={warrantyDesc}
            onChange={(e) => setWarrantyDesc(e.target.value)}
            placeholder={locale === 'kn' ? 'ದೋಷದ ವಿವರ (ಐಚ್ಛಿಕ)' : 'Defect description (optional)'}
            className="min-h-[48px] w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-2 text-sm text-[var(--gh-ink)]"
          />
          <BigNumericKeypad
            value={amountDigits}
            onChange={setAmountDigits}
            label={locale === 'kn' ? 'ದುರಸ್ತಿ ವೆಚ್ಚ (₹)' : 'Rectification Cost (₹)'}
            backspaceLabel={locale === 'kn' ? 'ಅಳಿಸಿ' : 'Backspace'}
          />
          <p className="text-xs text-[var(--gh-ink-muted)]">
            {locale === 'kn'
              ? 'ಗ್ರಾಹಕ ಶುಲ್ಕ: ₹0 (ಗುತ್ತಿಗೆದಾರರ ವಾರಂಟಿ/ದೋಷ ಜವಾಬ್ದಾರಿ)'
              : 'Customer charge: ₹0 (contractor warranty/defect responsibility)'}
          </p>
          <Button
            type="button"
            fullWidth
            loading={submitting}
            onClick={() => void submitSimpleWarranty()}
          >
            <Check className="h-5 w-5" aria-hidden="true" />
            {locale === 'kn' ? 'ದೃಢೀಕರಿಸಿ ಉಳಿಸಿ' : 'Confirm & Save'}
          </Button>
        </div>
      </Dialog>
    </AuthenticatedShell>
  );
}
