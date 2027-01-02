import { Hono } from 'hono';
import { z } from 'zod';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { assertTenantWriteEntitled } from '../lib/entitlement-service.js';
import { isTenantWideRole, verifyProjectAccess } from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import { requireAuth, requireCsrf, requireTenantRole } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const MAX_MEDIA_BYTES = 500_000;
const MAX_PROJECT_MEDIA_COUNT = 60;

export const mediaCategorySchema = z.enum([
  'site_cover',
  'daily_progress',
  'delivery_challan',
  'expense_bill',
]);

const uploadMediaSchema = z.object({
  category: mediaCategorySchema,
  entityId: z.string().trim().min(1).max(120).optional(),
  caption: z.string().trim().max(500).optional(),
  mimeType: z.enum(['image/webp', 'image/jpeg']),
  dataBase64: z.string().trim().min(4).max(2_000_000),
  width: z.number().int().min(1).max(10_000).optional(),
  height: z.number().int().min(1).max(10_000).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  geoAccuracyM: z.number().finite().min(0).optional(),
  geoLabel: z.string().trim().max(160).optional(),
  capturedAt: z.string().trim().datetime({ offset: true }).optional(),
  voiceTranscriptLang: z.enum(['en-IN', 'kn-IN']).optional(),
});

function requireMediaDb(mediaDb?: D1Database): D1Database {
  if (!mediaDb) {
    throw new ApiHttpError(
      503,
      'MEDIA_DATABASE_NOT_CONFIGURED',
      'Dedicated media database binding is not configured in this environment.',
      {
        messageKn: 'ಮಾಧ್ಯಮ ಡೇಟಾಬೇಸ್ ಬೈಂಡಿಂಗ್ ಕಾನ್ಫಿಗರ್ ಆಗಿಲ್ಲ.',
      },
    );
  }
  return mediaDb;
}

function decodeAndValidateBase64Image(raw: string): { bytes: Uint8Array } {
  const cleanedBase64 = raw
    .trim()
    .replace(/^data:image\/(?:webp|jpeg);base64,/i, '')
    .replace(/\s+/g, '');

  if (
    cleanedBase64.length === 0 ||
    cleanedBase64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanedBase64)
  ) {
    throw new ApiHttpError(400, 'INVALID_IMAGE_DATA', 'Image payload is not valid base64 data.', {
      messageKn: 'ಚಿತ್ರದ ಡೇಟಾ ಮಾನ್ಯವಾಗಿಲ್ಲ.',
    });
  }

  let binary: string;
  try {
    binary = atob(cleanedBase64);
  } catch {
    throw new ApiHttpError(400, 'INVALID_IMAGE_DATA', 'Image payload could not be decoded.', {
      messageKn: 'ಚಿತ್ರವನ್ನು ಡಿಕೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
    });
  }

  if (binary.length === 0) {
    throw new ApiHttpError(400, 'INVALID_IMAGE_DATA', 'Image payload cannot be empty.');
  }

  if (binary.length > MAX_MEDIA_BYTES) {
    throw new ApiHttpError(
      413,
      'MEDIA_TOO_LARGE',
      `Compressed photo exceeds the ${MAX_MEDIA_BYTES} byte limit.`,
      {
        messageKn: 'ಸಂಕುಚಿತ ಫೋಟೋ ಗಾತ್ರ 500 KB ಮಿತಿಯನ್ನು ಮೀರಿದೆ.',
      },
    );
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes };
}

/**
 * Normalizes D1 BLOB outputs across Cloudflare Workers runtime (`number[]`)
 * and local Miniflare / Node Vitest (`Uint8Array`, `Buffer`, or `ArrayBuffer`).
 */
function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) {
    return raw;
  }
  if (raw instanceof ArrayBuffer) {
    return new Uint8Array(raw);
  }
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (Array.isArray(raw)) {
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      out[i] = Number(raw[i]) & 0xff;
    }
    return out;
  }
  throw new ApiHttpError(422, 'CORRUPT_MEDIA_BLOB', 'Stored media payload could not be read.');
}

async function verifySupplierProjectPoAccess(
  db: D1Database,
  tenantId: string,
  projectId: string,
  supplierUserId: string,
): Promise<boolean> {
  const po = await db
    .prepare(
      `SELECT id FROM purchase_orders
       WHERE tenant_id = ?1 AND project_id = ?2 AND supplier_user_id = ?3
       LIMIT 1`,
    )
    .bind(tenantId, projectId, supplierUserId)
    .first<{ id: string }>();
  return Boolean(po);
}

export function createMediaRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // 1. Upload Compressed HD Photo (<= 500 KB binary BLOB + GPS/voice metadata into dedicated MEDIA_DB)
  routes.post(
    '/projects/:projectId/media',
    requireAuth,
    requireCsrf,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'supplier',
    ]),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const body = await parseValidatedJson(c, uploadMediaSchema);
      const mediaDb = requireMediaDb(c.env?.MEDIA_DB);

      const project = await db
        .prepare(`SELECT id FROM projects WHERE id = ?1 AND tenant_id = ?2`)
        .bind(projectId, active.tenantId)
        .first<{ id: string }>();
      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      if (active.roleCode === 'supplier') {
        if (body.category !== 'delivery_challan') {
          throw new ApiHttpError(
            403,
            'FORBIDDEN',
            'Suppliers may only upload delivery challan photos.',
          );
        }
        const hasPo = await verifySupplierProjectPoAccess(db, active.tenantId, projectId, user.id);
        if (!hasPo) {
          throw new ApiHttpError(
            403,
            'PROJECT_ACCESS_DENIED',
            'No assigned purchase orders found for this construction site.',
          );
        }
      } else {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      await assertTenantWriteEntitled(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: c.req.path,
      });

      const { bytes } = decodeAndValidateBase64Image(body.dataBase64);

      const countRow = await mediaDb
        .prepare(`SELECT COUNT(*) AS cnt FROM site_media WHERE tenant_id = ?1 AND project_id = ?2`)
        .bind(active.tenantId, projectId)
        .first<{ cnt: number }>();
      if (Number(countRow?.cnt ?? 0) >= MAX_PROJECT_MEDIA_COUNT) {
        throw new ApiHttpError(
          409,
          'PROJECT_MEDIA_LIMIT_REACHED',
          `Maximum of ${MAX_PROJECT_MEDIA_COUNT} photos reached for this site. Delete older photos first.`,
          {
            messageKn: 'ಈ ಸೈಟ್‌ಗೆ ಗರಿಷ್ಠ 60 ಫೋಟೋಗಳ ಮಿತಿ ಪೂರ್ಣಗೊಂಡಿದೆ. ಹಳೆಯ ಫೋಟೋಗಳನ್ನು ಅಳಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
          },
        );
      }

      const mediaId = `med_${crypto.randomUUID()}`;
      const mediaUrl = `/api/v1/media/${mediaId}`;
      const nowIso = new Date().toISOString();
      const caption = body.caption?.trim() || null;
      const entityId = body.entityId?.trim() || null;
      const uploadedByName = user.displayName?.trim() || null;
      const latitude = body.latitude ?? null;
      const longitude = body.longitude ?? null;
      const geoAccuracyM = body.geoAccuracyM ?? null;
      const geoLabel = body.geoLabel?.trim() || null;
      const capturedAt = body.capturedAt?.trim() || null;
      const voiceTranscriptLang = body.voiceTranscriptLang ?? null;

      await mediaDb
        .prepare(
          `INSERT INTO site_media (
            id, tenant_id, project_id, uploaded_by_user_id, uploaded_by_name, category,
            entity_id, caption, mime_type, size_bytes, width, height, data_blob,
            latitude, longitude, geo_accuracy_m, geo_label, captured_at, voice_transcript_lang,
            created_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)`,
        )
        .bind(
          mediaId,
          active.tenantId,
          projectId,
          user.id,
          uploadedByName,
          body.category,
          entityId,
          caption,
          body.mimeType,
          bytes.byteLength,
          body.width ?? null,
          body.height ?? null,
          bytes,
          latitude,
          longitude,
          geoAccuracyM,
          geoLabel,
          capturedAt,
          voiceTranscriptLang,
          nowIso,
        )
        .run();

      const mainStmts: D1PreparedStatement[] = [
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SITE_MEDIA_UPLOADED',
          entityType: 'site_media',
          entityId: mediaId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            category: body.category,
            entityId,
            sizeBytes: bytes.byteLength,
            hasGeoTag: latitude !== null && longitude !== null,
          },
          createdAt: nowIso,
        }),
      ];

      if (body.category === 'site_cover') {
        mainStmts.push(
          db
            .prepare(
              `UPDATE projects SET cover_photo_url = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(mediaUrl, nowIso, projectId, active.tenantId),
        );
      }

      try {
        await executeAtomicBatch(db, mainStmts);
      } catch (err) {
        // Compensate MEDIA_DB write if main DB audit/cover update fails.
        await mediaDb
          .prepare(`DELETE FROM site_media WHERE id = ?1 AND tenant_id = ?2`)
          .bind(mediaId, active.tenantId)
          .run()
          .catch(() => undefined);
        throw err;
      }

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: mediaId,
            url: mediaUrl,
            category: body.category,
            entityId,
            caption,
            mimeType: body.mimeType,
            sizeBytes: bytes.byteLength,
            width: body.width ?? null,
            height: body.height ?? null,
            uploadedByName,
            latitude,
            longitude,
            geoAccuracyM,
            geoLabel,
            capturedAt,
            voiceTranscriptLang,
            createdAt: nowIso,
          },
        },
        201,
      );
    },
  );

  // 2. List Site Media Metadata from MEDIA_DB (never includes data_blob, zero cross-DB joins)
  routes.get(
    '/projects/:projectId/media',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'customer',
      'supplier',
      'accountant',
    ]),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const mediaDb = requireMediaDb(c.env?.MEDIA_DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const categoryQuery = c.req.query('category')?.trim();

      const project = await db
        .prepare(`SELECT id FROM projects WHERE id = ?1 AND tenant_id = ?2`)
        .bind(projectId, active.tenantId)
        .first<{ id: string }>();
      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      if (active.roleCode === 'supplier') {
        const hasPo = await verifySupplierProjectPoAccess(db, active.tenantId, projectId, user.id);
        if (!hasPo) {
          throw new ApiHttpError(
            403,
            'PROJECT_ACCESS_DENIED',
            'No assigned purchase orders found for this construction site.',
          );
        }
      } else {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['tenant_id = ?1', 'project_id = ?2'];
      const binds: unknown[] = [active.tenantId, projectId];

      if (active.roleCode === 'customer') {
        conditions.push(`category IN ('site_cover', 'daily_progress')`);
      } else if (active.roleCode === 'supplier') {
        binds.push(user.id);
        conditions.push(`category = 'delivery_challan' AND uploaded_by_user_id = ?${binds.length}`);
      }

      if (categoryQuery) {
        const parsedCat = mediaCategorySchema.safeParse(categoryQuery);
        if (parsedCat.success) {
          binds.push(parsedCat.data);
          conditions.push(`category = ?${binds.length}`);
        }
      }

      const rows = await mediaDb
        .prepare(
          `SELECT id, category, entity_id, caption, mime_type, size_bytes,
                  width, height, uploaded_by_user_id, uploaded_by_name,
                  latitude, longitude, geo_accuracy_m, geo_label,
                  captured_at, voice_transcript_lang, created_at
           FROM site_media
           WHERE ${conditions.join(' AND ')}
           ORDER BY created_at DESC
           LIMIT 60`,
        )
        .bind(...binds)
        .all<{
          id: string;
          category: string;
          entity_id: string | null;
          caption: string | null;
          mime_type: string;
          size_bytes: number;
          width: number | null;
          height: number | null;
          uploaded_by_user_id: string;
          uploaded_by_name: string | null;
          latitude: number | null;
          longitude: number | null;
          geo_accuracy_m: number | null;
          geo_label: string | null;
          captured_at: string | null;
          voice_transcript_lang: string | null;
          created_at: string;
        }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          media: (rows.results ?? []).map((r) => ({
            id: r.id,
            url: `/api/v1/media/${r.id}`,
            category: r.category,
            entityId: r.entity_id,
            caption: r.caption,
            mimeType: r.mime_type,
            sizeBytes: r.size_bytes,
            width: r.width,
            height: r.height,
            uploadedByUserId: r.uploaded_by_user_id,
            uploadedByName: r.uploaded_by_name ?? null,
            latitude: r.latitude ?? null,
            longitude: r.longitude ?? null,
            geoAccuracyM: r.geo_accuracy_m ?? null,
            geoLabel: r.geo_label ?? null,
            capturedAt: r.captured_at ?? null,
            voiceTranscriptLang: r.voice_transcript_lang ?? null,
            createdAt: r.created_at,
          })),
        },
      });
    },
  );

  // 3. Stream Authenticated Raw Binary Image Bytes from MEDIA_DB
  routes.get('/media/:mediaId', requireAuth, async (c) => {
    const db = requireDb(c.env?.DB);
    const mediaDb = requireMediaDb(c.env?.MEDIA_DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    if (!active) {
      throw new ApiHttpError(
        403,
        'NO_ACTIVE_WORKSPACE',
        'Select an active authorized business workspace first.',
      );
    }

    const mediaId = c.req.param('mediaId');
    const row = await mediaDb
      .prepare(
        `SELECT id, tenant_id, project_id, uploaded_by_user_id, category, mime_type, data_blob
         FROM site_media
         WHERE id = ?1 AND tenant_id = ?2`,
      )
      .bind(mediaId, active.tenantId)
      .first<{
        id: string;
        tenant_id: string;
        project_id: string;
        uploaded_by_user_id: string;
        category: string;
        mime_type: string;
        data_blob: unknown;
      }>();

    if (!row) {
      throw new ApiHttpError(404, 'MEDIA_NOT_FOUND', 'Media asset not found.');
    }

    if (active.roleCode === 'customer') {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, row.project_id);
      if (row.category !== 'site_cover' && row.category !== 'daily_progress') {
        throw new ApiHttpError(403, 'FORBIDDEN', 'Customers cannot view internal vendor or expense media.');
      }
    } else if (active.roleCode === 'supplier') {
      if (row.category !== 'delivery_challan') {
        throw new ApiHttpError(403, 'FORBIDDEN', 'Suppliers may only view delivery challan media.');
      }
      const hasPo = await verifySupplierProjectPoAccess(
        db,
        active.tenantId,
        row.project_id,
        user.id,
      );
      if (row.uploaded_by_user_id !== user.id && !hasPo) {
        throw new ApiHttpError(403, 'FORBIDDEN', 'You are not permitted to view this challan image.');
      }
    } else if (!isTenantWideRole(active.roleCode)) {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, row.project_id);
    }

    const bytes = toUint8Array(row.data_blob);
    if (bytes.byteLength === 0) {
      throw new ApiHttpError(422, 'CORRUPT_MEDIA_BLOB', 'Stored media payload is empty.');
    }

    const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    c.header('Cache-Control', 'private, max-age=86400');
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': row.mime_type,
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  // 4. Delete Site Media from MEDIA_DB (and clear active projects.cover_photo_url in DB)
  routes.delete(
    '/media/:mediaId',
    requireAuth,
    requireCsrf,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'supplier',
    ]),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const mediaDb = requireMediaDb(c.env?.MEDIA_DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const mediaId = c.req.param('mediaId');

      await assertTenantWriteEntitled(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: c.req.path,
      });

      const row = await mediaDb
        .prepare(
          `SELECT id, project_id, uploaded_by_user_id, category
           FROM site_media
           WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(mediaId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          uploaded_by_user_id: string;
          category: string;
        }>();

      if (!row) {
        throw new ApiHttpError(404, 'MEDIA_NOT_FOUND', 'Media asset not found.');
      }

      const isManager =
        active.roleCode === 'contractor_owner' || active.roleCode === 'contractor_manager';
      if (!isManager && row.uploaded_by_user_id !== user.id) {
        throw new ApiHttpError(
          403,
          'FORBIDDEN',
          'Only workspace owners/managers or the original uploader can remove this photo.',
        );
      }

      if (!isManager && active.roleCode === 'supervisor_engineer') {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, row.project_id);
      }

      await mediaDb
        .prepare(`DELETE FROM site_media WHERE id = ?1 AND tenant_id = ?2`)
        .bind(row.id, active.tenantId)
        .run();

      const nowIso = new Date().toISOString();
      const mediaUrl = `/api/v1/media/${row.id}`;
      const mainStmts: D1PreparedStatement[] = [
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SITE_MEDIA_DELETED',
          entityType: 'site_media',
          entityId: row.id,
          correlationId: c.get('requestId'),
          details: { projectId: row.project_id, category: row.category },
          createdAt: nowIso,
        }),
      ];

      if (row.category === 'site_cover') {
        mainStmts.push(
          db
            .prepare(
              `UPDATE projects
               SET cover_photo_url = CASE WHEN cover_photo_url = ?1 THEN NULL ELSE cover_photo_url END,
                   updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(mediaUrl, nowIso, row.project_id, active.tenantId),
        );
      }

      await executeAtomicBatch(db, mainStmts);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { deleted: true, id: row.id },
      });
    },
  );

  return routes;
}
