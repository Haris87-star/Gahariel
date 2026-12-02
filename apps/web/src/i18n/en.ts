import type { TranslationDictionary } from './types.js';

export const en: TranslationDictionary = {
  meta: {
    brandName: 'Nirmaan Nexus',
    tagline: 'The Art of Building Better',
    phaseBadge: 'Phase 2 · Passkey & Multi-Tenant Identity',
    skipToContent: 'Skip to main content',
    languageGroupLabel: 'Select language',
    highContrastLabel: 'High Contrast',
    highContrastActiveLabel: 'High Contrast On',
    onlineStatus: 'Online',
    offlineStatus: 'Offline (Cached Shell)',
    offlineHonestBanner:
      'You are offline. Viewing the cached app shell only — financial records and cloud sync begin in later phases.',
  },
  nav: {
    ecosystem: 'Ecosystem',
    scopelock: 'ScopeLock',
    profitguard: 'ProfitGuard',
    voiceos: 'VoiceOS',
    faq: 'FAQ',
    systemStatus: 'System Status',
    devPreviews: 'UI Previews',
    authPhase2Cta: 'Sign In (Phase 2)',
  },
  landing: {
    eyebrow: 'BENGALURU · KANNADA-FIRST CONSTRUCTION OPERATING SYSTEM',
    heroTitle: 'Architectural discipline for every site, worker, and rupee.',
    heroSubtitle:
      'Nirmaan Nexus unifies contractors, homeowners, engineers, site workers, suppliers, and accountants on one transparent platform—engineered from the ground up for literacy-independent Kannada operation.',
    heroPrimaryCta: 'Explore Role Shells (Dev Preview)',
    heroSecondaryCta: 'Inspect Live API Health',
    heroNote:
      'Currently in Phase 1 Engineering Foundation. No customer data, billing, or live accounts are active yet.',
    stageCalloutTitle: 'Honest Development Transparency',
    stageCalloutBody:
      'Nirmaan Nexus is being built cleanly in verified engineering phases toward a private pilot in Bengaluru. Figures shown in development previews are strictly fictional samples; authentication, ScopeLock workflows, and Kannada speech recognition are scheduled for upcoming phases.',
    pillarsTitle: 'One coherent ecosystem across the construction site',
    pillarsSubtitle:
      'Every participant sees exactly what their role requires—protecting contractor margins while giving homeowners complete clarity.',
    pillarContractorTitle: 'Contractors & Site Owners',
    pillarContractorBody:
      'Switch seamlessly between a full estimation ledger and a simplified icon-and-voice home designed for site owners who prefer speaking over typing.',
    pillarCustomerTitle: 'Homeowners & Clients',
    pillarCustomerBody:
      'Review approved quotations, inspect ScopeLock change costs before approving, and verify payments without seeing private contractor cost sheets.',
    pillarWorkerTitle: 'Masons, Plumbers & Subcontractors',
    pillarWorkerBody:
      'Check assigned work, daily attendance, and earned wages clearly with large Kannada labels and zero clutter.',
    scopelockBadge: 'FLAGSHIP CHANGE ENGINE',
    scopelockTitle: 'ScopeLock — Zero silent scope creep',
    scopelockBody:
      'When dimensions shift, tile grades change, or partially completed work is cancelled, ScopeLock guides both parties through an 11-state approval trail, preserves append-only contract versions, and separates material credits from rework costs without automatic penalties.',
    scopelockStatesTitle:
      '11 Formal Workflow States (Specified in Phase 0 · Implementation in Phase 4)',
    profitguardBadge: 'EXACT INTEGER LEDGER',
    profitguardTitle: 'ProfitGuard — Cash in hand is not profit earned',
    profitguardBody:
      'All monetary amounts compute strictly in integer paise using Indian Numbering conventions (en-IN). Estimates, committed purchase orders, actual expenses, customer advances, and worker wage liabilities never blend into misleading numbers.',
    profitguardBuckets: [
      'Contracted Revenue & Approved ScopeLock Credits',
      'Actual Confirmed Expenses & Accrued Worker Wages',
      'Committed Purchase Orders & Remaining Estimates',
    ],
    voiceBadge: 'NIRMAAN VOICEOS',
    voiceTitle: 'Built for the site, not just the office desk',
    voiceBody:
      'Large site-photo cards, oversized microphone controls, spoken Kannada confirmations, and binary Save/Fix buttons let contractors capture expenses and attendance without reading dense forms.',
    voiceHonestNote:
      'Phase 1 Scope Note: Browser Kannada speech recognition and offline audio-note fallback are designed in the Phase 0 blueprint and scheduled for Phase 7. Phase 1 does not simulate speech results.',
    modulesTitle: '20 Integrated Modules, Staged Responsibly',
    modulesSubtitle:
      'Every module shares canonical project, contract, and ledger records—prioritizing a rock-solid P0 pilot workflow before post-pilot expansion.',
    faqTitle: 'Frequently Asked Questions',
    faqs: [
      {
        q: 'Why does Nirmaan Nexus prioritize Kannada and voice-first navigation?',
        a: 'Our first pilot is built for a Bengaluru contracting business where the owner does not read or write comfortably. Literacy-independent design with recognizable icons and spoken Kannada confirmations is a core architectural requirement.',
      },
      {
        q: 'Will customers see contractor material costs or profit margins?',
        a: 'Never. Customer APIs and workspace views use strict allow-listed DTOs that expose only approved quotations, contract versions, customer-shared photos, ScopeLock change prices, and customer payment balances.',
      },
      {
        q: 'Does offline mode claim to transcribe Kannada without internet?',
        a: 'No. Standard mobile browser speech recognition for Kannada (kn-IN) requires online servers. When offline, the planned VoiceOS flow falls back to local audio-note drafts and a big-number keypad, clearly marked as waiting for internet.',
      },
      {
        q: 'What is actually runnable right now in Phase 1?',
        a: 'This local workspace runs the Imperial Noir design system, bilingual Kannada/English UI, high-contrast accessibility mode, development role shells, PWA shell caching, and the Cloudflare Worker + Hono health/version API.',
      },
    ],
    footerOrigin: 'Engineered in Bengaluru, Karnataka · Multi-Tenant ConTech Foundation',
    footerDisclaimer:
      'Phase 1 Foundation Build — Fictional sample previews only. No real business records or production credentials.',
    authDialogTitle: 'Authentication Begins in Phase 2',
    authDialogBody:
      'Production login, D1 session cookies, invitation-based onboarding, and passkey investigation are scheduled for Phase 2. You can inspect the local System Status or open development UI shells if running locally.',
    authDialogClose: 'Understood',
  },
  shells: {
    devBanner:
      'DEVELOPMENT PREVIEW ONLY · Fictional Bengaluru sample data · No live authentication or persistence yet (Phase 2+).',
    fictionalTag: 'Fictional Sample',
    prodBlockedTitle: 'Authentication Required',
    prodBlockedBody:
      'Development role previews are disabled in production builds. Sign-in and tenant-verified workspaces will be enabled in Phase 2.',
    backHome: 'Return to Public Home',
    roleSwitcherLabel: 'Dev Role Shell',
    navAriaLabel: 'Workspace navigation',
    overview: 'Overview',
    sites: 'Sites',
    scopelock: 'ScopeLock',
    finance: 'Ledger',
    settings: 'Accessibility',
    simplifiedSwitch: 'Simplified Kannada Mode',
    professionalSwitch: 'Standard Contractor View',
    roles: {
      contractor: 'Contractor Workspace',
      contractorSimple: 'Contractor · Simple Mode',
      customer: 'Customer Portal',
      worker: 'Worker & Subcontractor',
      supervisor: 'Supervisor & Engineer',
      supplier: 'Supplier Portal',
      accountant: 'Accountant Workspace',
      admin: 'Startup Admin',
    },
  },
  simplified: {
    heading: 'ನಿರ್ಮಾಣ್ ನೆಕ್ಸಸ್ · ಸುಲಭ ಮೋಡ್',
    subheading: 'ದೊಡ್ಡ ಗುಂಡಿಗಳು ಮತ್ತು ಕನ್ನಡ ಧ್ವನಿ ನಿಯಂತ್ರಣ (ಪೂರ್ವವೀಕ್ಷಣೆ)',
    voiceButtonLabel: 'ಮಾತನಾಡಿ ದಾಖಲಿಸಿ (ಹಂತ 7)',
    voiceButtonHint: 'ಉದಾಹರಣೆ: “ಹತ್ತು ಚೀಲ ಸಿಮೆಂಟ್ 350 ರೂಪಾಯಿ” — Phase 1 ರಲ್ಲಿ ನಕಲಿ ಧ್ವನಿ ಫಲಿತಾಂಶ ತೋರಿಸುವುದಿಲ್ಲ.',
    voicePlannedTag: 'Phase 7 Planned · No Fake Speech',
    voicePlannedDialogTitle: 'Kannada VoiceOS Capture (Scheduled Phase 7)',
    voicePlannedDialogBody:
      'Per Phase 1 engineering rules, live Kannada speech recognition and prerecorded audio confirmations are not simulated here. In Phase 7, tapping this control will parse real kn-IN speech online or save an offline audio-note draft with explicit Save/Cancel confirmation.',
    spokenNavNote:
      'Spoken-navigation preview: Every tile pairs a recognizable icon with large bilingual labels and >= 64px touch targets.',
    confirmLabel: 'ಹೌದು — ಉಳಿಸಿ (Save)',
    cancelLabel: 'ಬೇಡ — ಬದಲಿಸಿ (Fix)',
    confirmToastTitle: 'Preview Confirmation Pattern Tested',
    cancelToastTitle: 'Preview Correction Pattern Tested',
    actions: {
      expenses: { title: 'ಖರ್ಚು ದಾಖಲಿಸಿ', subtitle: 'Expenses' },
      workers: { title: 'ಕಾರ್ಮಿಕರ ಹಾಜರಾತಿ', subtitle: 'Workers' },
      materials: { title: 'ಸಾಮಗ್ರಿ ಸ್ಟಾಕ್', subtitle: 'Materials' },
      work: { title: 'ಸೈಟ್ ಕೆಲಸ', subtitle: 'Site Work' },
      photos: { title: 'ಸೈಟ್ ಫೋಟೋಗಳು', subtitle: 'Photos (Local Draft)' },
      changes: { title: 'ಕೆಲಸದ ಬದಲಾವಣೆ', subtitle: 'ScopeLock' },
    },
  },
  statusPage: {
    title: 'Engineering Foundation & API Status',
    subtitle: 'Live probe against local Cloudflare Worker (Hono) backend and PWA shell state.',
    refreshLabel: 'Re-check Backend',
    apiHealthTitle: 'Backend Health (/api/v1/health)',
    apiVersionTitle: 'Worker Runtime (/api/v1/version)',
    storageBoundaryTitle: 'Media Storage Adapter Boundary',
    pwaStateTitle: 'PWA & Offline Shell State',
    loadingLabel: 'Contacting local Worker API...',
    errorTitle: 'Backend API Unreachable',
    errorBody:
      'Start both local services with `pnpm dev` from the repository root so `/api/v1/health` responds on port 8787.',
  },
  auth: {
    signIn: 'Sign In',
    register: 'Create Account',
    openWorkspace: 'Open Workspace',
    signOut: 'Sign Out',
    recoverLink: 'Use Recovery Code',
    accessDeniedTitle: 'Access Denied',
    accessDeniedBody:
      'Your account does not hold the required workspace or platform permissions for this route.',
    sessionExpiredTitle: 'Session Expired',
    sessionExpiredBody:
      'For site security, your session expired or was revoked. Sign in again with your passkey.',
  },
};
