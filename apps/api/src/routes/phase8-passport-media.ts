import { Hono } from 'hono';
import {
  extractAndValidateImageDimensions,
  MEDIA_MAX_BYTES,
  runDisabledDeferredReceiptOcr,
  stripJpegExifMetadata,
  stripPngMetadataChunks,
  stripWebpMetadataChunks,
  validateMediaMagicBytes,
} from '@gahariel/domain';
import {
  mediaRegisterRequestSchema,
  passportCreateSchema,
  passportEntryCreateSchema,
  passportGrantCreateSchema,
  passportHandoverPatchSchema,
  passportWarrantyCreateSchema,
  type TenantRole,
} from '@gahariel/schemas';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireTenantRole,
  requireEntitledTenantRole,
} from '../middleware/auth.js';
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

async function resolveAndVerifyLinkedMediaEntity(
  db: D1Database,
  tenantId: string,
  projectId: string | null,
  linkedEntityType: string,
  linkedEntityId: string,
): Promise<{ exists: boolean; resolvedProjectId: string | null }> {
  switch (linkedEntityType) {
    case 'hidden_work': {
      const row = projectId
        ? await db
            .prepare(
              `SELECT id, project_id FROM hidden_work_records WHERE id = ? AND tenant_id = ? AND project_id = ?`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string }>()
        : await db
            .prepare(
              `SELECT id, project_id FROM hidden_work_records WHERE id = ? AND tenant_id = ?`,
            )
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string }>();
      return { exists: Boolean(row), resolvedProjectId: row?.project_id ?? projectId };
    }
    case 'inspection': {
      const row = projectId
        ? await db
            .prepare(
              `SELECT id, project_id FROM inspections WHERE id = ? AND tenant_id = ? AND project_id = ?`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string }>()
        : await db
            .prepare(`SELECT id, project_id FROM inspections WHERE id = ? AND tenant_id = ?`)
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string }>();
      return { exists: Boolean(row), resolvedProjectId: row?.project_id ?? projectId };
    }
    case 'passport_entry': {
      const row = projectId
        ? await db
            .prepare(
              `SELECT pe.id, bp.project_id FROM passport_entries pe
               INNER JOIN building_passports bp ON bp.id = pe.passport_id AND bp.tenant_id = pe.tenant_id
               WHERE pe.id = ? AND pe.tenant_id = ? AND bp.project_id = ?`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string }>()
        : await db
            .prepare(
              `SELECT pe.id, bp.project_id FROM passport_entries pe
               INNER JOIN building_passports bp ON bp.id = pe.passport_id AND bp.tenant_id = pe.tenant_id
               WHERE pe.id = ? AND pe.tenant_id = ?`,
            )
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string }>();
      return { exists: Boolean(row), resolvedProjectId: row?.project_id ?? projectId };
    }
    case 'warranty': {
      const row = projectId
        ? await db
            .prepare(
              `SELECT pw.id, bp.project_id FROM passport_warranties pw
               INNER JOIN building_passports bp ON bp.id = pw.passport_id AND bp.tenant_id = pw.tenant_id
               WHERE pw.id = ? AND pw.tenant_id = ? AND bp.project_id = ?`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string }>()
        : await db
            .prepare(
              `SELECT pw.id, bp.project_id FROM passport_warranties pw
               INNER JOIN building_passports bp ON bp.id = pw.passport_id AND bp.tenant_id = pw.tenant_id
               WHERE pw.id = ? AND pw.tenant_id = ?`,
            )
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string }>();
      return { exists: Boolean(row), resolvedProjectId: row?.project_id ?? projectId };
    }
    case 'site_progress': {
      const row = projectId
        ? await db
            .prepare(
              `SELECT id, project_id FROM project_updates WHERE id = ? AND tenant_id = ? AND project_id = ?`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string }>()
        : await db
            .prepare(`SELECT id, project_id FROM project_updates WHERE id = ? AND tenant_id = ?`)
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string }>();
      return { exists: Boolean(row), resolvedProjectId: row?.project_id ?? projectId };
    }
    case 'worker_profile': {
      const row = await db
        .prepare(`SELECT id FROM worker_profiles WHERE id = ? AND tenant_id = ?`)
        .bind(linkedEntityId, tenantId)
        .first<{ id: string }>();
      return { exists: Boolean(row), resolvedProjectId: projectId };
    }
    case 'supplier_challan': {
      const row = projectId
        ? await db
            .prepare(
              `SELECT id, project_id FROM supplier_purchases WHERE id = ? AND tenant_id = ? AND (project_id = ? OR project_id IS NULL)`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string | null }>()
        : await db
            .prepare(`SELECT id, project_id FROM supplier_purchases WHERE id = ? AND tenant_id = ?`)
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string | null }>();
      return { exists: Boolean(row), resolvedProjectId: row?.project_id ?? projectId };
    }
    case 'receipt_ocr': {
      const ocrRow = projectId
        ? await db
            .prepare(
              `SELECT id, project_id FROM ocr_drafts WHERE id = ? AND tenant_id = ? AND (project_id = ? OR project_id IS NULL)`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string | null }>()
        : await db
            .prepare(`SELECT id, project_id FROM ocr_drafts WHERE id = ? AND tenant_id = ?`)
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string | null }>();
      if (ocrRow) {
        return { exists: true, resolvedProjectId: ocrRow.project_id ?? projectId };
      }
      const expRow = projectId
        ? await db
            .prepare(
              `SELECT id, project_id FROM expenses WHERE id = ? AND tenant_id = ? AND project_id = ?`,
            )
            .bind(linkedEntityId, tenantId, projectId)
            .first<{ id: string; project_id: string | null }>()
        : await db
            .prepare(`SELECT id, project_id FROM expenses WHERE id = ? AND tenant_id = ?`)
            .bind(linkedEntityId, tenantId)
            .first<{ id: string; project_id: string | null }>();
      return { exists: Boolean(expRow), resolvedProjectId: expRow?.project_id ?? projectId };
    }
    default:
      return { exists: false, resolvedProjectId: null };
  }
}

function decodeBase64BytesSafe(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) {
    throw new ApiHttpError(422, 'INVALID_BASE64', 'Malformed base64 media payload.');
  }
  try {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    throw new ApiHttpError(422, 'INVALID_BASE64', 'Malformed base64 media payload.');
  }
}

async function sha256BytesHex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseEntryDescription(detailsJson: string): string {
  try {
    const parsed = JSON.parse(detailsJson) as { description?: string };
    return parsed.description ?? '';
  } catch {
    return '';
  }
}

export function createPhase8PassportMediaRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. Get BuildingLife Passport for project (strict customer-safe visibility filtering)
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

      const isCustomer = active.roleCode === 'customer';
      const [entriesRes, warrantiesRes, grantsRes] = await Promise.all([
        db
          .prepare(
            `SELECT id, entry_type, title, area_label, details_json, source_record_type,
                    source_record_id, source_revision, provenance_label, visibility,
                    media_asset_id, supersedes_entry_id, created_at
             FROM passport_entries
             WHERE tenant_id = ? AND passport_id = ?
               ${isCustomer ? "AND visibility != 'internal_only'" : ''}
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
        isCustomer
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

      const rawEntries = entriesRes.results ?? [];
      const entries = isCustomer
        ? rawEntries.map((e) => ({
            id: e.id,
            entry_type: e.entry_type,
            title: e.title,
            area_label: e.area_label,
            description: parseEntryDescription(e.details_json),
            provenance_label: e.provenance_label,
            created_at: e.created_at,
          }))
        : rawEntries.map((e) => ({
            ...e,
            description: parseEntryDescription(e.details_json),
          }));

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          passport: isCustomer
            ? {
                id: passport.id,
                property_name: passport.property_name,
                property_address: passport.property_address,
                overview: passport.overview,
                handover_status: passport.handover_status,
                transferred_at: passport.transferred_at,
              }
            : passport,
          entries,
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
    requireEntitledTenantRole(PASSPORT_ADMIN_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, passportCreateSchema);
      const endpoint = `/api/v1/projects/${projectId}/passport`;
      const idem = await resolveIdempotency({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        endpoint,
        clientMutationId: body.clientMutationId,
        headerKey: c.req.header('idempotency-key'),
        payload: body,
      });
      if (idem.cached) {
        return c.json(idem.cached.body, idem.cached.status as 201);
      }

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
      const responseBody = {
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
      };

      const stmts: D1PreparedStatement[] = [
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
      ];

      if (idem.key && idem.requestSha256) {
        stmts.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, stmts);
      return c.json(responseBody, 201);
    },
  );

  // 3. Add BuildingLife Passport entry (validates linked source & media against project)
  router.post(
    '/passports/:passportId/entries',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(CONTRACTOR_ROLES),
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
      const endpoint = `/api/v1/passports/${passportId}/entries`;
      const idem = await resolveIdempotency({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        endpoint,
        clientMutationId: body.clientMutationId,
        headerKey: c.req.header('idempotency-key'),
        payload: body,
      });
      if (idem.cached) {
        return c.json(idem.cached.body, idem.cached.status as 201);
      }

      if (body.mediaAssetId) {
        const medRow = await db
          .prepare(`SELECT id FROM media_assets WHERE id = ? AND tenant_id = ? AND project_id = ?`)
          .bind(body.mediaAssetId, active.tenantId, passport.project_id)
          .first<{ id: string }>();
        if (!medRow) {
          throw new ApiHttpError(
            422,
            'INVALID_MEDIA_REF',
            'Media asset does not belong to this project.',
          );
        }
      }

      if (body.sourceRecordType === 'hidden_work' && body.sourceRecordId) {
        const hwRow = await db
          .prepare(
            `SELECT id FROM hidden_work_records WHERE id = ? AND tenant_id = ? AND project_id = ?`,
          )
          .bind(body.sourceRecordId, active.tenantId, passport.project_id)
          .first<{ id: string }>();
        if (!hwRow) {
          throw new ApiHttpError(
            422,
            'INVALID_SOURCE_REF',
            'HiddenWork record does not belong to this project.',
          );
        }
      } else if (body.sourceRecordType === 'inspection' && body.sourceRecordId) {
        const inspRow = await db
          .prepare(`SELECT id FROM inspections WHERE id = ? AND tenant_id = ? AND project_id = ?`)
          .bind(body.sourceRecordId, active.tenantId, passport.project_id)
          .first<{ id: string }>();
        if (!inspRow) {
          throw new ApiHttpError(
            422,
            'INVALID_SOURCE_REF',
            'Inspection record does not belong to this project.',
          );
        }
      }

      const entryId = `pe_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: entryId,
          passport_id: passportId,
          entry_type: body.entryType,
          title: body.title,
        },
      };

      const stmts: D1PreparedStatement[] = [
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
      ];

      if (idem.key && idem.requestSha256) {
        stmts.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, stmts);
      return c.json(responseBody, 201);
    },
  );

  // 4. Add Warranty record to BuildingLife Passport
  router.post(
    '/passports/:passportId/warranties',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(CONTRACTOR_ROLES),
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
      const endpoint = `/api/v1/passports/${passportId}/warranties`;
      const idem = await resolveIdempotency({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        endpoint,
        clientMutationId: body.clientMutationId,
        headerKey: c.req.header('idempotency-key'),
        payload: body,
      });
      if (idem.cached) {
        return c.json(idem.cached.body, idem.cached.status as 201);
      }

      const warId = `war_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: { id: warId, passport_id: passportId, product_name: body.productName },
      };

      const stmts: D1PreparedStatement[] = [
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
      ];

      if (idem.key && idem.requestSha256) {
        stmts.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, stmts);
      return c.json(responseBody, 201);
    },
  );

  // 5. Issue recipient-bound Passport Access Grant (stores SHA-256 hash only)
  router.post(
    '/passports/:passportId/grants',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PASSPORT_ADMIN_ROLES),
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
      if (!body.granteeUserId && !body.granteeEmail) {
        throw new ApiHttpError(
          422,
          'RECIPIENT_REQUIRED',
          'A recipient user ID or email is required for passport access grants.',
        );
      }

      const endpoint = `/api/v1/passports/${passportId}/grants`;
      const idem = await resolveIdempotency({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        endpoint,
        clientMutationId: body.clientMutationId,
        headerKey: c.req.header('idempotency-key'),
        payload: body,
      });
      if (idem.cached) {
        return c.json(idem.cached.body, idem.cached.status as 201);
      }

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

      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: grantId,
          passport_id: passportId,
          grantee_email: body.granteeEmail ?? null,
          grantee_user_id: body.granteeUserId ?? null,
          scope: body.scope,
          expires_at: expiresAt,
          grant_token: rawToken,
          auth_gated_path: `/app/contractor/projects/${passport.project_id}/passport`,
        },
      };

      const stmts: D1PreparedStatement[] = [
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
            body.granteeEmail?.toLowerCase() ?? null,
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
          details: { passportId, scope: body.scope },
          createdAt: nowIso,
        }),
      ];

      if (idem.key && idem.requestSha256) {
        stmts.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, stmts);
      return c.json(responseBody, 201);
    },
  );

  // 6. Revoke Passport Access Grant (validates project-level authorization)
  router.delete(
    '/passport-grants/:grantId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PASSPORT_ADMIN_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const grantId = c.req.param('grantId');

      const grant = await db
        .prepare(
          `SELECT g.id, g.passport_id, g.revoked_at, p.project_id
           FROM passport_access_grants g
           INNER JOIN building_passports p ON p.id = g.passport_id AND p.tenant_id = g.tenant_id
           WHERE g.id = ? AND g.tenant_id = ?`,
        )
        .bind(grantId, active.tenantId)
        .first<{
          id: string;
          passport_id: string;
          revoked_at: string | null;
          project_id: string;
        }>();
      if (!grant) {
        throw new ApiHttpError(404, 'GRANT_NOT_FOUND', 'Passport access grant not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, grant.project_id);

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
          details: { passportId: grant.passport_id },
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

  // 7. Atomic Handover transition (strict Assembling -> Ready -> Transferred + version lock + checklist)
  router.patch(
    '/passports/:passportId/handover',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PASSPORT_ADMIN_ROLES),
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
      const endpoint = `/api/v1/passports/${passportId}/handover`;
      const idem = await resolveIdempotency({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        endpoint,
        clientMutationId: body.clientMutationId,
        headerKey: c.req.header('idempotency-key'),
        payload: body,
      });
      if (idem.cached) {
        return c.json(idem.cached.body, idem.cached.status as 200);
      }

      if (body.expectedVersion !== passport.version) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Building Passport was modified concurrently. Refresh and retry.',
        );
      }

      if (passport.handover_status === 'transferred') {
        throw new ApiHttpError(
          422,
          'PASSPORT_ALREADY_TRANSFERRED',
          'This Building Passport has already been transferred and cannot be modified or re-transferred.',
        );
      }

      if (passport.handover_status === 'assembling' && body.handoverStatus === 'transferred') {
        throw new ApiHttpError(
          422,
          'INVALID_HANDOVER_TRANSITION',
          `Cannot transition passport directly from ${passport.handover_status} to ${body.handoverStatus}. Follow Assembling -> Ready -> Transferred.`,
        );
      }

      if (body.handoverStatus === 'transferred') {
        if (!body.transferredToUserId) {
          throw new ApiHttpError(
            422,
            'HANDOVER_RECIPIENT_REQUIRED',
            'An authorized recipient user ID (transferredToUserId) is required to complete passport handover.',
          );
        }
        const [projectRow, projectMember, ownerManagerMember] = await Promise.all([
          db
            .prepare(`SELECT customer_id FROM projects WHERE id = ?1 AND tenant_id = ?2`)
            .bind(passport.project_id, active.tenantId)
            .first<{ customer_id: string | null }>(),
          db
            .prepare(
              `SELECT id FROM project_memberships
               WHERE tenant_id = ?1 AND project_id = ?2 AND user_id = ?3 AND status = 'active'`,
            )
            .bind(active.tenantId, passport.project_id, body.transferredToUserId)
            .first<{ id: string }>(),
          db
            .prepare(
              `SELECT user_id FROM tenant_memberships
               WHERE tenant_id = ?1 AND user_id = ?2 AND status = 'active'
                 AND role_code IN ('contractor_owner', 'contractor_manager')`,
            )
            .bind(active.tenantId, body.transferredToUserId)
            .first<{ user_id: string }>(),
        ]);
        const isProjectCustomer = projectRow?.customer_id === body.transferredToUserId;
        if (!isProjectCustomer && !projectMember && !ownerManagerMember) {
          throw new ApiHttpError(
            422,
            'HANDOVER_RECIPIENT_NOT_AUTHORIZED',
            'Specified handover recipient lacks project-specific authorization for this building passport.',
          );
        }
      }

      if (body.handoverStatus === 'ready' || body.handoverStatus === 'transferred') {
        if (
          body.handoverChecklist.length === 0 ||
          body.handoverChecklist.some((item) => !item.checked)
        ) {
          throw new ApiHttpError(
            422,
            'HANDOVER_CHECKLIST_INCOMPLETE',
            'All handover checklist items must be completed and checked.',
          );
        }
      }

      const nowIso = new Date().toISOString();
      const transferredAt = body.handoverStatus === 'transferred' ? nowIso : null;
      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: passportId,
          handover_status: body.handoverStatus,
          transferred_at: transferredAt,
          transferred_to_user_id:
            body.handoverStatus === 'transferred' ? body.transferredToUserId : null,
          version: passport.version + 1,
          legal_title_disclaimer:
            'Digital construction record handover only; not a legal property title transfer.',
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO passport_version_locks (tenant_id, passport_id, passport_version, locked_at)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(active.tenantId, passportId, body.expectedVersion, nowIso),
        db
          .prepare(
            `UPDATE building_passports
             SET handover_status = ?,
                 handover_checklist_json = ?,
                 transferred_at = COALESCE(?, transferred_at),
                 transferred_by = COALESCE(?, transferred_by),
                 transferred_to_user_id = COALESCE(?, transferred_to_user_id),
                 version = version + 1,
                 updated_at = ?
             WHERE id = ? AND tenant_id = ? AND version = ?`,
          )
          .bind(
            body.handoverStatus,
            JSON.stringify(body.handoverChecklist),
            transferredAt,
            transferredAt ? user.id : null,
            body.handoverStatus === 'transferred' ? (body.transferredToUserId ?? null) : null,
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
          details: {
            handoverStatus: body.handoverStatus,
            ...(body.transferredToUserId ? { transferredToUserId: body.transferredToUserId } : {}),
          },
          createdAt: nowIso,
        }),
      ];

      if (idem.key && idem.requestSha256) {
        stmts.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 200,
            responseBody,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, stmts);
      return c.json(responseBody, 200);
    },
  );

  // 8. Recipient-Bound Authenticated Passport Grant Token View (never exposes internal-only entries or contractor PII)
  router.get('/passport/grant/:token', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const token = c.req.param('token');
    const tokenHash = await sha256Hex(token);
    const nowIso = new Date().toISOString();

    const grant = await db
      .prepare(
        `SELECT g.id, g.tenant_id, g.passport_id, g.grantee_user_id, g.grantee_email,
                g.scope, g.expires_at, g.revoked_at,
                p.property_name, p.property_address, p.handover_status, p.transferred_at,
                t.status AS tenant_status, pr.archived_at AS project_archived_at
         FROM passport_access_grants g
         INNER JOIN building_passports p ON p.id = g.passport_id AND p.tenant_id = g.tenant_id
         INNER JOIN tenants t ON t.id = g.tenant_id
         INNER JOIN projects pr ON pr.id = p.project_id AND pr.tenant_id = p.tenant_id
         WHERE g.access_token_hash = ?`,
      )
      .bind(tokenHash)
      .first<{
        id: string;
        tenant_id: string;
        passport_id: string;
        grantee_user_id: string | null;
        grantee_email: string | null;
        scope: string;
        expires_at: string | null;
        revoked_at: string | null;
        property_name: string;
        property_address: string;
        handover_status: string;
        transferred_at: string | null;
        tenant_status: string;
        project_archived_at: string | null;
      }>();

    if (
      !grant ||
      grant.revoked_at !== null ||
      grant.tenant_status !== 'active' ||
      grant.project_archived_at !== null ||
      (grant.expires_at && grant.expires_at <= nowIso)
    ) {
      throw new ApiHttpError(
        403,
        'PASSPORT_GRANT_INVALID_OR_REVOKED',
        'Passport access grant is invalid, expired, or has been revoked.',
      );
    }

    let recipientMatches = false;
    if (grant.grantee_user_id) {
      recipientMatches = user.id === grant.grantee_user_id;
    } else if (grant.grantee_email) {
      const normalizedGrantEmail = grant.grantee_email.trim().toLowerCase();
      const verifiedContact = await db
        .prepare(
          `SELECT id FROM user_contacts
           WHERE user_id = ?1 AND contact_type = 'email'
             AND LOWER(contact_value) = ?2
             AND verified_at IS NOT NULL AND revoked_at IS NULL
             AND verification_provenance IN ('otp_email', 'otp_sms', 'otp_whatsapp', 'invitation', 'founder_bootstrap')
           LIMIT 1`,
        )
        .bind(user.id, normalizedGrantEmail)
        .first<{ id: string }>();
      recipientMatches = Boolean(verifiedContact);
    }
    if (!recipientMatches) {
      throw new ApiHttpError(
        403,
        'PASSPORT_GRANT_RECIPIENT_MISMATCH',
        'This passport access grant is bound to a different authorized recipient.',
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
        entries: (entriesRes.results ?? []).map((e) => ({
          id: e.id,
          entry_type: e.entry_type,
          title: e.title,
          area_label: e.area_label,
          description: parseEntryDescription(e.details_json),
          provenance_label: e.provenance_label,
          created_at: e.created_at,
        })),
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
    requireEntitledTenantRole(MEDIA_UPLOAD_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, mediaRegisterRequestSchema);

      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }

      if (body.visibility !== 'tenant_internal') {
        if (!body.consentRecorded || !body.consentPurpose) {
          throw new ApiHttpError(
            422,
            'MEDIA_CONSENT_REQUIRED',
            'Explicit consent and consent purpose are required for customer or external media visibility.',
          );
        }
        const serverConsent = await db
          .prepare(
            `SELECT id, consent_scope, purpose, policy_version, withdrawn_at
             FROM consent_records
             WHERE tenant_id = ?1
               AND purpose = ?2
               AND withdrawn_at IS NULL
             ORDER BY granted_at DESC
             LIMIT 1`,
          )
          .bind(active.tenantId, body.consentPurpose)
          .first<{
            id: string;
            consent_scope: string;
            purpose: string;
            policy_version: string;
            withdrawn_at: string | null;
          }>();
        if (!serverConsent) {
          throw new ApiHttpError(
            422,
            'MEDIA_CONSENT_NOT_VERIFIED',
            'An active, non-withdrawn server consent record is required for externally visible media.',
          );
        }
      }

      const linked = await resolveAndVerifyLinkedMediaEntity(
        db,
        active.tenantId,
        body.projectId ?? null,
        body.linkedEntityType,
        body.linkedEntityId,
      );
      if (!linked.exists) {
        throw new ApiHttpError(
          404,
          'LINKED_ENTITY_NOT_FOUND',
          'Linked target record does not exist in this tenant/project scope.',
        );
      }

      const resolvedProjectId = linked.resolvedProjectId ?? body.projectId ?? null;
      if (resolvedProjectId && !body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, resolvedProjectId);
      }

      if (!body.contentBase64) {
        throw new ApiHttpError(
          422,
          'MEDIA_CONTENT_REQUIRED',
          'Actual validated media bytes are required; substitute hashes are not permitted.',
        );
      }

      const rawBytes = decodeBase64BytesSafe(body.contentBase64);
      validateMediaMagicBytes(rawBytes, body.mimeType);

      let sanitizedBytes = rawBytes;
      let strippedMetadata = false;
      if (body.mimeType === 'image/jpeg') {
        sanitizedBytes = stripJpegExifMetadata(rawBytes).sanitized;
        strippedMetadata = true;
      } else if (body.mimeType === 'image/png') {
        sanitizedBytes = stripPngMetadataChunks(rawBytes).sanitized;
        strippedMetadata = true;
      } else if (body.mimeType === 'image/webp') {
        sanitizedBytes = stripWebpMetadataChunks(rawBytes).sanitized;
        strippedMetadata = true;
      }

      const dimensions = extractAndValidateImageDimensions(sanitizedBytes, body.mimeType);
      const byteLength = sanitizedBytes.byteLength;
      const contentSha256 = await sha256BytesHex(sanitizedBytes);

      const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
      if (storage.mode !== 'deferred') {
        throw new ApiHttpError(
          501,
          'MEDIA_STORAGE_UNIMPLEMENTED',
          'Cloud object storage adapter is not active.',
        );
      }

      const mediaId = `med_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const storageStatus = 'deferred_on_device';
      const storageKey = `deferred://local-draft/${active.tenantId}/${mediaId}`;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO media_assets (
              id, tenant_id, project_id, storage_driver, storage_object_key, mime_type,
              size_bytes, sha256, linked_entity_type, linked_entity_id, visibility,
              exif_stripped, consent_recorded, consent_purpose, created_by, created_at
            ) VALUES (?, ?, ?, 'deferred', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            mediaId,
            active.tenantId,
            resolvedProjectId,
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
          details: { mimeType: body.mimeType, storageStatus, byteLength },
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
            device_file_status: 'unverified_client_manifest',
            storage_key: storageKey,
            sha256: contentSha256,
            size_bytes: byteLength,
            dimensions,
            verified_magic_bytes: true,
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
    requireEntitledTenantRole(CONTRACTOR_ROLES),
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
