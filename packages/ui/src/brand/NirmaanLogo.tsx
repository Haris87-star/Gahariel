import type { SVGProps } from 'react';

export type BrandVariant = 'bronze' | 'ivory' | 'black' | 'current';

const VARIANT_COLORS: Record<BrandVariant, { primary: string; secondary: string }> = {
  bronze: { primary: '#C6A477', secondary: '#F1EDE6' },
  ivory: { primary: '#F1EDE6', secondary: '#C6A477' },
  black: { primary: '#101113', secondary: '#101113' },
  current: { primary: 'currentColor', secondary: 'currentColor' },
};

export interface MonogramProps extends SVGProps<SVGSVGElement> {
  size?: number;
  variant?: BrandVariant;
  title?: string;
}

/**
 * Original architectural NN Monogram: interlocking twin structural columns
 * bridged by a cantilevered lintel beam, framed in crisp 1.5px geometry.
 */
export function NirmaanMonogram({
  size = 36,
  variant = 'bronze',
  title = 'Nirmaan Nexus Monogram',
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
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="4"
        stroke={palette.primary}
        strokeWidth="2"
      />
      {/* Left structural N column + diagonal tie */}
      <path
        d="M15 48V16L31 44V16"
        stroke={palette.primary}
        strokeWidth="3.2"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* Interlocking right Nexus N + load-bearing lintel */}
      <path
        d="M33 48V20L49 48V16"
        stroke={palette.secondary}
        strokeWidth="3.2"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* Top architectural datum bar */}
      <line x1="15" y1="12" x2="49" y2="12" stroke={palette.primary} strokeWidth="1.5" />
    </svg>
  );
}

export interface WordmarkProps {
  variant?: BrandVariant;
  compact?: boolean;
  showTagline?: boolean;
  className?: string;
}

/**
 * Full horizontal wordmark or compact application lockup.
 */
export function NirmaanWordmark({
  variant = 'bronze',
  compact = false,
  showTagline = false,
  className = '',
}: WordmarkProps) {
  const isLightText = variant === 'bronze' || variant === 'ivory';
  const titleColor = isLightText ? 'text-[#F1EDE6]' : 'text-[#101113]';
  const subColor =
    variant === 'black' ? 'text-[#242528]' : 'text-[#C6A477]';

  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <NirmaanMonogram size={compact ? 32 : 40} variant={variant} aria-hidden="true" />
      <span className="flex flex-col leading-none">
        <span
          className={`font-editorial font-semibold tracking-[0.14em] uppercase ${
            compact ? 'text-base' : 'text-lg sm:text-xl'
          } ${titleColor}`}
        >
          {compact ? 'NIRMAAN' : 'NIRMAAN NEXUS'}
        </span>
        {showTagline && (
          <span className={`mt-1 text-[11px] font-medium tracking-[0.2em] uppercase ${subColor}`}>
            The Art of Building Better
          </span>
        )}
      </span>
    </span>
  );
}
