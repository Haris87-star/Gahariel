import { Hono } from 'hono';
import {
  voiceDraftConfirmSchema,
  voiceDraftUpdateSchema,
  voiceInterpretRequestSchema,
  voiceParsedIntentSchema,
  type VoiceAmbiguityFlag,
  type VoiceParsedIntent,
} from '@nirmaan/schemas';
import {
  buildVoiceConfirmationSummary,
  formatInrFromPaise,
  parseVoiceUtterance,
} from '@nirmaan/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import { requireAuth, requireCsrf, requireTenantRole } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

interface VoiceDraftRow {
  id: string;
  tenant_id: string;
  project_id: string | null;
  user_id: string;
  locale: 'kn-IN' | 'en-IN';
  input_mode: string;
  transcript_text: string | null;
  parsed_intent_json: string;
  ambiguity_flags_json: string;
  confirmation_summary_json: string;
  client_mutation_id: string | null;
  executed_entity_type: string | null;
  executed_entity_id: string | null;
  status: 'pending_confirmation' | 'confirmed' | 'discarded';
  version: number;
  audio_delete_after: string;
  expires_at: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

const VOICE_ALLOWED_ROLES = [
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
  'accountant',
] as const;

const SUPERVISOR_RESTRICTED_INTENTS = new Set([
  'record_customer_payment',
  'record_worker_advance',
  'weekly_settlement',
  'create_quotation_draft',
  'revise_quotation_rate',
]);

function mapVoiceDraft(row: VoiceDraftRow) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    userId: row.user_id,
    locale: row.locale,
    inputMode: row.input_mode,
    transcriptText: row.transcript_text,
    parsedIntent: JSON.parse(row.parsed_intent_json) as VoiceParsedIntent,
    ambiguityFlags: JSON.parse(row.ambiguity_flags_json) as VoiceAmbiguityFlag[],
    confirmationSummary: JSON.parse(row.confirmation_summary_json) as Record<string, unknown>,
    status: row.status,
    version: row.version,
    executedEntityType: row.executed_entity_type,
    executedEntityId: row.executed_entity_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
  };
}

export function createPhase7VoiceRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.use(
    '/voice/*',
    requireAuth,
    requireTenantRole([...VOICE_ALLOWED_ROLES]),
    async (c, next) => {
      await next();
      c.header('Cache-Control', 'no-store, private');
    },
  );

  // 1. Interpret speech/keypad utterance into a pending confirmation VoiceOS draft
  router.post('/voice/interpret', requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const user = c.get('user')!;
    const body = await parseValidatedJson(c, voiceInterpretRequestSchema);
    const now = new Date();
    const nowIso = now.toISOString();
    const todayDate = body.referenceDate ?? nowIso.slice(0, 10);
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    if (body.clientMutationId) {
      const existing = await db
        .prepare(`SELECT * FROM voice_drafts WHERE tenant_id = ?1 AND client_mutation_id = ?2`)
        .bind(active.tenantId, body.clientMutationId)
        .first<VoiceDraftRow>();
      if (existing) {
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: { draft: mapVoiceDraft(existing), replayed: true },
        });
      }
    }

    let resolvedProjectId = body.projectId;
    if (resolvedProjectId) {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, resolvedProjectId);
    }

    const parsed = parseVoiceUtterance({
      transcriptText: body.transcriptText,
      locale: body.locale,
      ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
      referenceDate: todayDate,
    });

    // Resolve tenant project candidates if project is not specified for a project-scoped mutation
    const projectRequiredIntents = new Set([
      'record_expense',
      'record_customer_payment',
      'create_daily_site_report',
      'post_client_update',
      'create_quotation_draft',
    ]);
    if (!resolvedProjectId && projectRequiredIntents.has(parsed.parsedIntent.intentType)) {
      const projects = await db
        .prepare(
          `SELECT id, name, code FROM projects
           WHERE tenant_id = ?1 AND status IN ('planning','active')
           ORDER BY updated_at DESC LIMIT 8`,
        )
        .bind(active.tenantId)
        .all<{ id: string; name: string; code: string }>();

      const lowerText = body.transcriptText.toLowerCase();
      const matched = projects.results.filter(
        (p) => lowerText.includes(p.name.toLowerCase()) || lowerText.includes(p.code.toLowerCase()),
      );
      if (matched.length === 1) {
        resolvedProjectId = matched[0]!.id;
        parsed.parsedIntent.projectId = resolvedProjectId;
      } else if (projects.results.length === 1) {
        resolvedProjectId = projects.results[0]!.id;
        parsed.parsedIntent.projectId = resolvedProjectId;
      } else if (projects.results.length > 1) {
        parsed.ambiguityFlags.push({
          field: 'projectId',
          reasonCode: 'multiple_candidates',
          messageEn: 'Select which project this entry belongs to.',
          messageKn: 'ಇದು ಯಾವ ಪ್ರಾಜೆಕ್ಟ್‌ಗೆ ಸೇರಿದೆ ಎಂಬುದನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
          candidates: projects.results.map((p) => ({
            id: p.id,
            label: p.name,
            sublabel: p.code,
          })),
        });
      }
    }

    // Resolve worker candidates if worker advance / attendance / settlement
    if (
      parsed.parsedIntent.intentType === 'record_worker_advance' ||
      parsed.parsedIntent.intentType === 'weekly_settlement'
    ) {
      const workers = await db
        .prepare(
          `SELECT id, display_name, trade_type FROM workers
           WHERE tenant_id = ?1 AND status = 'active'
           ORDER BY display_name ASC LIMIT 10`,
        )
        .bind(active.tenantId)
        .all<{ id: string; display_name: string; trade_type: string }>();
      const lowerText = body.transcriptText.toLowerCase();
      const matchedWorkers = workers.results.filter((w) =>
        lowerText.includes(w.display_name.toLowerCase()),
      );
      if (matchedWorkers.length === 1) {
        parsed.parsedIntent.workerId = matchedWorkers[0]!.id;
      } else if (workers.results.length > 0) {
        parsed.ambiguityFlags.push({
          field: 'workerId',
          reasonCode: matchedWorkers.length > 1 ? 'multiple_candidates' : 'missing_required',
          messageEn: 'Select the worker for this entry.',
          messageKn: 'ದಯವಿಟ್ಟು ಕೆಲಸಗಾರರನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
          candidates: (matchedWorkers.length > 0 ? matchedWorkers : workers.results).map((w) => ({
            id: w.id,
            label: w.display_name,
            sublabel: w.trade_type,
          })),
        });
      }
    }

    const confirmationSummary = buildVoiceConfirmationSummary(
      parsed.parsedIntent,
      parsed.ambiguityFlags,
    );

    const draftId = `vd_${crypto.randomUUID()}`;
    const dbInputMode =
      body.inputMode === 'audio_note_fallback' ? 'audio_note_fallback' : 'browser_asr';

    await executeAtomicBatch(db, [
      db
        .prepare(
          `INSERT INTO voice_drafts
           (id, tenant_id, project_id, user_id, locale, input_mode, transcript_text,
            parsed_intent_json, ambiguity_flags_json, confirmation_summary_json,
            client_mutation_id, status, version, audio_delete_after, expires_at, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'pending_confirmation', 1, ?12, ?12, ?13, ?13)`,
        )
        .bind(
          draftId,
          active.tenantId,
          resolvedProjectId ?? null,
          user.id,
          body.locale,
          dbInputMode,
          parsed.parsedIntent.normalizedTranscript,
          JSON.stringify(parsed.parsedIntent),
          JSON.stringify(parsed.ambiguityFlags),
          JSON.stringify(confirmationSummary),
          body.clientMutationId ?? null,
          expiresAt,
          nowIso,
        ),
      buildAuditInsert(db, {
        tenantId: active.tenantId,
        actorUserId: user.id,
        actorRole: active.roleCode,
        action: 'VOICE_DRAFT_CREATED',
        entityType: 'voice_draft',
        entityId: draftId,
        details: {
          intentType: parsed.parsedIntent.intentType,
          locale: body.locale,
          inputMode: body.inputMode,
        },
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    const created = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: { draft: mapVoiceDraft(created!), replayed: false },
      },
      201,
    );
  });

  // 2. Get single VoiceOS draft (tenant-scoped)
  router.get('/voice/drafts/:id', async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const draftId = c.req.param('id');

    const row = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();
    if (!row) {
      throw new ApiHttpError(404, 'VOICE_DRAFT_NOT_FOUND', 'Voice draft not found.');
    }

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { draft: mapVoiceDraft(row) },
    });
  });

  // 3. Edit / Fix a pending VoiceOS draft
  router.patch('/voice/drafts/:id', requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const user = c.get('user')!;
    const draftId = c.req.param('id');
    const body = await parseValidatedJson(c, voiceDraftUpdateSchema);
    const nowIso = new Date().toISOString();

    const existing = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();
    if (!existing) {
      throw new ApiHttpError(404, 'VOICE_DRAFT_NOT_FOUND', 'Voice draft not found.');
    }
    if (existing.status !== 'pending_confirmation' || existing.version !== body.expectedVersion) {
      throw new ApiHttpError(
        409,
        'VOICE_DRAFT_CONFLICT',
        'Voice draft was already processed or updated.',
      );
    }

    const nextProjectId = body.projectId ?? body.parsedIntent.projectId ?? existing.project_id;
    if (nextProjectId) {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, nextProjectId);
    }

    const parsedIntent = voiceParsedIntentSchema.parse({
      ...body.parsedIntent,
      ...(nextProjectId ? { projectId: nextProjectId } : {}),
    });
    const summary = buildVoiceConfirmationSummary(parsedIntent, []);

    const res = await db
      .prepare(
        `UPDATE voice_drafts
         SET project_id = ?1,
             parsed_intent_json = ?2,
             ambiguity_flags_json = '[]',
             confirmation_summary_json = ?3,
             version = version + 1,
             updated_at = ?4
         WHERE id = ?5 AND tenant_id = ?6 AND status = 'pending_confirmation' AND version = ?7`,
      )
      .bind(
        nextProjectId ?? null,
        JSON.stringify(parsedIntent),
        JSON.stringify(summary),
        nowIso,
        draftId,
        active.tenantId,
        body.expectedVersion,
      )
      .run();

    if ((res.meta.changes ?? 0) === 0) {
      throw new ApiHttpError(
        409,
        'VOICE_DRAFT_CONFLICT',
        'Concurrent edit detected on voice draft.',
      );
    }

    const updated = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { draft: mapVoiceDraft(updated!) },
    });
  });

  // 4. Cancel / Discard a pending VoiceOS draft
  router.delete('/voice/drafts/:id', requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const user = c.get('user')!;
    const draftId = c.req.param('id');
    const nowIso = new Date().toISOString();

    const existing = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();
    if (!existing) {
      throw new ApiHttpError(404, 'VOICE_DRAFT_NOT_FOUND', 'Voice draft not found.');
    }
    if (existing.status === 'confirmed') {
      throw new ApiHttpError(
        409,
        'VOICE_DRAFT_ALREADY_CONFIRMED',
        'Confirmed drafts cannot be discarded.',
      );
    }

    await executeAtomicBatch(db, [
      db
        .prepare(
          `UPDATE voice_drafts
           SET status = 'discarded', cancelled_at = ?1, updated_at = ?1, version = version + 1
           WHERE id = ?2 AND tenant_id = ?3`,
        )
        .bind(nowIso, draftId, active.tenantId),
      buildAuditInsert(db, {
        tenantId: active.tenantId,
        actorUserId: user.id,
        actorRole: active.roleCode,
        action: 'VOICE_DRAFT_DISCARDED',
        entityType: 'voice_draft',
        entityId: draftId,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { discarded: true, draftId },
    });
  });

  // 5. Explicit Touch-Confirmed Execution of a VoiceOS Draft
  router.post('/voice/drafts/:id/confirm', requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const user = c.get('user')!;
    const draftId = c.req.param('id');
    const body = await parseValidatedJson(c, voiceDraftConfirmSchema);

    const idem = await resolveIdempotency({
      db,
      tenantId: active.tenantId,
      userId: user.id,
      endpoint: `POST:/api/v1/voice/drafts/${draftId}/confirm`,
      clientMutationId: body.clientMutationId,
      headerKey: c.req.header('idempotency-key'),
      payload: body,
    });
    if (idem.cached) {
      return c.json(idem.cached.body, idem.cached.status as 200);
    }

    const existing = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();
    if (!existing) {
      throw new ApiHttpError(404, 'VOICE_DRAFT_NOT_FOUND', 'Voice draft not found.');
    }
    if (existing.status !== 'pending_confirmation' || existing.version !== body.expectedVersion) {
      throw new ApiHttpError(
        409,
        'VOICE_DRAFT_CONFLICT',
        'Voice draft was already confirmed, discarded, or edited.',
      );
    }

    const intent = voiceParsedIntentSchema.parse(JSON.parse(existing.parsed_intent_json));
    if (
      active.roleCode === 'supervisor_engineer' &&
      SUPERVISOR_RESTRICTED_INTENTS.has(intent.intentType)
    ) {
      throw new ApiHttpError(
        403,
        'FORBIDDEN_ROLE',
        'Supervisor role cannot confirm this financial action.',
      );
    }

    const projectId = intent.projectId ?? existing.project_id;
    if (projectId) {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
    }

    const nowIso = new Date().toISOString();
    const workDate = intent.workDate ?? nowIso.slice(0, 10);
    const extraStmts: D1PreparedStatement[] = [];
    let executedEntityType = 'query';
    let executedEntityId = draftId;

    if (intent.intentType === 'record_expense') {
      if (!projectId || !intent.amountPaise || intent.amountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project and positive amount are required for expense.',
        );
      }
      const expenseId = `exp_${crypto.randomUUID()}`;
      executedEntityType = 'expense';
      executedEntityId = expenseId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO expenses
             (id, tenant_id, project_id, expense_scope, category, description,
              payment_method, amount_paise, tax_paise, total_paise, expense_date,
              payment_state, voice_draft_id, approval_status, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'project', ?4, ?5, ?6, ?7, 0, ?7, ?8, 'paid', ?9, 'confirmed', ?10, ?11, ?11)`,
          )
          .bind(
            expenseId,
            active.tenantId,
            projectId,
            intent.category ?? 'other',
            intent.description ?? intent.normalizedTranscript.slice(0, 180),
            intent.paymentMethod ?? 'cash',
            intent.amountPaise,
            workDate,
            draftId,
            user.id,
            nowIso,
          ),
      );
    } else if (intent.intentType === 'record_worker_advance') {
      if (!intent.workerId || !intent.amountPaise || intent.amountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Worker and positive amount are required for advance.',
        );
      }
      const worker = await db
        .prepare(
          `SELECT id, linked_user_id, settlement_version FROM workers
           WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
        )
        .bind(intent.workerId, active.tenantId)
        .first<{ id: string; linked_user_id: string | null; settlement_version: number }>();
      if (!worker) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker not found in active tenant.');
      }
      const entryId = `wlg_${crypto.randomUUID()}`;
      const nextVer = worker.settlement_version + 1;
      executedEntityType = 'wage_ledger';
      executedEntityId = entryId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO worker_settlement_version_locks
             (tenant_id, worker_id, settlement_version, settlement_id, locked_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
          )
          .bind(active.tenantId, worker.id, nextVer, entryId, nowIso),
        db
          .prepare(
            `UPDATE workers SET settlement_version = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(nextVer, nowIso, worker.id, active.tenantId),
        db
          .prepare(
            `INSERT INTO wage_ledgers
             (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
              payment_method, entry_date, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'advance', ?6, ?7, ?8, ?9, ?10, ?11)`,
          )
          .bind(
            entryId,
            active.tenantId,
            projectId ?? null,
            worker.id,
            worker.linked_user_id,
            intent.amountPaise,
            intent.paymentMethod ?? 'cash',
            workDate,
            `VoiceOS draft ${draftId}`,
            user.id,
            nowIso,
          ),
      );
    } else if (intent.intentType === 'record_customer_payment') {
      if (!projectId || !intent.amountPaise || intent.amountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project and positive amount are required for customer payment.',
        );
      }
      const paymentId = `pay_${crypto.randomUUID()}`;
      executedEntityType = 'payment_transaction';
      executedEntityId = paymentId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO payment_transactions
             (id, tenant_id, project_id, direction, payment_kind, method,
              description, status, amount_paise, received_at, confirmed_at, recorded_by, created_at)
             VALUES (?1, ?2, ?3, 'customer_payment', 'milestone', ?4, ?5, 'confirmed', ?6, ?7, ?8, ?9, ?8)`,
          )
          .bind(
            paymentId,
            active.tenantId,
            projectId,
            intent.paymentMethod ?? 'cash',
            `VoiceOS draft ${draftId}`,
            intent.amountPaise,
            workDate,
            nowIso,
            user.id,
          ),
      );
    }

    const responsePayload = {
      ok: true,
      request_id: c.get('requestId'),
      data: {
        confirmed: true,
        draftId,
        intentType: intent.intentType,
        executedEntityType,
        executedEntityId,
      },
    };

    const stmts: D1PreparedStatement[] = [
      db
        .prepare(`INSERT INTO voice_draft_execution_locks (draft_id, executed_at) VALUES (?1, ?2)`)
        .bind(draftId, nowIso),
      ...extraStmts,
      db
        .prepare(
          `UPDATE voice_drafts
           SET status = 'confirmed',
               executed_entity_type = ?1,
               executed_entity_id = ?2,
               confirmed_at = ?3,
               updated_at = ?3,
               version = version + 1
           WHERE id = ?4 AND tenant_id = ?5 AND status = 'pending_confirmation' AND version = ?6`,
        )
        .bind(
          executedEntityType,
          executedEntityId,
          nowIso,
          draftId,
          active.tenantId,
          body.expectedVersion,
        ),
      buildAuditInsert(db, {
        tenantId: active.tenantId,
        actorUserId: user.id,
        actorRole: active.roleCode,
        action: 'VOICE_DRAFT_CONFIRMED',
        entityType: executedEntityType,
        entityId: executedEntityId,
        details: { draftId, intentType: intent.intentType },
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
      ...(idem.key && idem.requestSha256
        ? [
            buildIdempotencyInsert({
              db,
              tenantId: active.tenantId,
              userId: user.id,
              key: idem.key,
              endpoint: `POST:/api/v1/voice/drafts/${draftId}/confirm`,
              requestSha256: idem.requestSha256,
              responseStatus: 200,
              responseBody: responsePayload,
              nowIso,
            }),
          ]
        : []),
    ];

    const results = await executeAtomicBatch(db, stmts);
    const updateIdx = extraStmts.length + 1;
    if ((results[updateIdx]?.meta.changes ?? 0) === 0) {
      throw new ApiHttpError(409, 'VOICE_DRAFT_CONFLICT', 'Concurrent confirmation detected.');
    }

    return c.json(responsePayload, 200);
  });

  // 6. Multi-Site Evening Business Briefing (live tenant-scoped read-only summary)
  router.get('/voice/briefing/evening', async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const todayDate = c.req.query('date') ?? new Date().toISOString().slice(0, 10);

    const [projRow, expRow, payRow, attRow, crRow] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM projects WHERE tenant_id = ?1 AND status IN ('planning','active')`,
        )
        .bind(active.tenantId)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(total_paise), 0) AS total_paise
           FROM expenses
           WHERE tenant_id = ?1 AND expense_date = ?2 AND approval_status = 'confirmed'`,
        )
        .bind(active.tenantId, todayDate)
        .first<{ total_paise: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
           FROM payment_transactions
           WHERE tenant_id = ?1 AND substr(received_at, 1, 10) = ?2 AND direction = 'customer_payment' AND status = 'confirmed'`,
        )
        .bind(active.tenantId, todayDate)
        .first<{ total_paise: number }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM attendance_logs
           WHERE tenant_id = ?1 AND work_date = ?2 AND attendance_status IN ('present','half_day')`,
        )
        .bind(active.tenantId, todayDate)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM change_requests
           WHERE tenant_id = ?1 AND state IN ('submitted','under_review','clarification_requested','contractor_approved')`,
        )
        .bind(active.tenantId)
        .first<{ cnt: number }>(),
    ]);

    const activeProjectsCount = projRow?.cnt ?? 0;
    const todayExpensePaise = expRow?.total_paise ?? 0;
    const todayInflowPaise = payRow?.total_paise ?? 0;
    const todayPresentCount = attRow?.cnt ?? 0;
    const pendingChangeRequestsCount = crRow?.cnt ?? 0;

    const expStr = formatInrFromPaise(todayExpensePaise);
    const inStr = formatInrFromPaise(todayInflowPaise);

    const spokenBriefingEn =
      `Evening summary for ${todayDate}. You have ${activeProjectsCount} active projects, ` +
      `${todayPresentCount} workers marked present today, ${expStr} in expenses, ` +
      `${inStr} received from customers, and ${pendingChangeRequestsCount} pending change requests.`;

    const spokenBriefingKn =
      `${todayDate} ಸಂಜೆ ವರದಿ. ನಿಮ್ಮಲ್ಲಿ ${activeProjectsCount} ಸಕ್ರಿಯ ಪ್ರಾಜೆಕ್ಟ್‌ಗಳಿವೆ, ` +
      `ಇಂದು ${todayPresentCount} ಕೆಲಸಗಾರರು ಹಾಜರಿದ್ದಾರೆ, ${expStr} ಖರ್ಚು, ` +
      `${inStr} ಗ್ರಾಹಕರಿಂದ ಸ್ವೀಕೃತ ಹಣ, ಮತ್ತು ${pendingChangeRequestsCount} ಬಾಕಿ ಬದಲಾವಣೆ ವಿನಂತಿಗಳಿವೆ.`;

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        date: todayDate,
        metrics: {
          activeProjectsCount,
          todayExpensePaise,
          todayInflowPaise,
          todayPresentCount,
          pendingChangeRequestsCount,
        },
        spokenBriefingEn,
        spokenBriefingKn,
      },
    });
  });

  return router;
}
