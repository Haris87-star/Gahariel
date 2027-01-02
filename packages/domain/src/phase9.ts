import type { BillingChannel, EntitlementState, PlanCode } from '@gahariel/schemas';
import { DomainRuleError } from './phase3.js';

export const TRIAL_DURATION_DAYS = 30;
export const TRIAL_ACTIVE_PROJECT_LIMIT = 5;
export const PAID_RENEWAL_GRACE_HOURS = 72;

export const ACTIVE_QUOTA_CONSUMING_PROJECT_STATUSES = ['planning', 'active', 'on_hold'] as const;

export interface PlanDefinition {
  planCode: PlanCode;
  planVersion: number;
  displayNameEn: string;
  displayNameKn: string;
  monthlyPricePaise: number;
  activeProjectLimit: number | null;
}

export const PHASE9_PLAN_CATALOG: Record<PlanCode, PlanDefinition> = {
  individual_contractor: {
    planCode: 'individual_contractor',
    planVersion: 1,
    displayNameEn: 'Individual Contractor',
    displayNameKn: 'ವೈಯಕ್ತಿಕ ಗುತ್ತಿಗೆದಾರ',
    monthlyPricePaise: 49900,
    activeProjectLimit: 5,
  },
  professional_contractor: {
    planCode: 'professional_contractor',
    planVersion: 1,
    displayNameEn: 'Professional Contractor',
    displayNameKn: 'ವೃತ್ತಿಪರ ಗುತ್ತಿಗೆದಾರ',
    monthlyPricePaise: 99900,
    activeProjectLimit: 20,
  },
  multi_site_company: {
    planCode: 'multi_site_company',
    planVersion: 1,
    displayNameEn: 'Multi-Site Company',
    displayNameKn: 'ಬಹು-ಸೈಟ್ ಕಂಪನಿ',
    monthlyPricePaise: 249900,
    activeProjectLimit: 100,
  },
  custom_solutions: {
    planCode: 'custom_solutions',
    planVersion: 1,
    displayNameEn: 'Custom Solutions',
    displayNameKn: 'ಕಸ್ಟಮ್ ಪರಿಹಾರಗಳು',
    monthlyPricePaise: 999900,
    activeProjectLimit: null,
  },
  complimentary_premium: {
    planCode: 'complimentary_premium',
    planVersion: 1,
    displayNameEn: 'Complimentary Premium',
    displayNameKn: 'ಉಚಿತ ಪ್ರೀಮಿಯಂ',
    monthlyPricePaise: 0,
    activeProjectLimit: null,
  },
};

export interface EntitlementSnapshotInput {
  planCode: PlanCode;
  entitlementState: EntitlementState;
  isLifetimeComplimentary: boolean;
  compTier?: string | null;
  activeProjectLimit: number | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  autopayEnabled: boolean;
  autopayCancelledAt: string | null;
  tenantStatus: 'active' | 'suspended' | 'pending_deletion';
}

export interface EffectiveEntitlementResult {
  effectiveState: EntitlementState;
  planCode: PlanCode;
  activeProjectLimit: number | null;
  activeProjectCount: number;
  remainingProjectSlots: number | null;
  overLimitMode: boolean;
  canWriteMutations: boolean;
  canCreateOrReactivateProject: boolean;
  canReadAndExport: boolean;
  requiresRenewal: boolean;
  compTier: string | null;
  requiresPayment: boolean;
  amountDuePaise: number;
  expiresAt: string | null;
}

/**
 * Computes deterministic server-UTC entitlement capabilities from stored state & active project count.
 * Completed/cancelled projects do not consume active-project slots; downgrade over-limit blocks new
 * creation/reactivation while preserving read/write access on existing records.
 */
export function resolveEffectiveEntitlement(
  input: EntitlementSnapshotInput | null,
  activeProjectCount: number,
  nowIso: string,
): EffectiveEntitlementResult {
  if (!input) {
    return {
      effectiveState: 'unentitled',
      planCode: 'individual_contractor',
      activeProjectLimit: 0,
      activeProjectCount,
      remainingProjectSlots: 0,
      overLimitMode: false,
      canWriteMutations: false,
      canCreateOrReactivateProject: false,
      canReadAndExport: true,
      requiresRenewal: true,
      compTier: null,
      requiresPayment: true,
      amountDuePaise: PHASE9_PLAN_CATALOG.individual_contractor.monthlyPricePaise,
      expiresAt: null,
    };
  }

  if (input.tenantStatus === 'suspended' || input.entitlementState === 'suspended') {
    return {
      effectiveState: 'suspended',
      planCode: input.planCode,
      activeProjectLimit: input.activeProjectLimit,
      activeProjectCount,
      remainingProjectSlots: 0,
      overLimitMode: false,
      canWriteMutations: false,
      canCreateOrReactivateProject: false,
      canReadAndExport: true,
      requiresRenewal: false,
      compTier: input.compTier ?? null,
      requiresPayment: false,
      amountDuePaise: 0,
      expiresAt: null,
    };
  }

  if (input.compTier === 'lifetime_premium') {
    return {
      effectiveState: 'complimentary',
      planCode: 'complimentary_premium',
      activeProjectLimit: null,
      activeProjectCount,
      remainingProjectSlots: null,
      overLimitMode: false,
      canWriteMutations: true,
      canCreateOrReactivateProject: true,
      canReadAndExport: true,
      requiresRenewal: false,
      compTier: 'lifetime_premium',
      requiresPayment: false,
      amountDuePaise: 0,
      expiresAt: null,
    };
  }

  let effectiveState: EntitlementState = input.entitlementState;

  if (input.isLifetimeComplimentary && input.entitlementState === 'complimentary') {
    effectiveState = 'complimentary';
  } else if (input.entitlementState === 'trial') {
    if (input.trialEndsAt && nowIso > input.trialEndsAt) {
      // No automatic trial grace unless explicitly granted
      effectiveState = 'expired_readonly';
    }
  } else if (input.entitlementState === 'paid') {
    if (input.currentPeriodEnd && nowIso > input.currentPeriodEnd) {
      if (input.graceEndsAt && nowIso <= input.graceEndsAt) {
        effectiveState = 'grace';
      } else {
        effectiveState = 'expired_readonly';
      }
    }
  } else if (input.entitlementState === 'grace') {
    if (input.graceEndsAt && nowIso > input.graceEndsAt) {
      effectiveState = 'expired_readonly';
    }
  } else if (input.entitlementState === 'complimentary') {
    if (input.currentPeriodEnd && nowIso > input.currentPeriodEnd) {
      effectiveState = 'expired_readonly';
    }
  }

  const canWriteMutations =
    effectiveState === 'trial' ||
    effectiveState === 'paid' ||
    effectiveState === 'complimentary' ||
    effectiveState === 'grace';

  const limit = input.activeProjectLimit;
  const overLimitMode = limit !== null && activeProjectCount > limit;
  const remainingProjectSlots = limit === null ? null : Math.max(0, limit - activeProjectCount);

  const canCreateOrReactivateProject =
    canWriteMutations && (limit === null || activeProjectCount < limit);

  const requiresRenewal =
    effectiveState === 'unentitled' ||
    effectiveState === 'grace' ||
    effectiveState === 'expired_readonly';

  const requiresPayment = requiresRenewal;
  const amountDuePaise = requiresPayment
    ? PHASE9_PLAN_CATALOG[input.planCode].monthlyPricePaise
    : 0;
  const expiresAt =
    effectiveState === 'complimentary'
      ? input.isLifetimeComplimentary
        ? null
        : input.currentPeriodEnd
      : input.entitlementState === 'trial'
        ? input.trialEndsAt
        : (input.currentPeriodEnd ?? input.graceEndsAt ?? input.trialEndsAt);

  return {
    effectiveState,
    planCode: input.planCode,
    activeProjectLimit: limit,
    activeProjectCount,
    remainingProjectSlots,
    overLimitMode,
    canWriteMutations,
    canCreateOrReactivateProject,
    canReadAndExport: true,
    requiresRenewal,
    compTier: input.compTier ?? null,
    requiresPayment,
    amountDuePaise,
    expiresAt,
  };
}

/**
 * Disabled Extensible Billing Provider Adapter Contract (₹0 policy: disabled in staging/prod).
 */
export interface BillingProviderAdapter {
  readonly channel: BillingChannel;
  readonly enabled: boolean;
  verifyAndParseWebhook(rawBody: string, signatureHeader: string | undefined): never;
}

export class DisabledBillingProviderAdapter implements BillingProviderAdapter {
  readonly channel: BillingChannel;
  readonly enabled = false;

  constructor(channel: 'web_razorpay' | 'google_play') {
    this.channel = channel;
  }

  verifyAndParseWebhook(): never {
    throw new DomainRuleError(
      'BILLING_PROVIDER_DISABLED',
      `Billing provider ${this.channel} is disabled under the ₹0 infrastructure policy.`,
    );
  }
}

/**
 * Canonical Contact Normalization & Disabled OTP Helpers (AC-OTP-01..06)
 */
export function normalizeEmailContact(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new DomainRuleError('INVALID_EMAIL', 'Invalid email address format.');
  }
  return normalized;
}

export function normalizeE164Phone(phone: string): string {
  const compact = phone.replace(/[\s()-]/g, '').trim();
  const normalized = compact.startsWith('+')
    ? compact
    : /^\d{10}$/.test(compact)
      ? `+91${compact}`
      : compact;
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new DomainRuleError(
      'INVALID_PHONE_E164',
      'Phone number must be a valid E.164 international format (e.g. +919876543210).',
    );
  }
  return normalized;
}

export function buildOtpHmacPayload(
  challengeId: string,
  purpose: string,
  destination: string,
  code: string,
): string {
  return `${challengeId}:${purpose}:${destination}:${code}`;
}

/**
 * Small-cohort privacy suppression for Founder Impact Analytics (BR-40):
 * suppresses exact counts in [1, 4] to prevent differencing attacks on small cohorts.
 */
export function suppressSmallCohortCount(count: number, minThreshold = 5): number | null {
  if (count === 0) return 0;
  if (count < minThreshold) return null;
  return count;
}
