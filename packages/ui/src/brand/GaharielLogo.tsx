import type { ImgHTMLAttributes } from 'react';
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
 * Renders the master metallic gold interlocking GH emblem on obsidian black.
 */
export function GaharielMonogram({
  size = 36,
  variant: _variant = 'bronze',
  title = `${BRAND_CONFIG.name} GH Monogram`,
  className = '',
  ...props
}: MonogramProps) {
  return (
    <img
      src="/icons/icon-192.png"
      alt={title}
      width={size}
      height={size}
      decoding="async"
      className={`inline-block shrink-0 rounded-xl object-cover select-none ${className}`}
      {...props}
    />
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
      className={`inline-flex ${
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
          className={`font-editorial font-semibold tracking-[0.16em] uppercase ${
            compact ? 'text-base' : 'text-lg sm:text-xl'
          } ${titleColor}`}
        >
          {BRAND_CONFIG.uppercaseName}
        </span>
        {showTagline && (
          <span className={`mt-1 text-[11px] font-medium tracking-[0.18em] uppercase ${subColor}`}>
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
