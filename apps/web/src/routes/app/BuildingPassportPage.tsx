import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Award, KeyRound, Printer, QrCode, ShieldCheck, Trash2 } from 'lucide-react';
import {
  Button,
  EmptyState,
  InputField,
  LoadingState,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId } from '../../lib/moneyInput.js';
import { buildQrMatrix } from '../../lib/qrSvg.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { useContractorNavItems } from './ContractorNav.js';

const passportPayloadSchema = z.object({
  passport: z
    .object({
      id: z.string(),
      property_name: z.string(),
      property_address: z.string(),
      handover_status: z.enum(['assembling', 'ready', 'transferred']),
      version: z.number(),
      transferred_at: z.string().nullable(),
    })
    .nullable(),
  entries: z.array(
    z.object({
      id: z.string(),
      entry_type: z.string(),
      title: z.string(),
      description: z.string(),
      provenance_label: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
  warranties: z.array(
    z.object({
      id: z.string(),
      product_name: z.string(),
      brand: z.string().nullable(),
      warranty_end_date: z.string().nullable(),
      warranty_source: z.string(),
    }),
  ),
  grants: z.array(
    z.object({
      id: z.string(),
      grantee_email: z.string().nullable(),
      scope: z.string(),
      expires_at: z.string().nullable(),
      revoked_at: z.string().nullable(),
    }),
  ),
});

const grantIssueResponseSchema = z.object({
  auth_gated_path: z.string(),
});

const genericOkSchema = z.unknown();

type PassportData = NonNullable<z.infer<typeof passportPayloadSchema>['passport']>;
type PassportEntry = z.infer<typeof passportPayloadSchema>['entries'][number];
type PassportWarranty = z.infer<typeof passportPayloadSchema>['warranties'][number];
type PassportGrant = z.infer<typeof passportPayloadSchema>['grants'][number];

export default function BuildingPassportPage() {
  const { projectId = '' } = useParams();
  const { csrfToken, user } = useAuth();
  const { locale } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [passport, setPassport] = useState<PassportData | null>(null);
  const [entries, setEntries] = useState<PassportEntry[]>([]);
  const [warranties, setWarranties] = useState<PassportWarranty[]>([]);
  const [grants, setGrants] = useState<PassportGrant[]>([]);
  const [latestGrantPath, setLatestGrantPath] = useState<string | null>(null);

  // Create Passport form
  const [propName, setPropName] = useState('');
  const [propAddr, setPropAddr] = useState('');

  // Entry form
  const [entryType, setEntryType] = useState('concealed_photo');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryDesc, setEntryDesc] = useState('');

  // Warranty form
  const [prodName, setProdName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [warrantyEnd, setWarrantyEnd] = useState('');
  const [warrantySource, setWarrantySource] = useState('manufacturer');

  // Grant form
  const [granteeEmail, setGranteeEmail] = useState('');
  const [grantScope, setGrantScope] = useState<'read_only' | 'owner_transferred'>('read_only');

  const loadPassport = useCallback(async () => {
    if (!projectId) return;
    try {
      const envelope = await apiRequest(
        `/api/v1/projects/${projectId}/passport`,
        passportPayloadSchema,
      );
      setPassport(envelope.data.passport);
      setEntries(envelope.data.entries);
      setWarranties(envelope.data.warranties);
      setGrants(envelope.data.grants);
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to load Building Passport.',
          'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    } finally {
      setLoading(false);
    }
  }, [projectId, pushToast]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadPassport();
    }, 0);
    return () => clearTimeout(t);
  }, [loadPassport]);

  const handleCreatePassport = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/v1/projects/${projectId}/passport`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          propertyName: propName.trim(),
          propertyAddress: propAddr.trim(),
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: locale === 'kn' ? 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ರಚಿಸಲಾಗಿದೆ' : 'Building Passport initialized',
        tone: 'verified',
      });
      await loadPassport();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to initialize Building Passport.',
          'ಪಾಸ್‌ಪೋರ್ಟ್ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    }
  };

  const handleAddEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!passport) return;
    try {
      await apiRequest(`/api/v1/passports/${passport.id}/entries`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          entryType,
          title: entryTitle.trim(),
          description: entryDesc.trim(),
          clientMutationId: createMutationId(),
        },
      });
      setEntryTitle('');
      setEntryDesc('');
      pushToast({
        title: locale === 'kn' ? 'ದಾಖಲೆ ಸೇರಿಸಲಾಗಿದೆ' : 'Passport entry added',
        tone: 'verified',
      });
      await loadPassport();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Unable to add entry.', 'ದಾಖಲೆ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      });
    }
  };

  const handleAddWarranty = async (e: FormEvent) => {
    e.preventDefault();
    if (!passport) return;
    try {
      await apiRequest(`/api/v1/passports/${passport.id}/warranties`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          productName: prodName.trim(),
          brand: brandName.trim() || undefined,
          warrantyEndDate: warrantyEnd || undefined,
          warrantySource,
          clientMutationId: createMutationId(),
        },
      });
      setProdName('');
      setBrandName('');
      setWarrantyEnd('');
      pushToast({
        title: locale === 'kn' ? 'ವಾರಂಟಿ ಸೇರಿಸಲಾಗಿದೆ' : 'Warranty recorded',
        tone: 'verified',
      });
      await loadPassport();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Unable to add warranty.', 'ವಾರಂಟಿ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      });
    }
  };

  const handleIssueGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!passport) return;
    try {
      const res = await apiRequest(
        `/api/v1/passports/${passport.id}/grants`,
        grantIssueResponseSchema,
        {
          method: 'POST',
          csrfToken,
          body: {
            granteeEmail: granteeEmail.trim() || undefined,
            scope: grantScope,
            expiresInDays: 30,
            clientMutationId: createMutationId(),
          },
        },
      );
      setLatestGrantPath(res.data.auth_gated_path);
      setGranteeEmail('');
      pushToast({
        title: locale === 'kn' ? 'ಪ್ರವೇಶ ಅನುಮತಿ ನೀಡಲಾಗಿದೆ' : 'Auth-gated access grant issued',
        tone: 'verified',
      });
      await loadPassport();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to issue access grant.',
          'ಪ್ರವೇಶ ಅನುಮತಿ ನೀಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    }
  };

  const handleRevokeGrant = async (grantId: string) => {
    try {
      await apiRequest(`/api/v1/passport-grants/${grantId}`, genericOkSchema, {
        method: 'DELETE',
        csrfToken,
      });
      setLatestGrantPath(null);
      pushToast({
        title: locale === 'kn' ? 'ಅನುಮತಿ ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ' : 'Grant revoked',
        tone: 'info',
      });
      await loadPassport();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Unable to revoke grant.', 'ಅನುಮತಿ ರದ್ದುಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      });
    }
  };

  const handleHandover = async (nextStatus: 'ready' | 'transferred') => {
    if (!passport) return;
    try {
      await apiRequest(`/api/v1/passports/${passport.id}/handover`, genericOkSchema, {
        method: 'PATCH',
        csrfToken,
        body: {
          expectedVersion: passport.version,
          handoverStatus: nextStatus,
          handoverChecklist: [{ item: 'HiddenWorks & Warranties Reviewed', checked: true }],
          transferredToUserId: nextStatus === 'transferred' ? user?.id : undefined,
          confirmedByUser: true,
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title:
          nextStatus === 'transferred'
            ? locale === 'kn'
              ? 'ಹಸ್ತಾಂತರ ಪೂರ್ಣಗೊಂಡಿದೆ'
              : 'Handover completed'
            : locale === 'kn'
              ? 'ಹಸ್ತಾಂತರಕ್ಕೆ ಸಿದ್ಧವಾಗಿದೆ'
              : 'Passport marked ready for handover',
        tone: 'verified',
      });
      await loadPassport();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to update handover status.',
          'ಹಸ್ತಾಂತರ ಸ್ಥಿತಿ ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    }
  };

  const qr = latestGrantPath ? buildQrMatrix(`${window.location.origin}${latestGrantPath}`) : null;
  const quiet = 2;
  const qrViewSize = qr ? qr.size + quiet * 2 : 0;

  return (
    <AuthenticatedShell roleLabel={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರ' : 'Contractor'} navItems={navItems}>
      <div className="space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link
            to={`/app/contractor/projects/${projectId}/intelligence`}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]/60 px-4 py-2 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <ArrowLeft className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>{locale === 'kn' ? 'ಸೈಟ್ ಬುದ್ಧಿಮತ್ತೆಗೆ ಹಿಂತಿರುಗಿ' : 'Back to Site Intelligence'}</span>
          </Link>

          <Button variant="secondary" className="min-h-[48px] gap-2" onClick={() => window.print()}>
            <Printer className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>{locale === 'kn' ? 'ಹಸ್ತಾಂತರ ವರದಿ ಮುದ್ರಿಸಿ' : 'Print Handover Report'}</span>
          </Button>
        </div>

        {loading ? (
          <LoadingState
            label={locale === 'kn' ? 'ಪಾಸ್‌ಪೋರ್ಟ್ ಲೋಡ್ ಆಗುತ್ತಿದೆ...' : 'Loading Building Passport...'}
          />
        ) : !passport ? (
          <SurfaceCard className="max-w-xl p-6">
            <h2 className="mb-3 text-lg font-semibold text-[var(--gh-ink)]">
              {locale === 'kn' ? 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಆರಂಭಿಸಿ' : 'Initialize BuildingLife Passport'}
            </h2>
            <form onSubmit={(e) => void handleCreatePassport(e)} className="space-y-4">
              <InputField
                label={locale === 'kn' ? 'ಆಸ್ತಿಯ ಹೆಸರು' : 'Property Name'}
                value={propName}
                onChange={(e) => setPropName(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ವಿಳಾಸ' : 'Property Address'}
                value={propAddr}
                onChange={(e) => setPropAddr(e.target.value)}
                required
              />
              <Button type="submit" className="min-h-[48px] w-full">
                {locale === 'kn' ? 'ಪಾಸ್‌ಪೋರ್ಟ್ ರಚಿಸಿ' : 'Create Building Passport'}
              </Button>
            </form>
          </SurfaceCard>
        ) : (
          <>
            <SurfaceCard className="border-[var(--gh-accent)]/40 p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-[var(--gh-ink)]">{passport.property_name}</h2>
                  <p className="text-sm text-[var(--gh-ink-muted)]">{passport.property_address}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusIndicator
                    label={passport.handover_status}
                    tone={passport.handover_status === 'transferred' ? 'verified' : 'neutral'}
                  />
                  {passport.handover_status === 'assembling' && (
                    <Button
                      size="md"
                      variant="secondary"
                      className="min-h-[48px]"
                      onClick={() => void handleHandover('ready')}
                    >
                      {locale === 'kn' ? 'ಹಸ್ತಾಂತರಕ್ಕೆ ಸಿದ್ಧ' : 'Mark Ready'}
                    </Button>
                  )}
                  {passport.handover_status !== 'transferred' && (
                    <Button
                      size="md"
                      className="min-h-[48px]"
                      onClick={() => void handleHandover('transferred')}
                    >
                      {locale === 'kn' ? 'ಹಸ್ತಾಂತರ ಪೂರ್ಣಗೊಳಿಸಿ' : 'Complete Handover'}
                    </Button>
                  )}
                </div>
              </div>
            </SurfaceCard>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Entries */}
              <SurfaceCard className="p-5">
                <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-[var(--gh-ink)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--gh-accent)]" />
                  <span>{locale === 'kn' ? 'ಪಾಸ್‌ಪೋರ್ಟ್ ದಾಖಲೆಗಳು' : 'Passport Entries'}</span>
                </h3>
                <form
                  onSubmit={(e) => void handleAddEntry(e)}
                  className="mb-4 space-y-3 print:hidden"
                >
                  <SelectField
                    label={locale === 'kn' ? 'ವಿಧ' : 'Entry Type'}
                    value={entryType}
                    onChange={(e) => setEntryType(e.target.value)}
                    options={[
                      { value: 'concealed_photo', label: 'Concealed System Record' },
                      { value: 'inspection', label: 'Inspection Record' },
                      { value: 'material_spec', label: 'Material Specification' },
                      { value: 'maintenance', label: 'Maintenance Guide' },
                      { value: 'handover_doc', label: 'Handover Document' },
                    ]}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ಶೀರ್ಷಿಕೆ' : 'Title'}
                    value={entryTitle}
                    onChange={(e) => setEntryTitle(e.target.value)}
                    required
                  />
                  <InputField
                    label={locale === 'kn' ? 'ವಿವರ' : 'Description'}
                    value={entryDesc}
                    onChange={(e) => setEntryDesc(e.target.value)}
                    required
                  />
                  <Button type="submit" className="min-h-[48px] w-full">
                    {locale === 'kn' ? 'ದಾಖಲೆ ಸೇರಿಸಿ' : 'Add Entry'}
                  </Button>
                </form>
                <div className="space-y-2">
                  {entries.length === 0 ? (
                    <EmptyState
                      title="No entries yet"
                      description="Add concealed system or handover notes."
                    />
                  ) : (
                    entries.map((en) => (
                      <div key={en.id} className="rounded-lg border border-[var(--gh-hairline-strong)] p-3">
                        <p className="text-sm font-medium text-[var(--gh-ink)]">{en.title}</p>
                        <p className="text-xs text-[var(--gh-ink-muted)]">{en.description}</p>
                      </div>
                    ))
                  )}
                </div>
              </SurfaceCard>

              {/* Warranties */}
              <SurfaceCard className="p-5">
                <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-[var(--gh-ink)]">
                  <Award className="h-4 w-4 text-[var(--gh-accent)]" />
                  <span>{locale === 'kn' ? 'ವಾರಂಟಿ ಮತ್ತು ಸೇವಾ ದಾಖಲೆ' : 'Warranties & Care'}</span>
                </h3>
                <form
                  onSubmit={(e) => void handleAddWarranty(e)}
                  className="mb-4 space-y-3 print:hidden"
                >
                  <InputField
                    label={locale === 'kn' ? 'ಉತ್ಪನ್ನ / ಉಪಕರಣ' : 'Product / System'}
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    required
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <InputField
                      label={locale === 'kn' ? 'ಬ್ರ್ಯಾಂಡ್' : 'Brand'}
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಮುಕ್ತಾಯ ದಿನಾಂಕ' : 'Warranty End Date'}
                      type="date"
                      value={warrantyEnd}
                      onChange={(e) => setWarrantyEnd(e.target.value)}
                    />
                  </div>
                  <SelectField
                    label={locale === 'kn' ? 'ಮೂಲ' : 'Warranty Source'}
                    value={warrantySource}
                    onChange={(e) => setWarrantySource(e.target.value)}
                    options={[
                      { value: 'manufacturer', label: 'Manufacturer' },
                      { value: 'contractor', label: 'Contractor' },
                      { value: 'manually_reported', label: 'Manually Reported' },
                      { value: 'unverified', label: 'Unverified' },
                    ]}
                  />
                  <Button type="submit" className="min-h-[48px] w-full">
                    {locale === 'kn' ? 'ವಾರಂಟಿ ಉಳಿಸಿ' : 'Add Warranty'}
                  </Button>
                </form>
                <div className="space-y-2">
                  {warranties.map((w) => (
                    <div key={w.id} className="rounded-lg border border-[var(--gh-hairline-strong)] p-3">
                      <p className="text-sm font-medium text-[var(--gh-ink)]">
                        {w.product_name} {w.brand ? `(${w.brand})` : ''}
                      </p>
                      <p className="text-xs text-[var(--gh-ink-muted)]">
                        Source: {w.warranty_source}{' '}
                        {w.warranty_end_date ? `· Expires ${w.warranty_end_date}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </SurfaceCard>
            </div>

            {/* Auth-Gated Access Grants + Local SVG QR */}
            <SurfaceCard className="p-5 print:hidden">
              <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-[var(--gh-ink)]">
                <KeyRound className="h-4 w-4 text-[var(--gh-accent)]" />
                <span>{locale === 'kn' ? 'ಸಮಯ-ಸೀಮಿತ ಪ್ರವೇಶ ಅನುಮತಿ' : 'Time-Boxed Access Grants'}</span>
              </h3>
              <form
                onSubmit={(e) => void handleIssueGrant(e)}
                className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3"
              >
                <InputField
                  label={locale === 'kn' ? 'ಸ್ವೀಕರಿಸುವವರ ಇಮೇಲ್' : 'Recipient Email (optional)'}
                  type="email"
                  value={granteeEmail}
                  onChange={(e) => setGranteeEmail(e.target.value)}
                />
                <SelectField
                  label={locale === 'kn' ? 'ವ್ಯಾಪ್ತಿ' : 'Access Scope'}
                  value={grantScope}
                  onChange={(e) =>
                    setGrantScope(e.target.value as 'read_only' | 'owner_transferred')
                  }
                  options={[
                    { value: 'read_only', label: 'Read Only (30 days)' },
                    { value: 'owner_transferred', label: 'Owner Transferred (30 days)' },
                  ]}
                />
                <div className="flex items-end">
                  <Button type="submit" className="min-h-[48px] w-full">
                    <QrCode className="mr-2 h-4 w-4" />
                    {locale === 'kn' ? 'ಪ್ರವೇಶ ಟೋಕನ್ ನೀಡಿ' : 'Issue Grant & QR'}
                  </Button>
                </div>
              </form>

              {qr && latestGrantPath && (
                <div className="mb-4 flex flex-wrap items-center gap-4 rounded-lg border border-[var(--gh-accent)]/40 bg-[var(--gh-bg)] p-4">
                  <svg
                    width={144}
                    height={144}
                    viewBox={`0 0 ${qrViewSize} ${qrViewSize}`}
                    role="img"
                    aria-label="Passport Access Grant QR"
                    shapeRendering="crispEdges"
                  >
                    <rect x={0} y={0} width={qrViewSize} height={qrViewSize} fill="#F1EDE6" />
                    {qr.modules.map((row, r) =>
                      row.map((dark, c) =>
                        dark ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c + quiet}
                            y={r + quiet}
                            width={1}
                            height={1}
                            fill="#1C1917"
                          />
                        ) : null,
                      ),
                    )}
                  </svg>
                  <div>
                    <p className="text-sm font-medium text-[var(--gh-ink)]">
                      {locale === 'kn'
                        ? 'ಲಾಗಿನ್-ರಕ್ಷಿತ ಪಾಸ್‌ಪೋರ್ಟ್ ಲಿಂಕ್'
                        : 'Authenticated Passport Grant Path'}
                    </p>
                    <p className="mt-1 break-all text-xs text-[var(--gh-accent)]">{latestGrantPath}</p>
                    <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn'
                        ? 'ಇದು ಸಾರ್ವಜನಿಕ ಲಿಂಕ್ ಅಲ್ಲ; ಲಾಗಿನ್ ಅಗತ್ಯವಿದೆ.'
                        : 'Requires authenticated session; contractor financials & worker phones are excluded.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {grants.map((g) => (
                  <div
                    key={g.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gh-hairline-strong)] p-3"
                  >
                    <div>
                      <p className="text-sm text-[var(--gh-ink)]">
                        {g.grantee_email ?? 'Authorized Holder'} · {g.scope}
                      </p>
                      <p className="text-xs text-[var(--gh-ink-muted)]">
                        {g.revoked_at
                          ? `Revoked ${g.revoked_at}`
                          : `Expires ${g.expires_at ?? 'Never'}`}
                      </p>
                    </div>
                    {!g.revoked_at && (
                      <Button
                        size="md"
                        variant="secondary"
                        className="min-h-[48px] gap-1"
                        onClick={() => void handleRevokeGrant(g.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>{locale === 'kn' ? 'ರದ್ದು' : 'Revoke'}</span>
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </SurfaceCard>
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
