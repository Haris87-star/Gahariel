export class ApiHttpError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 501 | 503;
  readonly code: string;
  readonly messageKn?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 501 | 503,
    code: string,
    message: string,
    options: { messageKn?: string; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = code;
    if (options.messageKn !== undefined) {
      this.messageKn = options.messageKn;
    }
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }
}

export function requireDb(db?: D1Database): D1Database {
  if (!db) {
    throw new ApiHttpError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'Database binding is not configured in this environment.',
    );
  }
  return db;
}

/**
 * Executes a D1 batch transaction and maps SQLite constraint / trigger ABORT errors
 * into deterministic domain errors. Any statement failure aborts the entire batch.
 */
export async function executeAtomicBatch(
  db: D1Database,
  statements: D1PreparedStatement[],
): Promise<D1Result[]> {
  try {
    return await db.batch(statements);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);

    if (
      msg.includes('projects.tenant_id, projects.code') ||
      msg.includes('UNIQUE constraint failed: projects.code')
    ) {
      throw new ApiHttpError(
        409,
        'DUPLICATE_SITE_CODE',
        'A site with this site code already exists. Leave Site code blank to auto-generate one.',
        {
          messageKn: 'ಈ ಸೈಟ್ ಕೋಡ್ ಈಗಾಗಲೇ ಬಳಕೆಯಲ್ಲಿದೆ. ಸ್ವಯಂಚಾಲಿತ ಕೋಡ್‌ಗಾಗಿ ಇದನ್ನು ಖಾಲಿ ಬಿಡಿ.',
        },
      );
    }
    if (
      msg.includes('OPTIMISTIC_VERSION_CONFLICT') ||
      msg.includes('entity_version_locks') ||
      msg.includes('VOICE_DRAFT_STATE_CONFLICT') ||
      msg.includes('supplier_version_locks') ||
      msg.includes('project_graph_version_locks') ||
      msg.includes('PROJECT_GRAPH_VERSION_CONFLICT') ||
      msg.includes('task_version_locks') ||
      msg.includes('passport_version_locks') ||
      msg.includes('subscription_entitlement_version_locks')
    ) {
      throw new ApiHttpError(
        409,
        'VERSION_CONFLICT',
        'Record was modified concurrently. Refresh and retry.',
      );
    }
    if (msg.includes('SUPPLIER_CREDIT_NOTE_IMMUTABLE') || msg.includes('WEEKLY_REVIEW_IMMUTABLE')) {
      throw new ApiHttpError(
        409,
        'IMMUTABLE_RECORD',
        'Approved financial records and weekly reviews are append-only.',
      );
    }
    if (msg.includes('CHALLENGE_UNAVAILABLE_OR_EXPIRED')) {
      throw new ApiHttpError(
        401,
        'CHALLENGE_UNAVAILABLE',
        'Authentication challenge expired or was already used.',
      );
    }
    if (msg.includes('INVITATION_UNAVAILABLE_OR_EXPIRED')) {
      throw new ApiHttpError(
        409,
        'INVITATION_UNAVAILABLE',
        'Invitation is expired, revoked, or already accepted.',
      );
    }
    if (msg.includes('RECOVERY_CODE_UNAVAILABLE')) {
      throw new ApiHttpError(
        401,
        'INVALID_RECOVERY_CODE',
        'Recovery code is invalid or already used.',
      );
    }
    if (
      msg.includes('platform_bootstrap_lock') ||
      msg.includes('UNIQUE constraint failed: platform_bootstrap_lock')
    ) {
      throw new ApiHttpError(
        409,
        'BOOTSTRAP_ALREADY_COMPLETED',
        'Founder account has already been provisioned.',
      );
    }
    if (msg.includes('MISSING_ACTIVE_TENANT_MEMBERSHIP')) {
      throw new ApiHttpError(
        422,
        'INVALID_PROJECT_MEMBERSHIP',
        'User must hold an active membership in the target tenant.',
      );
    }
    if (msg.includes('CONTRACT_VERSION_STALE') || msg.includes('contract_implementation_locks')) {
      throw new ApiHttpError(
        409,
        'CONTRACT_VERSION_STALE',
        'Contract moved to a newer version while this change was pending. Rebase onto the latest version first.',
        {
          messageKn: 'ಒಪ್ಪಂದವು ಈಗಾಗಲೇ ಹೊಸ ಆವೃತ್ತಿಗೆ ಬದಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಹೊಸ ಆವೃತ್ತಿಗೆ ರೀಬೇಸ್ ಮಾಡಿ.',
        },
      );
    }
    if (msg.includes('idx_cr_mat_rec_unique_ref')) {
      throw new ApiHttpError(
        409,
        'MATERIAL_RECOVERY_DUPLICATE',
        'This material reference has already been credited in a change request recovery.',
        {
          messageKn: 'ಈ ಸಾಮಗ್ರಿ ಉಲ್ಲೇಖವನ್ನು ಈಗಾಗಲೇ ಬದಲಾವಣೆ ವಿನಂತಿಯಲ್ಲಿ ಮರುಪಡೆಯಲಾಗಿದೆ.',
        },
      );
    }
    if (msg.includes('CHANGE_REQUEST_EVENT_IMMUTABLE')) {
      throw new ApiHttpError(
        409,
        'CHANGE_REQUEST_EVENT_IMMUTABLE',
        'ScopeLock transition history entries are strictly append-only.',
      );
    }
    if (msg.includes('STAGE_ALLOCATION_EXCEEDS_CONTRACT')) {
      throw new ApiHttpError(
        409,
        'STAGE_REQUEST_EXCEEDS_AGREED_CONTRACT',
        'Combined stage payment requests exceed the current agreed contract value.',
      );
    }
    if (msg.includes('SCHEDULE_CONFLICT')) {
      throw new ApiHttpError(
        409,
        'SCHEDULE_CONFLICT',
        'Worker is unavailable for the proposed time window or buffer.',
        {
          messageKn: 'ಈ ಸಮಯ ಅಥವಾ ವಿಶ್ರಾಂತಿ ಅವಧಿಯಲ್ಲಿ ಕಾರ್ಮಿಕರು ಲಭ್ಯವಿಲ್ಲ.',
        },
      );
    }
    if (msg.includes('LEAVE_CONFLICT')) {
      throw new ApiHttpError(
        409,
        'LEAVE_CONFLICT',
        'Worker has approved leave overlapping the proposed assignment window.',
        {
          messageKn: 'ಅನುಮೋದಿತ ರಜೆಯು ಈ ಶಿಫ್ಟ್ ಸಮಯದೊಂದಿಗೆ ಘರ್ಷಣೆಯಲ್ಲಿದೆ.',
        },
      );
    }
    if (msg.includes('NEGATIVE_MATERIAL_STOCK')) {
      throw new ApiHttpError(
        409,
        'INSUFFICIENT_MATERIAL_STOCK',
        'Requested stock issue or transfer exceeds available site stock.',
        {
          messageKn: 'ಸೈಟ್‌ನಲ್ಲಿರುವ ಲಭ್ಯ ಸಾಮಗ್ರಿಗಿಂತ ಹೆಚ್ಚಿನ ಪ್ರಮಾಣವನ್ನು ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
        },
      );
    }
    if (msg.includes('PO_OVER_DELIVERY')) {
      throw new ApiHttpError(
        409,
        'PO_OVER_DELIVERY',
        'Accepted delivery quantity exceeds remaining ordered quantity on this purchase order.',
        {
          messageKn: 'ಸ್ವೀಕರಿಸಿದ ಪ್ರಮಾಣವು ಖರೀದಿ ಆದೇಶದ ಬಾಕಿ ಪ್ರಮಾಣವನ್ನು ಮೀರಿದೆ.',
        },
      );
    }
    if (msg.includes('DELIVERY_ALREADY_VERIFIED')) {
      throw new ApiHttpError(
        409,
        'DELIVERY_ALREADY_VERIFIED',
        'This supplier delivery report has already been verified.',
        {
          messageKn: 'ಈ ಪೂರೈಕೆದಾರರ ವಿತರಣಾ ವರದಿಯನ್ನು ಈಗಾಗಲೇ ದೃಢೀಕರಿಸಲಾಗಿದೆ.',
        },
      );
    }
    if (msg.includes('worker_settlement_version_locks')) {
      throw new ApiHttpError(
        409,
        'SETTLEMENT_CONCURRENCY_CONFLICT',
        'Worker wage settlement was updated concurrently. Refresh balances and retry.',
        {
          messageKn: 'ಕಾರ್ಮಿಕರ ಕೂಲಿ ತೀರ್ಮಾನ ಏಕಕಾಲದಲ್ಲಿ ಬದಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಮರುಪ್ರಯತ್ನಿಸಿ.',
        },
      );
    }
    if (msg.includes('QUOTATION_REVISION_IMMUTABLE')) {
      throw new ApiHttpError(
        409,
        'QUOTATION_IMMUTABLE',
        'Issued or closed quotations cannot be modified. Create a new revision instead.',
      );
    }
    if (msg.includes('CONTRACT_STAGE_IMMUTABLE') || msg.includes('CONTRACT_VERSION_IMMUTABLE')) {
      throw new ApiHttpError(
        409,
        'CONTRACT_IMMUTABLE',
        'Issued or recorded agreements are immutable and cannot be edited directly.',
      );
    }
    if (msg.includes('PAYMENT_RECORD_IMMUTABLE')) {
      throw new ApiHttpError(
        409,
        'PAYMENT_RECORD_IMMUTABLE',
        'Financial payment amounts and directions cannot be edited. Record a reversal instead.',
      );
    }
    if (msg.includes('AUDIT_LOG_IMMUTABLE')) {
      throw new ApiHttpError(
        409,
        'AUDIT_LOG_IMMUTABLE',
        'Audit history entries are strictly append-only.',
      );
    }
    if (msg.includes('UNIQUE constraint failed')) {
      throw new ApiHttpError(409, 'RESOURCE_CONFLICT', 'A conflicting record already exists.');
    }
    if (msg.includes('FOREIGN KEY constraint failed')) {
      throw new ApiHttpError(
        422,
        'INVALID_REFERENCE',
        'Referenced tenant or project record does not exist.',
      );
    }
    throw err;
  }
}

export function buildAuditInsert(
  db: D1Database,
  params: {
    tenantId: string;
    actorUserId: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    correlationId: string;
    details?: Record<string, unknown>;
    createdAt: string;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_logs (id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, correlation_id, details_json, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
    .bind(
      `aud_${crypto.randomUUID()}`,
      params.tenantId,
      params.actorUserId,
      params.actorRole,
      params.action,
      params.entityType,
      params.entityId,
      params.correlationId,
      JSON.stringify(params.details ?? {}),
      params.createdAt,
    );
}
