import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';

const ARCHITECTURAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface ArchitecturalRevealProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  yOffset?: number;
}

/**
 * Purposeful architectural reveal — GPU-composited opacity + vertical translation.
 * Respects prefers-reduced-motion automatically and never blocks interactive controls.
 */
export function ArchitecturalReveal({
  children,
  className = '',
  delay = 0,
  yOffset = 18,
}: ArchitecturalRevealProps) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced || typeof IntersectionObserver === 'undefined') {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0.92, y: yOffset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.05 }}
      transition={{ duration: 0.42, delay, ease: ARCHITECTURAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface ArchitecturalHairlineProps {
  className?: string;
  delay?: number;
}

/**
 * Animated brushed-bronze datum hairline for section transitions.
 */
export function ArchitecturalHairline({ className = '', delay = 0 }: ArchitecturalHairlineProps) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced || typeof IntersectionObserver === 'undefined') {
    return (
      <div
        aria-hidden="true"
        className={`h-px w-full bg-[rgba(198,164,119,0.32)] ${className}`}
      />
    );
  }

  return (
    <motion.div
      aria-hidden="true"
      initial={{ scaleX: 0, opacity: 0.2 }}
      whileInView={{ scaleX: 1, opacity: 1 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.6, delay, ease: ARCHITECTURAL_EASE }}
      style={{ transformOrigin: 'left center' }}
      className={`h-px w-full bg-gradient-to-r from-[#C6A477] via-[rgba(198,164,119,0.45)] to-transparent ${className}`}
    />
  );
}
