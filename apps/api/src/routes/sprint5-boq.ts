import { Hono } from 'hono';
import {
  computeBoqDiff,
  computeBoqItemAmounts,
  computeBoqTotals,
  DomainRuleError,
  type BoqComputedItem,
} from '@gahariel/domain';
import { createContractBoqItemsSchema } from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { isTenantWideRole, verifyProjectAccess } from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import { requireAuth, requireCsrf, requireEntitledTenantRole, requireTenantRole } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const READ_ROLES = [
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
  'accountant',
  'customer',
] as const;

interface ContractRow {
  id: string;
  tenant_id: string;
  project_id: string;
  contract_number: string;
  current_version_id: string | null;
  contract_stage: string;
}

interface VersionRow {
  id: string;
  version_number: number;
  parent_version_id: string | null;
  content_sha256: string;
  scope_snapshot_json: string;
  revised_value_paise: number;
}

interface BoqItemRow {
  id: string;
  category: string;
  description: string;
  description_kn: string | null;
  unit: string;
  quantity_milli: number;
  unit_rate_paise: number;
  tax_bps: number;
  line_subtotal_paise: number;
  line_tax_paise: number;
  line_total_paise: number;
  sort_order: number;
  source: string;
}

async function loadContract(db: D1Database, tenantId: string, contractId: string): Promise<ContractRow> {
  const contract = await db
    .prepare(`SELECT * FROM contracts WHERE id = ?1 AND tenant_id = ?2`)
    .bind(contractId, tenantId)
    .first<ContractRow>();
  if (!contract) {
    throw new ApiHttpError(404, 'CONTRACT_NOT_FOUND', 'Contract not found for this workspace.');
  }
  return contract;
}

async function loadVersion(
  db: D1Database,
  tenantId: string,
  contractId: string,
  versionId: string | undefined,
  currentVersionId: string | null,
): Promise<VersionRow> {
  const resolvedId = versionId ?? currentVersionId;
  if (!resolvedId) {
    throw new ApiHttpError(
      409,
      'CONTRACT_NOT_FINALIZED',
      'Issue or record SmartContract v1 before working with BOQ items.',
      {
        messageKn: 'BOQ ಐಟಂಗಳನ್ನು ಬಳಸುವ ಮೊದಲು ಒಪ್ಪಂದ v1 ಅನ್ನು ಬಿಡುಗಡೆ ಮಾಡಿ.',
      },
    );
  }
  const version = await db
    .prepare(
      `SELECT id, version_number, parent_version_id, content_sha256, scope_snapshot_json, revised_value_paise
       FROM contract_versions
       WHERE tenant_id = ?1 AND contract_id = ?2 AND id = ?3`,
    )
    .bind(tenantId, contractId, resolvedId)
    .first<VersionRow>();
  if (!version) {
    throw new ApiHttpError(404, 'CONTRACT_VERSION_NOT_FOUND', 'Contract version not found.');
  }
  return version;
}

function toComputedItem(row: BoqItemRow): BoqComputedItem {
  return computeBoqItemAmounts(
    {
      category: row.category,
      description: row.description,
      descriptionKn: row.description_kn,
      unit: row.unit,
      quantityMilli: row.quantity_milli,
      unitRatePaise: row.unit_rate_paise,
      taxBps: row.tax_bps,
    },
    row.sort_order,
  );
}

async function loadBoqItems(
  db: D1Database,
  tenantId: string,
  contractId: string,
  version: VersionRow,
): Promise<{ items: BoqComputedItem[]; source: 'table' | 'quotation_snapshot' | 'empty' }> {
  const rows = await db
    .prepare(
      `SELECT id, category, description, description_kn, unit, quantity_milli, unit_rate_paise,
              tax_bps, line_subtotal_paise, line_tax_paise, line_total_paise, sort_order, source
       FROM contract_boq_items
       WHERE tenant_id = ?1 AND contract_id = ?2 AND contract_version_id = ?3
       ORDER BY sort_order ASC`,
    )
    .bind(tenantId, contractId, version.id)
    .all<BoqItemRow>();
  if ((rows.results ?? []).length > 0) {
    return { items: (rows.results ?? []).map(toComputedItem), source: 'table' };
  }

  // Fallback: frozen BOQ snapshot captured from quotation_items at conversion.
  try {
    const snapshot = JSON.parse(version.scope_snapshot_json) as {
      items?: readonly BoqItemRow[];
    };
    const snapshotItems = (snapshot.items ?? [])
      .map((row, index) => {
        try {
          return computeBoqItemAmounts(
            {
              category: row.category,
              description: row.description,
              descriptionKn: row.description_kn ?? null,
              unit: row.unit,
              quantityMilli: row.quantity_milli,
              unitRatePaise: row.unit_rate_paise,
              taxBps: row.tax_bps,
            },
            typeof row.sort_order === 'number' ? row.sort_order : index,
          );
        } catch {
          return null;
        }
      })
      .filter((item): item is BoqComputedItem => item !== null);
    if (snapshotItems.length > 0) {
      return { items: snapshotItems, source: 'quotation_snapshot' };
    }
  } catch {
    // Malformed legacy snapshot: treat as empty BOQ.
  }
  return { items: [], source: 'empty' };
}

export function createSprint5BoqRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // 1. Read BOQ items for a contract version (snapshot fallback when unset).
  routes.get('/contracts/:contractId/boq', requireAuth, requireTenantRole([...READ_ROLES]), async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership')!;
    const contractId = c.req.param('contractId');
    const contract = await loadContract(db, active.tenantId, contractId);
    await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, contract.project_id);
    if (!isTenantWideRole(active.roleCode) && contract.contract_stage === 'draft') {
      throw new ApiHttpError(403, 'CONTRACT_DRAFT_PRIVATE', 'Draft agreements are visible only to the contractor business.');
    }
    const version = await loadVersion(
      db,
      active.tenantId,
      contractId,
      c.req.query('versionId')?.trim() || undefined,
      contract.current_version_id,
    );
    const { items, source } = await loadBoqItems(db, active.tenantId, contractId, version);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        contractId,
        contractNumber: contract.contract_number,
        contractVersionId: version.id,
        versionNumber: version.version_number,
        parentVersionId: version.parent_version_id,
        contentSha256: version.content_sha256,
        source,
        items,
        totals: computeBoqTotals(items),
      },
    });
  });

  // 2. Set up BOQ items on the current contract version (append-only, once).
  routes.post(
    '/contracts/:contractId/boq-items',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const contractId = c.req.param('contractId');
      const contract = await loadContract(db, active.tenantId, contractId);
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, contract.project_id);

      const body = await parseValidatedJson(c, createContractBoqItemsSchema);
      const version = await loadVersion(
        db,
        active.tenantId,
        contractId,
        body.contractVersionId,
        contract.current_version_id,
      );
      if (version.id !== contract.current_version_id) {
        throw new ApiHttpError(
          409,
          'BOQ_VERSION_LOCKED',
          'BOQ items can only be set up on the current contract version. Superseded versions are immutable.',
        );
      }
      const existing = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM contract_boq_items
           WHERE tenant_id = ?1 AND contract_id = ?2 AND contract_version_id = ?3`,
        )
        .bind(active.tenantId, contractId, version.id)
        .first<{ cnt: number }>();
      if ((existing?.cnt ?? 0) > 0) {
        throw new ApiHttpError(
          409,
          'BOQ_ALREADY_EXISTS',
          'BOQ items already exist for this contract version. Create a ScopeLock revision to change scope.',
        );
      }

      let computed: BoqComputedItem[];
      try {
        computed = body.items.map((item, index) => computeBoqItemAmounts(item, index));
      } catch (err) {
        if (err instanceof DomainRuleError) {
          throw new ApiHttpError(422, err.code, err.message);
        }
        throw err;
      }
      const totals = computeBoqTotals(computed);
      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = computed.map((item) =>
        db
          .prepare(
            `INSERT INTO contract_boq_items
             (id, tenant_id, contract_id, contract_version_id, category, description, description_kn,
              unit, quantity_milli, unit_rate_paise, tax_bps, line_subtotal_paise, line_tax_paise,
              line_total_paise, sort_order, source, created_by_user_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'manual', ?16, ?17)`,
          )
          .bind(
            `boq_${crypto.randomUUID()}`,
            active.tenantId,
            contractId,
            version.id,
            item.category,
            item.description,
            item.descriptionKn ?? null,
            item.unit,
            item.quantityMilli,
            item.unitRatePaise,
            item.taxBps,
            item.lineSubtotalPaise,
            item.lineTaxPaise,
            item.lineTotalPaise,
            item.sortOrder,
            user.id,
            nowIso,
          ),
      );
      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'CONTRACT_BOQ_ITEMS_CREATED',
          entityType: 'contract',
          entityId: contractId,
          correlationId: c.get('requestId'),
          details: {
            contractVersionId: version.id,
            versionNumber: version.version_number,
            itemCount: totals.itemCount,
            grandTotalPaise: totals.grandTotalPaise,
          },
          createdAt: nowIso,
        }),
      );
      await executeAtomicBatch(db, batch);
      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            contractId,
            contractVersionId: version.id,
            versionNumber: version.version_number,
            items: computed,
            totals,
          },
        },
        201,
      );
    },
  );

  // 3. Live base-vs-revised BOQ diff (paise + linked schedule impact).
  routes.get('/contracts/:contractId/boq/diff', requireAuth, requireTenantRole([...READ_ROLES]), async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership')!;
    const contractId = c.req.param('contractId');
    const contract = await loadContract(db, active.tenantId, contractId);
    await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, contract.project_id);
    if (!isTenantWideRole(active.roleCode) && contract.contract_stage === 'draft') {
      throw new ApiHttpError(403, 'CONTRACT_DRAFT_PRIVATE', 'Draft agreements are visible only to the contractor business.');
    }

    const revised = await loadVersion(
      db,
      active.tenantId,
      contractId,
      c.req.query('revisedVersionId')?.trim() || undefined,
      contract.current_version_id,
    );
    const baseVersionIdParam = c.req.query('baseVersionId')?.trim() || undefined;
    const base =
      baseVersionIdParam || revised.parent_version_id
        ? await loadVersion(db, active.tenantId, contractId, baseVersionIdParam ?? revised.parent_version_id!, revised.parent_version_id)
        : null;

    const [baseLoaded, revisedLoaded, crRow] = await Promise.all([
      base ? loadBoqItems(db, active.tenantId, contractId, base) : Promise.resolve({ items: [] as BoqComputedItem[] }),
      loadBoqItems(db, active.tenantId, contractId, revised),
      db
        .prepare(
          `SELECT cr_number, schedule_impact_days, state FROM change_requests
           WHERE tenant_id = ?1 AND resulting_contract_version_id = ?2
           ORDER BY created_at DESC LIMIT 1`,
        )
        .bind(active.tenantId, revised.id)
        .first<{ cr_number: string; schedule_impact_days: number; state: string }>(),
    ]);

    const diff = computeBoqDiff(baseLoaded.items, revisedLoaded.items);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        contractId,
        baseVersionId: base?.id ?? null,
        baseVersionNumber: base?.version_number ?? null,
        revisedVersionId: revised.id,
        revisedVersionNumber: revised.version_number,
        scheduleImpactDays: crRow?.schedule_impact_days ?? 0,
        changeRequest: crRow ? { crNumber: crRow.cr_number, state: crRow.state } : null,
        ...diff,
      },
    });
  });

  return routes;
}
