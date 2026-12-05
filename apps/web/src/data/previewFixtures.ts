import type { ScopeLockState } from '@gahariel/schemas';

/**
 * STRICTLY FICTIONAL DEVELOPMENT PREVIEW FIXTURES.
 * Zero real customer, contractor, or family business records.
 */
export interface FictionalSitePreview {
  id: string;
  code: string;
  nameEn: string;
  nameKn: string;
  locality: string;
  stageLabelEn: string;
  stageLabelKn: string;
  progressPct: number;
  revisedContractPaise: number;
  cashReceivedPaise: number;
  actualExpensePaise: number;
  committedPoPaise: number;
}

export const FICTIONAL_SITES: readonly FictionalSitePreview[] = [
  {
    id: 'sample-site-1',
    code: 'SAMPLE-BLR-01',
    nameEn: 'Sample Residence — Indiranagar (Fictional)',
    nameKn: 'ಮಾದರಿ ನಿವಾಸ — ಇಂದಿರಾನಗರ (ಕಾಲ್ಪನಿಕ)',
    locality: 'Bengaluru East',
    stageLabelEn: 'Plastering & Concealed Check',
    stageLabelKn: 'ಪ್ಲಾಸ್ಟರಿಂಗ್ ಮತ್ತು ಪೈಪ್ ಪರಿಶೀಲನೆ',
    progressPct: 62,
    revisedContractPaise: 45_00_00_000, // ₹45,00,000
    cashReceivedPaise: 28_50_00_000, // ₹28,50,000
    actualExpensePaise: 22_10_50_000, // ₹22,10,500
    committedPoPaise: 3_40_00_000, // ₹3,40,000
  },
  {
    id: 'sample-site-2',
    code: 'SAMPLE-BLR-02',
    nameEn: 'Sample Commercial Annex — Jayanagar (Fictional)',
    nameKn: 'ಮಾದರಿ ವಾಣಿಜ್ಯ ಕಟ್ಟಡ — ಜಯನಗರ (ಕಾಲ್ಪನಿಕ)',
    locality: 'Bengaluru South',
    stageLabelEn: 'Foundation & Plinth',
    stageLabelKn: 'ಅಡಿಪಾಯ ಮತ್ತು ಪ್ಲಿಂತ್',
    progressPct: 24,
    revisedContractPaise: 72_00_00_000, // ₹72,00,000
    cashReceivedPaise: 18_00_00_000, // ₹18,00,000
    actualExpensePaise: 11_80_00_000, // ₹11,80,000
    committedPoPaise: 4_25_00_000, // ₹4,25,000
  },
];

export interface FictionalScopeLockPreview {
  crNumber: string;
  titleEn: string;
  titleKn: string;
  state: ScopeLockState;
  customerDeltaPaise: number;
  scheduleImpactDays: number;
}

export const FICTIONAL_SCOPELOCK_ITEMS: readonly FictionalScopeLockPreview[] = [
  {
    crNumber: 'CR-SAMPLE-01',
    titleEn: 'Fictional Sample: First-floor utility room tile upgrade',
    titleKn: 'ಕಾಲ್ಪನಿಕ ಮಾದರಿ: ಮೊದಲ ಮಹಡಿ ಟೈಲ್ಸ್ ಬದಲಾವಣೆ',
    state: 'contractor_approved',
    customerDeltaPaise: 48_50_000, // +₹48,500
    scheduleImpactDays: 3,
  },
  {
    crNumber: 'CR-SAMPLE-02',
    titleEn: 'Fictional Sample: Balcony pergola cancellation credit',
    titleKn: 'ಕಾಲ್ಪನಿಕ ಮಾದರಿ: ಬಾಲ್ಕನಿ ಪರ್ಗೋಲಾ ರದ್ದತಿ ಕ್ರೆಡಿಟ್',
    state: 'implemented',
    customerDeltaPaise: -32_00_000, // -₹32,000 credit
    scheduleImpactDays: -2,
  },
];

export const SCOPELOCK_FSM_STATES: readonly ScopeLockState[] = [
  'draft',
  'submitted',
  'under_review',
  'clarification_requested',
  'contractor_approved',
  'customer_approved',
  'rejected',
  'withdrawn',
  'disputed',
  'superseded',
  'implemented',
];

export const ECOSYSTEM_MODULES_MATRIX: readonly {
  id: number;
  name: string;
  tier: 'P0' | 'P1' | 'P2';
  domainEn: string;
  domainKn: string;
}[] = [
  {
    id: 1,
    name: 'LeadConnect',
    tier: 'P0',
    domainEn: 'Customer enquiries',
    domainKn: 'ಗ್ರಾಹಕರ ವಿಚಾರಣೆಗಳು',
  },
  {
    id: 2,
    name: 'Quote Intelligence',
    tier: 'P0',
    domainEn: 'Itemized estimates',
    domainKn: 'ವಿವರವಾದ ಕೊಟೇಶನ್',
  },
  {
    id: 3,
    name: 'SmartContract',
    tier: 'P0',
    domainEn: 'Append-only agreements',
    domainKn: 'ಶಾಶ್ವತ ಒಪ್ಪಂದ ಪ್ರತಿಗಳು',
  },
  {
    id: 4,
    name: 'ScopeLock',
    tier: 'P0',
    domainEn: '11-state change orders',
    domainKn: 'ಕೆಲಸದ ಬದಲಾವಣೆ ನಿಯಂತ್ರಣ',
  },
  {
    id: 5,
    name: 'ProfitGuard',
    tier: 'P0',
    domainEn: 'Integer-paise margins',
    domainKn: 'ನಿಖರ ಲಾಭ ರಕ್ಷಣೆ',
  },
  {
    id: 6,
    name: 'SiteVoice (VoiceOS)',
    tier: 'P0',
    domainEn: 'Kannada voice & fallback',
    domainKn: 'ಕನ್ನಡ ಧ್ವನಿ ದಾಖಲೆ',
  },
  {
    id: 7,
    name: 'MaterialPulse',
    tier: 'P1',
    domainEn: 'Stock & wastage logs',
    domainKn: 'ಸಾಮಗ್ರಿ ಸ್ಟಾಕ್',
  },
  {
    id: 8,
    name: 'LabourTrack',
    tier: 'P0',
    domainEn: 'Attendance & wages',
    domainKn: 'ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ',
  },
  {
    id: 9,
    name: 'SiteSync',
    tier: 'P0',
    domainEn: 'Multi-site operations',
    domainKn: 'ಬಹು-ಸೈಟ್ ನಿರ್ವಹಣೆ',
  },
  {
    id: 10,
    name: 'HiddenWorks',
    tier: 'P1',
    domainEn: 'Concealed MEP evidence',
    domainKn: 'ಮರೆಮಾಚಿದ ಪೈಪ್/ವೈರ್ ಫೋಟೋ',
  },
  {
    id: 11,
    name: 'ClientConnect',
    tier: 'P0',
    domainEn: 'Customer portal',
    domainKn: 'ಗ್ರಾಹಕರ ಪೋರ್ಟಲ್',
  },
  {
    id: 12,
    name: 'PayTrack',
    tier: 'P0',
    domainEn: 'Receipts & balances',
    domainKn: 'ಪಾವತಿ ಮತ್ತು ಬಾಕಿ',
  },
  {
    id: 13,
    name: 'TrustLedger',
    tier: 'P0',
    domainEn: 'Immutable audit trail',
    domainKn: 'ಅಳಿಸಲಾಗದ ಲೆಕ್ಕ ದಾಖಲೆ',
  },
  {
    id: 14,
    name: 'BuildingLife',
    tier: 'P1',
    domainEn: 'Digital building passport',
    domainKn: 'ಡಿಜಿಟಲ್ ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್',
  },
  {
    id: 15,
    name: 'Dependency Intelligence',
    tier: 'P1',
    domainEn: 'Task DAG & inspections',
    domainKn: 'ಕೆಲಸದ ಕ್ರಮ ಮತ್ತು ತಪಾಸಣೆ',
  },
  {
    id: 16,
    name: 'Business Intelligence',
    tier: 'P2',
    domainEn: 'Cross-site trends',
    domainKn: 'ವ್ಯಾಪಾರ ವಿಶ್ಲೇಷಣೆ',
  },
  {
    id: 17,
    name: 'Worker Network',
    tier: 'P2',
    domainEn: 'Consent-based profiles',
    domainKn: 'ಕಾರ್ಮಿಕರ ಜಾಲ',
  },
  {
    id: 18,
    name: 'Notification Centre',
    tier: 'P0',
    domainEn: 'In-app alerts',
    domainKn: 'ಸೂಚನೆಗಳು',
  },
  {
    id: 19,
    name: 'Document Centre',
    tier: 'P1',
    domainEn: 'Printable quotes & PDFs',
    domainKn: 'ದಾಖಲೆಗಳು',
  },
  {
    id: 20,
    name: 'Tenant & Subscription',
    tier: 'P0',
    domainEn: 'Isolated SaaS tenants',
    domainKn: 'ಬಿಸಿನೆಸ್ ಖಾತೆ ನಿರ್ವಹಣೆ',
  },
];
