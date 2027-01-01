import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Archive, ArrowLeft, Phone, Search, UserPlus } from 'lucide-react';
import {
  Button,
  DataTable,
  EmptyState,
  InputField,
  LoadingState,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
  Drawer,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { apiRequest } from '../../lib/apiClient.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const customerListRowSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  city: z.string(),
  preferredLanguage: z.string(),
  requirementsNotes: z.string().nullable(),
  linkedUserId: z.string().nullable(),
  status: z.string(),
  version: z.number(),
  projectCount: z.number(),
});

const customersListResponseSchema = z.object({
  customers: z.array(customerListRowSchema),
});

const customerCreateResponseSchema = z.object({
  customer: z.object({
    id: z.string(),
    displayName: z.string(),
    version: z.number(),
  }),
});

const customerDetailResponseSchema = z.object({
  customer: z.object({
    id: z.string(),
    displayName: z.string(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string(),
    preferredLanguage: z.string(),
    requirementsNotes: z.string().nullable(),
    linkedUserId: z.string().nullable(),
    status: z.string(),
    version: z.number(),
  }),
  projects: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      city: z.string(),
      status: z.string(),
      agreedContractPaise: z.number().nullable(),
      estimatedCostPaise: z.number(),
    }),
  ),
  quotations: z.array(
    z.object({
      id: z.string(),
      projectId: z.string(),
      quoteNumber: z.string(),
      revisionNumber: z.number(),
      status: z.string(),
      totalPaise: z.number(),
    }),
  ),
  contracts: z.array(
    z.object({
      id: z.string(),
      projectId: z.string(),
      contractNumber: z.string(),
      title: z.string().nullable(),
      contractStage: z.string(),
      agreedAmountPaise: z.number(),
    }),
  ),
  paymentSummary: z.object({
    agreedTotalPaise: z.number(),
    confirmedReceivedPaise: z.number(),
    pendingPaymentsPaise: z.number(),
    outstandingBalancePaise: z.number(),
  }),
});

const customerUpdateResponseSchema = z.object({
  customerId: z.string(),
  version: z.number(),
  status: z.string(),
});

export default function ContractorCustomersPage() {
  const { customerId } = useParams();
  const { csrfToken } = useAuth();
  const { locale, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [customerSheetOpen, setCustomerSheetOpen] = useState(false);
  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<z.infer<typeof customerListRowSchema>[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');

  // Detail state when viewing /app/contractor/customers/:customerId
  const [detail, setDetail] = useState<z.infer<typeof customerDetailResponseSchema> | null>(null);

  // Create form
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [prefLang, setPrefLang] = useState<'kn' | 'en'>('kn');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit form on detail view
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editNotes, setEditNotes] = useState('');

  async function loadList() {
    try {
      const qs = new URLSearchParams({ status: statusFilter });
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      const res = await apiRequest(
        `/api/v1/customers?${qs.toString()}`,
        customersListResponseSchema,
      );
      setError(null);
      setCustomers(res.data.customers);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load customer directory.',
          'ಗ್ರಾಹಕರ ಪಟ್ಟಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: string) {
    try {
      const res = await apiRequest(`/api/v1/customers/${id}`, customerDetailResponseSchema);
      setError(null);
      setDetail(res.data);
      setEditName(res.data.customer.displayName);
      setEditPhone(res.data.customer.phone ?? '');
      setEditAddress(res.data.customer.address ?? '');
      setEditNotes(res.data.customer.requirementsNotes ?? '');
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load customer record.',
          'ಗ್ರಾಹಕರ ವಿವರವನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (customerId) {
        return loadDetail(customerId);
      }
      return loadList();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, statusFilter]);

  async function handleCreateCustomer(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/v1/customers', customerCreateResponseSchema, {
        method: 'POST',
        csrfToken,
        body: {
          displayName: displayName.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(address.trim() ? { address: address.trim() } : {}),
          city: city.trim() || 'Bengaluru',
          preferredLanguage: prefLang,
          ...(notes.trim() ? { requirementsNotes: notes.trim() } : {}),
        },
      });
      setDisplayName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setNotes('');
      pushToast({
        title: 'Customer added to directory',
        titleKn: 'ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      setCustomerSheetOpen(false);
      await loadList();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to save customer.', 'ಗ್ರಾಹಕರನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateCustomer(event?: FormEvent, archiveToggle?: 'active' | 'archived') {
    event?.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/v1/customers/${detail.customer.id}`, customerUpdateResponseSchema, {
        method: 'PATCH',
        csrfToken,
        body: {
          expectedVersion: detail.customer.version,
          displayName: editName.trim(),
          phone: editPhone.trim() || null,
          address: editAddress.trim() || null,
          requirementsNotes: editNotes.trim() || null,
          ...(archiveToggle ? { status: archiveToggle } : {}),
        },
      });
      pushToast({
        title: archiveToggle === 'archived' ? 'Customer archived' : 'Customer updated',
        titleKn: archiveToggle === 'archived' ? 'ಗ್ರಾಹಕರನ್ನು ಸಂಗ್ರಹಿಸಲಾಗಿದೆ' : 'ಮಾಹಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      if (!archiveToggle) setEditSheetOpen(false);
      await loadDetail(detail.customer.id);
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update customer.',
          'ಗ್ರಾಹಕರ ವಿವರವನ್ನು ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (customerId) {
    return (
      <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
        <div className="space-y-6">
          <ContractorSubNav locale={locale} />
          <ContextualPageHeader
            eyebrow={locale === 'kn' ? 'ಗ್ರಾಹಕ ವಿವರ' : 'Client Dossier'}
            title={
              detail?.customer.displayName ?? (locale === 'kn' ? 'ಗ್ರಾಹಕ ವಿವರ' : 'Customer Record')
            }
            subtitle={
              detail?.customer.phone ??
              (locale === 'kn'
                ? 'ಸೈಟ್‌ಗಳು, ಕೊಟೇಷನ್ ಮತ್ತು ಪಾವತಿ ಇತಿಹಾಸ'
                : 'Linked sites, quotations, and payment summaries')
            }
            imageSrc="/images/sunlit/courtyard-living.webp"
            actions={
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  to="/app/contractor/customers"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] px-3 py-1.5 text-sm text-[var(--gh-accent)] hover:border-[var(--gh-accent)]"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಗ್ರಾಹಕರ ಪಟ್ಟಿ' : 'All Customers'}</span>
                </Link>
                {detail ? (
                  <StatusIndicator
                    tone={humanizeStatus(detail.customer.status, locale).tone}
                    label={humanizeStatus(detail.customer.status, locale).label}
                  />
                ) : null}
              </div>
            }
          />

          {loading ? (
            <LoadingState label={t.statusPage.loadingLabel} />
          ) : error || !detail ? (
            <StatusIndicator
              tone="critical"
              label={error ?? (locale === 'kn' ? 'ಗ್ರಾಹಕರು ಕಂಡುಬಂದಿಲ್ಲ' : 'Customer not found')}
            />
          ) : (
            <>
              <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[var(--gh-hairline)] sm:grid-cols-4">
                <div className="px-4 py-4">
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಒಪ್ಪಂದದ ಮೊತ್ತ' : 'Agreed Value'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={detail.paymentSummary.agreedTotalPaise} />
                  </p>
                </div>
                <div className="px-4 py-4">
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಬಂದ ಹಣ' : 'Received'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={detail.paymentSummary.confirmedReceivedPaise} />
                  </p>
                </div>
                <div className="border-t border-[var(--gh-hairline)] px-4 py-4 sm:border-t-0">
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಬಾಕಿ ಬರಬೇಕಾದ ಹಣ' : 'Outstanding'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={detail.paymentSummary.outstandingBalancePaise} />
                  </p>
                </div>
                <div className="border-t border-[var(--gh-hairline)] px-4 py-4 sm:border-t-0">
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಪ್ರಾಜೆಕ್ಟ್‌ಗಳು' : 'Sites'}
                  </p>
                  <p className="mt-1 font-editorial text-2xl font-semibold tabular-nums text-[var(--gh-ink)]">
                    {detail.projects.length}
                  </p>
                </div>
              </div>

              <SurfaceCard>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wider text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ದಾಖಲೆ ಮಾಹಿತಿ' : 'Directory Profile (No Login Required)'}
                  </p>
                  <button type="button" onClick={() => setEditSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಗ್ರಾಹಕರನ್ನು ಸಂಪಾದಿಸಿ' : 'Edit Customer'}</span></button>
                </div>
                <Drawer
                  open={editSheetOpen}
                  onClose={() => setEditSheetOpen(false)}
                  title={locale === 'kn' ? 'ದಾಖಲೆ ಮಾಹಿತಿ' : 'Edit Customer'}
                  closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                  size="md"
                >
                <form
                  onSubmit={(e) => void handleUpdateCustomer(e)}
                  className="mt-4 space-y-4"
                  noValidate
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <InputField
                      label={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಹೆಸರು' : 'Customer Name'}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಫೋನ್ ಸಂಖ್ಯೆ' : 'Phone Number'}
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                    />
                  </div>
                  <InputField
                    label={locale === 'kn' ? 'ವಿಳಾಸ' : 'Address'}
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                  />
                  <InputField
                    label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಟಿಪ್ಪಣಿಗಳು' : 'Construction Requirements & Notes'}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" loading={submitting}>
                      {locale === 'kn' ? 'ಬದಲಾವಣೆ ಉಳಿಸಿ' : 'Save Updates'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={submitting}
                      leftIcon={<Archive className="h-4 w-4" aria-hidden="true" />}
                      onClick={() =>
                        void handleUpdateCustomer(
                          undefined,
                          detail.customer.status === 'active' ? 'archived' : 'active',
                        )
                      }
                    >
                      {detail.customer.status === 'active'
                        ? locale === 'kn'
                          ? 'ಸಂಗ್ರಹಿಸಿ (Archive)'
                          : 'Archive Customer'
                        : locale === 'kn'
                          ? 'ಮರುಸಕ್ರಿಯಗೊಳಿಸಿ'
                          : 'Restore Active'}
                    </Button>
                  </div>
                </form>
                </Drawer>
              </SurfaceCard>

              <div className="space-y-3">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                  {locale === 'kn' ? 'ಸಂಬಂಧಿತ ಸೈಟ್‌ಗಳು' : 'Linked Construction Sites'}
                </h2>
                {detail.projects.length === 0 ? (
                  <EmptyState
                    title={locale === 'kn' ? 'ಇನ್ನೂ ಸೈಟ್ ಜೋಡಿಸಿಲ್ಲ' : 'No linked sites yet'}
                    description={
                      locale === 'kn'
                        ? 'ಹೊಸ ಸೈಟ್ ಸೇರಿಸುವಾಗ ಈ ಗ್ರಾಹಕರನ್ನು ಆಯ್ಕೆ ಮಾಡಿ.'
                        : 'Select this customer when creating or updating a site workspace.'
                    }
                  />
                ) : (
                  <DataTable
                    caption={locale === 'kn' ? 'ಸಂಬಂಧಿತ ಸೈಟ್‌ಗಳು' : 'Customer Linked Sites'}
                    rows={detail.projects}
                    rowKey={(r) => r.id}
                    emptyLabel={locale === 'kn' ? 'ಸೈಟ್‌ಗಳಿಲ್ಲ' : 'No sites'}
                    columns={[
                      {
                        key: 'code',
                        header: locale === 'kn' ? 'ಕೋಡ್' : 'Code',
                        render: (r) => <span className="font-mono">{r.code}</span>,
                      },
                      {
                        key: 'name',
                        header: locale === 'kn' ? 'ಸೈಟ್' : 'Site',
                        render: (r) => (
                          <Link
                            to={`/app/contractor/projects/${r.id}`}
                            className="font-semibold text-[var(--gh-accent)] underline-offset-4 hover:underline"
                          >
                            {r.name}
                          </Link>
                        ),
                      },
                      {
                        key: 'agreed',
                        header: locale === 'kn' ? 'ಒಪ್ಪಿದ ಮೊತ್ತ' : 'Agreed Value',
                        align: 'right',
                        render: (r) =>
                          r.agreedContractPaise !== null ? (
                            <MoneyAmount paise={r.agreedContractPaise} />
                          ) : (
                            '—'
                          ),
                      },
                      {
                        key: 'status',
                        header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                        render: (r) => {
                          const st = humanizeStatus(r.status, locale);
                          return <StatusIndicator tone={st.tone} label={st.label} />;
                        },
                      },
                    ]}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </AuthenticatedShell>
    );
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <ContextualPageHeader
          eyebrow={locale === 'kn' ? 'ಗ್ರಾಹಕರ ನಿರ್ವಹಣೆ' : 'Homeowner & Client Directory'}
          title={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಪಟ್ಟಿ' : 'Customer Directory'}
          subtitle={
            locale === 'kn'
              ? 'ಗ್ರಾಹಕರಿಗೆ ಸ್ಮಾರ್ಟ್‌ಫೋನ್ ಲಾಗಿನ್ ಇಲ್ಲದೆಯೂ ಅವರ ವಿವರ ಮತ್ತು ಲೆಕ್ಕ ನಿರ್ವಹಿಸಿ.'
              : 'Track client details, construction notes, sites, and payment summaries without requiring every homeowner to register an app login.'
          }
          imageSrc="/images/sunlit/courtyard-living.webp"
          actions={
            <button type="button" onClick={() => setCustomerSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಹೊಸ ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸಿ' : '+ New Customer'}</span></button>
          }
        />

        {/* Search & Filter */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadList();
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          <InputField
            label={locale === 'kn' ? 'ಗ್ರಾಹಕರನ್ನು ಹುಡುಕಿ' : 'Search customers'}
            placeholder={locale === 'kn' ? 'ಹೆಸರು, ಫೋನ್ ಅಥವಾ ನಗರ' : 'Name, phone, email, or city'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <SelectField
            label={locale === 'kn' ? 'ಸ್ಥಿತಿ ಫಿಲ್ಟರ್' : 'Directory status'}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'active' | 'archived' | 'all')}
            options={[
              { value: 'active', label: locale === 'kn' ? 'ಸಕ್ರಿಯ ಗ್ರಾಹಕರು' : 'Active customers' },
              { value: 'archived', label: locale === 'kn' ? 'ಸಂಗ್ರಹಿಸಿದವರು' : 'Archived' },
              { value: 'all', label: locale === 'kn' ? 'ಎಲ್ಲರೂ' : 'All records' },
            ]}
          />
          <div className="flex items-end">
            <Button
              type="submit"
              variant="secondary"
              className="w-full"
              leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಹುಡುಕಿ' : 'Search'}
            </Button>
          </div>
        </form>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : customers.length === 0 ? (
          <>
          <EmptyState
            title={locale === 'kn' ? 'ಯಾವುದೇ ಗ್ರಾಹಕರು ಕಂಡುಬಂದಿಲ್ಲ' : 'No customers recorded yet'}
            description={
              locale === 'kn'
                ? 'ಮೊದಲ ಗ್ರಾಹಕರನ್ನು ಕೆಳಗಿನ ಫಾರ್ಮ್‌ನಲ್ಲಿ ಸೇರಿಸಿ.'
                : 'Add your first homeowner or commercial client below.'
            }
          />
          <div className="mt-4 flex justify-center">
            <button type="button" onClick={() => setCustomerSheetOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[#B3482C] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[#FAF7F2] hover:bg-[#9A3C23]"><span>{locale === 'kn' ? 'ಹೊಸ ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸಿ' : '+ New Customer'}</span></button>
          </div>
          </>
        ) : (
          <DataTable
            caption={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಪಟ್ಟಿ' : 'Customer Directory'}
            rows={customers}
            rowKey={(r) => r.id}
            emptyLabel={locale === 'kn' ? 'ಗ್ರಾಹಕರಿಲ್ಲ' : 'No customers'}
            columns={[
              {
                key: 'name',
                header: locale === 'kn' ? 'ಹೆಸರು' : 'Customer',
                render: (r) => (
                  <Link
                    to={`/app/contractor/customers/${r.id}`}
                    className="font-semibold text-[var(--gh-accent)] underline-offset-4 hover:underline"
                  >
                    {r.displayName}
                  </Link>
                ),
              },
              {
                key: 'phone',
                header: locale === 'kn' ? 'ಫೋನ್' : 'Phone',
                render: (r) =>
                  r.phone ? (
                    <span className="inline-flex items-center gap-1.5 font-mono text-sm">
                      <Phone className="h-3.5 w-3.5 text-[var(--gh-ink-muted)]" aria-hidden="true" />
                      {r.phone}
                    </span>
                  ) : (
                    '—'
                  ),
              },
              { key: 'city', header: locale === 'kn' ? 'ನಗರ' : 'City', render: (r) => r.city },
              {
                key: 'projects',
                header: locale === 'kn' ? 'ಸೈಟ್‌ಗಳು' : 'Sites',
                align: 'right',
                render: (r) => <span className="tabular-nums">{r.projectCount}</span>,
              },
              {
                key: 'status',
                header: locale === 'kn' ? 'ಸ್ಥಿತಿ' : 'Status',
                render: (r) => {
                  const st = humanizeStatus(r.status, locale);
                  return <StatusIndicator tone={st.tone} label={st.label} />;
                },
              },
            ]}
          />
        )}

        <Drawer
          open={customerSheetOpen}
          onClose={() => setCustomerSheetOpen(false)}
          title={locale === 'kn' ? 'ಹೊಸ ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸಿ' : 'Add Customer Record'}
          closeLabel={locale === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
          size="lg"
        >
          <form
            onSubmit={(e) => void handleCreateCustomer(e)}
            className="mt-4 space-y-4"
            noValidate
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <InputField
                label={locale === 'kn' ? 'ಗ್ರಾಹಕರ ಹೆಸರು' : 'Customer display name'}
                placeholder={locale === 'kn' ? 'ಸುರೇಶ್ ನಾರಾಯಣ್' : 'Suresh Narayan'}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
              <InputField
                label={locale === 'kn' ? 'ಫೋನ್ (ಐಚ್ಛಿಕ)' : 'Phone (optional)'}
                placeholder="+91 98450 12345"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <InputField
                label={locale === 'kn' ? 'ಇಮೇಲ್ (ಐಚ್ಛಿಕ)' : 'Email (optional)'}
                type="email"
                placeholder="client@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <InputField
                label={locale === 'kn' ? 'ವಿಳಾಸ (ಐಚ್ಛಿಕ)' : 'Address (optional)'}
                placeholder={locale === 'kn' ? 'ಜಯನಗರ 4ನೇ ಬ್ಲಾಕ್' : 'Jayanagar 4th Block'}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
              <InputField
                label={locale === 'kn' ? 'ನಗರ' : 'City'}
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
              <SelectField
                label={locale === 'kn' ? 'ಸಂವಹನ ಭಾಷೆ' : 'Preferred language'}
                value={prefLang}
                onChange={(e) => setPrefLang(e.target.value as 'kn' | 'en')}
                options={[
                  { value: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </div>
            <InputField
              label={locale === 'kn' ? 'ನಿರ್ಮಾಣ ಅಗತ್ಯಗಳು / ಟಿಪ್ಪಣಿ' : 'Requirements & construction notes'}
              placeholder={
                locale === 'kn'
                  ? 'ಜಿ+1 ಮನೆ ನಿರ್ಮಾಣ ವಿವರಗಳು'
                  : 'G+1 residential villa construction requirements'
              }
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <Button
              type="submit"
              loading={submitting}
              leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಗ್ರಾಹಕರನ್ನು ಉಳಿಸಿ' : 'Save Customer'}
            </Button>
          </form>
        </Drawer>
      </div>
    </AuthenticatedShell>
  );
}
