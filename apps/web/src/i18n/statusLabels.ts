import type { Locale } from '@nirmaan/schemas';
import type { StatusTone } from '@nirmaan/ui';

interface HumanStatus {
  label: string;
  tone: StatusTone;
}

const STATUS_LABELS: Record<string, { en: HumanStatus; kn: HumanStatus }> = {
  planning: {
    en: { label: 'Planning in progress', tone: 'bronze' },
    kn: { label: 'ಯೋಜನೆ ಸಿದ್ಧವಾಗುತ್ತಿದೆ', tone: 'bronze' },
  },
  active: {
    en: { label: 'Active on site', tone: 'verified' },
    kn: { label: 'ಸಕ್ರಿಯವಾಗಿದೆ', tone: 'verified' },
  },
  paused: {
    en: { label: 'Temporarily paused', tone: 'attention' },
    kn: { label: 'ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಲ್ಲಿಸಲಾಗಿದೆ', tone: 'attention' },
  },
  handover: {
    en: { label: 'Ready for handover', tone: 'verified' },
    kn: { label: 'ಹಸ್ತಾಂತರಕ್ಕೆ ಸಿದ್ಧ', tone: 'verified' },
  },
  completed: {
    en: { label: 'Completed', tone: 'verified' },
    kn: { label: 'ಪೂರ್ಣಗೊಂಡಿದೆ', tone: 'verified' },
  },
  terminated: {
    en: { label: 'Closed', tone: 'critical' },
    kn: { label: 'ಮುಕ್ತಾಯವಾಗಿದೆ', tone: 'critical' },
  },
  draft: {
    en: { label: 'Draft prepared', tone: 'neutral' },
    kn: { label: 'ಕರಡು ಸಿದ್ಧವಾಗಿದೆ', tone: 'neutral' },
  },
  submitted: {
    en: { label: 'Sent for review', tone: 'bronze' },
    kn: { label: 'ಪರಿಶೀಲನೆಗೆ ಕಳುಹಿಸಲಾಗಿದೆ', tone: 'bronze' },
  },
  under_review: {
    en: { label: 'Under review', tone: 'bronze' },
    kn: { label: 'ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ', tone: 'bronze' },
  },
  clarification_requested: {
    en: { label: 'Question raised', tone: 'attention' },
    kn: { label: 'ಸ್ಪಷ್ಟನೆ ಕೇಳಲಾಗಿದೆ', tone: 'attention' },
  },
  contractor_approved: {
    en: { label: 'Awaiting customer approval', tone: 'bronze' },
    kn: { label: 'ಮನೆ ಮಾಲೀಕರ ಒಪ್ಪಿಗೆಗೆ ಬಾಕಿ', tone: 'bronze' },
  },
  customer_approved: {
    en: { label: 'Approved by homeowner', tone: 'verified' },
    kn: { label: 'ಮನೆ ಮಾಲೀಕರು ಒಪ್ಪಿದ್ದಾರೆ', tone: 'verified' },
  },
  implemented: {
    en: { label: 'Work change completed', tone: 'verified' },
    kn: { label: 'ಕೆಲಸದ ಬದಲಾವಣೆ ಪೂರ್ಣ', tone: 'verified' },
  },
  rejected: {
    en: { label: 'Declined', tone: 'critical' },
    kn: { label: 'ನಿರಾಕರಿಸಲಾಗಿದೆ', tone: 'critical' },
  },
  withdrawn: {
    en: { label: 'Withdrawn', tone: 'neutral' },
    kn: { label: 'ಹಿಂಪಡೆಯಲಾಗಿದೆ', tone: 'neutral' },
  },
  disputed: {
    en: { label: 'Needs discussion', tone: 'critical' },
    kn: { label: 'ಚರ್ಚೆ ಅಗತ್ಯವಿದೆ', tone: 'critical' },
  },
  superseded: {
    en: { label: 'Replaced by newer terms', tone: 'neutral' },
    kn: { label: 'ಹೊಸ ನಿಯಮಗಳಿಂದ ಬದಲಾಗಿದೆ', tone: 'neutral' },
  },
  pending: {
    en: { label: 'Awaiting response', tone: 'bronze' },
    kn: { label: 'ಸ್ವೀಕಾರಕ್ಕೆ ಬಾಕಿ', tone: 'bronze' },
  },
  accepted: {
    en: { label: 'Joined', tone: 'verified' },
    kn: { label: 'ಸೇರಿಕೊಂಡಿದ್ದಾರೆ', tone: 'verified' },
  },
  revoked: {
    en: { label: 'Cancelled', tone: 'critical' },
    kn: { label: 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ', tone: 'critical' },
  },
  suspended: {
    en: { label: 'Temporarily paused', tone: 'critical' },
    kn: { label: 'ಸ್ಥಗಿತಗೊಳಿಸಲಾಗಿದೆ', tone: 'critical' },
  },
  locked: {
    en: { label: 'Temporarily locked', tone: 'critical' },
    kn: { label: 'ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಾಕ್ ಆಗಿದೆ', tone: 'critical' },
  },
  disabled: {
    en: { label: 'Disabled', tone: 'critical' },
    kn: { label: 'ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ', tone: 'critical' },
  },
};

export function humanizeStatus(rawStatus: string, locale: Locale): HumanStatus {
  const entry = STATUS_LABELS[rawStatus];
  if (entry) {
    return entry[locale];
  }
  return {
    label: rawStatus.replace(/_/g, ' '),
    tone: 'neutral',
  };
}

const ROLE_LABELS: Record<string, { en: string; kn: string }> = {
  contractor_owner: { en: 'Owner', kn: 'ಮಾಲೀಕರು' },
  contractor_manager: { en: 'Manager', kn: 'ವ್ಯವಸ್ಥಾಪಕರು' },
  customer: { en: 'Homeowner', kn: 'ಮನೆ ಮಾಲೀಕ' },
  worker_subcontractor: { en: 'Site Worker', kn: 'ಕಾರ್ಮಿಕ' },
  supervisor_engineer: { en: 'Site Engineer', kn: 'ಎಂಜಿನಿಯರ್' },
  supplier: { en: 'Supplier', kn: 'ಪೂರೈಕೆದಾರ' },
  accountant: { en: 'Accountant', kn: 'ಲೆಕ್ಕಪತ್ರಗಾರ' },
  platform_admin: { en: 'Founder Governance', kn: 'ಸ್ಥಾಪಕ ಆಡಳಿತ' },
};

export function humanizeRole(roleCode: string, locale: Locale): string {
  return ROLE_LABELS[roleCode]?.[locale] ?? roleCode.replace(/_/g, ' ');
}
