import type { Locale } from '@gahariel/schemas';
import {
  Briefcase,
  Building2,
  ClipboardCheck,
  Compass,
  Crown,
  FileSignature,
  GitBranch,
  HardHat,
  IndianRupee,
  Package,
  ShieldCheck,
  Users,
} from 'lucide-react';

export type EcosystemParticipantId =
  | 'customer'
  | 'contractor'
  | 'project_manager'
  | 'supervisor'
  | 'worker'
  | 'supplier'
  | 'finance'
  | 'founder_command';

export type JourneyStageId =
  | 'blueprint'
  | 'planning'
  | 'agreement'
  | 'procurement'
  | 'execution'
  | 'financial_control'
  | 'handover';

export interface ParticipantNodeSpec {
  id: EcosystemParticipantId;
  code: string;
  icon: typeof HardHat;
  image: string;
  /** Position in 800x520 SVG coordinate space */
  x: number;
  y: number;
  enName: string;
  knName: string;
  enRole: string;
  knRole: string;
  enSummary: string;
  knSummary: string;
  connectedTo: EcosystemParticipantId[];
  capabilities: Array<{ en: string; kn: string; to: string }>;
  appRoute: string;
}

export interface NetworkEdgeSpec {
  id: string;
  from: EcosystemParticipantId | 'core';
  to: EcosystemParticipantId | 'core';
  enFlowLabel: string;
  knFlowLabel: string;
}

export type StorylinePhaseId = 'patient_ground' | 'structural_frame' | 'detail_light' | 'handover';

export interface JourneyStageSpec {
  id: JourneyStageId;
  storyPhase: StorylinePhaseId;
  storyPhaseEn: string;
  storyPhaseKn: string;
  step: string;
  icon: typeof FileSignature;
  enTitle: string;
  knTitle: string;
  enSubtitle: string;
  knSubtitle: string;
  enDetail: string;
  knDetail: string;
  activeParticipants: EcosystemParticipantId[];
  moduleLabelEn: string;
  moduleLabelKn: string;
  route: string;
  /** Illustrative scenario packet trace */
  scenario: {
    from: EcosystemParticipantId;
    to: EcosystemParticipantId;
    enTitle: string;
    knTitle: string;
    enPayload: string;
    knPayload: string;
    enOutcome: string;
    knOutcome: string;
  };
}

export const CORE_POS = { x: 400, y: 260 };

export const PARTICIPANT_NODES: ParticipantNodeSpec[] = [
  {
    id: 'customer',
    code: '01',
    icon: ShieldCheck,
    image: '/images/sunlit/courtyard-living.webp',
    x: 155,
    y: 96,
    enName: 'Customer',
    knName: 'ಮನೆ ಮಾಲೀಕರು',
    enRole: 'Homeowner & Sponsor',
    knRole: 'ಮನೆ ಮಾಲೀಕರು ಮತ್ತು ಪ್ರಾಯೋಜಕರು',
    enSummary:
      'Shares requirements, approves itemized quotations and ScopeLock changes, tracks verified milestones, and receives the BuildingLife Passport without seeing private contractor margins.',
    knSummary:
      'ಅವಶ್ಯಕತೆಗಳನ್ನು ಹಂಚಿಕೊಳ್ಳಿ, ಕೊಟೇಷನ್ ಮತ್ತು ಸ್ಕೋಪ್‌ಲಾಕ್ ಬದಲಾವಣೆಗಳಿಗೆ ಒಪ್ಪಿಗೆ ನೀಡಿ, ಹಂತಗಳ ಪ್ರಗತಿಯನ್ನು ಪಾರದರ್ಶಕವಾಗಿ ನೋಡಿ.',
    connectedTo: ['contractor', 'project_manager', 'finance'],
    capabilities: [
      { en: 'Customer Portal', kn: 'ಮನೆ ಮಾಲೀಕರ ವಿಭಾಗ', to: '/app/customer' },
      { en: 'ScopeLock Approvals', kn: 'ಬದಲಾವಣೆ ಒಪ್ಪಿಗೆ', to: '/app/customer/projects' },
    ],
    appRoute: '/app/customer',
  },
  {
    id: 'contractor',
    code: '02',
    icon: HardHat,
    image: '/images/sunlit/site-construction.webp',
    x: 400,
    y: 64,
    enName: 'Contractor',
    knName: 'ಗುತ್ತಿಗೆದಾರರು',
    enRole: 'Builder & Business Owner',
    knRole: 'ನಿರ್ಮಾಣ ಗುತ್ತಿಗೆದಾರರು',
    enSummary:
      'Orchestrates quotations, SmartContracts, crew wages, material procurement, and customer handovers from one Construction Command Centre — including Kannada VoiceOS Simple Mode.',
    knSummary:
      'ಕೊಟೇಷನ್, ಒಪ್ಪಂದ, ಕೂಲಿ, ಸಾಮಗ್ರಿ ಖರೀದಿ ಮತ್ತು ಹಸ್ತಾಂತರವನ್ನು ಕಮಾಂಡ್ ಸೆಂಟರ್ ಮತ್ತು ಕನ್ನಡ ವಾಯ್ಸ್‌ಓಎಸ್ ಮೂಲಕ ನಿಯಂತ್ರಿಸಿ.',
    connectedTo: [
      'customer',
      'project_manager',
      'supervisor',
      'supplier',
      'finance',
      'founder_command',
    ],
    capabilities: [
      { en: 'Command Centre', kn: 'ಕಮಾಂಡ್ ಸೆಂಟರ್', to: '/app/contractor' },
      { en: 'VoiceOS Simple Mode', kn: 'ಕನ್ನಡ ಸುಲಭ ಮೋಡ್', to: '/app/contractor/simple' },
    ],
    appRoute: '/app/contractor',
  },
  {
    id: 'project_manager',
    code: '03',
    icon: Compass,
    image: '/images/sunlit/blueprint-desk.webp',
    x: 645,
    y: 96,
    enName: 'Project Manager',
    knName: 'ಯೋಜನಾ ನಿರ್ವಾಹಕರು',
    enRole: 'Planning & Scope Lead',
    knRole: 'ಯೋಜನೆ ಮತ್ತು ವ್ಯಾಪ್ತಿ ಮುಖ್ಯಸ್ಥರು',
    enSummary:
      'Turns architectural blueprints into phased BOQs, coordinates milestone schedules, and governs ScopeLock change-order impact before site work diverges.',
    knSummary: 'ನಕ್ಷೆಯನ್ನು ಹಂತವಾರು ಬಿಒಕ್ಯು ಆಗಿ ಪರಿವರ್ತಿಸಿ, ವೇಳಾಪಟ್ಟಿ ಮತ್ತು ಸ್ಕೋಪ್‌ಲಾಕ್ ಬದಲಾವಣೆಗಳ ಪರಿಣಾಮವನ್ನು ನಿಯಂತ್ರಿಸಿ.',
    connectedTo: ['customer', 'contractor', 'supervisor', 'finance'],
    capabilities: [
      { en: 'Quotations & BOQ', kn: 'ಕೊಟೇಷನ್ ಮತ್ತು ಬಿಒಕ್ಯು', to: '/app/contractor/quotes' },
      { en: 'ScopeLock Control', kn: 'ಸ್ಕೋಪ್‌ಲಾಕ್ ನಿಯಂತ್ರಣ', to: '/app/contractor/scopelock' },
    ],
    appRoute: '/app/contractor/quotes',
  },
  {
    id: 'supervisor',
    code: '04',
    icon: ClipboardCheck,
    image: '/images/sunlit/crew-inspection.webp',
    x: 696,
    y: 260,
    enName: 'Site Supervisor',
    knName: 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರು',
    enRole: 'Field Engineer',
    knRole: 'ಸೈಟ್ ಎಂಜಿನಿಯರ್',
    enSummary:
      'Records daily progress, verifies concealed-work quality before pouring, marks crew attendance, and confirms supplier material deliveries on site.',
    knSummary: 'ದೈನಂದಿನ ಪ್ರಗತಿ, ಗುಣಮಟ್ಟ ಪರಿಶೀಲನೆ, ಕಾರ್ಮಿಕರ ಹಾಜರಾತಿ ಮತ್ತು ಸಾಮಗ್ರಿ ವಿತರಣೆಯನ್ನು ಸೈಟ್‌ನಿಂದಲೇ ದೃಢೀಕರಿಸಿ.',
    connectedTo: ['contractor', 'project_manager', 'worker', 'supplier'],
    capabilities: [
      { en: 'Supervisor Workspace', kn: 'ಮೇಲ್ವಿಚಾರಕರ ವಿಭಾಗ', to: '/app/supervisor' },
      { en: 'Daily Attendance', kn: 'ದೈನಂದಿನ ಹಾಜರಾತಿ', to: '/app/contractor/labour' },
    ],
    appRoute: '/app/supervisor',
  },
  {
    id: 'worker',
    code: '05',
    icon: Users,
    image: '/images/sunlit/crew-inspection.webp',
    x: 645,
    y: 424,
    enName: 'Workers',
    knName: 'ಕಾರ್ಮಿಕರು',
    enRole: 'Masons & Skilled Trades',
    knRole: 'ಮೇಸ್ತ್ರಿ ಮತ್ತು ಕುಶಲಕರ್ಮಿಗಳು',
    enSummary:
      'Checks assigned site shifts, daily attendance records, leave requests, and exact wage payouts and advances in clear Kannada or English.',
    knSummary: 'ನಿಯೋಜಿತ ಸೈಟ್ ಶಿಫ್ಟ್, ದೈನಂದಿನ ಹಾಜರಾತಿ, ರಜೆ ಮತ್ತು ನಿಖರ ಕೂಲಿ ಪಾವತಿ ವಿವರಗಳನ್ನು ಕನ್ನಡದಲ್ಲೇ ನೋಡಿ.',
    connectedTo: ['supervisor', 'contractor', 'finance'],
    capabilities: [
      { en: 'Worker Portal', kn: 'ಕಾರ್ಮಿಕರ ವಿಭಾಗ', to: '/app/worker' },
      { en: 'Wage & Attendance', kn: 'ಕೂಲಿ ಮತ್ತು ಹಾಜರಾತಿ', to: '/app/worker' },
    ],
    appRoute: '/app/worker',
  },
  {
    id: 'supplier',
    code: '06',
    icon: Package,
    image: '/images/sunlit/materials-yard.webp',
    x: 400,
    y: 456,
    enName: 'Suppliers',
    knName: 'ಸಪ್ಲೈಯರ್‌ಗಳು',
    enRole: 'Material & Credit Partners',
    knRole: 'ಸಾಮಗ್ರಿ ಸರಬರಾಜುದಾರರು',
    enSummary:
      'Receives structured purchase orders, submits delivery challans for supervisor sign-off, and reconciles credit balances cleanly with Finance.',
    knSummary: 'ಖರೀದಿ ಆದೇಶಗಳನ್ನು ಸ್ವೀಕರಿಸಿ, ವಿತರಣೆ ಚಲನ್ ಸಲ್ಲಿಸಿ ಮತ್ತು ಹಣಕಾಸು ವಿಭಾಗದೊಂದಿಗೆ ಬಾಕಿ ಲೆಕ್ಕವನ್ನು ಸರಿಹೊಂದಿಸಿ.',
    connectedTo: ['contractor', 'supervisor', 'finance'],
    capabilities: [
      { en: 'Supplier Portal', kn: 'ಸಪ್ಲೈಯರ್ ವಿಭಾಗ', to: '/app/supplier' },
      { en: 'PO & Challans', kn: 'ಖರೀದಿ ಆದೇಶಗಳು', to: '/app/supplier' },
    ],
    appRoute: '/app/supplier',
  },
  {
    id: 'finance',
    code: '07',
    icon: IndianRupee,
    image: '/images/sunlit/materials-yard.webp',
    x: 155,
    y: 424,
    enName: 'Finance',
    knName: 'ಹಣಕಾಸು ವಿಭಾಗ',
    enRole: 'Saturday Accounts & ProfitGuard',
    knRole: 'ಶನಿವಾರ ಲೆಕ್ಕ ಮತ್ತು ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್',
    enSummary:
      'Keeps estimates, committed POs, and posted cashflow strictly separated in integer paise — powering weekly Saturday Accounts and margin alerts.',
    knSummary: 'ಅಂದಾಜು, ಖರೀದಿ ಆದೇಶ ಮತ್ತು ನಿಜವಾದ ನಗದು ಹರಿವನ್ನು ಪೈಸೆ ನಿಖರತೆಯಲ್ಲಿ ಪ್ರತ್ಯೇಕವಾಗಿ ನಿರ್ವಹಿಸಿ.',
    connectedTo: ['customer', 'contractor', 'project_manager', 'worker', 'supplier'],
    capabilities: [
      { en: 'Saturday Accounts', kn: 'ಶನಿವಾರ ವ್ಯಾಪಾರ ಲೆಕ್ಕ', to: '/app/contractor/accounts' },
      { en: 'ProfitGuard', kn: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್', to: '/app/contractor/profitguard' },
    ],
    appRoute: '/app/accountant',
  },
  {
    id: 'founder_command',
    code: '08',
    icon: Crown,
    image: '/images/sunlit/site-construction.webp',
    x: 104,
    y: 260,
    enName: 'Founder Command Centre',
    knName: 'ಸ್ಥಾಪಕರ ಕಮಾಂಡ್ ಸೆಂಟರ್',
    enRole: 'Platform Governance & Audit',
    knRole: 'ವೇದಿಕೆ ಆಡಳಿತ ಮತ್ತು ಆಡಿಟ್',
    enSummary:
      'Enforces tenant boundaries, subscription entitlements, immutable audit logs, and time-boxed support access across the Gahariel platform.',
    knSummary: 'ಬಾಡಿಗೆದಾರರ ಗೌಪ್ಯತೆ, ಚಂದಾದಾರಿಕೆ ಹಕ್ಕುಗಳು ಮತ್ತು ಬದಲಾಯಿಸಲಾಗದ ಆಡಿಟ್ ದಾಖಲೆಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ನಿಯಂತ್ರಿಸಿ.',
    connectedTo: ['contractor', 'finance'],
    capabilities: [
      { en: 'Founder Governance', kn: 'ಸ್ಥಾಪಕರ ಆಡಳಿತ', to: '/app' },
      { en: 'Security & Audit', kn: 'ಭದ್ರತೆ ಮತ್ತು ಆಡಿಟ್', to: '/app/security' },
    ],
    appRoute: '/app',
  },
];

export const NETWORK_EDGES: NetworkEdgeSpec[] = [
  // Radial connections to Gahariel Operating Core
  {
    id: 'core-customer',
    from: 'core',
    to: 'customer',
    enFlowLabel: 'Requirements & Approvals',
    knFlowLabel: 'ಅವಶ್ಯಕತೆ ಮತ್ತು ಒಪ್ಪಿಗೆ',
  },
  {
    id: 'core-contractor',
    from: 'core',
    to: 'contractor',
    enFlowLabel: 'Command & VoiceOS',
    knFlowLabel: 'ಕಮಾಂಡ್ ಮತ್ತು ವಾಯ್ಸ್‌ಓಎಸ್',
  },
  {
    id: 'core-pm',
    from: 'core',
    to: 'project_manager',
    enFlowLabel: 'BOQ & Schedule',
    knFlowLabel: 'ಬಿಒಕ್ಯು ಮತ್ತು ವೇಳಾಪಟ್ಟಿ',
  },
  {
    id: 'core-supervisor',
    from: 'core',
    to: 'supervisor',
    enFlowLabel: 'Daily Site Logs',
    knFlowLabel: 'ದೈನಂದಿನ ಸೈಟ್ ದಾಖಲೆ',
  },
  {
    id: 'core-worker',
    from: 'core',
    to: 'worker',
    enFlowLabel: 'Attendance & Wages',
    knFlowLabel: 'ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ',
  },
  {
    id: 'core-supplier',
    from: 'core',
    to: 'supplier',
    enFlowLabel: 'POs & Challans',
    knFlowLabel: 'ಆದೇಶ ಮತ್ತು ಚಲನ್',
  },
  {
    id: 'core-finance',
    from: 'core',
    to: 'finance',
    enFlowLabel: 'Paise Ledger Sync',
    knFlowLabel: 'ಪೈಸೆ ಲೆಡ್ಜರ್ ಸಿಂಕ್',
  },
  {
    id: 'core-founder',
    from: 'core',
    to: 'founder_command',
    enFlowLabel: 'Audit & Entitlements',
    knFlowLabel: 'ಆಡಿಟ್ ಮತ್ತು ಹಕ್ಕುಗಳು',
  },
  // Peer-to-peer ecosystem links
  {
    id: 'customer-contractor',
    from: 'customer',
    to: 'contractor',
    enFlowLabel: 'Brief -> Quotation',
    knFlowLabel: 'ಅವಶ್ಯಕತೆ -> ಕೊಟೇಷನ್',
  },
  {
    id: 'contractor-pm',
    from: 'contractor',
    to: 'project_manager',
    enFlowLabel: 'ScopeLock Baseline',
    knFlowLabel: 'ಸ್ಕೋಪ್‌ಲಾಕ್ ಮೂಲ ಒಪ್ಪಂದ',
  },
  {
    id: 'pm-supervisor',
    from: 'project_manager',
    to: 'supervisor',
    enFlowLabel: 'Execution Milestones',
    knFlowLabel: 'ಕಾರ್ಯಗತ ಹಂತಗಳು',
  },
  {
    id: 'supervisor-worker',
    from: 'supervisor',
    to: 'worker',
    enFlowLabel: 'Shift & Task Allocation',
    knFlowLabel: 'ಶಿಫ್ಟ್ ಮತ್ತು ಕೆಲಸ ಹಂಚಿಕೆ',
  },
  {
    id: 'supervisor-supplier',
    from: 'supervisor',
    to: 'supplier',
    enFlowLabel: 'Site Delivery Check',
    knFlowLabel: 'ಸೈಟ್ ವಿತರಣೆ ಪರಿಶೀಲನೆ',
  },
  {
    id: 'supplier-finance',
    from: 'supplier',
    to: 'finance',
    enFlowLabel: 'Invoice & Credit Settlement',
    knFlowLabel: 'ಬಿಲ್ ಮತ್ತು ಕ್ರೆಡಿಟ್ ಪಾವತಿ',
  },
  {
    id: 'finance-customer',
    from: 'finance',
    to: 'customer',
    enFlowLabel: 'Stage Payment Receipts',
    knFlowLabel: 'ಹಂತವಾರು ಪಾವತಿ ರಸೀದಿ',
  },
];

export const JOURNEY_STAGES: JourneyStageSpec[] = [
  {
    id: 'blueprint',
    storyPhase: 'patient_ground',
    storyPhaseEn: 'Patient Ground',
    storyPhaseKn: 'ದೃಢ ಅಡಿಪಾಯ',
    step: '01',
    icon: FileSignature,
    enTitle: 'Blueprint',
    knTitle: 'ನಕ್ಷೆ',
    enSubtitle: 'Customer Requirement -> Contractor',
    knSubtitle: 'ಗ್ರಾಹಕರ ಅವಶ್ಯಕತೆ -> ಗುತ್ತಿಗೆದಾರರು',
    enDetail:
      'Architectural drawings and homeowner requirements enter the platform cleanly, establishing room dimensions, structural intent, and initial scope.',
    knDetail: 'ಮನೆ ಮಾಲೀಕರ ಅವಶ್ಯಕತೆಗಳು ಮತ್ತು ಕಟ್ಟಡದ ನಕ್ಷೆಯು ವೇದಿಕೆಗೆ ಸೇರಿ, ಆರಂಭಿಕ ವ್ಯಾಪ್ತಿಯನ್ನು ಸ್ಪಷ್ಟಪಡಿಸುತ್ತದೆ.',
    activeParticipants: ['customer', 'contractor', 'project_manager'],
    moduleLabelEn: 'Open Quotations',
    moduleLabelKn: 'ಕೊಟೇಷನ್ ತೆರೆಯಿರಿ',
    route: '/app/contractor/quotes',
    scenario: {
      from: 'customer',
      to: 'contractor',
      enTitle: 'Customer requirement reaches Contractor',
      knTitle: 'ಮನೆ ಮಾಲೀಕರ ಅವಶ್ಯಕತೆ ಗುತ್ತಿಗೆದಾರರಿಗೆ ತಲುಪುತ್ತದೆ',
      enPayload: 'G+2 residential brief · 2,400 sq ft · Bengaluru',
      knPayload: 'G+2 ವಸತಿ ನಕ್ಷೆ · 2,400 ಚ.ಅಡಿ · ಬೆಂಗಳೂರು',
      enOutcome: 'Contractor initiates itemized BOQ draft for review',
      knOutcome: 'ಗುತ್ತಿಗೆದಾರರು ಐಟಂವಾರು ಬಿಒಕ್ಯು ಕರಡು ಸಿದ್ಧಪಡಿಸುತ್ತಾರೆ',
    },
  },
  {
    id: 'planning',
    storyPhase: 'patient_ground',
    storyPhaseEn: 'Patient Ground',
    storyPhaseKn: 'ದೃಢ ಅಡಿಪಾಯ',
    step: '02',
    icon: Compass,
    enTitle: 'Planning',
    knTitle: 'ಯೋಜನೆ',
    enSubtitle: 'BOQ Breakdown & Resource Plan',
    knSubtitle: 'ಬಿಒಕ್ಯು ಮತ್ತು ಸಂಪನ್ಮೂಲ ಯೋಜನೆ',
    enDetail:
      'The Project Manager and Contractor structure stage-wise material quantities, crew trade requirements, and target milestone dates.',
    knDetail:
      'ಯೋಜನಾ ನಿರ್ವಾಹಕರು ಮತ್ತು ಗುತ್ತಿಗೆದಾರರು ಹಂತವಾರು ಸಾಮಗ್ರಿ ಪ್ರಮಾಣ, ಕಾರ್ಮಿಕ ತಂಡ ಮತ್ತು ವೇಳಾಪಟ್ಟಿಯನ್ನು ರೂಪಿಸುತ್ತಾರೆ.',
    activeParticipants: ['contractor', 'project_manager', 'finance'],
    moduleLabelEn: 'Open Project Studio',
    moduleLabelKn: 'ಪ್ರಾಜೆಕ್ಟ್ ಸ್ಟುಡಿಯೋ',
    route: '/app/contractor',
    scenario: {
      from: 'project_manager',
      to: 'finance',
      enTitle: 'Estimated cost baseline separated from actuals',
      knTitle: 'ಅಂದಾಜು ವೆಚ್ಚದ ಮೂಲ ರೇಖೆಯನ್ನು ಪ್ರತ್ಯೇಕಿಸಲಾಗುತ್ತದೆ',
      enPayload: '5 structural stages · Integer paise BOQ estimate',
      knPayload: '5 ನಿರ್ಮಾಣ ಹಂತಗಳು · ನಿಖರ ಪೈಸೆ ಅಂದಾಜು',
      enOutcome: 'ProfitGuard locks estimate baseline without mixing posted expenses',
      knOutcome: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ ಅಂದಾಜನ್ನು ನಿಜವಾದ ಖರ್ಚಿನಿಂದ ಪ್ರತ್ಯೇಕವಾಗಿ ಇಡುತ್ತದೆ',
    },
  },
  {
    id: 'agreement',
    storyPhase: 'structural_frame',
    storyPhaseEn: 'Structural Frame',
    storyPhaseKn: 'ರಚನಾತ್ಮಕ ಚೌಕಟ್ಟು',
    step: '03',
    icon: GitBranch,
    enTitle: 'Agreement',
    knTitle: 'ಒಪ್ಪಂದ',
    enSubtitle: 'SmartContract v1 & ScopeLock',
    knSubtitle: 'ಸ್ಮಾರ್ಟ್ ಕಾಂಟ್ರಾಕ್ಟ್ ಮತ್ತು ಸ್ಕೋಪ್‌ಲಾಕ್',
    enDetail:
      'Agreed terms lock into append-only SmartContract versions. Any subsequent scope addition or omission routes through explicit homeowner approval.',
    knDetail:
      'ಒಪ್ಪಿದ ನಿಯಮಗಳು ಬದಲಾಯಿಸಲಾಗದ ಸ್ಮಾರ್ಟ್ ಕಾಂಟ್ರಾಕ್ಟ್ ಆಗಿ ದಾಖಲಾಗುತ್ತವೆ; ನಂತರದ ಪ್ರತಿ ಬದಲಾವಣೆಗೆ ಗ್ರಾಹಕರ ಒಪ್ಪಿಗೆ ಕಡ್ಡಾಯ.',
    activeParticipants: ['customer', 'contractor', 'project_manager', 'founder_command'],
    moduleLabelEn: 'Open ScopeLock',
    moduleLabelKn: 'ಸ್ಕೋಪ್‌ಲಾಕ್ ತೆರೆಯಿರಿ',
    route: '/app/contractor/scopelock',
    scenario: {
      from: 'contractor',
      to: 'customer',
      enTitle: 'Project scope becomes an append-only agreement',
      knTitle: 'ಯೋಜನೆಯ ವ್ಯಾಪ್ತಿಯು ಅಧಿಕೃತ ಒಪ್ಪಂದವಾಗಿ ಬದಲಾಗುತ್ತದೆ',
      enPayload: 'SmartContract v1 · Milestone schedule & exclusions',
      knPayload: 'ಸ್ಮಾರ್ಟ್ ಕಾಂಟ್ರಾಕ್ಟ್ v1 · ಹಂತಗಳು ಮತ್ತು ನಿಯಮಗಳು',
      enOutcome: 'Customer signs off digitally; change orders require explicit approval',
      knOutcome: 'ಗ್ರಾಹಕರು ಡಿಜಿಟಲ್ ಒಪ್ಪಿಗೆ ನೀಡುತ್ತಾರೆ; ಬದಲಾವಣೆಗಳಿಗೆ ಪ್ರತ್ಯೇಕ ಅನುಮೋದನೆ ಅಗತ್ಯ',
    },
  },
  {
    id: 'procurement',
    storyPhase: 'structural_frame',
    storyPhaseEn: 'Structural Frame',
    storyPhaseKn: 'ರಚನಾತ್ಮಕ ಚೌಕಟ್ಟು',
    step: '04',
    icon: Package,
    enTitle: 'Procurement',
    knTitle: 'ಸಾಮಗ್ರಿ ಖರೀದಿ',
    enSubtitle: 'POs, Suppliers & Site Verification',
    knSubtitle: 'ಖರೀದಿ ಆದೇಶ ಮತ್ತು ವಿತರಣೆ ದೃಢೀಕರಣ',
    enDetail:
      'Purchase orders flow to verified Suppliers; deliveries are checked at the gate by the Site Supervisor before stock enters the site ledger.',
    knDetail:
      'ಖರೀದಿ ಆದೇಶಗಳು ಸಪ್ಲೈಯರ್‌ಗಳಿಗೆ ತಲುಪುತ್ತವೆ; ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರು ಗೇಟ್‌ನಲ್ಲಿ ಸಾಮಗ್ರಿಯನ್ನು ಪರಿಶೀಲಿಸಿ ದಾಖಲಿಸುತ್ತಾರೆ.',
    activeParticipants: ['contractor', 'supervisor', 'supplier', 'finance'],
    moduleLabelEn: 'Open Suppliers',
    moduleLabelKn: 'ಸಪ್ಲೈಯರ್ ವಿಭಾಗ',
    route: '/app/supplier',
    scenario: {
      from: 'supplier',
      to: 'supervisor',
      enTitle: 'Materials coordinated with Suppliers & verified on site',
      knTitle: 'ಸಪ್ಲೈಯರ್‌ಗಳಿಂದ ಸಾಮಗ್ರಿ ಪೂರೈಕೆ ಮತ್ತು ಸೈಟ್ ದೃಢೀಕರಣ',
      enPayload: 'PO #204 · Steel & Cement delivery challan',
      knPayload: 'PO #204 · ಕಬ್ಬಿಣ ಮತ್ತು ಸಿಮೆಂಟ್ ವಿತರಣೆ ಚಲನ್',
      enOutcome: 'Supervisor verifies quantity on site; Finance updates committed PO balance',
      knOutcome: 'ಮೇಲ್ವಿಚಾರಕರು ಪ್ರಮಾಣ ದೃಢೀಕರಿಸುತ್ತಾರೆ; ಹಣಕಾಸು ವಿಭಾಗ ಪಾವತಿ ಬಾಕಿ ನವೀಕರಿಸುತ್ತದೆ',
    },
  },
  {
    id: 'execution',
    storyPhase: 'detail_light',
    storyPhaseEn: 'Detail & Light',
    storyPhaseKn: 'ವಿನ್ಯಾಸ ಮತ್ತು ಬೆಳಕು',
    step: '05',
    icon: HardHat,
    enTitle: 'Site Execution',
    knTitle: 'ಸೈಟ್ ನಿರ್ಮಾಣ',
    enSubtitle: 'Crew, Attendance & Kannada VoiceOS',
    knSubtitle: 'ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಕನ್ನಡ ವಾಯ್ಸ್‌ಓಎಸ್',
    enDetail:
      'Supervisors and Workers coordinate daily tasks, concealed-work photos, and attendance shifts — usable hands-free via Kannada VoiceOS Simple Mode.',
    knDetail:
      'ಮೇಲ್ವಿಚಾರಕರು ಮತ್ತು ಕಾರ್ಮಿಕರು ದೈನಂದಿನ ಕೆಲಸ, ಅಡಗಿದ ಕೆಲಸದ ಫೋಟೋ ಮತ್ತು ಹಾಜರಾತಿಯನ್ನು ಕನ್ನಡ ವಾಯ್ಸ್‌ಓಎಸ್ ಮೂಲಕ ದಾಖಲಿಸುತ್ತಾರೆ.',
    activeParticipants: ['contractor', 'supervisor', 'worker'],
    moduleLabelEn: 'Open Labour & Attendance',
    moduleLabelKn: 'ಹಾಜರಾತಿ ತೆರೆಯಿರಿ',
    route: '/app/contractor/labour',
    scenario: {
      from: 'supervisor',
      to: 'worker',
      enTitle: 'Attendance and daily progress recorded on site',
      knTitle: 'ದೈನಂದಿನ ಹಾಜರಾತಿ ಮತ್ತು ಸೈಟ್ ಪ್ರಗತಿ ದಾಖಲಾಗುತ್ತದೆ',
      enPayload: 'Morning crew shift · Slab shuttering inspection log',
      knPayload: 'ಬೆಳಗಿನ ಶಿಫ್ಟ್ ಹಾಜರಾತಿ · ಸ್ಲ್ಯಾಬ್ ಶಟರಿಂಗ್ ಪರಿಶೀಲನೆ',
      enOutcome: 'Immutable attendance wage snapshot & timestamped progress saved',
      knOutcome: 'ನಿಖರ ಕೂಲಿ ಲೆಕ್ಕದ ಹಾಜರಾತಿ ಮತ್ತು ಸಮಯ-ಮುದ್ರಿತ ಪ್ರಗತಿ ಉಳಿಸಲಾಗುತ್ತದೆ',
    },
  },
  {
    id: 'financial_control',
    storyPhase: 'detail_light',
    storyPhaseEn: 'Detail & Light',
    storyPhaseKn: 'ವಿನ್ಯಾಸ ಮತ್ತು ಬೆಳಕು',
    step: '06',
    icon: IndianRupee,
    enTitle: 'Financial Control',
    knTitle: 'ಹಣಕಾಸು ನಿಯಂತ್ರಣ',
    enSubtitle: 'Saturday Accounts & Margin Clarity',
    knSubtitle: 'ಶನಿವಾರ ವ್ಯಾಪಾರ ಲೆಕ್ಕ ಮತ್ತು ನಿಖರತೆ',
    enDetail:
      'Every wage payout, supplier settlement, and customer receipt posts in integer paise so weekly Saturday Accounts close with zero guesswork.',
    knDetail:
      'ಪ್ರತಿ ಕೂಲಿ ಪಾವತಿ, ಸಪ್ಲೈಯರ್ ಬಿಲ್ ಮತ್ತು ಗ್ರಾಹಕ ಪಾವತಿ ಪೈಸೆ ನಿಖರತೆಯಲ್ಲಿ ದಾಖಲಾಗಿ ಶನಿವಾರದ ಲೆಕ್ಕ ಸ್ಪಷ್ಟವಾಗಿ ಮುಗಿಯುತ್ತದೆ.',
    activeParticipants: ['contractor', 'finance', 'supplier', 'worker'],
    moduleLabelEn: 'Open Saturday Accounts',
    moduleLabelKn: 'ಶನಿವಾರ ಲೆಕ್ಕ ತೆರೆಯಿರಿ',
    route: '/app/contractor/accounts',
    scenario: {
      from: 'finance',
      to: 'contractor',
      enTitle: 'Financial transactions tracked in Saturday Accounts',
      knTitle: 'ಶನಿವಾರ ವ್ಯಾಪಾರ ಲೆಕ್ಕದಲ್ಲಿ ಹಣಕಾಸು ವಹಿವಾಟು ಟ್ರ್ಯಾಕ್ ಆಗುತ್ತದೆ',
      enPayload: 'Weekly wage outflow + Supplier credit + Stage receipt',
      knPayload: 'ವಾರದ ಕೂಲಿ ಖರ್ಚು + ಸಪ್ಲೈಯರ್ ಪಾವತಿ + ಗ್ರಾಹಕ ಸ್ವೀಕೃತಿ',
      enOutcome: 'ProfitGuard compares actual cashflow against estimated BOQ cleanly',
      knOutcome: 'ಪ್ರಾಫಿಟ್‌ಗಾರ್ಡ್ ನಿಜವಾದ ನಗದು ಹರಿವನ್ನು ಅಂದಾಜಿನೊಂದಿಗೆ ಹೋಲಿಸುತ್ತದೆ',
    },
  },
  {
    id: 'handover',
    storyPhase: 'handover',
    storyPhaseEn: 'BuildingLife Handover',
    storyPhaseKn: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಹಸ್ತಾಂತರ',
    step: '07',
    icon: Building2,
    enTitle: 'Handover',
    knTitle: 'ಹಸ್ತಾಂತರ',
    enSubtitle: 'BuildingLife Passport & Sign-off',
    knSubtitle: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಮತ್ತು ಒಪ್ಪಿಗೆ',
    enDetail:
      'Concealed-work records, warranty certificates, and final handover acknowledgement unite into a permanent BuildingLife Passport for the homeowner.',
    knDetail:
      'ಅಡಗಿದ ಕೆಲಸದ ದಾಖಲೆಗಳು, ವಾರಂಟಿ ಪತ್ರಗಳು ಮತ್ತು ಅಂತಿಮ ಹಸ್ತಾಂತರ ಒಪ್ಪಿಗೆ ಮನೆ ಮಾಲೀಕರಿಗೆ ಶಾಶ್ವತ ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಆಗಿ ಸಿಗುತ್ತದೆ.',
    activeParticipants: ['customer', 'contractor', 'supervisor', 'founder_command'],
    moduleLabelEn: 'Open BuildingLife',
    moduleLabelKn: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್',
    route: '/app/customer',
    scenario: {
      from: 'contractor',
      to: 'customer',
      enTitle: 'Completed project presented to the Customer',
      knTitle: 'ಪೂರ್ಣಗೊಂಡ ಯೋಜನೆಯನ್ನು ಗ್ರಾಹಕರಿಗೆ ಹಸ್ತಾಂತರಿಸಲಾಗುತ್ತದೆ',
      enPayload: 'Concealed-work archive + Final handover dossier',
      knPayload: 'ಅಡಗಿದ ಕೆಲಸದ ದಾಖಲೆಗಳು + ಅಂತಿಮ ಹಸ್ತಾಂತರ ಕಡತ',
      enOutcome: 'Customer acknowledges handover; BuildingLife Passport stays preserved',
      knOutcome: 'ಗ್ರಾಹಕರು ಹಸ್ತಾಂತರವನ್ನು ದೃಢೀಕರಿಸುತ್ತಾರೆ; ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಸುರಕ್ಷಿತವಾಗಿರುತ್ತದೆ',
    },
  },
];

export function resolveDestination(route: string, authenticated: boolean): string {
  if (authenticated) return route;
  return route.includes('customer') ? '/register' : '/login';
}

export function getParticipantById(id: EcosystemParticipantId): ParticipantNodeSpec {
  return PARTICIPANT_NODES.find((node) => node.id === id) ?? PARTICIPANT_NODES[0]!;
}

export function getLocalizedText(locale: Locale, en: string, kn: string): string {
  return locale === 'kn' ? kn : en;
}

export { Briefcase };
