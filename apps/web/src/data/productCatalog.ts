import type { ScopeLockState } from '@gahariel/schemas';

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
