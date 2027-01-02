import { useEffect, useState, type FormEvent } from 'react';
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
import type { Locale } from '@gahariel/schemas';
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
  targetEmail: string | null;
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
  targetEmail: z.string().nullable(),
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
  projectName?: string | null | undefined;
  inviteUrl: string;
  locale: Locale;
}): string {
  const roleLabel = humanizeRole(params.roleCode, params.locale);
  const siteLine = params.projectName
    ? params.locale === 'kn'
      ? `ಸೈಟ್: ${params.projectName}`
      : `Site: ${params.projectName}`
    : '';
  const lines =
    params.locale === 'kn'
      ? [
          `${params.businessName} (${roleLabel}) ಗಾಗಿ Gahariel ಆಹ್ವಾನ:`,
          ...(siteLine ? [siteLine] : []),
          `ಸೇರಲು ಈ ಲಿಂಕ್ ತೆರೆಯಿರಿ: ${params.inviteUrl}`,
        ]
      : [
          `Join ${params.businessName} on Gahariel as ${roleLabel}.`,
          ...(siteLine ? [siteLine] : []),
          `Tap this link to get started: ${params.inviteUrl}`,
        ];
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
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
  const [recipientName, setRecipientName] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteSummary | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProjectId(defaultProjectId);
    setError(null);
    setCreatedInvite(null);
    setCopied(false);
  }, [open, defaultProjectId]);

  const selectedProject = projects.find((p) => p.id === projectId) ?? null;
  const siteRecommended =
    (roleCode === 'customer' || roleCode === 'supervisor_engineer') &&
    projects.length > 0 &&
    !projectId;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/v1/tenants/invitations', createInvitationResponseSchema, {
        method: 'POST',
        body: {
          roleCode,
          ...(projectId ? { projectId } : {}),
          ...(recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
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
        targetEmail: res.data.targetEmail,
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
    setRecipientName('');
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
              <span className="text-xs font-semibold text-[var(--gh-accent)]">
                {humanizeRole(createdInvite.roleCode, locale)}
              </span>
            </div>
            <div className="mt-3 space-y-1 text-sm">
              <p className="font-semibold text-[var(--gh-ink)]">
                {createdInvite.recipientName ??
                  createdInvite.targetEmail ??
                  (locale === 'kn' ? 'ಯಾರಾದರೂ ಲಿಂಕ್ ಮೂಲಕ ಸೇರಬಹುದು' : 'Open invite link')}
              </p>
              <p className="text-xs text-[var(--gh-ink-soft)]">
                {createdInvite.projectName
                  ? `${locale === 'kn' ? 'ಸೈಟ್:' : 'Site:'} ${createdInvite.projectName}`
                  : locale === 'kn'
                    ? 'ವ್ಯಾಪಾರದ ಎಲ್ಲಾ ಸೈಟ್‌ಗಳು (Workspace-wide)'
                    : 'All workspace sites'}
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
                projectName: createdInvite.projectName,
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

          {projects.length > 0 ? (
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
              ) : (
                <SelectField
                  label={
                    locale === 'kn'
                      ? '2. ಸೈಟ್ / ಯೋಜನೆ (ಐಚ್ಛಿಕ)'
                      : '2. Site / Project (optional)'
                  }
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  options={[
                    {
                      value: '',
                      label:
                        locale === 'kn'
                          ? 'ಎಲ್ಲಾ ಕಂಪನಿ ಸೈಟ್‌ಗಳು (ನಿರ್ದಿಷ್ಟ ಸೈಟ್ ಇಲ್ಲ)'
                          : 'Company-wide access (no single site lock)',
                    },
                    ...projects.map((p) => ({
                      value: p.id,
                      label: `${p.code} — ${p.name}`,
                    })),
                  ]}
                />
              )}
              {siteRecommended ? (
                <p className="text-xs font-medium text-[#8C5610]">
                  {locale === 'kn'
                    ? 'ಸಲಹೆ: ಗ್ರಾಹಕರು ಮತ್ತು ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರಿಗೆ ನಿರ್ದಿಷ್ಟ ಸೈಟ್ ಆಯ್ಕೆ ಮಾಡಿದರೆ ನೇರವಾಗಿ ಆ ಸೈಟ್‌ಗೆ ಸೇರುತ್ತಾರೆ.'
                    : 'Recommended: select a site so Customer or Site Supervisor lands straight inside that single project.'}
                </p>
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
              label={locale === 'kn' ? 'ಇಮೇಲ್ ವಿಳಾಸ (ಐಚ್ಛಿಕ)' : 'Target Email (Optional)'}
              type="email"
              placeholder="name@example.com"
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
            />
          </div>
          <p className="text-xs leading-relaxed text-[var(--gh-ink-muted)]">
            {locale === 'kn'
              ? 'WhatsApp ನಲ್ಲಿ ಮುಕ್ತ ಆಹ್ವಾನ ಲಿಂಕ್ ಕಳುಹಿಸಲು ಇಮೇಲ್ ಖಾಲಿ ಬಿಡಿ, ಅಥವಾ ಆ ವ್ಯಕ್ತಿಗೆ ಮಾತ್ರ ಸೀಮಿತಗೊಳಿಸಲು ಇಮೇಲ್ ನಮೂದಿಸಿ.'
              : 'Leave Email blank to generate an open WhatsApp invite link, or enter an email to bind the invite strictly to that account.'}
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
