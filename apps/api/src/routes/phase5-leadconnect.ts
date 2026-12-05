import { Hono, type Context } from 'hono';
import {
  leadConvertSchema,
  leadUpdateSchema,
  publicEnquiryCreateSchema,
  publicProfileUpsertSchema,
} from '@gahariel/schemas';
import {
  calculateLeadConnectMetrics,
  normalizePublicBusinessSlug,
  type LeadWorkflowStatus,
} from '@gahariel/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  assertTenantWriteEntitled,
  prepareProjectQuotaReservationStatements,
} from '../lib/entitlement-service.js';
import { buildNotificationInsert, listTenantManagerUserIds } from '../lib/notifications.js';
import {
  buildIdempotencyInsert,
  parsePagination,
  resolveIdempotency,
  verifyCustomerInTenant,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  checkRateLimit,
  requireAuth,
  requireCsrf,
  requireTenantRole,
  requireEntitledTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

function assertPublicProfilesEnabled(c: Context<AppEnv>): void {
  if (c.env?.PUBLIC_PROFILES_ENABLED === 'false') {
    throw new ApiHttpError(
      503,
      'PUBLIC_PROFILES_DISABLED',
      'Public contractor profiles are temporarily disabled in this environment.',
      {
        messageKn: 'ಸಾರ್ವಜನಿಕ ವ್ಯಾಪಾರ ಪುಟಗಳು ಪ್ರಸ್ತುತ ಈ ಪರಿಸರದಲ್ಲಿ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿವೆ.',
      },
    );
  }
}

function legacyLeadStatus(status: LeadWorkflowStatus): string {
  switch (status) {
    case 'new':
      return 'new';
    case 'contacted':
    case 'under_discussion':
      return 'contacted';
    case 'quoted':
      return 'quoted';
    case 'converted':
      return 'converted';
    case 'closed_unsuccessful':
    case 'spam':
    case 'archived':
      return 'archived';
  }
}

export function createPhase5LeadConnectRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.use('/public/*', async (c, next) => {
    await next();
    if (c.env?.APP_ENV !== 'production') {
      c.header('X-Robots-Tag', 'noindex, nofollow');
    }
  });

  // --- 1. Public Founder & Vision Attribution Endpoint (Explicit Publication Consent Gate) ---
  routes.get('/public/founder-vision', async (c) => {
    const db = requireDb(c.env?.DB);
    const row = await db
      .prepare(
        `SELECT founder_name, designation_en, designation_kn, education_en, education_kn,
                origin_summary_en, origin_summary_kn, mission_en, mission_kn,
                approved_biography_en, approved_biography_kn, approved_photo_url,
                linkedin_url, github_url, is_bio_published, is_photo_published, updated_at
         FROM founder_brand_config WHERE id = 'primary'`,
      )
      .first<{
        founder_name: string;
        designation_en: string;
        designation_kn: string;
        education_en: string;
        education_kn: string;
        origin_summary_en: string;
        origin_summary_kn: string;
        mission_en: string;
        mission_kn: string;
        approved_biography_en: string | null;
        approved_biography_kn: string | null;
        approved_photo_url: string | null;
        linkedin_url: string | null;
        github_url: string | null;
        is_bio_published: number;
        is_photo_published: number;
        updated_at: string;
      }>();

    if (!row) {
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          founderName: 'Harish P.',
          designationEn: 'Founder & Technopreneur',
          designationKn: 'ಸ್ಥಾಪಕರು ಮತ್ತು ತಂತ್ರಜ್ಞಾನ ಉದ್ಯಮಿ',
          educationEn: 'Computer Science & Engineering',
          educationKn: 'ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್',
          originSummaryEn:
            'Built to help field construction contractors and families collaborate with transparency and financial clarity.',
          originSummaryKn:
            'ಕ್ಷೇತ್ರ ನಿರ್ಮಾಣ ಗುತ್ತಿಗೆದಾರರು ಮತ್ತು ಕುಟುಂಬಗಳು ಪಾರದರ್ಶಕತೆ ಹಾಗೂ ನಿಖರ ಲೆಕ್ಕದೊಂದಿಗೆ ಕೆಲಸ ಮಾಡಲು ನಿರ್ಮಿಸಲಾಗಿದೆ.',
          missionEn: 'Maximum backend integrity with zero clutter.',
          missionKn: 'ಗೊಂದಲವಿಲ್ಲದ ಸರಳತೆ ಮತ್ತು ನಿಖರ ಲೆಕ್ಕ.',
          isBioPublished: false,
          isPhotoPublished: false,
          approvedBiographyEn: null,
          approvedBiographyKn: null,
          approvedPhotoUrl: null,
          linkedinUrl: null,
          githubUrl: null,
        },
      });
    }

    const bioApproved = row.is_bio_published === 1;
    const photoApproved = row.is_photo_published === 1;

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        founderName: row.founder_name,
        designationEn: row.designation_en,
        designationKn: row.designation_kn,
        educationEn: row.education_en,
        educationKn: row.education_kn,
        originSummaryEn: row.origin_summary_en,
        originSummaryKn: row.origin_summary_kn,
        missionEn: row.mission_en,
        missionKn: row.mission_kn,
        isBioPublished: bioApproved,
        isPhotoPublished: photoApproved,
        approvedBiographyEn: bioApproved ? row.approved_biography_en : null,
        approvedBiographyKn: bioApproved ? row.approved_biography_kn : null,
        approvedPhotoUrl: photoApproved ? row.approved_photo_url : null,
        linkedinUrl: bioApproved ? row.linkedin_url : null,
        githubUrl: bioApproved ? row.github_url : null,
        updatedAt: row.updated_at,
      },
    });
  });

  // --- 2. Public Contractor Business Profile (Allow-Listed Published Content Only) ---
  routes.get('/public/tenants/:slug', async (c) => {
    assertPublicProfilesEnabled(c);
    const db = requireDb(c.env?.DB);
    const rawSlug = c.req.param('slug').trim().toLowerCase();

    const profile = await db
      .prepare(
        `SELECT p.slug, p.business_display_name, p.description_en, p.description_kn,
                p.services_json, p.service_areas_json, p.public_phone, p.public_email,
                p.whatsapp_number, p.languages_json, p.operating_hours, p.portfolio_items_json,
                p.testimonials_json, p.updated_at, t.city, t.state, t.status AS tenant_status
         FROM tenant_public_profiles p
         JOIN tenants t ON t.id = p.tenant_id
         WHERE p.slug = ?1 AND p.is_published = 1 AND t.status = 'active'`,
      )
      .bind(rawSlug)
      .first<{
        slug: string;
        business_display_name: string;
        description_en: string;
        description_kn: string | null;
        services_json: string;
        service_areas_json: string;
        public_phone: string | null;
        public_email: string | null;
        whatsapp_number: string | null;
        languages_json: string;
        operating_hours: string | null;
        portfolio_items_json: string;
        testimonials_json?: string;
        updated_at: string;
        city: string;
        state: string;
      }>();

    if (!profile) {
      throw new ApiHttpError(
        404,
        'PUBLIC_PROFILE_NOT_FOUND',
        'Business profile not found or not currently published.',
        { messageKn: 'ವ್ಯಾಪಾರ ಪುಟ ಕಂಡುಬಂದಿಲ್ಲ ಅಥವಾ ಇನ್ನೂ ಪ್ರಕಟಿಸಿಲ್ಲ.' },
      );
    }

    const rawPortfolio = JSON.parse(profile.portfolio_items_json || '[]') as Array<
      Record<string, unknown>
    >;
    const publishedPortfolio = rawPortfolio.filter(
      (item) => item.isVisible === true && item.customerPublishConsent === true,
    );
    const rawTestimonials = JSON.parse(profile.testimonials_json || '[]') as Array<
      Record<string, unknown>
    >;
    const publishedTestimonials = rawTestimonials.filter((tm) => tm.consentConfirmed === true);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        profile: {
          slug: profile.slug,
          businessDisplayName: profile.business_display_name,
          descriptionEn: profile.description_en,
          descriptionKn: profile.description_kn,
          services: JSON.parse(profile.services_json || '[]') as string[],
          serviceAreas: JSON.parse(profile.service_areas_json || '[]') as string[],
          publicPhone: profile.public_phone,
          publicEmail: profile.public_email,
          whatsappNumber: profile.whatsapp_number,
          languages: JSON.parse(profile.languages_json || '["kn","en"]') as string[],
          operatingHours: profile.operating_hours,
          portfolioItems: publishedPortfolio,
          testimonials: publishedTestimonials,
          mediaUploadsEnabled: c.env?.STORAGE_MODE !== 'deferred',
          city: profile.city,
          state: profile.state,
          updatedAt: profile.updated_at,
        },
      },
    });
  });

  // --- 3. Public LeadConnect Enquiry Submission (Rate-Limited, Zero Internal Leakage) ---
  routes.post('/public/tenants/:slug/leads', async (c) => {
    assertPublicProfilesEnabled(c);
    const db = requireDb(c.env?.DB);
    const rawSlug = c.req.param('slug').trim().toLowerCase();

    const ipHint = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'local';
    await checkRateLimit(db, `lead_submit:${rawSlug}:${ipHint}`, 10, 600);

    const body = await parseValidatedJson(c, publicEnquiryCreateSchema);
    if (!body.phone && !body.email) {
      throw new ApiHttpError(
        400,
        'CONTACT_CHANNEL_REQUIRED',
        'Provide a phone number or email address so the contractor can respond.',
        { messageKn: 'ದಯವಿಟ್ಟು ಫೋನ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್ ನೀಡಿ.' },
      );
    }

    const profile = await db
      .prepare(
        `SELECT p.tenant_id, p.business_display_name
         FROM tenant_public_profiles p
         JOIN tenants t ON t.id = p.tenant_id
         WHERE p.slug = ?1 AND p.is_published = 1 AND t.status = 'active'`,
      )
      .bind(rawSlug)
      .first<{ tenant_id: string; business_display_name: string }>();

    if (!profile) {
      throw new ApiHttpError(
        404,
        'PUBLIC_PROFILE_NOT_FOUND',
        'Business profile is unavailable for enquiries.',
      );
    }

    const leadId = `lead_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const managers = await listTenantManagerUserIds(db, profile.tenant_id);

    const phoneStored = body.phone?.trim() || 'not_provided';
    await executeAtomicBatch(db, [
      db
        .prepare(
          `INSERT INTO leads
           (id, tenant_id, source, customer_name, phone_e164, email, site_location,
            scope_summary, status, workflow_status, preferred_contact_method,
            requested_service, budget_range_label, preferred_start_period, consent_granted,
            version, created_at, updated_at)
           VALUES (?1, ?2, 'public_web', ?3, ?4, ?5, ?6, ?7, 'new', 'new', ?8, ?9, ?10, ?11, 1, 1, ?12, ?12)`,
        )
        .bind(
          leadId,
          profile.tenant_id,
          body.customerName,
          phoneStored,
          body.email ?? null,
          body.siteLocation,
          body.scopeSummary,
          body.preferredContactMethod,
          body.requestedService,
          body.budgetRangeLabel ?? null,
          body.preferredStartPeriod ?? null,
          nowIso,
        ),
      ...managers.map((mgrId) =>
        buildNotificationInsert({
          db,
          tenantId: profile.tenant_id,
          userId: mgrId,
          projectId: null,
          eventKey: 'lead.received',
          title: `New enquiry: ${body.customerName}`,
          titleKn: `ಹೊಸ ವಿಚಾರಣೆ: ${body.customerName}`,
          body: `${body.requestedService} · ${body.siteLocation}`,
          bodyKn: `${body.requestedService} · ${body.siteLocation}`,
          entityType: 'lead',
          entityId: leadId,
          dedupKey: `lead_new_${leadId}`,
          createdAt: nowIso,
        }),
      ),
    ]);

    // Generic response: strictly omits tenantId, leadId, or internal actor data
    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          submitted: true,
          businessDisplayName: profile.business_display_name,
        },
      },
      201,
    );
  });

  // --- 4. Authenticated Contractor Public Profile Management ---
  routes.get(
    '/contractor/public-profile',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;

      const [profile, tenant] = await Promise.all([
        db
          .prepare(`SELECT * FROM tenant_public_profiles WHERE tenant_id = ?1`)
          .bind(active.tenantId)
          .first<{
            id: string;
            slug: string;
            is_published: number;
            business_display_name: string;
            description_en: string;
            description_kn: string | null;
            services_json: string;
            service_areas_json: string;
            public_phone: string | null;
            public_email: string | null;
            whatsapp_number: string | null;
            languages_json: string;
            operating_hours: string | null;
            portfolio_items_json: string;
            testimonials_json?: string;
            version: number;
            updated_at: string;
          }>(),
        db
          .prepare(`SELECT name, slug, city, state FROM tenants WHERE id = ?1`)
          .bind(active.tenantId)
          .first<{ name: string; slug: string; city: string; state: string }>(),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          publicProfilesEnabled: c.env?.PUBLIC_PROFILES_ENABLED !== 'false',
          tenant,
          profile: profile
            ? {
                id: profile.id,
                slug: profile.slug,
                isPublished: profile.is_published === 1,
                businessDisplayName: profile.business_display_name,
                descriptionEn: profile.description_en,
                descriptionKn: profile.description_kn,
                services: JSON.parse(profile.services_json || '[]') as string[],
                serviceAreas: JSON.parse(profile.service_areas_json || '[]') as string[],
                publicPhone: profile.public_phone,
                publicEmail: profile.public_email,
                whatsappNumber: profile.whatsapp_number,
                languages: JSON.parse(profile.languages_json || '["kn","en"]') as string[],
                operatingHours: profile.operating_hours,
                portfolioItems: JSON.parse(profile.portfolio_items_json || '[]') as unknown[],
                testimonials: JSON.parse(profile.testimonials_json || '[]') as unknown[],
                version: profile.version,
                updatedAt: profile.updated_at,
              }
            : null,
        },
      });
    },
  );

  routes.put(
    '/contractor/public-profile',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, publicProfileUpsertSchema);
      const cleanSlug = normalizePublicBusinessSlug(body.slug);

      const conflict = await db
        .prepare(
          `SELECT id, tenant_id FROM tenant_public_profiles WHERE slug = ?1 AND tenant_id <> ?2`,
        )
        .bind(cleanSlug, active.tenantId)
        .first<{ id: string }>();
      if (conflict) {
        throw new ApiHttpError(
          409,
          'SLUG_ALREADY_TAKEN',
          'Another contractor business is already using this public URL slug.',
        );
      }

      const existing = await db
        .prepare(
          `SELECT id, is_published, version FROM tenant_public_profiles WHERE tenant_id = ?1`,
        )
        .bind(active.tenantId)
        .first<{ id: string; is_published: number; version: number }>();

      const nowIso = new Date().toISOString();
      if (!existing) {
        const profileId = `tpp_${crypto.randomUUID()}`;
        await executeAtomicBatch(db, [
          db
            .prepare(
              `INSERT INTO tenant_public_profiles
               (id, tenant_id, slug, is_published, business_display_name, description_en, description_kn,
                services_json, service_areas_json, public_phone, public_email, whatsapp_number,
                languages_json, operating_hours, portfolio_items_json, testimonials_json, version, updated_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 1, ?16, ?17, ?17)`,
            )
            .bind(
              profileId,
              active.tenantId,
              cleanSlug,
              body.businessDisplayName,
              body.descriptionEn,
              body.descriptionKn ?? null,
              JSON.stringify(body.services),
              JSON.stringify(body.serviceAreas),
              body.publicPhone ?? null,
              body.publicEmail ?? null,
              body.whatsappNumber ?? null,
              JSON.stringify(body.languages),
              body.operatingHours ?? null,
              JSON.stringify(body.portfolioItems),
              JSON.stringify(body.testimonials),
              user.id,
              nowIso,
            ),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'PUBLIC_PROFILE_CREATED_DRAFT',
            entityType: 'tenant_public_profile',
            entityId: profileId,
            correlationId: c.get('requestId'),
            details: { slug: cleanSlug },
            createdAt: nowIso,
          }),
        ]);
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: { id: profileId, slug: cleanSlug, isPublished: false, version: 1 },
        });
      }

      if (body.expectedVersion !== undefined && body.expectedVersion !== existing.version) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Public profile version mismatch.');
      }
      const nextVersion = existing.version + 1;
      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE tenant_public_profiles
             SET slug = ?1, business_display_name = ?2, description_en = ?3, description_kn = ?4,
                 services_json = ?5, service_areas_json = ?6, public_phone = ?7, public_email = ?8,
                 whatsapp_number = ?9, languages_json = ?10, operating_hours = ?11,
                 portfolio_items_json = ?12, testimonials_json = ?13, version = ?14, updated_by = ?15, updated_at = ?16
             WHERE id = ?17 AND tenant_id = ?18 AND version = ?19`,
          )
          .bind(
            cleanSlug,
            body.businessDisplayName,
            body.descriptionEn,
            body.descriptionKn ?? null,
            JSON.stringify(body.services),
            JSON.stringify(body.serviceAreas),
            body.publicPhone ?? null,
            body.publicEmail ?? null,
            body.whatsappNumber ?? null,
            JSON.stringify(body.languages),
            body.operatingHours ?? null,
            JSON.stringify(body.portfolioItems),
            JSON.stringify(body.testimonials),
            nextVersion,
            user.id,
            nowIso,
            existing.id,
            active.tenantId,
            existing.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PUBLIC_PROFILE_UPDATED',
          entityType: 'tenant_public_profile',
          entityId: existing.id,
          correlationId: c.get('requestId'),
          details: { slug: cleanSlug },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: existing.id,
          slug: cleanSlug,
          isPublished: existing.is_published === 1,
          version: nextVersion,
        },
      });
    },
  );

  routes.post(
    '/contractor/public-profile/:action',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const action = c.req.param('action');
      if (action !== 'publish' && action !== 'unpublish') {
        throw new ApiHttpError(404, 'API_ROUTE_NOT_FOUND', 'Unsupported profile action.');
      }

      const existing = await db
        .prepare(`SELECT id, slug, version FROM tenant_public_profiles WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .first<{ id: string; slug: string; version: number }>();
      if (!existing) {
        throw new ApiHttpError(
          404,
          'PUBLIC_PROFILE_NOT_FOUND',
          'Save your business profile details before publishing.',
        );
      }

      const nextPublished = action === 'publish' ? 1 : 0;
      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE tenant_public_profiles SET is_published = ?1, version = ?2, updated_by = ?3, updated_at = ?4
             WHERE id = ?5 AND tenant_id = ?6`,
          )
          .bind(nextPublished, nextVersion, user.id, nowIso, existing.id, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: action === 'publish' ? 'PUBLIC_PROFILE_PUBLISHED' : 'PUBLIC_PROFILE_UNPUBLISHED',
          entityType: 'tenant_public_profile',
          entityId: existing.id,
          correlationId: c.get('requestId'),
          details: { slug: existing.slug },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { isPublished: nextPublished === 1, slug: existing.slug, version: nextVersion },
      });
    },
  );

  // --- 5. Contractor Lead Inbox, Metrics & Idempotent Conversion ---
  routes.get(
    '/leads',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const statusFilter = c.req.query('status')?.trim() || null;
      const q = (c.req.query('q') ?? '').trim().toLowerCase();

      const conditions = ['tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];
      if (statusFilter) {
        binds.push(statusFilter);
        conditions.push(`workflow_status = ?${binds.length}`);
      }
      if (q) {
        const pattern = `%${q}%`;
        binds.push(pattern);
        const idx = binds.length;
        conditions.push(
          `(LOWER(customer_name) LIKE ?${idx} OR LOWER(COALESCE(site_location, '')) LIKE ?${idx} OR LOWER(COALESCE(requested_service, '')) LIKE ?${idx} OR LOWER(scope_summary) LIKE ?${idx})`,
        );
      }

      const [rowsRes, allMetricsRes] = await Promise.all([
        db
          .prepare(
            `SELECT id, source, customer_name, phone_e164, email, site_location, scope_summary,
                    workflow_status, preferred_contact_method, requested_service, budget_range_label,
                    preferred_start_period, follow_up_notes, customer_id, converted_project_id,
                    quotation_id, version, created_at, updated_at
             FROM leads
             WHERE ${conditions.join(' AND ')}
             ORDER BY created_at DESC
             LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
          )
          .bind(...binds, limit, offset)
          .all<{
            id: string;
            source: string;
            customer_name: string;
            phone_e164: string;
            email: string | null;
            site_location: string | null;
            scope_summary: string;
            workflow_status: LeadWorkflowStatus;
            preferred_contact_method: string;
            requested_service: string | null;
            budget_range_label: string | null;
            preferred_start_period: string | null;
            follow_up_notes: string | null;
            customer_id: string | null;
            converted_project_id: string | null;
            quotation_id: string | null;
            version: number;
            created_at: string;
            updated_at: string;
          }>(),
        db
          .prepare(`SELECT workflow_status, quotation_id FROM leads WHERE tenant_id = ?1`)
          .bind(active.tenantId)
          .all<{ workflow_status: LeadWorkflowStatus; quotation_id: string | null }>(),
      ]);

      const metrics = calculateLeadConnectMetrics(
        (allMetricsRes.results ?? []).map((r) => ({
          workflowStatus: r.workflow_status,
          hasQuotationLink: Boolean(r.quotation_id),
        })),
      );

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          metrics,
          leads: (rowsRes.results ?? []).map((l) => ({
            id: l.id,
            source: l.source,
            customerName: l.customer_name,
            phone: l.phone_e164 === 'not_provided' ? null : l.phone_e164,
            email: l.email,
            siteLocation: l.site_location,
            scopeSummary: l.scope_summary,
            workflowStatus: l.workflow_status,
            preferredContactMethod: l.preferred_contact_method,
            requestedService: l.requested_service,
            budgetRangeLabel: l.budget_range_label,
            preferredStartPeriod: l.preferred_start_period,
            followUpNotes: l.follow_up_notes,
            customerId: l.customer_id,
            convertedProjectId: l.converted_project_id,
            quotationId: l.quotation_id,
            version: l.version,
            createdAt: l.created_at,
            updatedAt: l.updated_at,
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.patch(
    '/leads/:leadId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const leadId = c.req.param('leadId');
      const body = await parseValidatedJson(c, leadUpdateSchema);

      const existing = await db
        .prepare(`SELECT * FROM leads WHERE id = ?1 AND tenant_id = ?2`)
        .bind(leadId, active.tenantId)
        .first<{
          id: string;
          workflow_status: LeadWorkflowStatus;
          status: string;
          follow_up_notes: string | null;
          customer_id: string | null;
          quotation_id: string | null;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'LEAD_NOT_FOUND', 'Enquiry record not found.');
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Enquiry version mismatch.');
      }
      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }

      const nextStatus = body.workflowStatus ?? existing.workflow_status;
      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE leads
             SET workflow_status = ?1, status = ?2, follow_up_notes = ?3, customer_id = ?4, quotation_id = ?5,
                 version = ?6, updated_at = ?7
             WHERE id = ?8 AND tenant_id = ?9 AND version = ?10`,
          )
          .bind(
            nextStatus,
            legacyLeadStatus(nextStatus),
            body.followUpNotes !== undefined ? body.followUpNotes : existing.follow_up_notes,
            body.customerId !== undefined ? body.customerId : existing.customer_id,
            body.quotationId !== undefined ? body.quotationId : existing.quotation_id,
            nextVersion,
            nowIso,
            leadId,
            active.tenantId,
            existing.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'LEAD_UPDATED',
          entityType: 'lead',
          entityId: leadId,
          correlationId: c.get('requestId'),
          details: { workflowStatus: nextStatus },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { leadId, workflowStatus: nextStatus, version: nextVersion },
      });
    },
  );

  // Idempotent Lead -> Customer + Project Conversion (Zero Duplicate Creation on Replay / Concurrency)
  routes.post(
    '/leads/:leadId/convert',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const leadId = c.req.param('leadId');
      const body = await parseValidatedJson(c, leadConvertSchema);

      const endpoint = `/api/v1/leads/${leadId}/convert`;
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

      const lead = await db
        .prepare(`SELECT * FROM leads WHERE id = ?1 AND tenant_id = ?2`)
        .bind(leadId, active.tenantId)
        .first<{
          id: string;
          customer_name: string;
          phone_e164: string;
          email: string | null;
          site_location: string | null;
          scope_summary: string;
          workflow_status: LeadWorkflowStatus;
          customer_id: string | null;
          converted_project_id: string | null;
          conversion_idempotency_key: string | null;
          version: number;
        }>();

      if (!lead) {
        throw new ApiHttpError(404, 'LEAD_NOT_FOUND', 'Enquiry record not found.');
      }

      if (lead.workflow_status === 'converted' || lead.converted_project_id) {
        if (lead.conversion_idempotency_key === body.clientMutationId) {
          return c.json({
            ok: true,
            request_id: c.get('requestId'),
            data: {
              leadId: lead.id,
              customerId: lead.customer_id,
              projectId: lead.converted_project_id,
              alreadyConverted: true,
            },
          });
        }
        throw new ApiHttpError(
          409,
          'LEAD_ALREADY_CONVERTED',
          'This enquiry has already been converted into a customer/project.',
        );
      }

      if (lead.version !== body.expectedVersion) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Enquiry was updated concurrently. Refresh and retry.',
        );
      }

      if (body.existingCustomerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.existingCustomerId);
      }

      const nowIso = new Date().toISOString();
      const customerId =
        body.existingCustomerId ?? lead.customer_id ?? `cst_${crypto.randomUUID()}`;
      const needsNewCustomer = !body.existingCustomerId && !lead.customer_id;
      const projectId = body.createProject ? `prj_${crypto.randomUUID()}` : null;
      const projectCode =
        body.projectCode?.trim() ?? `LD-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const projectName =
        body.projectCode || body.projectName
          ? (body.projectName?.trim() ?? `${lead.customer_name} Site`)
          : `${lead.customer_name} Site`;
      const nextVersion = lead.version + 1;

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          leadId: lead.id,
          customerId,
          projectId,
          alreadyConverted: false,
        },
      };

      const batch: D1PreparedStatement[] = [];
      if (projectId) {
        const quotaReservation = await prepareProjectQuotaReservationStatements(db, {
          tenantId: active.tenantId,
          userId: user.id,
          route: endpoint,
          nowIso,
        });
        batch.push(...quotaReservation.statements);
      } else {
        await assertTenantWriteEntitled(db, {
          tenantId: active.tenantId,
          userId: user.id,
          route: endpoint,
          nowIso,
        });
      }

      if (needsNewCustomer) {
        batch.push(
          db
            .prepare(
              `INSERT INTO customers
               (id, tenant_id, display_name, phone, email, address, city, preferred_language,
                requirements_notes, status, version, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'Bengaluru', 'kn', ?7, 'active', 1, ?8, ?9, ?9)`,
            )
            .bind(
              customerId,
              active.tenantId,
              lead.customer_name,
              lead.phone_e164 === 'not_provided' ? null : lead.phone_e164,
              lead.email,
              lead.site_location,
              lead.scope_summary,
              user.id,
              nowIso,
            ),
        );
      }

      if (projectId) {
        batch.push(
          db
            .prepare(
              `INSERT INTO projects
               (id, tenant_id, code, name, customer_id, site_address, city, construction_category,
                scope_summary, estimated_cost_paise, version, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'Bengaluru', 'residential_new', ?7, ?8, 1, ?9, ?10, ?10)`,
            )
            .bind(
              projectId,
              active.tenantId,
              projectCode,
              projectName,
              customerId,
              lead.site_location ?? 'Site location pending confirmation',
              lead.scope_summary,
              body.estimatedCostPaise,
              user.id,
              nowIso,
            ),
        );
      }

      batch.push(
        db
          .prepare(
            `UPDATE leads
             SET workflow_status = 'converted', status = 'converted', customer_id = ?1,
                 converted_project_id = ?2, conversion_idempotency_key = ?3,
                 version = ?4, updated_at = ?5
             WHERE id = ?6 AND tenant_id = ?7 AND version = ?8`,
          )
          .bind(
            customerId,
            projectId,
            body.clientMutationId,
            nextVersion,
            nowIso,
            leadId,
            active.tenantId,
            lead.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'LEAD_CONVERTED',
          entityType: 'lead',
          entityId: leadId,
          correlationId: c.get('requestId'),
          details: { customerId, projectId },
          createdAt: nowIso,
        }),
      );

      if (idem.key && idem.requestSha256) {
        batch.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 200,
            responseBody: responsePayload,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(responsePayload);
    },
  );

  return routes;
}
