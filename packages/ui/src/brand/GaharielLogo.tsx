import type { SVGProps } from 'react';
import { BRAND_CONFIG } from '@gahariel/schemas';

export type BrandVariant = 'bronze' | 'metallic' | 'ivory' | 'black' | 'high-contrast' | 'current';

const VARIANT_COLORS: Record<BrandVariant, { primary: string; secondary: string; frame: string }> =
  {
    bronze: { primary: '#C6A477', secondary: '#F1EDE6', frame: '#C6A477' },
    metallic: { primary: 'url(#gahariel-bronze-grad)', secondary: '#F1EDE6', frame: '#C6A477' },
    ivory: { primary: '#F1EDE6', secondary: '#C6A477', frame: '#F1EDE6' },
    black: { primary: '#101113', secondary: '#101113', frame: '#101113' },
    'high-contrast': { primary: '#F1EDE6', secondary: '#F1EDE6', frame: '#C6A477' },
    current: { primary: 'currentColor', secondary: 'currentColor', frame: 'currentColor' },
  };

export interface MonogramProps extends SVGProps<SVGSVGElement> {
  size?: number;
  variant?: BrandVariant;
  title?: string;
}

/**
 * Architectural GH Monogram ("Growth and Harmony"):
 * Interlocking structural G and load-bearing H geometry over a strong architectural plinth.
 * Uses clean, lightweight vector geometry without drafting-guide clutter so it remains crisp at 16px-512px.
 */
export function GaharielMonogram({
  size = 36,
  variant = 'bronze',
  title = `${BRAND_CONFIG.name} GH Monogram`,
  ...props
}: MonogramProps) {
  const palette = VARIANT_COLORS[variant];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      {...props}
    >
      {variant === 'metallic' && (
        <defs>
          <linearGradient
            id="gahariel-bronze-grad"
            x1="8"
            y1="8"
            x2="56"
            y2="56"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#DFC298" />
            <stop offset="50%" stopColor="#C6A477" />
            <stop offset="100%" stopColor="#9A794F" />
          </linearGradient>
        </defs>
      )}
      <rect x="4" y="4" width="56" height="56" rx="4" stroke={palette.frame} strokeWidth="2.2" />
      {/* Architectural G — outer structural C-frame + inward crossbar */}
      <path
        d="M36 17H19V47H35V33H27"
        stroke={palette.primary}
        strokeWidth="3.6"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* Interlocking H — twin load-bearing vertical columns + shared lintel */}
      <path
        d="M35 17V47M47 17V47M35 32H47"
        stroke={palette.secondary}
        strokeWidth="3.6"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* Strong architectural foundation plinth */}
      <line x1="15" y1="52" x2="49" y2="52" stroke={palette.frame} strokeWidth="2" />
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
  const isLightText =
    variant === 'bronze' ||
    variant === 'metallic' ||
    variant === 'ivory' ||
    variant === 'high-contrast';
  const titleColor = isLightText ? 'text-[#F1EDE6]' : 'text-[#101113]';
  const subColor = variant === 'black' ? 'text-[#242528]' : 'text-[#C6A477]';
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
