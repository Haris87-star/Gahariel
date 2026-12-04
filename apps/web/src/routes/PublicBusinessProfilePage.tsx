import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { CheckCircle2, Copy, Mail, MapPin, Phone, QrCode, Share2, ShieldCheck } from 'lucide-react';
import {
  Button,
  EmptyState,
  InputField,
  LanguageSelector,
  LoadingState,
  NirmaanWordmark,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@nirmaan/ui';
import { z } from 'zod';
import { ProfileQrCard } from '../components/ProfileQrCard.js';
import { localizeApiError, localizeApiErrorToast } from '../i18n/errorMessages.js';
import { humanizeStatus } from '../i18n/statusLabels.js';
import { apiRequest } from '../lib/apiClient.js';
import { buildManualWhatsAppShareUrl, buildShareOriginUrl } from '../lib/shareLinks.js';
import { usePreferences } from '../state/PreferencesContext.js';

const publicProfileResponseSchema = z.object({
  profile: z.object({
    slug: z.string(),
    businessDisplayName: z.string(),
    descriptionEn: z.string(),
    descriptionKn: z.string().nullable(),
    services: z.array(z.string()),
    serviceAreas: z.array(z.string()),
    publicPhone: z.string().nullable(),
    publicEmail: z.string().nullable(),
    whatsappNumber: z.string().nullable(),
    languages: z.array(z.string()),
    operatingHours: z.string().nullable(),
    mediaUploadsEnabled: z.boolean().optional(),
    portfolioItems: z.array(
      z.object({
        id: z.string().optional(),
        title: z.string(),
        category: z.string(),
        city: z.string(),
        summary: z.string(),
        completionYear: z.string().nullable().optional(),
        projectStatus: z.string().optional(),
        originType: z.string().optional(),
        verificationLabel: z.string().optional(),
      }),
    ),
    testimonials: z
      .array(
        z.object({
          id: z.string().optional(),
          clientName: z.string(),
          city: z.string().nullable().optional(),
          quote: z.string(),
        }),
      )
      .optional(),
    city: z.string(),
    state: z.string(),
  }),
});

export default function PublicBusinessProfilePage() {
  const { tenantSlug = '' } = useParams();
  const { locale, setLocale, t } = usePreferences();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<
    z.infer<typeof publicProfileResponseSchema>['profile'] | null
  >(null);

  // Enquiry Form
  const [customerName, setCustomerName] = useState('');
  const [contactMethod, setContactMethod] = useState<'phone' | 'email' | 'whatsapp'>('phone');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [siteLocation, setSiteLocation] = useState('');
  const [requestedService, setRequestedService] = useState('');
  const [scopeSummary, setScopeSummary] = useState('');
  const [budgetRangeLabel, setBudgetRangeLabel] = useState('');
  const [preferredStartPeriod, setPreferredStartPeriod] = useState('');
  const [consentGranted, setConsentGranted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [showQr, setShowQr] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest(
      `/api/v1/public/tenants/${encodeURIComponent(tenantSlug)}`,
      publicProfileResponseSchema,
    )
      .then((res) => {
        if (!active) return;
        setProfile(res.data.profile);
        setRequestedService(res.data.profile.services[0] ?? 'Residential Construction');
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          localizeApiError(
            err,
            locale,
            'This construction business profile is unavailable or unpublished.',
            'ಈ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆಯ ವ್ಯಾಪಾರ ಪುಟ ಪ್ರಸ್ತುತ ಲಭ್ಯವಿಲ್ಲ.',
          ),
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantSlug, locale]);

  async function handleSubmitEnquiry(event: FormEvent) {
    event.preventDefault();
    if (!consentGranted) {
      pushToast({
        title: 'Consent required before sending enquiry',
        titleKn: 'ವಿಚಾರಣೆ ಕಳುಹಿಸುವ ಮೊದಲು ಅನುಮತಿ ಗುರುತಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/public/tenants/${encodeURIComponent(tenantSlug)}/leads`,
        z.object({ submitted: z.boolean(), businessDisplayName: z.string() }),
        {
          method: 'POST',
          body: {
            customerName: customerName.trim(),
            preferredContactMethod: contactMethod,
            ...(phone.trim() ? { phone: phone.trim() } : {}),
            ...(email.trim() ? { email: email.trim() } : {}),
            siteLocation: siteLocation.trim(),
            requestedService: requestedService.trim(),
            scopeSummary: scopeSummary.trim(),
            ...(budgetRangeLabel.trim() ? { budgetRangeLabel: budgetRangeLabel.trim() } : {}),
            ...(preferredStartPeriod.trim()
              ? { preferredStartPeriod: preferredStartPeriod.trim() }
              : {}),
            consentGranted: true,
          },
        },
      );
      setSubmitted(true);
      pushToast({
        title: 'Enquiry sent to contractor',
        titleKn: 'ನಿಮ್ಮ ವಿಚಾರಣೆಯನ್ನು ಗುತ್ತಿಗೆದಾರರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to submit enquiry. Check required contact fields.',
          'ವಿಚಾರಣೆ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#101113] text-[#F1EDE6]">
      <header className="border-b border-[rgba(198,164,119,0.22)] bg-[#101113] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-[64px] max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="shrink-0">
            <NirmaanWordmark compact />
          </Link>
          <LanguageSelector
            locale={locale}
            onChange={setLocale}
            label={t.meta.languageGroupLabel}
          />
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-5xl space-y-10 px-4 py-10 sm:px-6">
        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error || !profile ? (
          <EmptyState
            title={locale === 'kn' ? 'ವ್ಯಾಪಾರ ಪುಟ ಲಭ್ಯವಿಲ್ಲ' : 'Profile Not Published'}
            description={error ?? ''}
          />
        ) : (
          <>
            <section className="space-y-4 border-b border-[rgba(198,164,119,0.22)] pb-8">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#C6A477] uppercase">
                {profile.city}, {profile.state}
              </p>
              <h1 className="font-editorial text-4xl font-semibold text-[#F1EDE6] sm:text-5xl">
                {profile.businessDisplayName}
              </h1>
              <p className="max-w-3xl text-base leading-relaxed text-[#d4d2cc]">
                {locale === 'kn' && profile.descriptionKn
                  ? profile.descriptionKn
                  : profile.descriptionEn}
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                {profile.publicPhone ? (
                  <span className="inline-flex items-center gap-1.5 text-sm text-[#F1EDE6]">
                    <Phone className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                    <span>{profile.publicPhone}</span>
                  </span>
                ) : null}
                {profile.publicEmail ? (
                  <span className="inline-flex items-center gap-1.5 text-sm text-[#F1EDE6]">
                    <Mail className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
                    <span>{profile.publicEmail}</span>
                  </span>
                ) : null}
                <a
                  href={buildManualWhatsAppShareUrl(
                    `${profile.businessDisplayName} — Nirmaan Nexus`,
                    `/b/${profile.slug}`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[#C6A477] px-3 py-1.5 text-sm font-semibold text-[#C6A477] hover:bg-[#17181B]"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'WhatsApp ಹಂಚಿ' : 'Share via WhatsApp'}</span>
                </a>
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={() => {
                    void navigator.clipboard.writeText(buildShareOriginUrl(`/b/${profile.slug}`));
                    pushToast({
                      title: 'Profile link copied',
                      titleKn: 'ವ್ಯಾಪಾರ ಪುಟದ ಲಿಂಕ್ ನಕಲಿಸಲಾಗಿದೆ',
                      tone: 'verified',
                    });
                  }}
                  leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'ಲಿಂಕ್ ನಕಲಿಸಿ' : 'Copy Link'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setShowQr((prev) => !prev)}
                  leftIcon={<QrCode className="h-4 w-4" aria-hidden="true" />}
                >
                  {locale === 'kn' ? 'QR ಕೋಡ್' : 'Profile QR'}
                </Button>
              </div>
              {showQr ? (
                <div className="pt-2">
                  <ProfileQrCard
                    url={buildShareOriginUrl(`/b/${profile.slug}`)}
                    businessName={profile.businessDisplayName}
                    locale={locale}
                  />
                </div>
              ) : null}
            </section>

            <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <SurfaceCard>
                <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಸೇವೆಗಳು' : 'Construction Services'}
                </h2>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {profile.services.map((srv) => (
                    <li
                      key={srv}
                      className="rounded-[6px] border border-[rgba(198,164,119,0.3)] bg-[#101113] px-3 py-1.5 text-sm font-medium text-[#F1EDE6]"
                    >
                      {srv}
                    </li>
                  ))}
                </ul>
              </SurfaceCard>

              <SurfaceCard>
                <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ಸೇವಾ ಪ್ರದೇಶಗಳು' : 'Service Areas'}
                </h2>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {profile.serviceAreas.map((area) => (
                    <li
                      key={area}
                      className="inline-flex items-center gap-1.5 rounded-[6px] border border-[rgba(241,237,230,0.16)] bg-[#101113] px-3 py-1.5 text-sm text-[#d4d2cc]"
                    >
                      <MapPin className="h-3.5 w-3.5 text-[#C6A477]" aria-hidden="true" />
                      <span>{area}</span>
                    </li>
                  ))}
                </ul>
                {profile.operatingHours ? (
                  <p className="mt-4 text-xs text-[#929395]">{profile.operatingHours}</p>
                ) : null}
              </SurfaceCard>
            </section>

            {profile.portfolioItems.length > 0 ? (
              <section className="space-y-4">
                <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ಪ್ರಕಟಿತ ಕೆಲಸದ ಉದಾಹರಣೆಗಳು' : 'Selected Work Examples'}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {profile.portfolioItems.map((item, idx) => (
                    <SurfaceCard key={item.id ?? `${item.title}-${idx}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#C6A477] uppercase">
                          {item.category} · {item.city}
                          {item.completionYear ? ` · ${item.completionYear}` : ''}
                        </p>
                        <StatusIndicator
                          tone={
                            item.verificationLabel === 'nirmaan_recorded' ? 'verified' : 'neutral'
                          }
                          label={
                            humanizeStatus(item.verificationLabel ?? 'contractor_reported', locale)
                              .label
                          }
                        />
                      </div>
                      <h3 className="mt-1 font-editorial text-xl font-semibold text-[#F1EDE6]">
                        {item.title}
                      </h3>
                      <p className="mt-2 text-sm text-[#b9babd]">{item.summary}</p>
                    </SurfaceCard>
                  ))}
                </div>
              </section>
            ) : null}

            {(profile.testimonials?.length ?? 0) > 0 ? (
              <section className="space-y-4">
                <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ಗ್ರಾಹಕರ ಅಭಿಪ್ರಾಯಗಳು' : 'Client Testimonials'}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {profile.testimonials!.map((tm, idx) => (
                    <SurfaceCard key={tm.id ?? `${tm.clientName}-${idx}`}>
                      <p className="text-sm leading-relaxed text-[#F1EDE6]">“{tm.quote}”</p>
                      <p className="mt-2 text-xs font-semibold text-[#C6A477]">
                        — {tm.clientName}
                        {tm.city ? `, ${tm.city}` : ''}
                      </p>
                    </SurfaceCard>
                  ))}
                </div>
              </section>
            ) : null}

            <section id="enquiry-form" className="space-y-4">
              <SurfaceCard elevated>
                <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ನಿರ್ಮಾಣ ವಿಚಾರಣೆ ಕಳುಹಿಸಿ' : 'Request a Construction Enquiry'}
                </h2>
                <p className="mt-1 text-sm text-[#b9babd]">
                  {locale === 'kn'
                    ? 'ಖಾತೆ ತೆರೆಯದೆಯೇ ನಿಮ್ಮ ಕಟ್ಟಡದ ವಿವರಗಳನ್ನು ನೇರವಾಗಿ ಗುತ್ತಿಗೆದಾರರಿಗೆ ಕಳುಹಿಸಿ.'
                    : 'Share your broad construction requirements directly with this builder without registration.'}
                </p>

                {submitted ? (
                  <div className="mt-6 space-y-3 rounded-[8px] border border-[#63c18c] bg-[#101113] p-5">
                    <div className="flex items-center gap-2 text-[#63c18c]">
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      <p className="font-semibold">
                        {locale === 'kn'
                          ? 'ವಿಚಾರಣೆ ಯಶಸ್ವಿಯಾಗಿ ಸಲ್ಲಿಸಲಾಗಿದೆ'
                          : 'Enquiry Received Successfully'}
                      </p>
                    </div>
                    <p className="text-sm text-[#d4d2cc]">
                      {locale === 'kn'
                        ? `${profile.businessDisplayName} ನಿಮ್ಮ ಸಂಪರ್ಕ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಶೀಘ್ರದಲ್ಲೇ ಸಂಪರ್ಕಿಸುತ್ತಾರೆ.`
                        : `${profile.businessDisplayName} has received your request and can follow up via your preferred channel.`}
                    </p>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void handleSubmitEnquiry(e)}
                    className="mt-5 space-y-4"
                    noValidate
                  >
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <InputField
                        label={locale === 'kn' ? 'ನಿಮ್ಮ ಹೆಸರು' : 'Your Name'}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        required
                      />
                      <SelectField
                        label={locale === 'kn' ? 'ಸಂಪರ್ಕ ವಿಧಾನ' : 'Preferred Contact Method'}
                        value={contactMethod}
                        onChange={(e) =>
                          setContactMethod(e.target.value as 'phone' | 'email' | 'whatsapp')
                        }
                        options={[
                          { value: 'phone', label: locale === 'kn' ? 'ಫೋನ್ ಕರೆ' : 'Phone' },
                          { value: 'whatsapp', label: 'WhatsApp' },
                          { value: 'email', label: locale === 'kn' ? 'ಇಮೇಲ್' : 'Email' },
                        ]}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <InputField
                        label={locale === 'kn' ? 'ಫೋನ್ ಸಂಖ್ಯೆ' : 'Phone Number'}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98450 00000"
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಇಮೇಲ್ (ಐಚ್ಛಿಕ)' : 'Email (optional)'}
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <InputField
                        label={locale === 'kn' ? 'ನಿವೇಶನದ ಸ್ಥಳ / ಬಡಾವಣೆ' : 'Broad Site Location'}
                        value={siteLocation}
                        onChange={(e) => setSiteLocation(e.target.value)}
                        required
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಅಗತ್ಯವಿರುವ ಸೇವೆ' : 'Requested Service'}
                        value={requestedService}
                        onChange={(e) => setRequestedService(e.target.value)}
                        required
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <InputField
                        label={
                          locale === 'kn'
                            ? 'ಅಂದಾಜು ಬಜೆಟ್ ಶ್ರೇಣಿ (ಐಚ್ಛಿಕ)'
                            : 'Expected Budget Range (optional)'
                        }
                        value={budgetRangeLabel}
                        onChange={(e) => setBudgetRangeLabel(e.target.value)}
                        placeholder="e.g. ₹25L - ₹35L"
                      />
                      <InputField
                        label={
                          locale === 'kn'
                            ? 'ಪ್ರಾರಂಭಿಸುವ ಅವಧಿ (ಐಚ್ಛಿಕ)'
                            : 'Preferred Start Timeframe (optional)'
                        }
                        value={preferredStartPeriod}
                        onChange={(e) => setPreferredStartPeriod(e.target.value)}
                        placeholder="Next 2 months"
                      />
                    </div>

                    <InputField
                      label={locale === 'kn' ? 'ಕೆಲಸದ ಸಂಕ್ಷಿಪ್ತ ವಿವರ' : 'Project Description'}
                      value={scopeSummary}
                      onChange={(e) => setScopeSummary(e.target.value)}
                      required
                    />

                    <label className="flex cursor-pointer items-start gap-3 text-sm text-[#d4d2cc]">
                      <input
                        type="checkbox"
                        checked={consentGranted}
                        onChange={(e) => setConsentGranted(e.target.checked)}
                        className="mt-1 h-4 w-4 accent-[#C6A477]"
                      />
                      <span>
                        {locale === 'kn'
                          ? 'ನನ್ನ ಸಂಪರ್ಕ ಮತ್ತು ಕಟ್ಟಡ ವಿವರಗಳನ್ನು ಈ ಗುತ್ತಿಗೆದಾರರೊಂದಿಗೆ ಹಂಚಿಕೊಳ್ಳಲು ನಾನು ಒಪ್ಪುತ್ತೇನೆ.'
                          : `I agree to share this enquiry with ${profile.businessDisplayName}. Contact details are unverified until direct follow-up.`}
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center gap-3">
                      <Button type="submit" size="accessible" loading={submitting}>
                        {locale === 'kn' ? 'ವಿಚಾರಣೆ ಕಳುಹಿಸಿ' : 'Submit Enquiry'}
                      </Button>
                      <StatusIndicator
                        tone="bronze"
                        label={
                          locale === 'kn' ? 'ಆಧಾರ್ / ಪ್ಯಾನ್ ಅಗತ್ಯವಿಲ್ಲ' : 'No Aadhaar or PAN required'
                        }
                      />
                    </div>
                  </form>
                )}
              </SurfaceCard>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-[rgba(241,237,230,0.1)] py-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 text-xs text-[#929395] sm:px-6">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#C6A477]" aria-hidden="true" />
            {locale === 'kn'
              ? 'ನಿರ್ಮಾಣ್ ನೆಕ್ಸಸ್ ಲೀಡ್‌ಕನೆಕ್ಟ್ ವ್ಯಾಪಾರ ಪುಟ'
              : 'Published via Nirmaan Nexus LeadConnect'}
          </span>
          <Link to="/about" className="text-[#C6A477] hover:underline">
            {locale === 'kn' ? 'ಸ್ಥಾಪಕರ ಬಗ್ಗೆ' : 'About Nirmaan Nexus'}
          </Link>
        </div>
      </footer>
    </div>
  );
}
