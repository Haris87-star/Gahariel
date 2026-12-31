import { useId, type ImgHTMLAttributes } from 'react';
import { BRAND_CONFIG } from '@gahariel/schemas';

export type BrandVariant = 'bronze' | 'metallic' | 'ivory' | 'black' | 'high-contrast' | 'current';

export interface MonogramProps extends Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  'src' | 'width' | 'height' | 'alt'
> {
  size?: number;
  variant?: BrandVariant;
  title?: string;
}

/**
 * Approved Architectural GH Monogram ("Growth and Harmony"):
 * Exact same geometric emblem, recoloured in Sunlit Terracotta
 * (gradient #C96042 → #A84429) with warm alabaster (#FAF7F2) strokes.
 */
export function GaharielMonogram({
  size = 36,
  variant: _variant = 'bronze',
  title = `${BRAND_CONFIG.name} GH Monogram`,
  className = '',
  style,
  'aria-hidden': ariaHidden,
}: MonogramProps) {
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label={ariaHidden ? undefined : title}
      aria-hidden={ariaHidden}
      className={`inline-block shrink-0 select-none ${className}`}
      style={style}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C96042" />
          <stop offset="100%" stopColor="#A84429" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="12" fill={`url(#${gradientId})`} />
      <path
        d="M4 5.5H11.5V7.8H6.3V16.2H11.5V12.4H9V10.2H13.8V18.5H4V5.5Z"
        fill="#FAF7F2"
      />
      <path
        d="M15.4 5.5H17.7V10.8H20.2V5.5H22.5V18.5H20.2V13H17.7V18.5H15.4V5.5Z"
        fill="#FAF7F2"
      />
      {ariaHidden ? null : <title>{title}</title>}
    </svg>
  );
}

export interface WordmarkProps {
  variant?: BrandVariant;
  compact?: boolean;
  showTagline?: boolean;
  taglineMode?: 'corporate' | 'construction';
  layout?: 'horizontal' | 'vertical';
  className?: string;
}

/**
 * Full Gahariel horizontal or vertical wordmark, or compact application lockup.
 */
export function GaharielWordmark({
  variant = 'bronze',
  compact = false,
  showTagline = false,
  taglineMode = 'construction',
  layout = 'horizontal',
  className = '',
}: WordmarkProps) {
  // Semantic ink only: --gh-ink is deep charcoal in Day, alabaster in Warm
  // Dusk, and black/white in High Contrast — never white-on-light.
  const titleColor = 'text-[var(--gh-ink)]';
  const subColor =
    variant === 'black' ? 'text-[var(--gh-ink-soft)]' : 'text-[var(--gh-accent)]';
  const tagline =
    taglineMode === 'corporate' ? BRAND_CONFIG.corporateTagline : BRAND_CONFIG.constructionTagline;

  return (
    <span
      className={`inline-flex shrink-0 whitespace-nowrap ${
        layout === 'vertical' ? 'flex-col items-center text-center gap-2.5' : 'items-center gap-3'
      } ${className}`}
    >
      <GaharielMonogram
        size={compact ? 32 : layout === 'vertical' ? 48 : 40}
        variant={variant}
        aria-hidden="true"
      />
      <span className="flex flex-col leading-none">
        <span
          className={`shrink-0 font-editorial font-semibold whitespace-nowrap uppercase ${
            compact
              ? 'text-[13px] tracking-[0.14em] min-[400px]:text-base min-[400px]:tracking-[0.16em]'
              : 'text-lg tracking-[0.16em] sm:text-xl'
          } ${titleColor}`}
        >
          {BRAND_CONFIG.uppercaseName}
        </span>
        {showTagline && (
          <span className={`mt-1 hidden text-[11px] font-medium tracking-[0.18em] uppercase min-[640px]:block ${subColor}`}>
            {tagline}
          </span>
        )}
      </span>
    </span>
  );
}

/** @deprecated Compatibility alias during controlled migration; use GaharielMonogram. */
export const NirmaanMonogram = GaharielMonogram;

/** @deprecated Compatibility alias during controlled migration; use GaharielWordmark. */
export const NirmaanWordmark = GaharielWordmark;
