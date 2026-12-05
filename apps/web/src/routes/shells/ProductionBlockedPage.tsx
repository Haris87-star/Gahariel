import { Link } from 'react-router';
import { Lock } from 'lucide-react';
import { NirmaanWordmark, SurfaceCard } from '@gahariel/ui';
import { usePreferences } from '../../state/PreferencesContext.js';

export default function ProductionBlockedPage() {
  const { t } = usePreferences();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#101113] px-4 py-12 text-[#F1EDE6]">
      <NirmaanWordmark showTagline className="mb-8" />
      <SurfaceCard className="w-full max-w-lg text-left">
        <div className="flex items-center gap-3 text-[#C6A477]">
          <Lock className="h-6 w-6 shrink-0" aria-hidden="true" />
          <h1 className="font-editorial text-2xl font-semibold text-[#F1EDE6]">
            {t.shells.prodBlockedTitle}
          </h1>
        </div>
        <p className="mt-3 text-[15px] leading-relaxed text-[#b9babd]">
          {t.shells.prodBlockedBody}
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center rounded-[6px] bg-[#C6A477] px-5 py-2.5 text-sm font-bold text-[#101113] hover:bg-[#d3b68d]"
          >
            {t.shells.backHome}
          </Link>
        </div>
      </SurfaceCard>
    </div>
  );
}
