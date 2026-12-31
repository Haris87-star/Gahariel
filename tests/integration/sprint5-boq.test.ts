// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import { getSessionCookieName } from '../../apps/api/src/lib/cookies.js';
import { randomTokenBase64Url, sha256Hex } from '../../apps/api/src/lib/crypto.js';
import type { ApiBindings } from '../../apps/api/src/types.js';

const ORIGIN = 'https://gahariel.gahariel-api.workers.dev';
const TENANT_ID = 'ten_boq_sprint5';
const PROJECT_ID = 'proj_boq_sprint5';
const CONTRACT_ID = 'con_boq_sprint5';
const OWNER_ID = 'usr_boq_owner';
const CUSTOMER_ID = 'usr_boq_customer';
const VERSION_V1 = 'ctv_boq_v1';
const VERSION_V2 = 'ctv_boq_v2';

let tmpDir: string;
let proxy: PlatformProxy<{ DB: D1Database }>;
let db: D1Database;

function makeEnv(): ApiBindings {
  return {
    DB: db,
    APP_ENV: 'staging',
    APP_VERSION: '0.13.2-sprint5-boq',
    ALLOWED_ORIGIN: ORIGIN,
    EXPECTED_ORIGIN: ORIGIN,
    RP_ID: 'gahariel.gahariel-api.workers.dev',
    RP_NAME: 'Gahariel',
    REGISTRATION_MODE: 'restricted',
    STORAGE_MODE: 'deferred',
  };
}

async function createSession(userId: string): Promise<{ cookie: string; csrfToken: string }> {
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 3600_000).toISOString();
  const sessionId = `ses_${crypto.randomUUID()}`;
  const rawToken = randomTokenBase64Url(32);
  const csrfHash = await sha256Hex(randomTokenBase64Url(32));
  await db
    .prepare(
      `INSERT INTO sessions (
         id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
         auth_method, recent_auth_at, idle_expires_at, expires_at, created_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, 'passkey', ?6, ?7, ?7, ?6)`,
    )
    .bind(
      sessionId,
      userId,
      await sha256Hex(rawToken),
      csrfHash,
      TENANT_ID,
      nowIso,
      expiresIso,
    )
    .run();
  return {
    cookie: `${getSessionCookieName(makeEnv())}=${rawToken}`,
    csrfToken: await sha256Hex(`${sessionId}:${csrfHash}`),
  };
}

describe('Sprint 5 BOQ items, diff, immutability & ProfitGuard redaction', () => {
  const app = createApp();
  let ownerSession: { cookie: string; csrfToken: string };
  let customerSession: { cookie: string; csrfToken: string };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-boq-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });
    db = proxy.env.DB;

    const migDir = path.resolve('db/migrations');
    for (const file of fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
      for (const stmt of unstable_splitSqlQuery(sql).filter((s) => s.trim().length > 0)) {
        await db.prepare(stmt).run();
      }
    }

    const nowIso = new Date().toISOString();
    const trialEndsIso = new Date(Date.now() + 29 * 86400_000).toISOString();

    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, status, created_at, updated_at)
         VALUES (?1, 'boq-owner@example.com', 'BOQ Owner', 'en', 'active', ?2, ?2),
                (?3, 'boq-customer@example.com', 'BOQ Customer', 'en', 'active', ?2, ?2)`,
      )
      .bind(OWNER_ID, nowIso, CUSTOMER_ID)
      .run();
    await db
      .prepare(
        `INSERT INTO tenants (id, slug, name, owner_user_id, created_at, updated_at)
         VALUES (?1, 'boq-test', 'BOQ Builders', ?2, ?3, ?3)`,
      )
      .bind(TENANT_ID, OWNER_ID, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES ('tm_boq_owner', ?1, ?2, 'contractor_owner', 'active', ?3, ?3),
                ('tm_boq_customer', ?1, ?4, 'customer', 'active', ?3, ?3)`,
      )
      .bind(TENANT_ID, OWNER_ID, nowIso, CUSTOMER_ID)
      .run();
    await db
      .prepare(
        `INSERT INTO projects (id, tenant_id, code, name, site_address, city, status, created_by, created_at, updated_at)
         VALUES (?1, ?2, 'BOQ-01', 'BOQ Villa', 'Bidarahalli', 'Bengaluru', 'active', ?3, ?4, ?4)`,
      )
      .bind(PROJECT_ID, TENANT_ID, OWNER_ID, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO project_memberships (id, tenant_id, project_id, user_id, project_role, assigned_by, created_at)
         VALUES ('pm_boq_customer', ?1, ?2, ?3, 'customer', ?4, ?5)`,
      )
      .bind(TENANT_ID, PROJECT_ID, CUSTOMER_ID, OWNER_ID, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO subscription_entitlements (
           id, tenant_id, plan_code, entitlement_state, active_project_limit,
           trial_started_at, trial_ends_at, billing_channel, policy_effective_at, version, created_at, updated_at
         ) VALUES ('ent_boq', ?1, 'individual_contractor', 'trial', 5, ?2, ?3, 'closed_pilot', ?2, 1, ?2, ?2)`,
      )
      .bind(TENANT_ID, nowIso, trialEndsIso)
      .run();

    await db
      .prepare(
        `INSERT INTO contracts (
           id, tenant_id, project_id, contract_number, current_version_id, status, contract_stage, version, created_at, updated_at
         ) VALUES (?1, ?2, ?3, 'GHR-BOQ-001', ?4, 'active', 'accepted_in_app', 1, ?5, ?5)`,
      )
      .bind(CONTRACT_ID, TENANT_ID, PROJECT_ID, VERSION_V2, nowIso)
      .run();

    const v1Snapshot = {
      title: 'BOQ Villa',
      items: [
        { sort_order: 0, category: 'Flooring', description: 'Flamed Sadarahalli granite', description_kn: null, unit: 'sq.ft', quantity_milli: 2500, unit_rate_paise: 38200, tax_bps: 1800, line_subtotal_paise: 95500, line_tax_paise: 17190, line_total_paise: 112690 },
        { sort_order: 1, category: 'Civil', description: 'Vitrified tile skirting', description_kn: null, unit: 'r.ft', quantity_milli: 40000, unit_rate_paise: 12000, tax_bps: 1800, line_subtotal_paise: 480000, line_tax_paise: 86400, line_total_paise: 566400 },
        { sort_order: 2, category: 'Paint', description: 'Emulsion paint', description_kn: null, unit: 'sq.ft', quantity_milli: 10000, unit_rate_paise: 4500, tax_bps: 1800, line_subtotal_paise: 45000, line_tax_paise: 8100, line_total_paise: 53100 },
      ],
    };
    await db
      .prepare(
        `INSERT INTO contract_versions (
           id, tenant_id, contract_id, version_number, parent_version_id, scope_snapshot_json, terms_json,
           original_value_paise, revised_value_paise, contractor_approved_by, contractor_approved_at,
           customer_approved_by, customer_approved_at, content_sha256, created_at
         ) VALUES (?1, ?2, ?3, 1, NULL, ?4, '{}', 732190, 732190, ?5, ?6, ?7, ?6, ?8, ?6)`,
      )
      .bind(VERSION_V1, TENANT_ID, CONTRACT_ID, JSON.stringify(v1Snapshot), OWNER_ID, nowIso, CUSTOMER_ID, 'a'.repeat(64))
      .run();
    await db
      .prepare(
        `INSERT INTO contract_versions (
           id, tenant_id, contract_id, version_number, parent_version_id, scope_snapshot_json, terms_json,
           original_value_paise, revised_value_paise, contractor_approved_by, contractor_approved_at,
           customer_approved_by, customer_approved_at, content_sha256, created_at
         ) VALUES (?1, ?2, ?3, 2, ?4, ?5, '{}', 732190, 6088328, ?6, ?7, ?8, ?7, ?9, ?7)`,
      )
      .bind(VERSION_V2, TENANT_ID, CONTRACT_ID, VERSION_V1, JSON.stringify({ items: [] }), OWNER_ID, nowIso, CUSTOMER_ID, 'b'.repeat(64))
      .run();

    ownerSession = await createSession(OWNER_ID);
    customerSession = await createSession(CUSTOMER_ID);
  }, 60_000);

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function postBoq(
    session: { cookie: string; csrfToken: string },
    body: unknown,
  ): Promise<Response> {
    return app.request(
      `${ORIGIN}/api/v1/contracts/${CONTRACT_ID}/boq-items`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          Cookie: session.cookie,
          'X-CSRF-Token': session.csrfToken,
        },
        body: JSON.stringify(body),
      },
      makeEnv(),
    );
  }

  const revisedItems = [
    { category: 'Flooring', description: 'Flamed Sadarahalli granite', unit: 'sq.ft', quantityMilli: 3000, unitRatePaise: 38200, taxBps: 1800 },
    { category: 'Paint', description: 'Emulsion paint', unit: 'sq.ft', quantityMilli: 10000, unitRatePaise: 4500, taxBps: 1800 },
    { category: 'Joinery', description: 'Teak premium door', unit: 'nos', quantityMilli: 2000, unitRatePaise: 2500000, taxBps: 1800 },
  ];

  it('saves BOQ items on the current version with exact integer-paise totals', async () => {
    const res = await postBoq(ownerSession, { items: revisedItems });
    expect(res.status).toBe(201);
    const body = await res.json<{
      data: {
        contractVersionId: string;
        totals: { itemCount: number; subtotalPaise: number; taxPaise: number; grandTotalPaise: number };
        items: { lineTotalPaise: number }[];
      };
    }>();
    expect(body.data.contractVersionId).toBe(VERSION_V2);
    expect(body.data.items[0]?.lineTotalPaise).toBe(135228);
    expect(body.data.totals).toEqual({
      itemCount: 3,
      subtotalPaise: 114600 + 45000 + 5000000,
      taxPaise: 20628 + 8100 + 900000,
      grandTotalPaise: 6088328,
    });
  });

  it('rejects BOQ setup on locked/superseded versions and duplicate setup', async () => {
    const locked = await postBoq(ownerSession, { contractVersionId: VERSION_V1, items: revisedItems });
    expect(locked.status).toBe(409);
    const lockedBody = await locked.json<{ error: { code: string } }>();
    expect(lockedBody.error.code).toBe('BOQ_VERSION_LOCKED');

    const duplicate = await postBoq(ownerSession, { items: revisedItems });
    expect(duplicate.status).toBe(409);
    const dupBody = await duplicate.json<{ error: { code: string } }>();
    expect(dupBody.error.code).toBe('BOQ_ALREADY_EXISTS');
  });

  it('enforces append-only BOQ rows at the database trigger layer', async () => {
    await expect(
      db
        .prepare(`UPDATE contract_boq_items SET unit_rate_paise = 1 WHERE tenant_id = ?1`)
        .bind(TENANT_ID)
        .run(),
    ).rejects.toThrow();
    await expect(
      db
        .prepare(`DELETE FROM contract_boq_items WHERE tenant_id = ?1`)
        .bind(TENANT_ID)
        .run(),
    ).rejects.toThrow();
  });

  it('computes the live base-vs-revised BOQ diff in integer paise', async () => {
    const res = await app.request(
      `${ORIGIN}/api/v1/contracts/${CONTRACT_ID}/boq/diff`,
      { method: 'GET', headers: { Cookie: ownerSession.cookie } },
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: {
        baseVersionNumber: number | null;
        revisedVersionNumber: number;
        deltaGrandTotalPaise: number;
        entries: { description: string; change: string; deltaTotalPaise: number }[];
      };
    }>();
    expect(body.data.baseVersionNumber).toBe(1);
    expect(body.data.revisedVersionNumber).toBe(2);
    expect(body.data.deltaGrandTotalPaise).toBe(6088328 - 732190);
    const byDescription = new Map(body.data.entries.map((e) => [e.description, e]));
    expect(byDescription.get('Flamed Sadarahalli granite')?.change).toBe('modified');
    expect(byDescription.get('Flamed Sadarahalli granite')?.deltaTotalPaise).toBe(22538);
    expect(byDescription.get('Vitrified tile skirting')?.change).toBe('removed');
    expect(byDescription.get('Emulsion paint')?.change).toBe('unchanged');
    expect(byDescription.get('Teak premium door')?.change).toBe('added');
  });

  it('serves BOQ reads to customers without ProfitGuard internals and blocks customer writes', async () => {
    const res = await app.request(
      `${ORIGIN}/api/v1/contracts/${CONTRACT_ID}/boq`,
      { method: 'GET', headers: { Cookie: customerSession.cookie } },
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    const lowered = text.toLowerCase();
    expect(lowered).not.toContain('internalcost');
    expect(lowered).not.toContain('estimatedinternal');
    expect(lowered).not.toContain('margin');
    expect(lowered).not.toContain('profitimpact');

    const write = await postBoq(customerSession, { items: revisedItems });
    expect(write.status).toBe(403);
  });
});
