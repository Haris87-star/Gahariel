import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Check,
  Copy,
  HardHat,
  Home,
  MessageCircle,
  Package,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { Button, Drawer, InputField, SelectField, StatusIndicator } from '@gahariel/ui';
import {
  CONSTRUCTION_TRADE_CATALOG,
  formatIndianPhoneDisplay,
  formatTradeLabel,
  normalizePhoneToE164,
  toWhatsAppDigits,
  type ConstructionTradeCode,
  type Locale,
} from '@gahariel/schemas';
import { z } from 'zod';
import { localizeApiError } from '../i18n/errorMessages.js';
import { humanizeRole } from '../i18n/statusLabels.js';
import { apiRequest, clearApiCache, setSessionInviteUrl } from '../lib/apiClient.js';

export type InvitableTeamRole =
  | 'supervisor_engineer'
  | 'customer'
  | 'worker_subcontractor'
  | 'supplier'
  | 'contractor_manager';

export interface InviteSiteOption {
  id: string;
  code: string;
  name: string;
}

export interface CreatedInviteSummary {
  id: string;
  roleCode: string;
  projectId: string | null;
  projectName: string | null;
  recipientName: string | null;
  tradeCode?: string | null | undefined;
  tradeCustomLabel?: string | null | undefined;
  targetEmail: string | null;
  targetPhone: string | null;
  expiresAt: string;
  invitePath: string;
  inviteUrl: string;
}

const createInvitationResponseSchema = z.object({
  id: z.string(),
  roleCode: z.string(),
  projectId: z.string().nullable().optional(),
  projectName: z.string().nullable().optional(),
  recipientName: z.string().nullable().optional(),
  tradeCode: z.string().nullable().optional(),
  tradeCustomLabel: z.string().nullable().optional(),
  targetEmail: z.string().nullable(),
  targetPhone: z.string().nullable().optional(),
  expiresAt: z.string(),
  invitePath: z.string(),
  inviteToken: z.string(),
});

export const INVITE_ROLE_OPTIONS: ReadonlyArray<{
  code: InvitableTeamRole;
  titleEn: string;
  titleKn: string;
  descEn: string;
  descKn: string;
  Icon: typeof ShieldCheck;
}> = [
  {
    code: 'supervisor_engineer',
    titleEn: 'Site Supervisor',
    titleKn: 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕ',
    descEn: 'Daily progress logs, site photos, and crew attendance',
    descKn: 'ದೈನಂದಿನ ಕೆಲಸ, ಫೋಟೋ ಮತ್ತು ಹಾಜರಾತಿ',
    Icon: ShieldCheck,
  },
  {
    code: 'customer',
    titleEn: 'Customer / Homeowner',
    titleKn: 'ಗ್ರಾಹಕ / ಮನೆ ಮಾಲೀಕ',
    descEn: 'Live build progress, approvals, and payment schedule',
    descKn: 'ಮನೆ ಪ್ರಗತಿ, ಅನುಮೋದನೆ ಮತ್ತು ಪಾವತಿ ವಿವರ',
    Icon: Home,
  },
  {
    code: 'worker_subcontractor',
    titleEn: 'Worker / Crew',
    titleKn: 'ಕಾರ್ಮಿಕ / ತಂಡ',
    descEn: 'Check assigned shifts, days worked, and wage settlements',
    descKn: 'ಶಿಫ್ಟ್, ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ಲೆಕ್ಕ ನೋಡಲು',
    Icon: HardHat,
  },
  {
    code: 'supplier',
    titleEn: 'Material Supplier',
    titleKn: 'ಸಾಮಗ್ರಿ ಪೂರೈಕೆದಾರ',
    descEn: 'Purchase orders and delivery challan uploads',
    descKn: 'ಖರೀದಿ ಆದೇಶ ಮತ್ತು ಚಲನ್ ಅಪ್‌ಲೋಡ್',
    Icon: Package,
  },
  {
    code: 'contractor_manager',
    titleEn: 'Operations Manager',
    titleKn: 'ಕಾರ್ಯಾಚರಣೆ ವ್ಯವಸ್ಥಾಪಕ',
    descEn: 'Full operations, quotes, sites, and team management',
    descKn: 'ಎಲ್ಲಾ ಸೈಟ್, ಕೊಟೇಷನ್ ಮತ್ತು ತಂಡದ ನಿರ್ವಹಣೆ',
    Icon: Briefcase,
  },
];

export function buildInviteWhatsAppHref(params: {
  businessName: string;
  roleCode: string;
  tradeCode?: string | null | undefined;
  tradeCustomLabel?: string | null | undefined;
  projectName?: string | null | undefined;
  targetPhone?: string | null | undefined;
  inviteUrl: string;
  locale: Locale;
}): string {
  const roleLabel = humanizeRole(params.roleCode, params.locale);
  const tradeLabel =
    params.roleCode === 'worker_subcontractor' && params.tradeCode
      ? formatTradeLabel(params.tradeCode, params.tradeCustomLabel, params.locale)
      : '';
  const roleWithTrade = tradeLabel ? `${roleLabel} — ${tradeLabel}` : roleLabel;
  const siteLine = params.projectName
    ? params.locale === 'kn'
      ? `ಸೈಟ್: ${params.projectName}`
      : `Site: ${params.projectName}`
    : '';
  const lines =
    params.locale === 'kn'
      ? [
          `${params.businessName} (${roleWithTrade}) ಗಾಗಿ Gahariel ಆಹ್ವಾನ:`,
          ...(siteLine ? [siteLine] : []),
          `ಸೇರಲು ಈ ಲಿಂಕ್ ತೆರೆಯಿರಿ: ${params.inviteUrl}`,
        ]
      : [
          `Join ${params.businessName} on Gahariel as ${roleWithTrade}.`,
          ...(siteLine ? [siteLine] : []),
          `Tap this link to get started: ${params.inviteUrl}`,
        ];
  const digits = params.targetPhone ? toWhatsAppDigits(params.targetPhone) : '';
  return digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`
    : `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function InviteMemberDrawer({
  open,
  onClose,
  projects,
  defaultProjectId = '',
  lockProject = false,
  tenantId,
  businessName,
  csrfToken,
  locale,
  isOnline,
  onInvited,
}: {
  open: boolean;
  onClose: () => void;
  projects: readonly InviteSiteOption[];
  defaultProjectId?: string | undefined;
  lockProject?: boolean | undefined;
  tenantId?: string | undefined;
  businessName: string;
  csrfToken: string | null;
  locale: Locale;
  isOnline: boolean;
  onInvited?: ((created: CreatedInviteSummary) => void) | undefined;
}) {
  const [roleCode, setRoleCode] = useState<InvitableTeamRole>('supervisor_engineer');
  const [projectId, setProjectId] = useState<string>(defaultProjectId);
  const [tradeCode, setTradeCode] = useState<ConstructionTradeCode | ''>('');
  const [tradeCustomLabel, setTradeCustomLabel] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [targetPhone, setTargetPhone] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteSummary | null>(null);
  const [copied, setCopied] = useState(false);

  const wasOpenRef = useRef(false);

  const siteRequired =
    roleCode === 'supervisor_engineer' ||
    roleCode === 'customer' ||
    roleCode === 'worker_subcontractor';

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setProjectId(defaultProjectId || projects[0]?.id || '');
    setTradeCode('');
    setTradeCustomLabel('');
    setRecipientName('');
    setTargetPhone('');
    setTargetEmail('');
    setError(null);
    setCreatedInvite(null);
    setCopied(false);
  }, [open, defaultProjectId, projects]);

  useEffect(() => {
    if (open && !createdInvite && siteRequired && !projectId && projects[0]) {
      setProjectId(projects[0].id);
    }
  }, [open, createdInvite, siteRequired, projectId, projects]);

  const selectedProject = projects.find((p) => p.id === projectId) ?? null;
  const missingRequiredSite = siteRequired && !projectId;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (missingRequiredSite) {
      setError(
        locale === 'kn'
          ? 'ಈ ಪಾತ್ರಕ್ಕೆ ಮೊದಲು ಸೈಟ್ ಆಯ್ಕೆ ಮಾಡಿ (ಸೈಟ್ ಇಲ್ಲದಿದ್ದರೆ ಮೊದಲು ಸೈಟ್ ರಚಿಸಿ).'
          : 'Please create or select a site for this role so the user connects straight to their project.',
      );
      return;
    }

    let normalizedPhone: string | undefined;
    if (targetPhone.trim()) {
      const parsed = normalizePhoneToE164(targetPhone);
      if (!parsed) {
        setError(
          locale === 'kn'
            ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಭಾರತೀಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (+91).'
            : 'Enter a valid 10-digit Indian mobile number (+91).',
        );
        return;
      }
      normalizedPhone = parsed;
    }

    setSubmitting(true);
    try {
      const selectedTrade = roleCode === 'worker_subcontractor' && tradeCode ? tradeCode : undefined;
      const customTradeText =
        selectedTrade === 'other' && tradeCustomLabel.trim()
          ? tradeCustomLabel.trim()
          : undefined;
      const res = await apiRequest('/api/v1/tenants/invitations', createInvitationResponseSchema, {
        method: 'POST',
        body: {
          roleCode,
          ...(projectId ? { projectId } : {}),
          ...(selectedTrade ? { tradeCode: selectedTrade } : {}),
          ...(customTradeText ? { tradeCustomLabel: customTradeText } : {}),
          ...(recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
          ...(normalizedPhone ? { targetPhone: normalizedPhone } : {}),
          ...(targetEmail.trim() ? { targetEmail: targetEmail.trim() } : {}),
          expiresInHours: 72,
        },
        csrfToken,
      });

      clearApiCache();
      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : 'https://gahariel.gahariel-api.workers.dev';
      const inviteUrl = `${origin}${res.data.invitePath}`;

      if (tenantId) {
        setSessionInviteUrl(tenantId, res.data.id, inviteUrl);
      }

      const summary: CreatedInviteSummary = {
        id: res.data.id,
        roleCode: res.data.roleCode,
        projectId: res.data.projectId ?? (projectId || null),
        projectName: res.data.projectName ?? selectedProject?.name ?? null,
        recipientName: res.data.recipientName ?? (recipientName.trim() || null),
        tradeCode: res.data.tradeCode ?? selectedTrade ?? null,
        tradeCustomLabel: res.data.tradeCustomLabel ?? customTradeText ?? null,
        targetEmail: res.data.targetEmail,
        targetPhone: res.data.targetPhone ?? normalizedPhone ?? null,
        expiresAt: res.data.expiresAt,
        invitePath: res.data.invitePath,
        inviteUrl,
      };
      setCreatedInvite(summary);
      setCopied(false);
      onInvited?.(summary);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to create invite link right now.',
          'ಆಹ್ವಾನ ಲಿಂಕ್ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!createdInvite || typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(createdInvite.inviteUrl);
    setCopied(true);
  }

  function resetToForm() {
    setCreatedInvite(null);
    setTradeCode('');
    setTradeCustomLabel('');
    setRecipientName('');
    setTargetPhone('');
    setTargetEmail('');
    setError(null);
    setCopied(false);
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        createdInvite
          ? locale === 'kn'
            ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ಸಿದ್ಧವಾಗಿದೆ'
            : 'Invite Link Ready'
          : locale === 'kn'
            ? 'ತಂಡದ ಸದಸ್ಯರನ್ನು ಆಹ್ವಾನಿಸಿ'
            : 'Invite Member'
      }
      subtitle={
        createdInvite
          ? locale === 'kn'
            ? 'ಈ ಏಕ-ಬಳಕೆಯ ಲಿಂಕ್ ಅನ್ನು ತಕ್ಷಣ ನಕಲಿಸಿ ಅಥವಾ WhatsApp ಮೂಲಕ ಹಂಚಿಕೊಳ್ಳಿ.'
            : 'Share this single-use 72-hour invite link directly via WhatsApp or copy it.'
          : locale === 'kn'
            ? 'ಪಾತ್ರ ಮತ್ತು ಸೈಟ್ ಆಯ್ಕೆ ಮಾಡಿ 1-ಟ್ಯಾಪ್ ಆಹ್ವಾನ ಲಿಂಕ್ ರಚಿಸಿ.'
            : 'Pick a workspace role and optional site to generate an instant invite link.'
      }
      closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
      size="lg"
    >
      {createdInvite ? (
        <div className="space-y-5">
          <div className="rounded-[10px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusIndicator
                tone="verified"
                label={locale === 'kn' ? '72 ಗಂಟೆ ಮಾನ್ಯ' : 'Valid for 72 hours'}
              />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--gh-accent)]">
                  {humanizeRole(createdInvite.roleCode, locale)}
                </span>
                {createdInvite.roleCode === 'worker_subcontractor' && createdInvite.tradeCode ? (
                  <span className="inline-flex items-center rounded-[5px] border border-[var(--gh-accent)]/50 bg-[var(--gh-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--gh-ink)]">
                    {formatTradeLabel(
                      createdInvite.tradeCode,
                      createdInvite.tradeCustomLabel,
                      locale,
                    )}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="mt-3 space-y-1 text-sm">
              <p className="font-semibold text-[var(--gh-ink)]">
                {createdInvite.recipientName ??
                  (createdInvite.targetPhone
                    ? formatIndianPhoneDisplay(createdInvite.targetPhone)
                    : createdInvite.targetEmail) ??
                  (locale === 'kn' ? 'ಯಾರಾದರೂ ಲಿಂಕ್ ಮೂಲಕ ಸೇರಬಹುದು' : 'Open invite link')}
              </p>
              <p className="text-xs text-[var(--gh-ink-soft)]">
                {createdInvite.projectName
                  ? `${locale === 'kn' ? 'ಸೈಟ್:' : 'Site:'} ${createdInvite.projectName}`
                  : locale === 'kn'
                    ? 'ವ್ಯಾಪಾರದ ಎಲ್ಲಾ ಸೈಟ್‌ಗಳು (Workspace-wide)'
                    : 'All workspace sites'}
                {createdInvite.targetPhone
                  ? ` · ${formatIndianPhoneDisplay(createdInvite.targetPhone)}`
                  : ''}
                {createdInvite.targetEmail ? ` · ${createdInvite.targetEmail}` : ''}
              </p>
            </div>
            <div className="mt-4 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-3">
              <p className="mb-1 text-[11px] font-semibold tracking-wider text-[var(--gh-ink-muted)] uppercase">
                {locale === 'kn' ? 'ಆಹ್ವಾನ ಲಿಂಕ್' : 'Invite URL'}
              </p>
              <p className="font-mono text-xs break-all text-[var(--gh-ink)] select-all">
                {createdInvite.inviteUrl}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              leftIcon={
                copied ? (
                  <Check className="h-4 w-4 text-[#1E6B47]" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )
              }
              onClick={() => void handleCopy()}
            >
              {copied
                ? locale === 'kn'
                  ? 'ನಕಲಿಸಲಾಗಿದೆ'
                  : 'Copied'
                : locale === 'kn'
                  ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ನಕಲಿಸಿ'
                  : 'Copy Invite Link'}
            </Button>

            <a
              href={buildInviteWhatsAppHref({
                businessName,
                roleCode: createdInvite.roleCode,
                tradeCode: createdInvite.tradeCode,
                tradeCustomLabel: createdInvite.tradeCustomLabel,
                projectName: createdInvite.projectName,
                targetPhone: createdInvite.targetPhone,
                inviteUrl: createdInvite.inviteUrl,
                locale,
              })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] bg-[#B3482C] px-4 py-2 text-sm font-semibold text-[#FAF7F2] transition-colors hover:bg-[#9A3C23]"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>{locale === 'kn' ? 'WhatsApp ನಲ್ಲಿ ಹಂಚಿಕೊಳ್ಳಿ' : 'Share on WhatsApp'}</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gh-hairline)] pt-4">
            <Button type="button" variant="ghost" onClick={resetToForm}>
              {locale === 'kn' ? 'ಮತ್ತೊಬ್ಬರನ್ನು ಆಹ್ವಾನಿಸಿ' : 'Invite Another Member'}
            </Button>
            <Button type="button" variant="primary" onClick={onClose}>
              {locale === 'kn' ? 'ಮುಗಿದಿದೆ' : 'Done'}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5" noValidate>
          <div>
            <p className="mb-2 text-sm font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? '1. ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ' : '1. Choose role'}
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {INVITE_ROLE_OPTIONS.map((opt) => {
                const selected = roleCode === opt.code;
                const Icon = opt.Icon;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRoleCode(opt.code)}
                    className={`flex min-h-[68px] cursor-pointer items-start gap-3 rounded-[8px] border p-3 text-left transition-colors ${
                      selected
                        ? 'border-[#B3482C] bg-[var(--gh-bg-soft)] ring-1 ring-[#B3482C]'
                        : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] hover:border-[var(--gh-accent)]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] ${
                        selected
                          ? 'bg-[#B3482C] text-[#FAF7F2]'
                          : 'bg-[var(--gh-bg)] text-[var(--gh-accent)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[var(--gh-ink)]">
                        {locale === 'kn' ? opt.titleKn : opt.titleEn}
                      </span>
                      <span className="mt-0.5 block text-xs leading-snug text-[var(--gh-ink-soft)]">
                        {locale === 'kn' ? opt.descKn : opt.descEn}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            {lockProject && selectedProject ? (
              <div className="rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)] p-3">
                <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                  {locale === 'kn' ? 'ಸಂಪರ್ಕಿತ ಸೈಟ್' : 'Site assignment'}
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--gh-ink)]">
                  {selectedProject.code} — {selectedProject.name}
                </p>
              </div>
            ) : projects.length > 0 ? (
              <SelectField
                label={
                  siteRequired
                    ? locale === 'kn'
                      ? '2. ಸೈಟ್ / ಯೋಜನೆ ಆಯ್ಕೆ ಮಾಡಿ (ಕಡ್ಡಾಯ)'
                      : '2. Site / Project (Required)'
                    : locale === 'kn'
                      ? '2. ಸೈಟ್ / ಯೋಜನೆ (ಐಚ್ಛಿಕ)'
                      : '2. Site / Project (optional)'
                }
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                options={[
                  ...(siteRequired
                    ? []
                    : [
                        {
                          value: '',
                          label:
                            locale === 'kn'
                              ? 'ಎಲ್ಲಾ ಕಂಪನಿ ಸೈಟ್‌ಗಳು (ನಿರ್ದಿಷ್ಟ ಸೈಟ್ ಇಲ್ಲ)'
                              : 'Company-wide access (no single site lock)',
                        },
                      ]),
                  ...projects.map((p) => ({
                    value: p.id,
                    label: `${p.code} — ${p.name}`,
                  })),
                ]}
              />
            ) : siteRequired ? (
              <p role="alert" className="rounded-[8px] border border-[#B54B4B] bg-[rgba(181,75,75,0.1)] p-3 text-xs font-medium text-[var(--gh-danger)]">
                {locale === 'kn'
                  ? 'ಮೇಲ್ವಿಚಾರಕರು, ಗ್ರಾಹಕರು ಅಥವಾ ಕಾರ್ಮಿಕರನ್ನು ಆಹ್ವಾನಿಸಲು ಮೊದಲು ಕನಿಷ್ಠ ಒಂದು ಸೈಟ್ ರಚಿಸಿ.'
                  : 'Create at least one site first before inviting a Site Supervisor, Homeowner, or Worker.'}
              </p>
            ) : null}
          </div>

          {roleCode === 'worker_subcontractor' ? (
            <div className="space-y-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg-soft)] p-3.5">
              <SelectField
                label={
                  locale === 'kn'
                    ? '3. ಕೆಲಸ / ವೃತ್ತಿ ಆಯ್ಕೆ (ಐಚ್ಛಿಕ)'
                    : '3. Trade / Craft Specialization (Optional)'
                }
                value={tradeCode}
                onChange={(e) => setTradeCode(e.target.value as ConstructionTradeCode | '')}
                options={[
                  {
                    value: '',
                    label:
                      locale === 'kn'
                        ? 'ಸೇರುವಾಗ ಕಾರ್ಮಿಕರೇ ಆಯ್ಕೆ ಮಾಡಲಿ'
                        : 'Let worker choose their trade at signup',
                  },
                  ...CONSTRUCTION_TRADE_CATALOG.map((item) => ({
                    value: item.value,
                    label: locale === 'kn' ? item.kn : item.en,
                  })),
                ]}
              />
              {tradeCode === 'other' ? (
                <InputField
                  label={
                    locale === 'kn' ? 'ವಿಶೇಷ ಕೆಲಸದ ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Custom Trade Label (Optional)'
                  }
                  placeholder={
                    locale === 'kn'
                      ? 'ಉದಾ. ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ / POP / ಗಾಜಿನ ಕೆಲಸ'
                      : 'e.g. Waterproofing / POP / Glass work'
                  }
                  value={tradeCustomLabel}
                  onChange={(e) => setTradeCustomLabel(e.target.value)}
                />
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label={locale === 'kn' ? 'ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Recipient Name (Optional)'}
              placeholder={locale === 'kn' ? 'ಉದಾ. ರಾಜು / ಮೀರಾ' : 'e.g. Raju / Meera'}
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
            />
            <InputField
              label={
                locale === 'kn' ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (+91, ಐಚ್ಛಿಕ)' : 'Target Mobile Number (+91, Optional)'
              }
              type="tel"
              inputMode="tel"
              placeholder="98765 43210"
              value={targetPhone}
              onChange={(e) => setTargetPhone(e.target.value)}
            />
          </div>
          <InputField
            label={locale === 'kn' ? 'ಇಮೇಲ್ ವಿಳಾಸ (ಐಚ್ಛಿಕ)' : 'Target Email (Optional)'}
            type="email"
            placeholder="name@example.com"
            value={targetEmail}
            onChange={(e) => setTargetEmail(e.target.value)}
          />
          <p className="text-xs leading-relaxed text-[var(--gh-ink-muted)]">
            {locale === 'kn'
              ? 'WhatsApp ನಲ್ಲಿ ನೇರವಾಗಿ ಕಳುಹಿಸಲು ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ, ಅಥವಾ ಮುಕ್ತ ಆಹ್ವಾನ ಲಿಂಕ್ ರಚಿಸಲು ಎರಡನ್ನೂ ಖಾಲಿ ಬಿಡಿ.'
              : 'Enter a mobile number to bind and WhatsApp directly, or leave phone & email blank to create an open WhatsApp invite link.'}
          </p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-[var(--gh-danger)]">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            loading={submitting}
            disabled={!isOnline}
            leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
          >
            {locale === 'kn' ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ರಚಿಸಿ' : 'Generate Invite Link'}
          </Button>
        </form>
      )}
    </Drawer>
  );
}
