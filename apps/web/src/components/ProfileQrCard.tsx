import { useMemo } from 'react';
import { QrCode } from 'lucide-react';
import type { Locale } from '@gahariel/schemas';
import { buildQrMatrix } from '../lib/qrSvg.js';

interface ProfileQrCardProps {
  url: string;
  businessName: string;
  locale: Locale;
}

/**
 * Renders a crisp high-contrast SVG QR code for direct mobile sharing of a contractor's /b/slug page.
 */
export function ProfileQrCard({ url, businessName, locale }: ProfileQrCardProps) {
  const qr = useMemo(() => buildQrMatrix(url), [url]);
  const quiet = 4;
  const viewSize = qr.size + quiet * 2;

  return (
    <div className="inline-flex flex-col items-center gap-2 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-3 text-[var(--gh-ink)]">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--gh-accent)] uppercase">
        <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{locale === 'kn' ? 'ಪ್ರೊಫೈಲ್ QR ಕೋಡ್' : 'Profile QR Code'}</span>
      </div>
      <div className="rounded-[6px] bg-[#F1EDE6] p-2">
        <svg
          width={148}
          height={148}
          viewBox={`0 0 ${viewSize} ${viewSize}`}
          role="img"
          aria-label={
            locale === 'kn'
              ? `${businessName} ವ್ಯಾಪಾರ ಪುಟದ QR ಕೋಡ್`
              : `QR code for ${businessName} public business profile`
          }
          shapeRendering="crispEdges"
        >
          <rect x={0} y={0} width={viewSize} height={viewSize} fill="#F1EDE6" />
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
      </div>
      <p className="max-w-[180px] truncate text-center font-mono text-[11px] text-[var(--gh-ink-muted)]">
        {url}
      </p>
    </div>
  );
}
