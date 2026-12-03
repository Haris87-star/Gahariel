import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, ExternalLink, GraduationCap, ShieldCheck } from 'lucide-react';
import {
  LanguageSelector,
  LoadingState,
  NirmaanMonogram,
  NirmaanWordmark,
  SurfaceCard,
} from '@nirmaan/ui';
import { z } from 'zod';
import { apiRequest } from '../lib/apiClient.js';
import { usePreferences } from '../state/PreferencesContext.js';

const founderVisionResponseSchema = z.object({
  founderName: z.string(),
  designationEn: z.string(),
  designationKn: z.string(),
  educationEn: z.string(),
  educationKn: z.string(),
  originSummaryEn: z.string(),
  originSummaryKn: z.string(),
  missionEn: z.string(),
  missionKn: z.string(),
  isBioPublished: z.boolean(),
  isPhotoPublished: z.boolean(),
  approvedBiographyEn: z.string().nullable(),
  approvedBiographyKn: z.string().nullable(),
  approvedPhotoUrl: z.string().nullable(),
  linkedinUrl: z.string().nullable(),
  githubUrl: z.string().nullable(),
});

export default function FounderVisionPage() {
  const { locale, setLocale, t } = usePreferences();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<z.infer<typeof founderVisionResponseSchema> | null>(null);

  useEffect(() => {
    let active = true;
    void apiRequest('/api/v1/public/founder-vision', founderVisionResponseSchema)
      .then((res) => {
        if (!active) return;
        setProfile(res.data);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const data = profile ?? {
    founderName: 'Harish P.',
    designationEn: 'Founder & Technopreneur',
    designationKn: 'ಸ್ಥಾಪಕರು ಮತ್ತು ತಂತ್ರಜ್ಞಾನ ಉದ್ಯಮಿ',
    educationEn: 'Computer Science & Engineering',
    educationKn: 'ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್',
    originSummaryEn:
      'Built to help field construction contractors and families collaborate with transparency, financial accuracy, and Kannada-first dignity.',
    originSummaryKn:
      'ಕ್ಷೇತ್ರ ನಿರ್ಮಾಣ ಗುತ್ತಿಗೆದಾರರು ಮತ್ತು ಕುಟುಂಬಗಳು ಪಾರದರ್ಶಕತೆ, ನಿಖರ ಲೆಕ್ಕ ಮತ್ತು ಕನ್ನಡ-ಮೊದಲ ಗೌರವದೊಂದಿಗೆ ಕೆಲಸ ಮಾಡಲು ನಿರ್ಮಿಸಲಾಗಿದೆ.',
    missionEn: 'Maximum backend integrity with zero clutter for every construction site.',
    missionKn: 'ಪ್ರತಿ ನಿರ್ಮಾಣ ಸೈಟ್‌ಗೂ ಗೊಂದಲವಿಲ್ಲದ ಸರಳತೆ ಮತ್ತು ನಿಖರ ಲೆಕ್ಕ.',
    isBioPublished: false,
    isPhotoPublished: false,
    approvedBiographyEn: null,
    approvedBiographyKn: null,
    approvedPhotoUrl: null,
    linkedinUrl: null,
    githubUrl: null,
  };

  return (
    <div className="min-h-screen bg-[#101113] text-[#F1EDE6]">
      <header className="border-b border-[rgba(198,164,119,0.22)] bg-[#101113] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-[64px] max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-[#C6A477] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{locale === 'kn' ? 'ಮುಖಪುಟ' : 'Back to Home'}</span>
          </Link>
          <LanguageSelector
            locale={locale}
            onChange={setLocale}
            label={t.meta.languageGroupLabel}
          />
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-4xl space-y-8 px-4 py-12 sm:px-6">
        <div className="space-y-3 border-b border-[rgba(198,164,119,0.22)] pb-6">
          <p className="text-xs font-semibold tracking-[0.2em] text-[#C6A477] uppercase">
            {locale === 'kn' ? 'ಸ್ಥಾಪಕರು ಮತ್ತು ದೃಷ್ಟಿಕೋನ' : 'Founder & Vision'}
          </p>
          <h1 className="font-editorial text-4xl font-semibold text-[#F1EDE6] sm:text-5xl">
            {data.founderName}
          </h1>
          <p className="text-lg font-medium text-[#C6A477]">
            {locale === 'kn' ? data.designationKn : data.designationEn}
          </p>
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
            <div className="space-y-6 md:col-span-4">
              <SurfaceCard elevated>
                <div className="flex flex-col items-center gap-4 text-center">
                  {data.isPhotoPublished && data.approvedPhotoUrl ? (
                    <img
                      src={data.approvedPhotoUrl}
                      alt={data.founderName}
                      className="h-40 w-40 rounded-full border border-[#C6A477] object-cover"
                    />
                  ) : (
                    <div className="flex h-36 w-36 flex-col items-center justify-center rounded-full border border-[rgba(198,164,119,0.4)] bg-[#101113] p-4">
                      <NirmaanMonogram size={48} variant="bronze" aria-hidden="true" />
                      <span className="mt-2 text-xs text-[#929395]">
                        {locale === 'kn' ? 'ಅನುಮೋದಿತ ಭಾವಚಿತ್ರ ಶೀಘ್ರದಲ್ಲಿ' : 'Photo awaiting approval'}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-sm text-[#d4d2cc]">
                    <GraduationCap className="h-4 w-4 shrink-0 text-[#C6A477]" aria-hidden="true" />
                    <span>{locale === 'kn' ? data.educationKn : data.educationEn}</span>
                  </div>
                </div>
              </SurfaceCard>
            </div>

            <div className="space-y-6 md:col-span-8">
              <SurfaceCard>
                <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                  {locale === 'kn' ? 'ನಿರ್ಮಾಣ್ ನೆಕ್ಸಸ್ ಧ್ಯೇಯ' : 'Mission & Architectural Focus'}
                </h2>
                <p className="mt-3 text-base leading-relaxed text-[#d4d2cc]">
                  {locale === 'kn' ? data.missionKn : data.missionEn}
                </p>
                <p className="mt-3 text-sm leading-relaxed text-[#b9babd]">
                  {locale === 'kn' ? data.originSummaryKn : data.originSummaryEn}
                </p>
              </SurfaceCard>

              {data.isBioPublished && (data.approvedBiographyEn || data.approvedBiographyKn) ? (
                <SurfaceCard>
                  <h2 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
                    {locale === 'kn' ? 'ಮೂಲ ಕಥೆ ಮತ್ತು ಹಿನ್ನೆಲೆ' : 'Founder Story'}
                  </h2>
                  <p className="mt-3 whitespace-pre-line text-base leading-relaxed text-[#d4d2cc]">
                    {locale === 'kn'
                      ? (data.approvedBiographyKn ?? data.approvedBiographyEn)
                      : (data.approvedBiographyEn ?? data.approvedBiographyKn)}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    {data.linkedinUrl ? (
                      <a
                        href={data.linkedinUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[#C6A477] px-3 py-1.5 text-sm font-semibold text-[#C6A477] hover:bg-[#17181B]"
                      >
                        <span>LinkedIn</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : null}
                    {data.githubUrl ? (
                      <a
                        href={data.githubUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[rgba(241,237,230,0.28)] px-3 py-1.5 text-sm font-semibold text-[#F1EDE6] hover:border-[#C6A477]"
                      >
                        <span>GitHub</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                </SurfaceCard>
              ) : (
                <SurfaceCard>
                  <div className="flex items-start gap-3">
                    <ShieldCheck
                      className="mt-0.5 h-5 w-5 shrink-0 text-[#C6A477]"
                      aria-hidden="true"
                    />
                    <p className="text-sm leading-relaxed text-[#b9babd]">
                      {locale === 'kn'
                        ? 'ಸ್ಥಾಪಕರ ವೈಯಕ್ತಿಕ ಜೀವನಚರಿತ್ರೆ ಮತ್ತು ಭಾವಚಿತ್ರವನ್ನು ಅಧಿಕೃತ ಅನುಮೋದನೆಯ ನಂತರ ಮಾತ್ರ ಇಲ್ಲಿ ಪ್ರಕಟಿಸಲಾಗುತ್ತದೆ. ಗುತ್ತಿಗೆದಾರರ ಕೊಟೇಷನ್, ಒಪ್ಪಂದ ಮತ್ತು ಬಿಲ್‌ಗಳಲ್ಲಿ ಅವರ ಸ್ವಂತ ಸಂಸ್ಥೆಯ ಹೆಸರೇ ಪ್ರಮುಖವಾಗಿರುತ್ತದೆ.'
                        : 'Personal founder biography and portrait remain private until explicitly approved for publication. Contractor quotations, agreements, and bills always center the independent contractor business identity.'}
                    </p>
                  </div>
                </SurfaceCard>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-[rgba(241,237,230,0.1)] py-8">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          <NirmaanWordmark compact />
          <p className="text-xs text-[#929395]">
            {locale === 'kn' ? 'ಸ್ಥಾಪಕರು: ಹರೀಶ್ ಪಿ.' : 'Founded by Harish P.'}
          </p>
        </div>
      </footer>
    </div>
  );
}
