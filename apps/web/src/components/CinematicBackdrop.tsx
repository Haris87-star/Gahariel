export type CinematicScene = 'hero' | 'login' | 'register' | 'recover';

export interface CinematicBackdropProps {
  scene: CinematicScene;
}

interface SceneConfig {
  imageSrc: string;
  objectPositionClass: string;
  imageOpacityClass: string;
  ambientGlowClass: string;
}

const SCENE_CONFIGS: Record<CinematicScene, SceneConfig> = {
  hero: {
    imageSrc: '/images/sunlit/site-construction.webp',
    objectPositionClass: 'object-[68%_center] md:object-[62%_center] lg:object-right',
    imageOpacityClass: 'opacity-90 [data-contrast=high]:opacity-60',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_68%_40%,rgba(194,87,58,0.16)_0%,rgba(194,87,58,0.04)_42%,transparent_62%)]',
  },
  login: {
    imageSrc: '/images/sunlit/blueprint-desk.webp',
    objectPositionClass: 'object-[32%_center] lg:object-[22%_center]',
    imageOpacityClass: 'opacity-80 lg:opacity-95 [data-contrast=high]:opacity-50',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_26%_55%,rgba(194,87,58,0.12)_0%,transparent_56%)]',
  },
  register: {
    imageSrc: '/images/sunlit/blueprint-desk.webp',
    objectPositionClass: 'object-[35%_center] lg:object-left',
    imageOpacityClass: 'opacity-75 lg:opacity-90 [data-contrast=high]:opacity-50',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_24%_48%,rgba(194,87,58,0.12)_0%,transparent_58%)]',
  },
  recover: {
    imageSrc: '/images/sunlit/blueprint-desk.webp',
    objectPositionClass: 'object-center',
    imageOpacityClass: 'opacity-75 [data-contrast=high]:opacity-50',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_50%_24%,rgba(194,87,58,0.10)_0%,transparent_55%)]',
  },
};

/**
 * Shared full-bleed sunlit daylight photography layer.
 * Day mode: warm frosted alabaster scrim (90% -> 35%) so the daylight photo
 * stays visible while ink remains crisp. Warm Dusk / High Contrast flip via
 * --gh-bg token (color-mix), never a hard black overlay.
 */
export function CinematicBackdrop({ scene }: CinematicBackdropProps) {
  const cfg = SCENE_CONFIGS[scene];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[var(--gh-bg)]"
    >
      <img
        src={cfg.imageSrc}
        alt=""
        decoding="async"
        className={`nn-cinematic-drift absolute inset-0 h-full w-full object-cover ${cfg.objectPositionClass} ${cfg.imageOpacityClass}`}
      />
      {/* Sunlit frosted-glass scrim (Day: rgba(250,247,242,0.90->0.35) via --gh-bg) */}
      <div className="absolute inset-0 bg-[linear-gradient(105deg,color-mix(in_srgb,var(--gh-bg)_90%,transparent)_0%,color-mix(in_srgb,var(--gh-bg)_72%,transparent)_55%,color-mix(in_srgb,var(--gh-bg)_35%,transparent)_100%)]" />
      {/* Soft vertical edge melt into the page background */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--gh-bg)_55%,transparent)_0%,transparent_28%,transparent_72%,color-mix(in_srgb,var(--gh-bg)_92%,transparent)_100%)]" />
      {/* Restrained terracotta/sage ambient depth */}
      <div className={`absolute inset-0 ${cfg.ambientGlowClass}`} />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_50%_40%_at_12%_85%,rgba(47,93,70,0.08)_0%,transparent_60%)]" />
      {/* Architectural datum hairline for hero scene */}
      {scene === 'hero' ? (
        <div className="absolute inset-x-0 bottom-16 hidden border-t border-[var(--gh-hairline)] lg:block" />
      ) : null}
    </div>
  );
}
