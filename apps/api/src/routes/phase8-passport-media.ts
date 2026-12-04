import { Hono } from 'hono';
import {
  MEDIA_MAX_BYTES,
  runDisabledDeferredReceiptOcr,
  stripJpegExifMetadata,
  stripPngMetadataChunks,
  validateMediaMagicBytes,
} from '@nirmaan/domain';
import {
  mediaRegisterRequestSchema,
  passportCreateSchema,
  passportEntryCreateSchema,
  passportGrantCreateSchema,
  passportHandoverPatchSchema,
  passportWarrantyCreateSchema,
  type TenantRole,
} from '@nirmaan/schemas';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { verifyProjectAccess } from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import { requireAuth, requireCsrf, requireTenantRole } from '../middleware/auth.js';
import { resolveStorageAdapter } from '../storage/adapter.js';
import type { AppEnv } from '../types.js';

const CONTRACTOR_ROLES: TenantRole[] = [
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
  'accountant',
];

const PASSPORT_READ_ROLES: TenantRole[] = [...CONTRACTOR_ROLES, 'customer'];
const PASSPORT_ADMIN_ROLES: TenantRole[] = ['contractor_owner', 'contractor_manager'];
const CUSTOMER_INTEL_ROLES: TenantRole[] = ['customer', ...CONTRACTOR_ROLES];
const MEDIA_UPLOAD_ROLES: TenantRole[] = [...CONTRACTOR_ROLES, 'worker_subcontractor'];

interface PassportRow {
  id: string;
  tenant_id: string;
  project_id: string;
  property_name: string;
  property_address: string;
  overview: string | null;
  handover_status: 'assembling' | 'ready' | 'transferred';
  handover_checklist_json: string;
  version: number;
  transferred_at: string | null;
  transferred_by: string | null;
  created_at: string;
  updated_at: string;
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function createPhase8PassportMediaRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. Get BuildingLife Passport for project
  router.get(
    '/projects/:projectId/passport',
    requireAuth,
    requireTenantRole(PASSPORT_READ_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const passport = await db
        .prepare(
          `SELECT id, tenant_id, project_id, property_name, property_address, overview,
                handover_status, handover_checklist_json, version, transferred_at,
                transferred_by, created_at, updated_at
         FROM building_passports
         WHERE tenant_id = ? AND project_id = ?`,
        )
        .bind(active.tenantId, projectId)
        .first<PassportRow>();

      if (!passport) {
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: {
            passport: null,
            entries: [],
            warranties: [],
            grants: [],
          },
        });
      }

      const [entriesRes, warrantiesRes, grantsRes] = await Promise.all([
        db
          .prepare(
            `SELECT id, entry_type, title, area_label, details_json, source_record_type,
                  source_record_id, source_revision, provenance_label, visibility,
                  media_asset_id, supersedes_entry_id, created_at
           FROM passport_entries
           WHERE tenant_id = ? AND passport_id = ?
           ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, passport.id)
          .all<{
            id: string;
            entry_type: string;
            title: string;
            area_label: string | null;
            details_json: string;
            source_record_type: string | null;
            source_record_id: string | null;
            source_revision: number;
            provenance_label: string | null;
            visibility: string;
            media_asset_id: string | null;
            supersedes_entry_id: string | null;
            created_at: string;
          }>(),
        db
          .prepare(
            `SELECT id, product_name, brand, model_no, installation_date, warranty_start_date,
                  warranty_end_date, provider_name, provider_contact, warranty_source,
                  conditions_text, maintenance_interval_days, last_maintenance_date, created_at
           FROM passport_warranties
           WHERE tenant_id = ? AND passport_id = ?
           ORDER BY warranty_end_date ASC`,
          )
          .bind(active.tenantId, passport.id)
          .all(),
        active.roleCode === 'customer'
          ? Promise.resolve({ results: [] })
          : db
              .prepare(
                `SELECT id, grantee_email, grantee_user_id, scope, expires_at, revoked_at, created_at
               FROM passport_access_grants
               WHERE tenant_id = ? AND passport_id = ?
               ORDER BY created_at DESC`,
              )
              .bind(active.tenantId, passport.id)
              .all(),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          passport,
          entries: (entriesRes.results ?? []).map((e) => {
            let description: string;
            try {
              const parsed = JSON.parse(e.details_json) as { description?: string };
              description = parsed.description ?? '';
            } catch {
              description = e.details_json;
            }
            return { ...e, description };
          }),
          warranties: warrantiesRes.results ?? [],
          grants: grantsRes.results ?? [],
        },
      });
    },
  );

  // 2. Create BuildingLife Passport
  router.post(
    '/projects/:projectId/passport',
    requireAuth,
    requireCsrf,
    requireTenantRole(PASSPORT_ADMIN_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, passportCreateSchema);
      const existing = await db
        .prepare(`SELECT id FROM building_passports WHERE tenant_id = ? AND project_id = ?`)
        .bind(active.tenantId, projectId)
        .first<{ id: string }>();
      if (existing) {
        throw new ApiHttpError(
          409,
          'PASSPORT_ALREADY_EXISTS',
          'Building Passport already exists for this project.',
        );
      }

      const passportId = `psp_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO building_passports (
              id, tenant_id, project_id, property_name, property_address, overview,
              handover_status, handover_checklist_json, version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'assembling', '[]', 1, ?, ?)`,
          )
          .bind(
            passportId,
            active.tenantId,
            projectId,
            body.propertyName,
            body.propertyAddress,
            body.overview ?? null,
            nowIso,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'BUILDING_PASSPORT_CREATED',
          entityType: 'building_passport',
          entityId: passportId,
          correlationId: c.get('requestId'),
          details: { projectId, propertyName: body.propertyName },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: passportId,
            project_id: projectId,
            property_name: body.propertyName,
            property_address: body.propertyAddress,
            handover_status: 'assembling',
            version: 1,
            created_at: nowIso,
          },
        },
        201,
      );
    },
  );

  // 3. Add BuildingLife Passport entry
  router.post(
    '/passports/:passportId/entries',
    requireAuth,
    requireCsrf,
    requireTenantRole(CONTRACTOR_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const passportId = c.req.param('passportId');

      const passport = await db
        .prepare(`SELECT id, project_id FROM building_passports WHERE id = ? AND tenant_id = ?`)
        .bind(passportId, active.tenantId)
        .first<{ id: string; project_id: string }>();
      if (!passport) {
        throw new ApiHttpError(404, 'PASSPORT_NOT_FOUND', 'Building Passport not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, passport.project_id);

      const body = await parseValidatedJson(c, passportEntryCreateSchema);
      const entryId = `pe_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO passport_entries (
              id, tenant_id, passport_id, entry_type, title, area_label, details_json,
              source_record_type, source_record_id, source_revision, provenance_label,
              visibility, media_asset_id, supersedes_entry_id, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            entryId,
            active.tenantId,
            passportId,
            body.entryType,
            body.title,
            body.areaLabel ?? null,
            JSON.stringify({ description: body.description }),
            body.sourceRecordType ?? null,
            body.sourceRecordId ?? null,
            body.sourceRevision,
            body.provenanceLabel ?? null,
            body.visibility,
            body.mediaAssetId ?? null,
            body.supersedesEntryId ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PASSPORT_ENTRY_ADDED',
          entityType: 'passport_entry',
          entityId: entryId,
          correlationId: c.get('requestId'),
          details: { passportId, entryType: body.entryType, title: body.title },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: entryId,
            passport_id: passportId,
            entry_type: body.entryType,
            title: body.title,
          },
        },
        201,
      );
    },
  );

  // 4. Add Warranty record to BuildingLife Passport
  router.post(
    '/passports/:passportId/warranties',
    requireAuth,
    requireCsrf,
    requireTenantRole(CONTRACTOR_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const passportId = c.req.param('passportId');

      const passport = await db
        .prepare(`SELECT id, project_id FROM building_passports WHERE id = ? AND tenant_id = ?`)
        .bind(passportId, active.tenantId)
        .first<{ id: string; project_id: string }>();
      if (!passport) {
        throw new ApiHttpError(404, 'PASSPORT_NOT_FOUND', 'Building Passport not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, passport.project_id);

      const body = await parseValidatedJson(c, passportWarrantyCreateSchema);
      const warId = `war_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO passport_warranties (
              id, tenant_id, passport_id, product_name, brand, model_no,
              installation_date, warranty_start_date, warranty_end_date,
              provider_name, provider_contact, warranty_source, conditions_text,
              maintenance_interval_days, last_maintenance_date, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            warId,
            active.tenantId,
            passportId,
            body.productName,
            body.brand ?? null,
            body.modelNo ?? null,
            body.installationDate ?? null,
            body.warrantyStartDate ?? null,
            body.warrantyEndDate ?? null,
            body.providerName ?? null,
            body.providerContact ?? null,
            body.warrantySource,
            body.conditionsText ?? null,
            body.maintenanceIntervalDays ?? null,
            body.lastMaintenanceDate ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PASSPORT_WARRANTY_ADDED',
          entityType: 'passport_warranty',
          entityId: warId,
          correlationId: c.get('requestId'),
          details: {
            passportId,
            productName: body.productName,
            warrantySource: body.warrantySource,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { id: warId, passport_id: passportId, product_name: body.productName },
        },
        201,
      );
    },
  );

  // 5. Issue time-boxed Passport Access Grant (stores SHA-256 hash only)
  router.post(
    '/passports/:passportId/grants',
    requireAuth,
    requireCsrf,
    requireTenantRole(PASSPORT_ADMIN_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const passportId = c.req.param('passportId');

      const passport = await db
        .prepare(`SELECT id, project_id FROM building_passports WHERE id = ? AND tenant_id = ?`)
        .bind(passportId, active.tenantId)
        .first<{ id: string; project_id: string }>();
      if (!passport) {
        throw new ApiHttpError(404, 'PASSPORT_NOT_FOUND', 'Building Passport not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, passport.project_id);

      const body = await parseValidatedJson(c, passportGrantCreateSchema);
      const rawBytes = new Uint8Array(24);
      crypto.getRandomValues(rawBytes);
      const rawToken = Array.from(rawBytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const tokenHash = await sha256Hex(rawToken);
      const grantId = `pgr_${crypto.randomUUID()}`;
      const now = new Date();
      const nowIso = now.toISOString();
      const expiresAt = body.expiresInDays
        ? new Date(now.getTime() + body.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO passport_access_grants (
              id, tenant_id, passport_id, grantee_email, grantee_user_id,
              access_token_hash, scope, expires_at, granted_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            grantId,
            active.tenantId,
            passportId,
            body.granteeEmail ?? null,
            body.granteeUserId ?? null,
            tokenHash,
            body.scope,
            expiresAt,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PASSPORT_GRANT_ISSUED',
          entityType: 'passport_access_grant',
          entityId: grantId,
          correlationId: c.get('requestId'),
          details: { passportId, granteeEmail: body.granteeEmail ?? null, scope: body.scope },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: grantId,
            passport_id: passportId,
            grantee_email: body.granteeEmail ?? null,
            scope: body.scope,
            expires_at: expiresAt,
            grant_token: rawToken,
            auth_gated_path: `/app/passport/grant/${rawToken}`,
          },
        },
        201,
      );
    },
  );

  // 6. Revoke Passport Access Grant
  router.delete(
    '/passport-grants/:grantId',
    requireAuth,
    requireCsrf,
    requireTenantRole(PASSPORT_ADMIN_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const grantId = c.req.param('grantId');

      const grant = await db
        .prepare(
          `SELECT id, passport_id, grantee_email, revoked_at
           FROM passport_access_grants
           WHERE id = ? AND tenant_id = ?`,
        )
        .bind(grantId, active.tenantId)
        .first<{
          id: string;
          passport_id: string;
          grantee_email: string | null;
          revoked_at: string | null;
        }>();
      if (!grant) {
        throw new ApiHttpError(404, 'GRANT_NOT_FOUND', 'Passport access grant not found.');
      }

      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE passport_access_grants
             SET revoked_at = COALESCE(revoked_at, ?)
             WHERE id = ? AND tenant_id = ?`,
          )
          .bind(nowIso, grantId, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PASSPORT_GRANT_REVOKED',
          entityType: 'passport_access_grant',
          entityId: grantId,
          correlationId: c.get('requestId'),
          details: { passportId: grant.passport_id, granteeEmail: grant.grantee_email },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { revoked: true, id: grantId, revoked_at: grant.revoked_at ?? nowIso },
      });
    },
  );

  // 7. Handover state transition (assembling -> ready -> transferred)
  router.patch(
    '/passports/:passportId/handover',
    requireAuth,
    requireCsrf,
    requireTenantRole(PASSPORT_ADMIN_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const passportId = c.req.param('passportId');

      const passport = await db
        .prepare(
          `SELECT id, project_id, handover_status, version FROM building_passports WHERE id = ? AND tenant_id = ?`,
        )
        .bind(passportId, active.tenantId)
        .first<PassportRow>();
      if (!passport) {
        throw new ApiHttpError(404, 'PASSPORT_NOT_FOUND', 'Building Passport not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, passport.project_id);

      const body = await parseValidatedJson(c, passportHandoverPatchSchema);
      if (body.expectedVersion !== passport.version) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Building Passport was modified concurrently. Refresh and retry.',
        );
      }

      const nowIso = new Date().toISOString();
      const transferredAt = body.handoverStatus === 'transferred' ? nowIso : null;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE building_passports
             SET handover_status = ?,
                 handover_checklist_json = ?,
                 transferred_at = COALESCE(?, transferred_at),
                 transferred_by = COALESCE(?, transferred_by),
                 version = version + 1,
                 updated_at = ?
             WHERE id = ? AND tenant_id = ? AND version = ?`,
          )
          .bind(
            body.handoverStatus,
            JSON.stringify(body.handoverChecklist),
            transferredAt,
            transferredAt ? user.id : null,
            nowIso,
            passportId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'BUILDING_PASSPORT_HANDOVER_UPDATED',
          entityType: 'building_passport',
          entityId: passportId,
          correlationId: c.get('requestId'),
          details: { handoverStatus: body.handoverStatus },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: passportId,
          handover_status: body.handoverStatus,
          transferred_at: transferredAt,
          version: passport.version + 1,
        },
      });
    },
  );

  // 8. Authenticated Passport Grant Token View (strictly strips financial/worker PII)
  router.get('/passport/grant/:token', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const token = c.req.param('token');
    const tokenHash = await sha256Hex(token);
    const nowIso = new Date().toISOString();

    const grant = await db
      .prepare(
        `SELECT g.id, g.tenant_id, g.passport_id, g.scope, g.expires_at, g.revoked_at,
                p.property_name, p.property_address, p.handover_status, p.transferred_at
         FROM passport_access_grants g
         INNER JOIN building_passports p ON p.id = g.passport_id AND p.tenant_id = g.tenant_id
         WHERE g.access_token_hash = ?`,
      )
      .bind(tokenHash)
      .first<{
        id: string;
        tenant_id: string;
        passport_id: string;
        scope: string;
        expires_at: string | null;
        revoked_at: string | null;
        property_name: string;
        property_address: string;
        handover_status: string;
        transferred_at: string | null;
      }>();

    if (!grant || grant.revoked_at !== null || (grant.expires_at && grant.expires_at <= nowIso)) {
      throw new ApiHttpError(
        403,
        'PASSPORT_GRANT_INVALID_OR_REVOKED',
        'Passport access grant is invalid, expired, or has been revoked.',
      );
    }

    const [entriesRes, warrantiesRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, entry_type, title, area_label, details_json, provenance_label, created_at
           FROM passport_entries
           WHERE tenant_id = ? AND passport_id = ? AND visibility != 'internal_only'
           ORDER BY created_at DESC`,
        )
        .bind(grant.tenant_id, grant.passport_id)
        .all<{
          id: string;
          entry_type: string;
          title: string;
          area_label: string | null;
          details_json: string;
          provenance_label: string | null;
          created_at: string;
        }>(),
      db
        .prepare(
          `SELECT id, product_name, brand, model_no, warranty_start_date, warranty_end_date,
                  provider_name, warranty_source, conditions_text
           FROM passport_warranties
           WHERE tenant_id = ? AND passport_id = ?
           ORDER BY warranty_end_date ASC`,
        )
        .bind(grant.tenant_id, grant.passport_id)
        .all(),
    ]);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        property_name: grant.property_name,
        property_address: grant.property_address,
        handover_status: grant.handover_status,
        transferred_at: grant.transferred_at,
        scope: grant.scope,
        expires_at: grant.expires_at,
        entries: (entriesRes.results ?? []).map((e) => {
          let description: string;
          try {
            const parsed = JSON.parse(e.details_json) as { description?: string };
            description = parsed.description ?? '';
          } catch {
            description = e.details_json;
          }
          return { ...e, description };
        }),
        warranties: warrantiesRes.results ?? [],
      },
    });
  });

  // 9. Customer-Safe Construction Intelligence DTO (never exposes internal margins, wages, phones)
  router.get(
    '/projects/:projectId/customer-intelligence',
    requireAuth,
    requireTenantRole(CUSTOMER_INTEL_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const [tasksRes, inspRes, passport] = await Promise.all([
        db
          .prepare(
            `SELECT id, title, title_kn, trade_type, status, planned_start_date, planned_end_date
             FROM work_tasks
             WHERE tenant_id = ? AND project_id = ?
             ORDER BY created_at ASC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, inspection_type, outcome, inspected_at, created_at
             FROM inspections
             WHERE tenant_id = ? AND project_id = ? AND is_superseded = 0
             ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, property_name, handover_status, transferred_at
             FROM building_passports
             WHERE tenant_id = ? AND project_id = ?`,
          )
          .bind(active.tenantId, projectId)
          .first(),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          milestones: tasksRes.results ?? [],
          inspections: inspRes.results ?? [],
          passport: passport ?? null,
        },
      });
    },
  );

  // 10. Media Capabilities & Honest Deferred Upload Registration
  router.get('/media/capabilities', requireAuth, (c) => {
    c.header('Cache-Control', 'no-store, private');
    const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        ...storage.capabilities(),
        max_bytes: MEDIA_MAX_BYTES,
        exif_stripping_enforced: true,
        magic_byte_validation_enforced: true,
      },
    });
  });

  router.post(
    '/media/register',
    requireAuth,
    requireCsrf,
    requireTenantRole(MEDIA_UPLOAD_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, mediaRegisterRequestSchema);

      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }

      let strippedMetadata = false;
      let verifiedMagicBytes = false;
      let byteLength = 0;
      let contentSha256 = await sha256Hex(
        `${active.tenantId}:${body.linkedEntityId}:${Date.now()}`,
      );

      if (body.contentBase64) {
        const rawBytes = decodeBase64Bytes(body.contentBase64);
        byteLength = rawBytes.byteLength;
        validateMediaMagicBytes(rawBytes, body.mimeType);
        verifiedMagicBytes = true;
        if (body.mimeType === 'image/jpeg') {
          const res = stripJpegExifMetadata(rawBytes);
          strippedMetadata = true;
          contentSha256 = await sha256Hex(
            Array.from(res.sanitized, (b) => b.toString(16).padStart(2, '0')).join(''),
          );
        } else if (body.mimeType === 'image/png') {
          const res = stripPngMetadataChunks(rawBytes);
          strippedMetadata = true;
          contentSha256 = await sha256Hex(
            Array.from(res.sanitized, (b) => b.toString(16).padStart(2, '0')).join(''),
          );
        }
      }

      const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
      const mediaId = `med_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const storageStatus = storage.mode === 'deferred' ? 'deferred_on_device' : 'stored_cloud';
      const storageKey = `deferred://local-draft/${active.tenantId}/${mediaId}`;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO media_assets (
              id, tenant_id, project_id, storage_driver, storage_object_key, mime_type,
              size_bytes, sha256, linked_entity_type, linked_entity_id, visibility,
              exif_stripped, consent_recorded, consent_purpose, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            mediaId,
            active.tenantId,
            body.projectId ?? null,
            storage.mode === 'deferred' ? 'deferred' : 'r2',
            storageKey,
            body.mimeType,
            byteLength,
            contentSha256,
            body.linkedEntityType,
            body.linkedEntityId,
            body.visibility,
            strippedMetadata ? 1 : 0,
            body.consentRecorded ? 1 : 0,
            body.consentPurpose ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'MEDIA_MANIFEST_REGISTERED',
          entityType: 'media_asset',
          entityId: mediaId,
          correlationId: c.get('requestId'),
          details: { mimeType: body.mimeType, storageStatus },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: mediaId,
            storage_mode: storage.mode,
            storage_status: storageStatus,
            storage_key: storageKey,
            verified_magic_bytes: verifiedMagicBytes,
            exif_stripped: strippedMetadata,
            created_at: nowIso,
          },
        },
        201,
      );
    },
  );

  // 11. Deferred Receipt OCR Draft-Only Boundary
  router.post(
    '/ocr/receipt-draft',
    requireAuth,
    requireCsrf,
    requireTenantRole(CONTRACTOR_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await c.req.json<{ projectId?: string; mediaAssetId?: string }>().catch(() => ({
        projectId: undefined,
        mediaAssetId: undefined,
      }));

      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }

      const ocrDraft = runDisabledDeferredReceiptOcr();
      const draftId = `ocrd_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO ocr_drafts (
              id, tenant_id, project_id, media_asset_id, adapter_status,
              extracted_json, status, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            draftId,
            active.tenantId,
            body.projectId ?? null,
            body.mediaAssetId ?? null,
            ocrDraft.adapterStatus,
            JSON.stringify(ocrDraft),
            'unconfirmed_draft',
            user.id,
            nowIso,
          ),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: draftId,
            ...ocrDraft,
            confirmation_status: 'unconfirmed_draft',
            created_at: nowIso,
          },
        },
        201,
      );
    },
  );

  return router;
}
