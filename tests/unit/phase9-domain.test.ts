import { describe, expect, it } from 'vitest';
import {
  buildOtpHmacPayload,
  DisabledBillingProviderAdapter,
  DomainRuleError,
  normalizeE164Phone,
  normalizeEmailContact,
  PHASE9_PLAN_CATALOG,
  resolveEffectiveEntitlement,
  suppressSmallCohortCount,
} from '@gahariel/domain';

describe('Phase 9 Commercial Policy Engine, Disabled Billing & Identity Helpers', () => {
  it('defines all 5 configurable commercial plans with exact integer-paise prices', () => {
    expect(PHASE9_PLAN_CATALOG.individual_contractor.monthlyPricePaise).toBe(49_900);
    expect(PHASE9_PLAN_CATALOG.individual_contractor.activeProjectLimit).toBe(5);
    expect(PHASE9_PLAN_CATALOG.professional_contractor.monthlyPricePaise).toBe(99_900);
    expect(PHASE9_PLAN_CATALOG.professional_contractor.activeProjectLimit).toBe(20);
    expect(PHASE9_PLAN_CATALOG.multi_site_company.monthlyPricePaise).toBe(249_900);
    expect(PHASE9_PLAN_CATALOG.multi_site_company.activeProjectLimit).toBe(100);
    expect(PHASE9_PLAN_CATALOG.custom_solutions.monthlyPricePaise).toBe(999_900);
    expect(PHASE9_PLAN_CATALOG.complimentary_premium.monthlyPricePaise).toBe(0);
    expect(PHASE9_PLAN_CATALOG.complimentary_premium.activeProjectLimit).toBeNull();
  });

  it('evaluates unentitled, trial, paid, 72h grace, expired_readonly, complimentary, and downgrade over-limit states', () => {
    const now = '2026-12-10T12:00:00.000Z';

    const unentitled = resolveEffectiveEntitlement(null, 0, now);
    expect(unentitled.effectiveState).toBe('unentitled');
    expect(unentitled.canWriteMutations).toBe(false);
    expect(unentitled.canCreateOrReactivateProject).toBe(false);
    expect(unentitled.canReadAndExport).toBe(true);

    const activeTrial = resolveEffectiveEntitlement(
      {
        planCode: 'individual_contractor',
        entitlementState: 'trial',
        isLifetimeComplimentary: false,
        activeProjectLimit: 5,
        trialEndsAt: '2026-12-31T00:00:00.000Z',
        currentPeriodEnd: null,
        graceEndsAt: null,
        autopayEnabled: false,
        autopayCancelledAt: null,
        tenantStatus: 'active',
      },
      4,
      now,
    );
    expect(activeTrial.effectiveState).toBe('trial');
    expect(activeTrial.remainingProjectSlots).toBe(1);
    expect(activeTrial.canCreateOrReactivateProject).toBe(true);

    const expiredTrial = resolveEffectiveEntitlement(
      {
        planCode: 'individual_contractor',
        entitlementState: 'trial',
        isLifetimeComplimentary: false,
        activeProjectLimit: 5,
        trialEndsAt: '2026-12-09T00:00:00.000Z',
        currentPeriodEnd: null,
        graceEndsAt: null,
        autopayEnabled: false,
        autopayCancelledAt: null,
        tenantStatus: 'active',
      },
      2,
      now,
    );
    expect(expiredTrial.effectiveState).toBe('expired_readonly');
    expect(expiredTrial.canWriteMutations).toBe(false);
    expect(expiredTrial.canReadAndExport).toBe(true);

    const paidGrace = resolveEffectiveEntitlement(
      {
        planCode: 'professional_contractor',
        entitlementState: 'paid',
        isLifetimeComplimentary: false,
        activeProjectLimit: 20,
        trialEndsAt: null,
        currentPeriodEnd: '2026-12-09T00:00:00.000Z',
        graceEndsAt: '2026-12-12T00:00:00.000Z',
        autopayEnabled: true,
        autopayCancelledAt: null,
        tenantStatus: 'active',
      },
      10,
      now,
    );
    expect(paidGrace.effectiveState).toBe('grace');
    expect(paidGrace.canWriteMutations).toBe(true);

    const overLimitDowngrade = resolveEffectiveEntitlement(
      {
        planCode: 'individual_contractor',
        entitlementState: 'paid',
        isLifetimeComplimentary: false,
        activeProjectLimit: 5,
        trialEndsAt: null,
        currentPeriodEnd: '2026-12-30T00:00:00.000Z',
        graceEndsAt: null,
        autopayEnabled: false,
        autopayCancelledAt: null,
        tenantStatus: 'active',
      },
      7,
      now,
    );
    expect(overLimitDowngrade.overLimitMode).toBe(true);
    expect(overLimitDowngrade.canWriteMutations).toBe(true);
    expect(overLimitDowngrade.canCreateOrReactivateProject).toBe(false);

    const lifetime = resolveEffectiveEntitlement(
      {
        planCode: 'complimentary_premium',
        entitlementState: 'complimentary',
        isLifetimeComplimentary: true,
        activeProjectLimit: null,
        trialEndsAt: null,
        currentPeriodEnd: null,
        graceEndsAt: null,
        autopayEnabled: false,
        autopayCancelledAt: null,
        tenantStatus: 'active',
      },
      42,
      now,
    );
    expect(lifetime.effectiveState).toBe('complimentary');
    expect(lifetime.activeProjectLimit).toBeNull();
    expect(lifetime.canCreateOrReactivateProject).toBe(true);
  });

  it('enforces disabled billing provider adapter and contact normalization/cohort suppression', () => {
    const rzp = new DisabledBillingProviderAdapter('web_razorpay');
    expect(rzp.enabled).toBe(false);
    expect(() => rzp.verifyAndParseWebhook()).toThrow(DomainRuleError);

    expect(normalizeEmailContact('  Test.User@Example.COM ')).toBe('test.user@example.com');
    expect(normalizeE164Phone('9876543210')).toBe('+919876543210');
    expect(() => normalizeE164Phone('123')).toThrow(DomainRuleError);
    expect(buildOtpHmacPayload('c1', 'login_phone', '+919876543210', '123456')).toBe(
      'c1:login_phone:+919876543210:123456',
    );

    expect(suppressSmallCohortCount(0)).toBe(0);
    expect(suppressSmallCohortCount(3)).toBeNull();
    expect(suppressSmallCohortCount(5)).toBe(5);
  });
});
