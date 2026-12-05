import { Hono } from 'hono';
import { suppressSmallCohortCount } from '@gahariel/domain';
import {
  accountDeletionRequestSchema,
  consentRecordCreateSchema,
  dataExportRequestSchema,
  impactCaseStudyCreateSchema,
  platformAnnouncementCreateSchema,
  policyAcceptanceCreateSchema,
  tenantFeedbackCreateSchema,
} from '@gahariel/schemas';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { checkAndIncrementRateLimit } from '../lib/security-events.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requirePlatformAdmin,
  requireRecentAuth,
  requireTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

export const BILINGUAL_POLICY_CATALOG = [
  {
    key: 'privacy',
    version: '2026-12-05',
    titleEn: 'Privacy Notice',
    titleKn: 'ಗೌಪ್ಯತಾ ಸೂಚನೆ',
    summaryEn:
      'Describes personal, workspace, and site data processing on Cloudflare Workers and D1 under private pilot.',
    summaryKn:
      'ಖಾಸಗಿ ಪೈಲಟ್‌ನಲ್ಲಿ ಕ್ಲೌಡ್‌ಫ್ಲೇರ್ ವರ್ಕರ್ಸ್ ಮತ್ತು D1 ನಲ್ಲಿ ವೈಯಕ್ತಿಕ ಹಾಗೂ ಕೆಲಸದ ಡೇಟಾ ಸಂಸ್ಕರಣೆಯನ್ನು ವಿವರಿಸುತ್ತದೆ.',
  },
  {
    key: 'terms_eula',
    version: '2026-12-05',
    titleEn: 'Terms of Use',
    titleKn: 'ಬಳಕೆಯ ನಿಯಮಗಳು',
    summaryEn:
      'Governs authorized use of Gahariel software by contractors, supervisors, workers, suppliers, and customers.',
    summaryKn:
      'ಗುತ್ತಿಗೆದಾರರು, ಮೇಲ್ವಿಚಾರಕರು, ಕಾರ್ಮಿಕರು, ಪೂರೈಕೆದಾರರು ಮತ್ತು ಗ್ರಾಹಕರಿಂದ ಗಹಾರಿಯೆಲ್ ಬಳಕೆಯನ್ನು ನಿಯಂತ್ರಿಸುತ್ತದೆ.',
  },
  {
    key: 'subscription_trial_refund',
    version: '2026-12-05',
    titleEn: 'Subscription, Trial & Renewal Policy',
    titleKn: 'ಚಂದಾದಾರಿಕೆ ಮತ್ತು ಪ್ರಾಯೋಗಿಕ ನೀತಿ',
    summaryEn:
      'Covers 30-day card-free trial, active-project limits, 72-hour renewal grace, and read-only expiry access.',
    summaryKn: '30-ದಿನಗಳ ಕಾರ್ಡ್-ರಹಿತ ಪ್ರಾಯೋಗಿಕ ಅವಧಿ, ಸಕ್ರಿಯ ಯೋಜನೆಗಳ ಮಿತಿ ಮತ್ತು ಓದಲು-ಮಾತ್ರ ಅವಧಿ ಮುಕ್ತಾಯ ನಿಯಮಗಳು.',
  },
  {
    key: 'deletion_retention',
    version: '2026-12-05',
    titleEn: 'Data Retention & Account Deletion',
    titleKn: 'ಡೇಟಾ ಉಳಿಸಿಕೊಳ್ಳುವಿಕೆ ಮತ್ತು ಖಾತೆ ಅಳಿಸುವಿಕೆ',
    summaryEn:
      '30-day deletion grace period with statutory retention exceptions for finalized financial and audit records.',
    summaryKn: 'ಅಂತಿಮ ಹಣಕಾಸು ಮತ್ತು ಲೆಕ್ಕಪರಿಶೋಧನಾ ದಾಖಲೆಗಳ ಕಾನೂನು ವಿನಾಯಿತಿಗಳೊಂದಿಗೆ 30-ದಿನಗಳ ಖಾತೆ ಅಳಿಸುವಿಕೆ ಅವಧಿ.',
  },
  {
    key: 'acceptable_use',
    version: '2026-12-05',
    titleEn: 'Acceptable Use Policy',
    titleKn: 'ಸ್ವೀಕಾರಾರ್ಹ ಬಳಕೆಯ ನೀತಿ',
    summaryEn:
      'Prohibits cross-tenant scraping, credential sharing, unauthorized cloning, and fraudulent financial records.',
    summaryKn: 'ಅನಧಿಕೃತ ನಕಲು, ಡೇಟಾ ಸ್ಕ್ರೇಪಿಂಗ್ ಮತ್ತು ನಕಲಿ ಹಣಕಾಸು ದಾಖಲೆಗಳನ್ನು ನಿಷೇಧಿಸುತ್ತದೆ.',
  },
  {
    key: 'voice_mic_consent',
    version: '2026-12-05',
    titleEn: 'Voice & Microphone Notice',
    titleKn: 'ಧ್ವನಿ ಮತ್ತು ಮೈಕ್ರೊಫೋನ್ ಸೂಚನೆ',
    summaryEn:
      'VoiceOS drafts require explicit human confirmation before mutating financial or project records.',
    summaryKn: 'ಧ್ವನಿ ಕರಡುಗಳು ಹಣಕಾಸು ಅಥವಾ ಯೋಜನೆ ದಾಖಲೆಗಳನ್ನು ಬದಲಾಯಿಸುವ ಮೊದಲು ಮಾನವ ದೃಢೀಕರಣ ಅಗತ್ಯವಿದೆ.',
  },
  {
    key: 'worker_photo_consent',
    version: '2026-12-05',
    titleEn: 'Worker Photo Consent Policy',
    titleKn: 'ಕಾರ್ಮಿಕರ ಫೋಟೋ ಸಮ್ಮತಿ ನೀತಿ',
    summaryEn:
      'Worker identification photos are optional, consent-recorded, and deferred on device until secure storage.',
    summaryKn: 'ಕಾರ್ಮಿಕರ ಫೋಟೋಗಳು ಐಚ್ಛಿಕ, ಸಮ್ಮತಿ-ದಾಖಲಿತ ಮತ್ತು ಸುರಕ್ಷಿತ ಸಂಗ್ರಹಣೆವರೆಗೆ ಸಾಧನದಲ್ಲಿ ಮಾತ್ರ ಇರುತ್ತವೆ.',
  },
  {
    key: 'customer_property_media_consent',
    version: '2026-12-05',
    titleEn: 'Customer Property Media Policy',
    titleKn: 'ಗ್ರಾಹಕರ ಆಸ್ತಿ ಮಾಧ್ಯಮ ನೀತಿ',
    summaryEn:
      'Site and HiddenWorks photos shared with homeowners or BuildingLife passports require recorded purpose.',
    summaryKn: 'ಮನೆಮಾಲೀಕರು ಅಥವಾ ಪಾಸ್‌ಪೋರ್ಟ್‌ನೊಂದಿಗೆ ಹಂಚಿಕೊಳ್ಳುವ ಸೈಟ್ ಫೋಟೋಗಳಿಗೆ ಉದ್ದೇಶಿತ ಸಮ್ಮತಿ ಅಗತ್ಯವಿದೆ.',
  },
  {
    key: 'intellectual_property',
    version: '2026-12-05',
    titleEn: 'Intellectual Property & Brand Notice',
    titleKn: 'ಬೌದ್ಧಿಕ ಆಸ್ತಿ ಮತ್ತು ಬ್ರ್ಯಾಂಡ್ ಸೂಚನೆ',
    summaryEn:
      'Gahariel (ಗಹಾರಿಯೆಲ್) and the architectural GH monogram are proprietary; open-source licenses are respected.',
    summaryKn: 'ಗಹಾರಿಯೆಲ್ ಮತ್ತು GH ಲೋಗೋ ಸ್ವಾಮ್ಯದ ಹಕ್ಕುಗಳಾಗಿವೆ; ಮುಕ್ತ-ಮೂಲ ಪರವಾನಗಿಗಳನ್ನು ಗೌರವಿಸಲಾಗುತ್ತದೆ.',
  },
  {
    key: 'construction_engineering_disclaimer',
    version: '2026-12-05',
    titleEn: 'Construction & Engineering Disclaimer',
    titleKn: 'ನಿರ್ಮಾಣ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್ ಹಕ್ಕು ನಿರಾಕರಣೆ',
    summaryEn:
      'SiteSync, HiddenWorks, and BuildingLife are operational record tools, not structural engineering certifications or legal title transfers.',
    summaryKn: 'ಸೈಟ್‌ಸಿಂಕ್ ಮತ್ತು ಬಿಲ್ಡಿಂಗ್‌ಲೈಫ್ ಕಾರ್ಯಾಚರಣೆಯ ದಾಖಲೆ ಸಾಧನಗಳಾಗಿವೆ, ಕಾನೂನುಬದ್ಧ ಆಸ್ತಿ ಹಸ್ತಾಂತರವಲ್ಲ.',
  },
  {
    key: 'support_grievance',
    version: '2026-12-05',
    titleEn: 'Support & Grievance Redressal',
    titleKn: 'ಬೆಂಬಲ ಮತ್ತು ಕುಂದುಕೊರತೆ ನಿವಾರಣೆ',
    summaryEn:
      'Support access requires explicit time-boxed tenant grant; grievances can be logged in-app.',
    summaryKn: 'ಬೆಂಬಲ ಪ್ರವೇಶಕ್ಕೆ ಗ್ರಾಹಕರ ಸಮಯ-ಸೀಮಿತ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ; ದೂರುಗಳನ್ನು ಆ್ಯಪ್‌ನಲ್ಲಿ ದಾಖಲಿಸಬಹುದು.',
  },
  {
    key: 'private_beta_terms',
    version: '2026-12-05',
    titleEn: 'Closed Private Pilot Disclosure',
    titleKn: 'ಖಾಸಗಿ ಪೈಲಟ್ ಬಹಿರಂಗಪಡಿಸುವಿಕೆ',
    summaryEn:
      'Closed staging pilot with ₹0 live billing, disabled OTP providers, and deferred cloud object storage.',
    summaryKn: '₹0 ಲೈವ್ ಬಿಲ್ಲಿಂಗ್, ನಿಷ್ಕ್ರಿಯ OTP ಮತ್ತು ಸಾಧನದಲ್ಲಿ ಮಾಧ್ಯಮ ಸಂಗ್ರಹಣೆಯೊಂದಿಗೆ ಖಾಸಗಿ ಪೈಲಟ್.',
  },
] as const;

export function createPhase9PrivacyAnalyticsRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. Public Bilingual 12-Area Policy Catalog
  router.get('/privacy/policies', async (c) => {
    const policies = await Promise.all(
      BILINGUAL_POLICY_CATALOG.map(async (p) => ({
        ...p,
        content_sha256: await sha256Hex(`${p.key}:${p.version}:${p.summaryEn}:${p.summaryKn}`),
      })),
    );
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        operator_disclosure: {
          brand: 'Gahariel',
          legal_status:
            'Private pre-incorporation pilot; formal registration pending legal/CA review.',
        },
        policies,
      },
    });
  });

  // 2. Record Versioned Policy Acceptance (Not paywalled)
  router.post('/privacy/policies/accept', requireAuth, requireCsrf, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    const body = await parseValidatedJson(c, policyAcceptanceCreateSchema);

    const matchedPolicy = BILINGUAL_POLICY_CATALOG.find(
      (p) => p.key === body.policyKey && p.version === body.policyVersion,
    );
    if (!matchedPolicy) {
      throw new ApiHttpError(
        422,
        'INVALID_POLICY_VERSION',
        'Policy key or version does not match an active published policy.',
      );
    }
    const expectedSha = await sha256Hex(
      `${matchedPolicy.key}:${matchedPolicy.version}:${matchedPolicy.summaryEn}:${matchedPolicy.summaryKn}`,
    );
    if (body.contentSha256 !== expectedSha) {
      throw new ApiHttpError(
        422,
        'POLICY_DIGEST_MISMATCH',
        'Provided policy digest does not match the authoritative published policy.',
      );
    }

    const id = `pac_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO policy_acceptances (
          id, user_id, tenant_id, policy_key, locale, policy_version, content_sha256, accepted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        user.id,
        active?.tenantId ?? null,
        body.policyKey,
        body.locale,
        body.policyVersion,
        body.contentSha256,
        nowIso,
      )
      .run();

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id,
          policy_key: body.policyKey,
          policy_version: body.policyVersion,
          accepted_at: nowIso,
        },
      },
      201,
    );
  });

  // 3. Separate Optional Consent Records + One-Click Withdrawal
  router.get('/privacy/consents', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership');
    if (!active) {
      return c.json({ ok: true, request_id: c.get('requestId'), data: { consents: [] } });
    }
    const rows = await db
      .prepare(
        `SELECT id, subject_type, subject_id, consent_scope, purpose, audience, locale,
                policy_version, policy_digest, granted_at, retention_until, withdrawn_at
         FROM consent_records
         WHERE tenant_id = ?
         ORDER BY granted_at DESC LIMIT 100`,
      )
      .bind(active.tenantId)
      .all();
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { consents: rows.results ?? [] },
    });
  });

  router.post(
    '/privacy/consents',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, consentRecordCreateSchema);

      if (body.subjectType === 'worker') {
        const w = await db
          .prepare(`SELECT id FROM workers WHERE id = ?1 AND tenant_id = ?2`)
          .bind(body.subjectId, active.tenantId)
          .first<{ id: string }>();
        if (!w) {
          throw new ApiHttpError(
            404,
            'CONSENT_SUBJECT_NOT_FOUND',
            'Worker subject not found in tenant.',
          );
        }
      } else if (body.subjectType === 'customer') {
        const cust = await db
          .prepare(`SELECT id FROM customers WHERE id = ?1 AND tenant_id = ?2`)
          .bind(body.subjectId, active.tenantId)
          .first<{ id: string }>();
        if (!cust) {
          throw new ApiHttpError(
            404,
            'CONSENT_SUBJECT_NOT_FOUND',
            'Customer subject not found in tenant.',
          );
        }
      } else if (body.subjectType === 'user') {
        const tm = await db
          .prepare(
            `SELECT user_id FROM tenant_memberships WHERE user_id = ?1 AND tenant_id = ?2 AND status = 'active'`,
          )
          .bind(body.subjectId, active.tenantId)
          .first<{ user_id: string }>();
        if (!tm) {
          throw new ApiHttpError(
            404,
            'CONSENT_SUBJECT_NOT_FOUND',
            'User subject not found in tenant.',
          );
        }
      }

      const id = `cns_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO consent_records (
              id, tenant_id, user_id, subject_type, subject_id, consent_scope,
              purpose, audience, locale, policy_version, policy_digest,
              authorized_actor_id, granted_at, retention_until
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            id,
            active.tenantId,
            user.id,
            body.subjectType,
            body.subjectId,
            body.consentScope,
            body.purpose,
            body.audience,
            body.locale,
            body.policyVersion,
            body.policyDigest,
            user.id,
            nowIso,
            body.retentionUntil ?? null,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'CONSENT_RECORDED',
          entityType: 'consent_record',
          entityId: id,
          correlationId: c.get('requestId'),
          details: { scope: body.consentScope, audience: body.audience },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { id, consent_scope: body.consentScope, granted_at: nowIso },
        },
        201,
      );
    },
  );

  router.post('/privacy/consents/:consentId/withdraw', requireAuth, requireCsrf, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    const consentId = c.req.param('consentId');

    const row = await db
      .prepare(`SELECT id, tenant_id, user_id, withdrawn_at FROM consent_records WHERE id = ?`)
      .bind(consentId)
      .first<{
        id: string;
        tenant_id: string;
        user_id: string | null;
        withdrawn_at: string | null;
      }>();
    if (!row) {
      throw new ApiHttpError(404, 'CONSENT_NOT_FOUND', 'Consent record not found.');
    }
    if (row.tenant_id !== active?.tenantId && row.user_id !== user.id) {
      throw new ApiHttpError(403, 'FORBIDDEN', 'Not authorized to withdraw this consent.');
    }

    const nowIso = new Date().toISOString();
    await executeAtomicBatch(db, [
      db
        .prepare(`UPDATE consent_records SET withdrawn_at = COALESCE(withdrawn_at, ?) WHERE id = ?`)
        .bind(nowIso, consentId),
      buildAuditInsert(db, {
        tenantId: row.tenant_id,
        actorUserId: user.id,
        actorRole: active?.roleCode ?? 'platform_admin',
        action: 'CONSENT_WITHDRAWN',
        entityType: 'consent_record',
        entityId: consentId,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { id: consentId, withdrawn_at: row.withdrawn_at ?? nowIso },
    });
  });

  // 4. Scoped Data Access & Export (Not paywalled; works in expired_readonly; zero secrets)
  router.post('/privacy/export', requireAuth, requireCsrf, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    const body = await parseValidatedJson(c, dataExportRequestSchema);

    const rl = await checkAndIncrementRateLimit(db, `export:${user.id}`, 10, 300);
    if (!rl.allowed) {
      c.header('Retry-After', String(rl.retryAfterSeconds));
      throw new ApiHttpError(429, 'RATE_LIMIT_EXCEEDED', 'Too many export requests.');
    }

    const nowIso = new Date().toISOString();
    const payload: Record<string, unknown> = {
      exported_at: nowIso,
      scope: body.scope,
      user: {
        id: user.id,
        display_name: user.displayName,
        email: user.email,
        phone_e164: user.phoneE164,
        preferred_locale: user.preferredLocale,
      },
    };
    let recordCount = 1;

    if (body.scope === 'personal') {
      const [contacts, acceptances] = await Promise.all([
        db
          .prepare(
            `SELECT contact_type, contact_value, verified_at, verification_provenance
             FROM user_contacts WHERE user_id = ? AND revoked_at IS NULL`,
          )
          .bind(user.id)
          .all(),
        db
          .prepare(
            `SELECT policy_key, locale, policy_version, accepted_at, withdrawn_at
             FROM policy_acceptances WHERE user_id = ?`,
          )
          .bind(user.id)
          .all(),
      ]);
      payload['contacts'] = contacts.results ?? [];
      payload['policy_acceptances'] = acceptances.results ?? [];
      recordCount += (contacts.results?.length ?? 0) + (acceptances.results?.length ?? 0);
    } else if (body.scope === 'tenant') {
      if (
        !active ||
        (active.roleCode !== 'contractor_owner' &&
          active.roleCode !== 'contractor_manager' &&
          active.roleCode !== 'accountant')
      ) {
        throw new ApiHttpError(
          403,
          'EXPORT_FORBIDDEN',
          'Tenant-wide data export requires owner, manager, or accountant role.',
        );
      }
      const [projects, expenses, payments, mediaManifest] = await Promise.all([
        db
          .prepare(
            `SELECT id, code, name, status, city, created_at FROM projects WHERE tenant_id = ? LIMIT 200`,
          )
          .bind(active.tenantId)
          .all(),
        db
          .prepare(
            `SELECT id, project_id, category, total_paise, expense_date, approval_status
             FROM expenses WHERE tenant_id = ? LIMIT 500`,
          )
          .bind(active.tenantId)
          .all(),
        db
          .prepare(
            `SELECT id, project_id, direction, amount_paise, status, received_at
             FROM payment_transactions WHERE tenant_id = ? LIMIT 500`,
          )
          .bind(active.tenantId)
          .all(),
        db
          .prepare(
            `SELECT id, linked_entity_type, linked_entity_id, mime_type, sha256, storage_driver
             FROM media_assets WHERE tenant_id = ? LIMIT 500`,
          )
          .bind(active.tenantId)
          .all(),
      ]);
      payload['projects'] = projects.results ?? [];
      payload['expenses'] = expenses.results ?? [];
      payload['payments'] = payments.results ?? [];
      payload['deferred_media_manifest'] = (mediaManifest.results ?? []).map((m) => ({
        ...m,
        downloadable: false,
        storage_status: 'deferred_on_device',
      }));
      recordCount +=
        (projects.results?.length ?? 0) +
        (expenses.results?.length ?? 0) +
        (payments.results?.length ?? 0);
    }

    const exportId = `expq_${crypto.randomUUID()}`;
    await db
      .prepare(
        `INSERT INTO data_export_requests (id, user_id, tenant_id, scope, status, record_count, created_at)
         VALUES (?, ?, ?, ?, 'completed', ?, ?)`,
      )
      .bind(exportId, user.id, active?.tenantId ?? null, body.scope, recordCount, nowIso)
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { export_id: exportId, record_count: recordCount, export: payload },
    });
  });

  // 5. Account Deletion & Tenant Closure Requests (30-Day Soft-Delete Grace, Not Paywalled)
  router.post('/privacy/deletion-request', requireAuth, requireCsrf, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    const body = await parseValidatedJson(c, accountDeletionRequestSchema);

    if (body.requestKind === 'tenant_closure' && active?.roleCode !== 'contractor_owner') {
      throw new ApiHttpError(
        403,
        'OWNER_REQUIRED',
        'Workspace closure requires the business owner.',
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const graceEndsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const retentionSummary = {
      grace_days: 30,
      retained_exceptions: ['audit_logs', 'finalized_contracts', 'tax_and_wage_ledgers'],
      backup_expiry_note: 'Encrypted database backups age out per retention schedule.',
    };

    const reqId = `del_${crypto.randomUUID()}`;
    await db
      .prepare(
        `INSERT INTO account_deletion_requests (
          id, user_id, tenant_id, request_kind, status, grace_ends_at, retention_summary_json, requested_at
        ) VALUES (?, ?, ?, ?, 'pending_grace', ?, ?, ?)`,
      )
      .bind(
        reqId,
        user.id,
        body.requestKind === 'tenant_closure' ? (active?.tenantId ?? null) : null,
        body.requestKind,
        graceEndsAt,
        JSON.stringify(retentionSummary),
        nowIso,
      )
      .run();

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: reqId,
          request_kind: body.requestKind,
          status: 'pending_grace',
          grace_ends_at: graceEndsAt,
          retention_summary: retentionSummary,
        },
      },
      201,
    );
  });

  router.post('/privacy/deletion-request/:id/cancel', requireAuth, requireCsrf, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const reqId = c.req.param('id');
    const nowIso = new Date().toISOString();

    const row = await db
      .prepare(`SELECT id, status FROM account_deletion_requests WHERE id = ? AND user_id = ?`)
      .bind(reqId, user.id)
      .first<{ id: string; status: string }>();
    if (!row || row.status !== 'pending_grace') {
      throw new ApiHttpError(
        404,
        'DELETION_REQUEST_NOT_FOUND',
        'Pending deletion request not found.',
      );
    }

    await db
      .prepare(
        `UPDATE account_deletion_requests SET status = 'cancelled', cancelled_at = ? WHERE id = ?`,
      )
      .bind(nowIso, reqId)
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { id: reqId, status: 'cancelled', cancelled_at: nowIso },
    });
  });

  // 6. Platform Announcements & Privacy-Safe Tenant Feedback
  router.get('/announcements', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const nowIso = new Date().toISOString();
    const rows = await db
      .prepare(
        `SELECT id, title_en, title_kn, body_en, body_kn, severity, created_at, expires_at
         FROM platform_announcements
         WHERE is_active = 1 AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(nowIso)
      .all();
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { announcements: rows.results ?? [] },
    });
  });

  router.post(
    '/admin/announcements',
    requireAuth,
    requirePlatformAdmin,
    requireRecentAuth,
    requireCsrf,
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const body = await parseValidatedJson(c, platformAnnouncementCreateSchema);
      const id = `ann_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO platform_announcements (
          id, title_en, title_kn, body_en, body_kn, severity, is_active, created_by, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        )
        .bind(
          id,
          body.titleEn,
          body.titleKn,
          body.bodyEn,
          body.bodyKn,
          body.severity,
          user.id,
          nowIso,
          body.expiresAt ?? null,
        )
        .run();
      return c.json({ ok: true, request_id: c.get('requestId'), data: { id } }, 201);
    },
  );

  router.post('/feedback', requireAuth, requireCsrf, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    if (!active) {
      throw new ApiHttpError(403, 'NO_ACTIVE_WORKSPACE', 'Select a workspace first.');
    }
    const body = await parseValidatedJson(c, tenantFeedbackCreateSchema);
    const id = `fb_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO tenant_feedback_items (id, tenant_id, user_id, category, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?)`,
      )
      .bind(id, active.tenantId, user.id, body.category, body.message, nowIso)
      .run();
    return c.json({ ok: true, request_id: c.get('requestId'), data: { id } }, 201);
  });

  // 7. Founder Impact Analytics (BR-40: Strictly Aggregate + Small-Cohort Suppression + Zero Private Ledgers)
  router.get('/admin/impact-analytics', requireAuth, requirePlatformAdmin, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);

    const [tenantsCnt, projectsAgg, workersCnt, syncAgg, caseStudies] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM tenants WHERE status = 'active'`)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(estimated_cost_paise), 0) AS total_paise
           FROM projects WHERE archived_at IS NULL`,
        )
        .first<{ cnt: number; total_paise: number }>(),
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM workers WHERE status = 'active'`)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(batch_size), 0) AS items, COALESCE(SUM(succeeded_count), 0) AS synced,
                  COALESCE(SUM(conflict_count), 0) AS conflicts
           FROM offline_sync_batches`,
        )
        .first<{ items: number; synced: number; conflicts: number }>(),
      db
        .prepare(
          `SELECT cs.id, cs.title_en, cs.title_kn, cs.summary_en, cs.summary_kn,
                  cs.purpose, cs.audience, cs.retention_until, cs.withdrawn_at
           FROM founder_impact_case_studies cs
           INNER JOIN consent_records cr ON cr.id = cs.consent_record_id
           WHERE cs.withdrawn_at IS NULL AND cr.withdrawn_at IS NULL
           ORDER BY cs.created_at DESC LIMIT 20`,
        )
        .all(),
    ]);

    const activeBusinessesRaw = Number(tenantsCnt?.cnt ?? 0);
    const activeProjectsRaw = Number(projectsAgg?.cnt ?? 0);
    const workerCountRaw = Number(workersCnt?.cnt ?? 0);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        verified_traction: {
          small_cohort_suppressed_below: 5,
          active_businesses: suppressSmallCohortCount(activeBusinessesRaw),
          active_projects: suppressSmallCohortCount(activeProjectsRaw),
          canonical_worker_participation: suppressSmallCohortCount(workerCountRaw),
          eligible_construction_value_paise: Number(projectsAgg?.total_paise ?? 0),
          verified_company_revenue_paise: 0,
          offline_sync_health: {
            total_items: Number(syncAgg?.items ?? 0),
            synced_items: Number(syncAgg?.synced ?? 0),
            conflict_items: Number(syncAgg?.conflicts ?? 0),
          },
        },
        fictional_competition_demo: {
          labeled: true,
          note: 'Competition Demo uses isolated synthetic metrics only; never mixed into verified_traction.',
        },
        consent_approved_case_studies: caseStudies.results ?? [],
      },
    });
  });

  router.post(
    '/admin/impact-case-studies',
    requireAuth,
    requirePlatformAdmin,
    requireRecentAuth,
    requireCsrf,
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const body = await parseValidatedJson(c, impactCaseStudyCreateSchema);

      const consent = await db
        .prepare(
          `SELECT id, tenant_id, consent_scope, withdrawn_at FROM consent_records
           WHERE id = ? AND tenant_id = ? AND consent_scope = 'marketing_case_study' AND withdrawn_at IS NULL`,
        )
        .bind(body.consentRecordId, body.tenantId)
        .first<{ id: string }>();
      if (!consent) {
        throw new ApiHttpError(
          422,
          'MARKETING_CONSENT_REQUIRED',
          'Active marketing_case_study consent record is required.',
        );
      }

      const id = `ics_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO founder_impact_case_studies (
            id, tenant_id, title_en, title_kn, summary_en, summary_kn,
            purpose, audience, consent_record_id, retention_until, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          body.tenantId,
          body.titleEn,
          body.titleKn,
          body.summaryEn,
          body.summaryKn,
          body.purpose,
          body.audience,
          body.consentRecordId,
          body.retentionUntil,
          user.id,
          nowIso,
        )
        .run();

      return c.json({ ok: true, request_id: c.get('requestId'), data: { id } }, 201);
    },
  );

  // 8. Cloud Reliability, Free-Tier Quota Thresholds (70% / 90%) & Redacted Security Events
  router.get('/admin/cloud-health', requireAuth, requirePlatformAdmin, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);

    const [tableCnt, migCnt, secEvents] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'`)
        .first<{ cnt: number }>(),
      db.prepare(`SELECT COUNT(*) AS cnt FROM d1_migrations`).first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT id, event_type, severity, route, created_at
           FROM security_events
           ORDER BY created_at DESC LIMIT 50`,
        )
        .all(),
    ]);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        environment: c.env?.APP_ENV ?? 'development',
        version: c.env?.APP_VERSION ?? '0.9.0-phase9',
        d1_tables: Number(tableCnt?.cnt ?? 0),
        d1_migrations_applied: Number(migCnt?.cnt ?? 0),
        free_tier_thresholds: {
          warning_percent: 70,
          critical_percent: 90,
          workers_requests_daily_limit: 100_000,
          d1_reads_daily_limit: 5_000_000,
          d1_writes_daily_limit: 100_000,
          d1_storage_mb_limit: 500,
          live_cloudflare_billing_telemetry: 'unavailable',
        },
        recent_security_events: secEvents.results ?? [],
      },
    });
  });

  return router;
}
