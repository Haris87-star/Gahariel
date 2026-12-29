export type CinematicScene = 'hero' | 'login' | 'register' | 'recover';

export interface CinematicBackdropProps {
  scene: CinematicScene;
}

interface SceneConfig {
  imageSrc: string;
  objectPositionClass: string;
  imageOpacityClass: string;
  directionalScrimClass: string;
  ambientGlowClass: string;
}

const SCENE_CONFIGS: Record<CinematicScene, SceneConfig> = {
  hero: {
    imageSrc: '/images/hero-construction.jpg',
    objectPositionClass: 'object-[68%_center] md:object-[62%_center] lg:object-right',
    imageOpacityClass: 'opacity-70 [data-contrast=high]:opacity-30',
    directionalScrimClass:
      'bg-[linear-gradient(90deg,#101113_0%,rgba(16,17,19,0.92)_32%,rgba(16,17,19,0.56)_65%,rgba(16,17,19,0.42)_100%)]',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_72%_44%,rgba(198,164,119,0.16)_0%,transparent_58%)]',
  },
  login: {
    imageSrc: '/images/hero-construction.jpg',
    objectPositionClass: 'object-[32%_center] lg:object-[22%_center]',
    imageOpacityClass: 'opacity-45 lg:opacity-65 [data-contrast=high]:opacity-25',
    directionalScrimClass:
      'bg-[linear-gradient(105deg,rgba(16,17,19,0.68)_0%,rgba(16,17,19,0.46)_38%,rgba(16,17,19,0.92)_68%,#101113_100%)]',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_26%_55%,rgba(198,164,119,0.14)_0%,transparent_56%)]',
  },
  register: {
    imageSrc: '/images/blueprint-villa.jpg',
    objectPositionClass: 'object-[35%_center] lg:object-left',
    imageOpacityClass: 'opacity-40 lg:opacity-60 [data-contrast=high]:opacity-25',
    directionalScrimClass:
      'bg-[linear-gradient(105deg,rgba(16,17,19,0.62)_0%,rgba(16,17,19,0.48)_36%,rgba(16,17,19,0.92)_66%,#101113_100%)]',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_24%_48%,rgba(198,164,119,0.15)_0%,transparent_58%)]',
  },
  recover: {
    imageSrc: '/images/skyline-tomorrow.jpg',
    objectPositionClass: 'object-center',
    imageOpacityClass: 'opacity-40 [data-contrast=high]:opacity-25',
    directionalScrimClass:
      'bg-[radial-gradient(ellipse_at_50%_42%,rgba(16,17,19,0.48)_0%,rgba(16,17,19,0.88)_60%,#101113_100%)]',
    ambientGlowClass:
      'bg-[radial-gradient(ellipse_at_50%_24%,rgba(198,164,119,0.12)_0%,transparent_55%)]',
  },
};

/**
 * Shared full-bleed architectural photography and obsidian atmosphere layer.
 * Ensures images melt seamlessly into Imperial Black (#101113) on all edges
 * with restrained datum hairlines and zero hard splits.
 */
export function CinematicBackdrop({ scene }: CinematicBackdropProps) {
  const cfg = SCENE_CONFIGS[scene];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[#101113]"
    >
      <img
        src={cfg.imageSrc}
        alt=""
        className={`nn-cinematic-drift absolute inset-0 h-full w-full object-cover ${cfg.objectPositionClass} ${cfg.imageOpacityClass}`}
      />
      {/* Directional & radial obsidian merge */}
      <div className={`absolute inset-0 ${cfg.directionalScrimClass}`} />
      {/* Vertical top/bottom edge melt into #101113 */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(16,17,19,0.9)_0%,transparent_24%,transparent_66%,#101113_100%)]" />
      {/* Restrained brushed-bronze ambient depth */}
      <div className={`absolute inset-0 ${cfg.ambientGlowClass}`} />
      {/* Architectural datum hairline for hero scene */}
      {scene === 'hero' ? (
        <div className="absolute inset-x-0 bottom-16 hidden border-t border-[rgba(198,164,119,0.14)] lg:block" />
      ) : null}
    </div>
  );
}
