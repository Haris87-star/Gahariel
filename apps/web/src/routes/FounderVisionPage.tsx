import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ExternalLink, GraduationCap, ShieldCheck } from 'lucide-react';
import { GaharielMonogram, SurfaceCard } from '@gahariel/ui';
import { z } from 'zod';
import { SkeletonCard } from '../components/AppStateViews.js';
import { PublicFooter, PublicHeader } from '../components/PublicSiteChrome.js';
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
  const { locale } = usePreferences();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<z.infer<typeof founderVisionResponseSchema> | null>(null);

  useEffect(() => {
    document.title =
      locale === 'kn' ? 'ಸ್ಥಾಪಕರು ಮತ್ತು ದೃಷ್ಟಿಕೋನ — ಗಹಾರಿಯೆಲ್' : 'Founder & Vision — Gahariel';
  }, [locale]);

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

  const architecturalTenets = [
    {
      code: '01',
      enTitle: 'Integer Paise Ledger',
      knTitle: 'ನಿಖರ ಪೈಸೆ ಲೆಕ್ಕ',
      enBody:
        'Zero floating-point approximations; estimates and posted cashflow stay strictly separated.',
      knBody: 'ಅಂದಾಜು ಮತ್ತು ನಿಜವಾದ ಖರ್ಚುಗಳನ್ನು ಪೈಸೆ ನಿಖರತೆಯಲ್ಲಿ ಪ್ರತ್ಯೇಕವಾಗಿ ಇರಿಸಲಾಗುತ್ತದೆ.',
    },
    {
      code: '02',
      enTitle: 'Kannada-First VoiceOS',
      knTitle: 'ಕನ್ನಡ-ಮೊದಲ ವಾಯ್ಸ್‌ಓಎಸ್',
      enBody:
        'Designed around field contractors and workers so literacy is never a barrier to control.',
      knBody: 'ಕ್ಷೇತ್ರ ಗುತ್ತಿಗೆದಾರರು ಮತ್ತು ಕಾರ್ಮಿಕರಿಗೆ ಓದು-ಬರಹದ ಅಡೆತಡೆಯಿಲ್ಲದೆ ಬಳಸಲು ವಿನ್ಯಾಸಗೊಳಿಸಲಾಗಿದೆ.',
    },
    {
      code: '03',
      enTitle: 'Append-Only ScopeLock',
      knTitle: 'ಬದಲಾಯಿಸಲಾಗದ ಸ್ಕೋಪ್‌ಲಾಕ್',
      enBody:
        'Every contract version and scope change requires explicit mutual approval and audit history.',
      knBody: 'ಪ್ರತಿ ಒಪ್ಪಂದ ಮತ್ತು ಕೆಲಸ ಬದಲಾವಣೆಗೆ ಪರಸ್ಪರ ಅನುಮೋದನೆ ಮತ್ತು ಶಾಶ್ವತ ದಾಖಲೆ ಕಡ್ಡಾಯ.',
    },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--gh-bg)] text-[var(--gh-ink)]">
      <PublicHeader />

      <section className="nn-arch-grid relative border-b border-[var(--gh-hairline)] py-14 lg:py-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_75%_20%,rgba(198,164,119,0.14)_0%,transparent_60%)]"
        />
        <div className="relative mx-auto max-w-5xl px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <p className="text-xs font-semibold tracking-[0.22em] text-[var(--gh-accent)] uppercase">
              {locale === 'kn' ? 'ಸ್ಥಾಪಕರು ಮತ್ತು ದೃಷ್ಟಿಕೋನ' : 'Founder & Vision'}
            </p>
            <span aria-hidden="true" className="h-px w-12 bg-[rgba(198,164,119,0.55)]" />
          </div>
          <h1 className="mt-3 font-editorial text-5xl font-semibold leading-[1.02] text-[var(--gh-ink)] sm:text-6xl">
            {data.founderName}
          </h1>
          <p className="mt-2 text-lg font-medium text-[var(--gh-accent)]">
            {locale === 'kn' ? data.designationKn : data.designationEn}
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              to="/#blueprint-to-life"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[rgba(198,164,119,0.48)] px-5 py-2 text-sm font-medium text-[var(--gh-ink)] transition-colors hover:border-[var(--gh-accent)]"
            >
              <span>{locale === 'kn' ? 'ಯೋಜನಾ ಬುದ್ಧಿಮತ್ತೆ' : 'Project Intelligence'}</span>
              <ArrowRight className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
            </Link>
            <Link
              to="/#ecosystem"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#B3482C] px-5 py-2 text-sm font-bold text-[#FAF7F2] transition-colors hover:bg-[#9A3C23]"
            >
              <span>{locale === 'kn' ? 'ಪರಿಸರ ವ್ಯವಸ್ಥೆ ನೋಡಿ' : 'Explore Ecosystem'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <main id="main-content" className="mx-auto max-w-5xl space-y-10 px-4 py-12 sm:px-6">
        {loading ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
            <div className="md:col-span-4">
              <SkeletonCard lines={4} />
            </div>
            <div className="space-y-6 md:col-span-8">
              <SkeletonCard lines={3} />
              <SkeletonCard lines={3} />
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
              <div className="space-y-6 md:col-span-4">
                <SurfaceCard elevated>
                  <div className="flex flex-col items-center gap-4 text-center">
                    {data.isPhotoPublished && data.approvedPhotoUrl ? (
                      <img
                        src={data.approvedPhotoUrl}
                        alt={data.founderName}
                        loading="lazy"
                        decoding="async"
                        className="h-40 w-40 rounded-full border border-[var(--gh-accent)] object-cover"
                      />
                    ) : (
                      <div className="flex h-36 w-36 flex-col items-center justify-center rounded-full border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] p-4">
                        <GaharielMonogram size={48} variant="bronze" aria-hidden="true" />
                        <span className="mt-2 text-xs text-[var(--gh-ink-soft)]">
                          {locale === 'kn' ? 'ಅನುಮೋದಿತ ಭಾವಚಿತ್ರ ಶೀಘ್ರದಲ್ಲಿ' : 'Photo awaiting approval'}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-sm text-[var(--gh-ink-soft)]">
                      <GraduationCap
                        className="h-4 w-4 shrink-0 text-[var(--gh-accent)]"
                        aria-hidden="true"
                      />
                      <span>{locale === 'kn' ? data.educationKn : data.educationEn}</span>
                    </div>
                  </div>
                </SurfaceCard>
              </div>

              <div className="space-y-6 md:col-span-8">
                <SurfaceCard>
                  <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಗಹಾರಿಯೆಲ್ ಧ್ಯೇಯ' : 'Mission & Architectural Focus'}
                  </h2>
                  <p className="mt-3 text-base leading-relaxed text-[var(--gh-ink)]">
                    {locale === 'kn' ? data.missionKn : data.missionEn}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                    {locale === 'kn' ? data.originSummaryKn : data.originSummaryEn}
                  </p>
                </SurfaceCard>

                {data.isBioPublished && (data.approvedBiographyEn || data.approvedBiographyKn) ? (
                  <SurfaceCard>
                    <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn' ? 'ಮೂಲ ಕಥೆ ಮತ್ತು ಹಿನ್ನೆಲೆ' : 'Founder Story'}
                    </h2>
                    <p className="mt-3 whitespace-pre-line text-base leading-relaxed text-[var(--gh-ink-soft)]">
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
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-accent)] px-3 py-1.5 text-sm font-semibold text-[var(--gh-accent)] hover:bg-[var(--gh-surface)]"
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
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline)] px-3 py-1.5 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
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
                        className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gh-accent)]"
                        aria-hidden="true"
                      />
                      <p className="text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                        {locale === 'kn'
                          ? 'ಸ್ಥಾಪಕರ ವೈಯಕ್ತಿಕ ಜೀವನಚರಿತ್ರೆ ಮತ್ತು ಭಾವಚಿತ್ರವನ್ನು ಅಧಿಕೃತ ಅನುಮೋದನೆಯ ನಂತರ ಮಾತ್ರ ಇಲ್ಲಿ ಪ್ರಕಟಿಸಲಾಗುತ್ತದೆ. ಗುತ್ತಿಗೆದಾರರ ಕೊಟೇಷನ್, ಒಪ್ಪಂದ ಮತ್ತು ಬಿಲ್‌ಗಳಲ್ಲಿ ಅವರ ಸ್ವಂತ ಸಂಸ್ಥೆಯ ಹೆಸರೇ ಪ್ರಮುಖವಾಗಿರುತ್ತದೆ.'
                          : 'Personal founder biography and portrait remain private until explicitly approved for publication. Contractor quotations, agreements, and bills always center the independent contractor business identity.'}
                      </p>
                    </div>
                  </SurfaceCard>
                )}
              </div>
            </div>

            {/* Architectural Engineering Tenets */}
            <section aria-label={locale === 'kn' ? 'ತಾಂತ್ರಿಕ ತತ್ವಗಳು' : 'Engineering tenets'}>
              <div className="gh-glass-strong grid grid-cols-1 divide-y divide-[var(--gh-hairline)] rounded-xl md:grid-cols-3 md:divide-x md:divide-y-0">
                {architecturalTenets.map((tenet) => (
                  <div key={tenet.code} className="space-y-2 p-6">
                    <p className="font-mono text-xs font-semibold text-[var(--gh-accent)]">{tenet.code}</p>
                    <h3 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn' ? tenet.knTitle : tenet.enTitle}
                    </h3>
                    <p className="text-sm leading-relaxed text-[var(--gh-ink-soft)]">
                      {locale === 'kn' ? tenet.knBody : tenet.enBody}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
