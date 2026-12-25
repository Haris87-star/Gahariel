import { Hono } from 'hono';
import {
  voiceDraftConfirmSchema,
  voiceDraftUpdateSchema,
  voiceInterpretRequestSchema,
  voiceParsedIntentSchema,
  type VoiceAmbiguityFlag,
  type VoiceParsedIntent,
} from '@gahariel/schemas';
import {
  allocateOldestOutstandingFirst,
  buildVoiceConfirmationSummary,
  calculateWageAccrualPaise,
  formatInrFromPaise,
  parseVoiceUtterance,
  resolveShiftUnitsMilli,
} from '@gahariel/domain';
import { assertSafePaise } from '@gahariel/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { assertTenantWriteEntitled } from '../lib/entitlement-service.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import {
  loadProjectGraphState,
  prepareGuardedTaskMutationStatements,
  type WorkTaskRow,
} from '../lib/phase8-service.js';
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
  'worker_subcontractor',
] as const;

const WORKER_ALLOWED_INTENTS = new Set([
  'navigate_workspace',
  'request_leave',
  'unknown_or_clarify',
]);

const SUPERVISOR_RESTRICTED_INTENTS = new Set([
  'record_customer_payment',
  'record_worker_advance',
  'weekly_settlement',
  'create_quotation_draft',
  'revise_quotation_rate',
  'record_supplier_purchase',
  'record_supplier_payment',
  'query_supplier_balance',
  'query_saturday_accounts',
  'record_warranty_defect',
]);

const READ_ONLY_INTENTS = new Set([
  'query_financial_summary',
  'evening_briefing',
  'navigate_workspace',
  'query_supplier_balance',
  'query_saturday_accounts',
  'query_task_readiness',
  'query_task_blockers',
  'query_inspection_status',
  'query_building_passport',
  'query_project_lifecycle',
]);

function assertVoiceRolePermitted(roleCode: string, intentType: string): void {
  if (roleCode === 'worker_subcontractor' && !WORKER_ALLOWED_INTENTS.has(intentType)) {
    throw new ApiHttpError(
      403,
      'FORBIDDEN_ROLE',
      'Worker role may only use personal leave and navigation voice commands.',
    );
  }
  if (roleCode === 'supervisor_engineer' && SUPERVISOR_RESTRICTED_INTENTS.has(intentType)) {
    throw new ApiHttpError(
      403,
      'FORBIDDEN_ROLE',
      'Supervisor role cannot execute this financial voice action.',
    );
  }
}

function assertDraftActorAccess(draft: VoiceDraftRow, userId: string, roleCode: string): void {
  if (draft.user_id !== userId && roleCode !== 'contractor_owner') {
    throw new ApiHttpError(
      403,
      'FORBIDDEN_DRAFT_ACCESS',
      'Only the draft creator or business owner may access or modify this voice draft.',
    );
  }
}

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
    await assertTenantWriteEntitled(db, {
      tenantId: active.tenantId,
      userId: user.id,
      route: c.req.path,
    });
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
        assertDraftActorAccess(existing, user.id, active.roleCode);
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

    assertVoiceRolePermitted(active.roleCode, parsed.parsedIntent.intentType);

    const projectRequiredIntents = new Set([
      'record_expense',
      'record_customer_payment',
      'mark_attendance',
      'create_daily_site_report',
      'post_client_update',
      'create_quotation_draft',
      'create_scopelock_draft',
      'record_supplier_purchase',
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

    if (
      parsed.parsedIntent.intentType === 'record_worker_advance' ||
      parsed.parsedIntent.intentType === 'mark_attendance' ||
      parsed.parsedIntent.intentType === 'request_leave' ||
      parsed.parsedIntent.intentType === 'weekly_settlement'
    ) {
      if (active.roleCode === 'worker_subcontractor') {
        const ownWorker = await db
          .prepare(
            `SELECT id FROM workers WHERE tenant_id = ?1 AND linked_user_id = ?2 AND status = 'active'`,
          )
          .bind(active.tenantId, user.id)
          .first<{ id: string }>();
        if (ownWorker) parsed.parsedIntent.workerId = ownWorker.id;
      } else {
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
    }

    if (
      parsed.parsedIntent.intentType === 'record_supplier_purchase' ||
      parsed.parsedIntent.intentType === 'record_supplier_payment' ||
      parsed.parsedIntent.intentType === 'query_supplier_balance'
    ) {
      const suppliers = await db
        .prepare(
          `SELECT id, display_name, notes FROM suppliers
           WHERE tenant_id = ?1 AND status = 'active'
           ORDER BY display_name ASC LIMIT 25`,
        )
        .bind(active.tenantId)
        .all<{ id: string; display_name: string; notes: string | null }>();
      const GENERIC_SUPPLIER_TOKENS = new Set([
        'cement',
        'steel',
        'bricks',
        'sand',
        'stone',
        'traders',
        'agency',
        'builders',
        'works',
        'enterprises',
        'hardware',
        'store',
        'suppliers',
        'materials',
      ]);
      const lowerText = body.transcriptText.toLowerCase();
      const matchedSuppliers = suppliers.results.filter((s) => {
        const nameLow = s.display_name.toLowerCase();
        if (lowerText.includes(nameLow)) return true;
        const nameTokens = nameLow
          .split(/\s+/)
          .filter((t) => t.length >= 4 && !GENERIC_SUPPLIER_TOKENS.has(t));
        if (nameTokens.some((tok) => lowerText.includes(tok))) return true;
        if (s.notes) {
          const aliasTokens = s.notes
            .toLowerCase()
            .split(/[,;\s]+/)
            .filter((t) => t.length >= 4 && !GENERIC_SUPPLIER_TOKENS.has(t));
          if (aliasTokens.some((tok) => lowerText.includes(tok))) return true;
        }
        return false;
      });
      if (matchedSuppliers.length === 1) {
        parsed.parsedIntent.supplierId = matchedSuppliers[0]!.id;
        parsed.parsedIntent.supplierName = matchedSuppliers[0]!.display_name;
      } else {
        parsed.ambiguityFlags.push({
          field: 'supplierId',
          reasonCode: matchedSuppliers.length > 1 ? 'multiple_candidates' : 'missing_required',
          messageEn:
            matchedSuppliers.length > 1
              ? 'Multiple suppliers matched. Select the exact supplier.'
              : 'Select the supplier for this transaction.',
          messageKn:
            matchedSuppliers.length > 1
              ? 'ಹಲವು ಸಪ್ಲೈಯರ್‌ಗಳು ಹೊಂದಿಕೆಯಾಗಿವೆ. ಸರಿಯಾದ ಸಪ್ಲೈಯರ್ ಆಯ್ಕೆಮಾಡಿ.'
              : 'ದಯವಿಟ್ಟು ಈ ವಹಿವಾಟಿಗೆ ಸಪ್ಲೈಯರ್ ಆಯ್ಕೆಮಾಡಿ.',
          candidates: (matchedSuppliers.length > 1 ? matchedSuppliers : suppliers.results).map(
            (s) => ({
              id: s.id,
              label: s.display_name,
              ...(s.notes ? { sublabel: s.notes.slice(0, 40) } : {}),
            }),
          ),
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

  // 2. Get single VoiceOS draft (tenant + creator/owner + project scoped)
  router.get('/voice/drafts/:id', async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const user = c.get('user')!;
    const draftId = c.req.param('id');

    const row = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();
    if (!row) {
      throw new ApiHttpError(404, 'VOICE_DRAFT_NOT_FOUND', 'Voice draft not found.');
    }
    assertDraftActorAccess(row, user.id, active.roleCode);
    if (row.project_id) {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, row.project_id);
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
    await assertTenantWriteEntitled(db, {
      tenantId: active.tenantId,
      userId: user.id,
      route: c.req.path,
    });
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
    assertDraftActorAccess(existing, user.id, active.roleCode);
    if (existing.status !== 'pending_confirmation' || existing.version !== body.expectedVersion) {
      throw new ApiHttpError(
        409,
        'VOICE_DRAFT_CONFLICT',
        'Voice draft was already processed or updated.',
      );
    }

    const parsedIntent = voiceParsedIntentSchema.parse({
      ...body.parsedIntent,
      ...((body.projectId ?? body.parsedIntent.projectId ?? existing.project_id)
        ? { projectId: body.projectId ?? body.parsedIntent.projectId ?? existing.project_id! }
        : {}),
    });
    assertVoiceRolePermitted(active.roleCode, parsedIntent.intentType);

    const nextProjectId = parsedIntent.projectId ?? null;
    if (nextProjectId) {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, nextProjectId);
    }

    if (parsedIntent.supplierId) {
      const supRow = await db
        .prepare(
          `SELECT id, display_name FROM suppliers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
        )
        .bind(parsedIntent.supplierId, active.tenantId)
        .first<{ id: string; display_name: string }>();
      if (!supRow) {
        throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Selected supplier not found.');
      }
      parsedIntent.supplierName = supRow.display_name;
    }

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
        nextProjectId,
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
    await assertTenantWriteEntitled(db, {
      tenantId: active.tenantId,
      userId: user.id,
      route: c.req.path,
    });
    const draftId = c.req.param('id');
    const nowIso = new Date().toISOString();

    const existing = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();
    if (!existing) {
      throw new ApiHttpError(404, 'VOICE_DRAFT_NOT_FOUND', 'Voice draft not found.');
    }
    assertDraftActorAccess(existing, user.id, active.roleCode);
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

  // 5. Explicit Touch-Confirmed Execution of a VoiceOS Draft (all handlers explicit, atomic)
  router.post('/voice/drafts/:id/confirm', requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const user = c.get('user')!;
    await assertTenantWriteEntitled(db, {
      tenantId: active.tenantId,
      userId: user.id,
      route: c.req.path,
    });
    const draftId = c.req.param('id');
    const body = await parseValidatedJson(c, voiceDraftConfirmSchema);

    // Always verify draft + actor + role + project BEFORE returning cached idempotency
    const existing = await db
      .prepare(`SELECT * FROM voice_drafts WHERE id = ?1 AND tenant_id = ?2`)
      .bind(draftId, active.tenantId)
      .first<VoiceDraftRow>();
    if (!existing) {
      throw new ApiHttpError(404, 'VOICE_DRAFT_NOT_FOUND', 'Voice draft not found.');
    }
    assertDraftActorAccess(existing, user.id, active.roleCode);

    const intent = voiceParsedIntentSchema.parse(JSON.parse(existing.parsed_intent_json));
    assertVoiceRolePermitted(active.roleCode, intent.intentType);

    const projectId = intent.projectId ?? existing.project_id;
    if (projectId) {
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
    }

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

    if (existing.status !== 'pending_confirmation' || existing.version !== body.expectedVersion) {
      throw new ApiHttpError(
        409,
        'VOICE_DRAFT_CONFLICT',
        'Voice draft was already confirmed, discarded, or edited.',
      );
    }

    const flags = JSON.parse(existing.ambiguity_flags_json) as VoiceAmbiguityFlag[];
    const blockingFlags = flags.filter((f) => f.reasonCode !== 'number_correction_detected');
    if (blockingFlags.length > 0) {
      throw new ApiHttpError(422, 'UNRESOLVED_VOICE_AMBIGUITY', blockingFlags[0]!.messageEn, {
        messageKn: blockingFlags[0]!.messageKn,
      });
    }

    const nowIso = new Date().toISOString();
    const workDate = intent.workDate ?? nowIso.slice(0, 10);
    const extraStmts: D1PreparedStatement[] = [];
    let executedEntityType: string;
    let executedEntityId: string;
    let readOnlyResult: Record<string, unknown> | undefined;

    if (intent.intentType === 'record_expense') {
      if (!projectId || !intent.amountPaise || intent.amountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project and positive amount are required.',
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
          'Worker and positive amount are required.',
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
          'Project and positive amount are required.',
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
    } else if (intent.intentType === 'mark_attendance') {
      if (!projectId || !intent.workerId) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project and worker are required for attendance.',
        );
      }
      const worker = await db
        .prepare(
          `SELECT id, linked_user_id, daily_rate_paise, engagement_type, night_allowance_paise, settlement_version
           FROM workers
           WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
        )
        .bind(intent.workerId, active.tenantId)
        .first<{
          id: string;
          linked_user_id: string | null;
          daily_rate_paise: number;
          engagement_type: string;
          night_allowance_paise: number;
          settlement_version: number;
        }>();
      if (!worker) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker not found.');
      }
      const status = intent.attendanceStatus ?? 'present';
      const shiftSlot = intent.shiftSlot ?? 'morning';
      const shiftUnitsMilli = resolveShiftUnitsMilli(status);

      // Phase 6.1 Safeguard 1: Block daily-rate accrual for measured_piecework / subcontractor
      if (
        (worker.engagement_type === 'measured_piecework' ||
          worker.engagement_type === 'subcontractor') &&
        shiftUnitsMilli > 0
      ) {
        throw new ApiHttpError(
          422,
          'ARRANGEMENT_REQUIRES_OVERRIDE',
          'Measured piecework or subcontractor profiles do not accrue daily wages via voice attendance.',
        );
      }

      // Phase 6.1 Safeguard 2: Block duplicate pay when approved paid_configured leave exists
      if (shiftUnitsMilli > 0) {
        const paidLeave = await db
          .prepare(
            `SELECT id FROM leave_requests
             WHERE tenant_id = ?1 AND worker_id = ?2 AND status = 'approved' AND pay_mode = 'paid_configured'
               AND start_date <= ?3 AND end_date >= ?3
             LIMIT 1`,
          )
          .bind(active.tenantId, worker.id, workDate)
          .first<{ id: string }>();
        if (paidLeave) {
          throw new ApiHttpError(
            409,
            'PAID_LEAVE_ALREADY_ACCRUED',
            'Worker already has an approved paid leave on this date.',
          );
        }

        // Phase 6.1 Safeguard 3: Prevent duplicate attendance on same site/date/slot or unscheduled
        const dupAtt = await db
          .prepare(
            `SELECT id FROM attendance_logs
             WHERE tenant_id = ?1 AND project_id = ?2 AND worker_id = ?3 AND work_date = ?4
               AND (shift_slot = ?5 OR shift_slot = 'unscheduled')
             LIMIT 1`,
          )
          .bind(active.tenantId, projectId, worker.id, workDate, shiftSlot)
          .first<{ id: string }>();
        if (dupAtt) {
          throw new ApiHttpError(
            409,
            'ATTENDANCE_DUPLICATE',
            'Attendance is already recorded for this worker, site, date, and shift slot.',
          );
        }
      }

      // Phase 6.1 Safeguard 4: Associate matching active shift assignment if scheduled
      const matchingShift = await db
        .prepare(
          `SELECT id FROM shift_assignments
           WHERE tenant_id = ?1 AND project_id = ?2 AND worker_id = ?3
             AND scheduled_date = ?4 AND shift_slot = ?5 AND status = 'scheduled'
           LIMIT 1`,
        )
        .bind(active.tenantId, projectId, worker.id, workDate, shiftSlot)
        .first<{ id: string }>();

      const nightAllowance =
        status !== 'absent' && (shiftSlot === 'night' || shiftSlot === 'overnight')
          ? worker.night_allowance_paise
          : 0;
      const baseAccrual = calculateWageAccrualPaise(worker.daily_rate_paise, shiftUnitsMilli);
      const wageAccruedPaise = assertSafePaise(baseAccrual + nightAllowance, 'voice_wage_accrual');
      const attId = `att_${crypto.randomUUID()}`;
      const ledgerId = `wlg_${crypto.randomUUID()}`;
      executedEntityType = 'attendance_log';
      executedEntityId = attId;

      extraStmts.push(
        db
          .prepare(
            `INSERT INTO attendance_logs
             (id, tenant_id, project_id, worker_id, worker_user_id, shift_assignment_id, shift_slot,
              work_date, attendance_status, shift_units_milli, daily_rate_snapshot_paise,
              overtime_paise, night_allowance_paise, wage_accrued_paise, notes, source, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12, ?13, ?14, 'voice_confirmed', ?15, ?16)`,
          )
          .bind(
            attId,
            active.tenantId,
            projectId,
            worker.id,
            worker.linked_user_id,
            matchingShift?.id ?? null,
            shiftSlot,
            workDate,
            status,
            shiftUnitsMilli,
            worker.daily_rate_paise,
            nightAllowance,
            wageAccruedPaise,
            `VoiceOS draft ${draftId}`,
            user.id,
            nowIso,
          ),
      );
      if (wageAccruedPaise > 0) {
        const nextSettleVer = worker.settlement_version + 1;
        extraStmts.push(
          db
            .prepare(
              `INSERT INTO worker_settlement_version_locks
               (tenant_id, worker_id, settlement_version, settlement_id, locked_at)
               VALUES (?1, ?2, ?3, ?4, ?5)`,
            )
            .bind(active.tenantId, worker.id, nextSettleVer, ledgerId, nowIso),
          db
            .prepare(
              `UPDATE workers SET settlement_version = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(nextSettleVer, nowIso, worker.id, active.tenantId),
          db
            .prepare(
              `INSERT INTO wage_ledgers
               (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
                entry_date, notes, recorded_by, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, 'accrual', ?6, ?7, ?8, ?9, ?10)`,
            )
            .bind(
              ledgerId,
              active.tenantId,
              projectId,
              worker.id,
              worker.linked_user_id,
              wageAccruedPaise,
              workDate,
              `VoiceOS attendance ${attId}`,
              user.id,
              nowIso,
            ),
        );
      }
    } else if (intent.intentType === 'request_leave') {
      if (!intent.workerId) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Worker is required for leave request.',
        );
      }
      const worker = await db
        .prepare(
          `SELECT id, linked_user_id FROM workers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
        )
        .bind(intent.workerId, active.tenantId)
        .first<{ id: string; linked_user_id: string | null }>();
      if (!worker) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker not found.');
      }
      if (active.roleCode === 'worker_subcontractor' && worker.linked_user_id !== user.id) {
        throw new ApiHttpError(
          403,
          'FORBIDDEN_ROLE',
          'Workers may only request leave for themselves.',
        );
      }
      const leaveId = `lvr_${crypto.randomUUID()}`;
      executedEntityType = 'leave_request';
      executedEntityId = leaveId;
      const leaveKind = intent.leaveType === 'emergency' ? 'emergency_absence' : 'full_day';
      const submittedMode =
        active.roleCode === 'worker_subcontractor'
          ? 'worker_self'
          : active.roleCode === 'supervisor_engineer'
            ? 'supervisor_on_behalf'
            : 'contractor_on_behalf';
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO leave_requests
             (id, tenant_id, project_id, worker_id, linked_user_id, leave_kind, pay_mode,
              start_date, end_date, start_at_utc, end_at_utc, reason, submitted_by_mode,
              status, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'unpaid', ?7, ?7, ?8, ?9, ?10, ?11, 'pending', 1, ?12, ?13, ?13)`,
          )
          .bind(
            leaveId,
            active.tenantId,
            projectId ?? null,
            worker.id,
            worker.linked_user_id,
            leaveKind,
            workDate,
            `${workDate}T00:00:00Z`,
            `${workDate}T23:59:59Z`,
            intent.normalizedTranscript.slice(0, 200),
            submittedMode,
            user.id,
            nowIso,
          ),
      );
    } else if (
      intent.intentType === 'create_daily_site_report' ||
      intent.intentType === 'post_client_update'
    ) {
      if (!projectId) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project is required for site update.',
        );
      }
      const updateId = `pup_${crypto.randomUUID()}`;
      executedEntityType = 'project_update';
      executedEntityId = updateId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO project_updates
             (id, tenant_id, project_id, update_date, title, work_completed, current_activity,
              status, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, 'draft', ?7, ?8, ?8)`,
          )
          .bind(
            updateId,
            active.tenantId,
            projectId,
            workDate,
            (intent.title ?? 'Site Progress Draft').slice(0, 100),
            (intent.description ?? intent.normalizedTranscript).slice(0, 400),
            user.id,
            nowIso,
          ),
      );
    } else if (intent.intentType === 'create_quotation_draft') {
      if (!projectId) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project is required for quotation draft.',
        );
      }
      const quoteId = `quo_${crypto.randomUUID()}`;
      executedEntityType = 'quotation';
      executedEntityId = quoteId;
      const totalPaise = intent.amountPaise ?? 0;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO quotations
             (id, tenant_id, project_id, quote_number, revision_number, status,
              subtotal_paise, tax_paise, total_paise, notes, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 1, 'draft', ?5, 0, ?5, ?6, 1, ?7, ?8, ?8)`,
          )
          .bind(
            quoteId,
            active.tenantId,
            projectId,
            `VQ-${workDate.replace(/-/g, '')}-${quoteId.slice(-4).toUpperCase()}`,
            totalPaise,
            intent.normalizedTranscript.slice(0, 240),
            user.id,
            nowIso,
          ),
      );
    } else if (intent.intentType === 'create_scopelock_draft') {
      if (!projectId) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project is required for ScopeLock draft.',
        );
      }
      const contract = await db
        .prepare(
          `SELECT c.id AS contract_id, cv.id AS version_id
           FROM contracts c
           JOIN contract_versions cv ON cv.contract_id = c.id AND cv.tenant_id = c.tenant_id
           WHERE c.tenant_id = ?1 AND c.project_id = ?2
           ORDER BY cv.version_number DESC LIMIT 1`,
        )
        .bind(active.tenantId, projectId)
        .first<{ contract_id: string; version_id: string }>();
      if (!contract) {
        throw new ApiHttpError(
          422,
          'CONTRACT_REQUIRED_FOR_SCOPELOCK',
          'An active contract version is required before creating a ScopeLock change request.',
        );
      }
      const crId = `cr_${crypto.randomUUID()}`;
      executedEntityType = 'change_request';
      executedEntityId = crId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO change_requests
             (id, tenant_id, project_id, contract_id, base_contract_version_id, cr_number,
              change_type, title, description, state, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'draft', 1, ?10, ?11, ?11)`,
          )
          .bind(
            crId,
            active.tenantId,
            projectId,
            contract.contract_id,
            contract.version_id,
            `CR-V-${crId.slice(-5).toUpperCase()}`,
            intent.scopeRequestType === 'cancel_scope'
              ? 'cancel_unstarted'
              : intent.scopeRequestType === 'reduce_work'
                ? 'modify_dimensions'
                : intent.scopeRequestType === 'defect_rework'
                  ? 'defect_rework'
                  : 'add_work',
            (intent.title ?? 'Voice ScopeLock Draft').slice(0, 120),
            intent.normalizedTranscript.slice(0, 300),
            user.id,
            nowIso,
          ),
      );
    } else if (intent.intentType === 'record_supplier_purchase') {
      if (!projectId || !intent.supplierId || !intent.amountPaise || intent.amountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Project, explicit supplier, and positive amount are required.',
        );
      }
      const supplier = await db
        .prepare(
          `SELECT id, display_name, version FROM suppliers
           WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
        )
        .bind(intent.supplierId, active.tenantId)
        .first<{ id: string; display_name: string; version: number }>();
      if (!supplier) {
        throw new ApiHttpError(
          404,
          'SUPPLIER_NOT_FOUND',
          'Selected supplier was not found in your business workspace.',
        );
      }
      const paidAtPurchasePaise = intent.paidAtPurchasePaise ?? 0;
      if (paidAtPurchasePaise > intent.amountPaise) {
        throw new ApiHttpError(
          422,
          'OVERPAYMENT_AT_PURCHASE',
          'Initial payment cannot exceed total purchase amount.',
        );
      }
      const purStatus =
        paidAtPurchasePaise >= intent.amountPaise
          ? 'settled'
          : paidAtPurchasePaise > 0
            ? 'partially_paid'
            : 'open';
      const purchaseId = `spu_${crypto.randomUUID()}`;
      const nextSupVer = supplier.version + 1;
      executedEntityType = 'supplier_purchase';
      executedEntityId = purchaseId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO supplier_version_locks (tenant_id, supplier_id, version_number, locked_at)
             VALUES (?1, ?2, ?3, ?4)`,
          )
          .bind(active.tenantId, supplier.id, nextSupVer, nowIso),
        db
          .prepare(
            `UPDATE suppliers SET version = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(nextSupVer, nowIso, supplier.id, active.tenantId),
        db
          .prepare(
            `INSERT INTO supplier_purchases
             (id, tenant_id, project_id, supplier_id, purchase_date, total_amount_paise,
              paid_at_purchase_paise, advance_applied_paise, credit_note_paise, status,
              description, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 0, ?8, ?9, 1, ?10, ?11, ?11)`,
          )
          .bind(
            purchaseId,
            active.tenantId,
            projectId,
            supplier.id,
            workDate,
            intent.amountPaise,
            paidAtPurchasePaise,
            purStatus,
            intent.normalizedTranscript.slice(0, 200),
            user.id,
            nowIso,
          ),
      );
    } else if (intent.intentType === 'record_supplier_payment') {
      if (!intent.supplierId || !intent.amountPaise || intent.amountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'INCOMPLETE_VOICE_DRAFT',
          'Explicit supplier and positive payment amount are required.',
        );
      }
      const supplier = await db
        .prepare(
          `SELECT id, display_name, version FROM suppliers
           WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
        )
        .bind(intent.supplierId, active.tenantId)
        .first<{ id: string; display_name: string; version: number }>();
      if (!supplier) {
        throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Selected supplier not found.');
      }
      const purRows = await db
        .prepare(
          `SELECT id, purchase_date, total_amount_paise, paid_at_purchase_paise, advance_applied_paise, credit_note_paise
           FROM supplier_purchases WHERE tenant_id = ?1 AND supplier_id = ?2 AND status IN ('open','partially_paid')`,
        )
        .bind(active.tenantId, supplier.id)
        .all<{
          id: string;
          purchase_date: string;
          total_amount_paise: number;
          paid_at_purchase_paise: number;
          advance_applied_paise: number;
          credit_note_paise: number;
        }>();
      const allocs = await db
        .prepare(
          `SELECT a.purchase_id, a.allocated_paise FROM supplier_payment_allocations a
           JOIN supplier_purchases p ON p.id = a.purchase_id AND p.tenant_id = a.tenant_id
           WHERE a.tenant_id = ?1 AND p.supplier_id = ?2 AND a.allocation_type = 'cash_payment'`,
        )
        .bind(active.tenantId, supplier.id)
        .all<{ purchase_id: string; allocated_paise: number }>();
      const paidMap = new Map<string, number>();
      for (const a of allocs.results) {
        paidMap.set(a.purchase_id, (paidMap.get(a.purchase_id) ?? 0) + a.allocated_paise);
      }
      const remainingByPurchase = new Map<string, number>();
      for (const p of purRows.results) {
        remainingByPurchase.set(
          p.id,
          Math.max(
            0,
            p.total_amount_paise -
              p.credit_note_paise -
              p.paid_at_purchase_paise -
              p.advance_applied_paise -
              (paidMap.get(p.id) ?? 0),
          ),
        );
      }
      const fifo = allocateOldestOutstandingFirst(
        purRows.results.map((p) => ({
          purchaseId: p.id,
          purchaseDate: p.purchase_date,
          remainingPayablePaise: remainingByPurchase.get(p.id) ?? 0,
        })),
        intent.amountPaise,
      );
      if (fifo.unallocatedExcessPaise > 0) {
        throw new ApiHttpError(
          422,
          'EXCESS_PAYMENT_REQUIRES_ADVANCE',
          'Payment exceeds open supplier purchases. Use Supplier Ledger to record an explicit advance.',
        );
      }
      const payId = `spy_${crypto.randomUUID()}`;
      const nextVer = supplier.version + 1;
      executedEntityType = 'supplier_payment';
      executedEntityId = payId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO supplier_version_locks (tenant_id, supplier_id, version_number, locked_at)
             VALUES (?1, ?2, ?3, ?4)`,
          )
          .bind(active.tenantId, supplier.id, nextVer, nowIso),
        db
          .prepare(
            `UPDATE suppliers SET version = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(nextVer, nowIso, supplier.id, active.tenantId),
        db
          .prepare(
            `INSERT INTO supplier_payments
             (id, tenant_id, supplier_id, project_id, payment_date, payment_method,
              amount_paise, payment_kind, status, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'purchase_settlement', 'confirmed', ?8, ?9, ?10)`,
          )
          .bind(
            payId,
            active.tenantId,
            supplier.id,
            projectId ?? null,
            workDate,
            intent.paymentMethod ?? 'cash',
            intent.amountPaise,
            `VoiceOS draft ${draftId}`,
            user.id,
            nowIso,
          ),
      );
      for (const a of fifo.allocations) {
        const prevRem = remainingByPurchase.get(a.purchaseId) ?? 0;
        const nextStatus = a.allocatedPaise >= prevRem ? 'settled' : 'partially_paid';
        extraStmts.push(
          db
            .prepare(
              `INSERT INTO supplier_payment_allocations
               (id, tenant_id, payment_id, purchase_id, allocated_paise, allocation_type, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, 'cash_payment', ?6)`,
            )
            .bind(
              `spa_${crypto.randomUUID()}`,
              active.tenantId,
              payId,
              a.purchaseId,
              a.allocatedPaise,
              nowIso,
            ),
          db
            .prepare(
              `UPDATE supplier_purchases SET status = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(nextStatus, nowIso, a.purchaseId, active.tenantId),
        );
      }
    } else if (intent.intentType === 'create_hidden_work_draft') {
      const targetProjectId = intent.projectId ?? projectId;
      if (!targetProjectId) {
        throw new ApiHttpError(
          422,
          'PROJECT_REQUIRED',
          'Please select a project before saving a HiddenWork draft.',
        );
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, targetProjectId);
      const hwId = `hw_${crypto.randomUUID()}`;
      const hwProvenance =
        active.roleCode === 'worker_subcontractor'
          ? 'worker_reported'
          : active.roleCode === 'supervisor_engineer'
            ? 'supervisor_reported'
            : 'contractor_recorded';
      executedEntityType = 'hidden_work';
      executedEntityId = hwId;
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO hidden_work_records (
              id, tenant_id, project_id, category, zone_label,
              notes, provenance_status, created_by, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
          )
          .bind(
            hwId,
            active.tenantId,
            targetProjectId,
            intent.hiddenWorkCategory ?? 'other',
            intent.title ?? 'Voice Hidden Work Draft',
            intent.description ?? null,
            hwProvenance,
            user.id,
            nowIso,
          ),
      );
    } else if (intent.intentType === 'report_task_completed') {
      if (active.roleCode === 'worker_subcontractor') {
        throw new ApiHttpError(
          403,
          'FORBIDDEN_ROLE',
          'Workers may report progress but require contractor/supervisor verification to mark a task completed.',
        );
      }
      const targetProjectId = intent.projectId ?? projectId;
      if (!targetProjectId) {
        throw new ApiHttpError(
          422,
          'PROJECT_REQUIRED',
          'Please select a project before completing a task.',
        );
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, targetProjectId);
      const taskRow = intent.taskId
        ? await db
            .prepare(
              `SELECT id, tenant_id, project_id, title, title_kn, nickname, nickname_kn,
                      trade_type, location_label, status, is_concealed_work, inspection_required,
                      planned_start_date, planned_end_date, actual_completed_at,
                      planned_qty_milli, reported_qty_milli, verified_qty_milli, qty_unit,
                      assigned_user_id, notes, version, created_at, updated_at
               FROM work_tasks WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`,
            )
            .bind(intent.taskId, active.tenantId, targetProjectId)
            .first<WorkTaskRow>()
        : null;
      if (!taskRow) {
        throw new ApiHttpError(
          422,
          'TASK_SELECTION_REQUIRED',
          'Please select the specific work task to mark completed.',
        );
      }

      // Prepare guarded Phase 8 mutation statements into the single atomic voice confirmation batch
      const prepared = await prepareGuardedTaskMutationStatements(db, {
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        requestId: c.get('requestId'),
        task: taskRow,
        expectedVersion: taskRow.version,
        status: 'completed',
      });
      extraStmts.push(...prepared.statements);
      executedEntityType = 'work_task';
      executedEntityId = taskRow.id;
    } else if (
      intent.intentType === 'query_task_readiness' ||
      intent.intentType === 'query_task_blockers' ||
      intent.intentType === 'query_inspection_status' ||
      intent.intentType === 'query_building_passport' ||
      intent.intentType === 'query_project_lifecycle'
    ) {
      const targetProjectId = intent.projectId ?? projectId;
      if (!targetProjectId) {
        throw new ApiHttpError(
          422,
          'PROJECT_REQUIRED',
          'Please select a project to query site intelligence.',
        );
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, targetProjectId);
      executedEntityType = 'read_only_query';
      executedEntityId = draftId;

      if (
        intent.intentType === 'query_task_readiness' ||
        intent.intentType === 'query_task_blockers'
      ) {
        const state = await loadProjectGraphState(db, active.tenantId, targetProjectId);
        const readyTasks = state.readiness
          .filter((r) => r.canStart || r.readiness === 'ready_to_continue')
          .map((r) => ({
            taskId: r.taskId,
            title: state.tasks.find((t) => t.id === r.taskId)?.title ?? r.taskId,
            readiness: r.readiness,
          }));
        const blockedTasks = state.readiness
          .filter((r) => !r.canStart && r.readiness !== 'completed' && r.readiness !== 'cancelled')
          .map((r) => ({
            taskId: r.taskId,
            title: state.tasks.find((t) => t.id === r.taskId)?.title ?? r.taskId,
            blockers: r.blockers,
          }));
        readOnlyResult = {
          intentType: intent.intentType,
          projectId: targetProjectId,
          readyCount: readyTasks.length,
          blockedCount: blockedTasks.length,
          readyTasks,
          blockedTasks,
          summaryEn:
            intent.intentType === 'query_task_readiness'
              ? `${readyTasks.length} tasks can start right now.`
              : `${blockedTasks.length} tasks are currently blocked.`,
          summaryKn:
            intent.intentType === 'query_task_readiness'
              ? `ಈಗ ${readyTasks.length} ಕೆಲಸಗಳನ್ನು ಶುರು ಮಾಡಬಹುದು.`
              : `ಪ್ರಸ್ತುತ ${blockedTasks.length} ಕೆಲಸಗಳು ತಡೆಯಾಗಿವೆ.`,
        };
      } else if (intent.intentType === 'query_inspection_status') {
        const state = await loadProjectGraphState(db, active.tenantId, targetProjectId);
        const activeInspections = state.inspections.filter((i) => i.is_superseded === 0);
        readOnlyResult = {
          intentType: intent.intentType,
          projectId: targetProjectId,
          inspectionCount: activeInspections.length,
          passedCount: activeInspections.filter((i) => i.outcome === 'passed').length,
          failedCount: activeInspections.filter((i) => i.outcome === 'failed').length,
          inspections: activeInspections.map((i) => ({
            id: i.id,
            taskId: i.task_id,
            inspectionType: i.inspection_type,
            outcome: i.outcome,
          })),
          summaryEn: `${activeInspections.length} inspections recorded (${activeInspections.filter((i) => i.outcome === 'passed').length} passed, ${activeInspections.filter((i) => i.outcome === 'failed').length} failed).`,
          summaryKn: `ಒಟ್ಟು ${activeInspections.length} ತಪಾಸಣೆಗಳು (${activeInspections.filter((i) => i.outcome === 'passed').length} ಉತ್ತೀರ್ಣ, ${activeInspections.filter((i) => i.outcome === 'failed').length} ವಿಫಲ).`,
        };
      } else if (intent.intentType === 'query_project_lifecycle') {
        const proj = await db
          .prepare(
            `SELECT id, name, status, handover_status, financial_closure_status, building_id
             FROM projects WHERE tenant_id = ?1 AND id = ?2`,
          )
          .bind(active.tenantId, targetProjectId)
          .first<{
            id: string;
            name: string;
            status: string;
            handover_status: string;
            financial_closure_status: string;
            building_id: string | null;
          }>();
        readOnlyResult = {
          intentType: intent.intentType,
          projectId: targetProjectId,
          projectName: proj?.name ?? null,
          physicalStatus: proj?.status ?? 'active',
          handoverStatus: proj?.handover_status ?? 'not_started',
          financialClosureStatus: proj?.financial_closure_status ?? 'open',
          buildingId: proj?.building_id ?? null,
          summaryEn: `${proj?.name ?? 'Project'}: construction ${proj?.status ?? 'active'}, handover ${proj?.handover_status ?? 'not started'}.`,
          summaryKn: `${proj?.name ?? 'ಸೈಟ್'}: ಕಾಮಗಾರಿ ${proj?.status ?? 'active'}, ಹಸ್ತಾಂತರ ${proj?.handover_status ?? 'not started'}.`,
        };
      } else {
        const passport = await db
          .prepare(
            `SELECT id, property_name, handover_status FROM building_passports
             WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, targetProjectId)
          .first<{ id: string; property_name: string; handover_status: string }>();
        const isCustomer = active.roleCode === 'customer';
        const entryCount = passport
          ? await db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM passport_entries
                 WHERE tenant_id = ?1 AND passport_id = ?2 ${isCustomer ? "AND visibility != 'internal_only'" : ''}`,
              )
              .bind(active.tenantId, passport.id)
              .first<{ cnt: number }>()
          : null;
        readOnlyResult = {
          intentType: intent.intentType,
          projectId: targetProjectId,
          hasPassport: Boolean(passport),
          propertyName: passport?.property_name ?? null,
          handoverStatus: passport?.handover_status ?? null,
          visibleEntryCount: entryCount?.cnt ?? 0,
          summaryEn: passport
            ? `BuildingLife passport ready for ${passport.property_name} with ${entryCount?.cnt ?? 0} entries.`
            : 'No BuildingLife passport linked to this project yet.',
          summaryKn: passport
            ? `${passport.property_name} ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್‌ನಲ್ಲಿ ${entryCount?.cnt ?? 0} ದಾಖಲೆಗಳಿವೆ.`
            : 'ಈ ಸೈಟ್‌ಗೆ ಇನ್ನೂ ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಜೋಡಿಸಲಾಗಿಲ್ಲ.',
        };
      }
    } else if (READ_ONLY_INTENTS.has(intent.intentType)) {
      executedEntityType = 'read_only_query';
      executedEntityId = draftId;
      if (intent.intentType === 'navigate_workspace') {
        const tgt = intent.navigationTarget ?? 'home';
        const labelsEn: Record<string, string> = {
          projects: 'Sites',
          customers: 'Clients',
          workers: 'Labour',
          money: 'Money',
          materials: 'Sites',
          home: 'Sites',
        };
        const labelsKn: Record<string, string> = {
          projects: 'ಸೈಟ್‌ಗಳು',
          customers: 'ಗ್ರಾಹಕರು',
          workers: 'ಕಾರ್ಮಿಕರು',
          money: 'ಹಣಕಾಸು',
          materials: 'ಸೈಟ್‌ಗಳು',
          home: 'ಸೈಟ್‌ಗಳು',
        };
        readOnlyResult = {
          intentType: intent.intentType,
          navigationTarget: tgt,
          summaryEn: `Opening ${labelsEn[tgt] ?? 'workspace'}.`,
          summaryKn: `${labelsKn[tgt] ?? 'ಪುಟ'} ತೆರೆಯಲಾಗುತ್ತಿದೆ.`,
        };
      } else if (
        intent.intentType === 'query_financial_summary' ||
        intent.intentType === 'evening_briefing' ||
        intent.intentType === 'query_saturday_accounts'
      ) {
        const todayDate = new Date().toISOString().slice(0, 10);
        const expRow = await db
          .prepare(
            `SELECT COALESCE(SUM(total_paise), 0) AS today_paise
             FROM expenses WHERE tenant_id = ?1 AND expense_date = ?2`,
          )
          .bind(active.tenantId, todayDate)
          .first<{ today_paise: number }>();
        const payRow = await db
          .prepare(
            `SELECT COALESCE(SUM(amount_paise), 0) AS total_in_paise
             FROM payment_transactions
             WHERE tenant_id = ?1 AND direction = 'inflow' AND status NOT IN ('reversed', 'failed')`,
          )
          .bind(active.tenantId)
          .first<{ total_in_paise: number }>();
        const totalExpRow = await db
          .prepare(
            `SELECT COALESCE(SUM(total_paise), 0) AS total_exp_paise
             FROM expenses WHERE tenant_id = ?1`,
          )
          .bind(active.tenantId)
          .first<{ total_exp_paise: number }>();
        const todayPaise = Number(expRow?.today_paise ?? 0);
        const totalInPaise = Number(payRow?.total_in_paise ?? 0);
        const totalExpPaise = Number(totalExpRow?.total_exp_paise ?? 0);
        readOnlyResult = {
          intentType: intent.intentType,
          todayExpensePaise: todayPaise,
          totalExpensePaise: totalExpPaise,
          totalCustomerInflowPaise: totalInPaise,
          summaryEn: `Today's expenses: ${formatInrFromPaise(todayPaise)}. Total expenses: ${formatInrFromPaise(totalExpPaise)}. Total customer receipts: ${formatInrFromPaise(totalInPaise)}.`,
          summaryKn: `ಇವತ್ತಿನ ಖರ್ಚು: ${formatInrFromPaise(todayPaise)}. ಒಟ್ಟು ಖರ್ಚು: ${formatInrFromPaise(totalExpPaise)}. ಒಟ್ಟು ಬಂದ ಹಣ: ${formatInrFromPaise(totalInPaise)}.`,
        };
      } else if (intent.intentType === 'query_supplier_balance') {
        const supCountRow = await db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM suppliers WHERE tenant_id = ?1 AND status = 'active'`,
          )
          .bind(active.tenantId)
          .first<{ cnt: number }>();
        const purRow = await db
          .prepare(
            `SELECT COALESCE(SUM(total_amount_paise - paid_at_purchase_paise - advance_applied_paise - credit_note_paise), 0) AS net_credit_paise
             FROM supplier_purchases WHERE tenant_id = ?1 AND status != 'cancelled'`,
          )
          .bind(active.tenantId)
          .first<{ net_credit_paise: number }>();
        const allocRow = await db
          .prepare(
            `SELECT COALESCE(SUM(amount_paise), 0) AS paid_paise
             FROM supplier_payment_allocations WHERE tenant_id = ?1`,
          )
          .bind(active.tenantId)
          .first<{ paid_paise: number }>();
        const duePaise = Math.max(
          0,
          Number(purRow?.net_credit_paise ?? 0) - Number(allocRow?.paid_paise ?? 0),
        );
        readOnlyResult = {
          intentType: intent.intentType,
          supplierCount: Number(supCountRow?.cnt ?? 0),
          totalSupplierDuePaise: duePaise,
          summaryEn: `${Number(supCountRow?.cnt ?? 0)} suppliers tracked. Total supplier balance: ${formatInrFromPaise(duePaise)}.`,
          summaryKn: `${Number(supCountRow?.cnt ?? 0)} ಪೂರೈಕೆದಾರರು. ಒಟ್ಟು ಬಾಕಿ: ${formatInrFromPaise(duePaise)}.`,
        };
      } else {
        readOnlyResult = {
          intentType: intent.intentType,
          navigationTarget: intent.navigationTarget ?? null,
          summaryEn: 'Done.',
          summaryKn: 'ಪೂರ್ಣಗೊಂಡಿದೆ.',
        };
      }
    } else if (intent.intentType === 'record_warranty_defect') {
      const targetProjectId = intent.projectId ?? projectId;
      if (!targetProjectId) {
        throw new ApiHttpError(
          422,
          'PROJECT_REQUIRED',
          'Please select a project to record a warranty or defect correction.',
        );
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, targetProjectId);
      const proj = await db
        .prepare(`SELECT building_id FROM projects WHERE id = ?1 AND tenant_id = ?2`)
        .bind(targetProjectId, active.tenantId)
        .first<{ building_id: string | null }>();
      const contractorCostPaise = intent.amountPaise ?? 0;
      const description = (intent.description ?? intent.normalizedTranscript).slice(0, 380);
      const recordId = `wdf_${crypto.randomUUID()}`;
      const expenseId = contractorCostPaise > 0 ? `exp_${crypto.randomUUID()}` : null;
      const recordedDate = intent.workDate ?? nowIso.slice(0, 10);
      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO warranty_defect_records
             (id, tenant_id, project_id, building_id, record_kind, description,
              customer_charge_paise, contractor_cost_paise, expense_id, recorded_date,
              notes, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, 'warranty_obligation', ?5, 0, ?6, ?7, ?8, ?9, ?10, ?11)`,
          )
          .bind(
            recordId,
            active.tenantId,
            targetProjectId,
            proj?.building_id ?? null,
            description,
            contractorCostPaise,
            expenseId,
            recordedDate,
            'Recorded via Kannada/English VoiceOS',
            user.id,
            nowIso,
          ),
      ];
      if (expenseId) {
        batch.push(
          db
            .prepare(
              `INSERT INTO expenses
               (id, tenant_id, project_id, expense_scope, category, description,
                payment_method, amount_paise, tax_paise, total_paise, expense_date,
                payment_state, approval_status, created_by, created_at)
               VALUES (?1, ?2, ?3, 'project', 'other', ?4, ?5, ?6, 0, ?6, ?7, 'paid', 'confirmed', ?8, ?9)`,
            )
            .bind(
              expenseId,
              active.tenantId,
              targetProjectId,
              `[warranty_obligation] ${description}`,
              intent.paymentMethod ?? 'cash',
              contractorCostPaise,
              recordedDate,
              user.id,
              nowIso,
            ),
        );
      }
      await executeAtomicBatch(db, batch);
      executedEntityType = 'warranty_defect_record';
      executedEntityId = recordId;
    } else if (intent.intentType === 'request_urgent_worker_hire') {
      throw new ApiHttpError(
        501,
        'DEFERRED_EXTERNAL_HIRING',
        'External worker hiring is deferred until Worker Network privacy & verification gates are active. Only a local draft exists.',
      );
    } else {
      throw new ApiHttpError(
        422,
        'UNSUPPORTED_VOICE_EXECUTION',
        `Voice intent "${intent.intentType}" requires the dedicated screen and was not executed.`,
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
        ...(readOnlyResult ? { readOnlyResult } : {}),
      },
    };

    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO voice_draft_execution_locks (draft_id, expected_version, executed_at) VALUES (?1, ?2, ?3)`,
        )
        .bind(draftId, body.expectedVersion, nowIso),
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

  // 6. Multi-Site Evening Business Briefing (contractor/manager/supervisor/accountant)
  router.get(
    '/voice/briefing/evening',
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
    ]),
    async (c) => {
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
    },
  );

  return router;
}
