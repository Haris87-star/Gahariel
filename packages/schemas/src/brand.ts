/**
 * Centralized Gahariel Brand Configuration.
 * Public interpretation of GH is exclusively "Growth and Harmony".
 * Proposed future legal entity remains unregistered; never display ® or claim incorporation.
 */
export const BRAND_CONFIG = {
  name: 'Gahariel',
  uppercaseName: 'GAHARIEL',
  kannadaName: 'ಗಹಾರಿಯೆಲ್',
  spokenPronunciation: 'Ga-ha-ree-el',
  productName: 'Gahariel Build',
  corporateTagline: 'Intelligence. Integrity. Infinity.',
  constructionTagline: 'The Art of Building Better.',
  constructionTaglineKn: 'ಉತ್ತಮ ನಿರ್ಮಾಣದ ಕಲೆ.',
  foundingPhilosophy: 'Growth with Harmony. Success with Integrity.',
  monogramMeaning: 'Growth and Harmony',
  proposedLegalEntity: 'Gahariel Technologies Private Limited',
  legalEntityStatus: 'proposed_unregistered',
  trademarkStatus: 'pending_clearance',
  assets: {
    faviconSvg: '/favicon.svg',
    icon192Png: '/icons/icon-192.png',
    icon512Png: '/icons/icon-512.png',
    maskable512Svg: '/icons/maskable-512.svg',
    appleTouchIconPng: '/icons/apple-touch-icon.png',
  },
} as const;

export type BrandConfig = typeof BRAND_CONFIG;
