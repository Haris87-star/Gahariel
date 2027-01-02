import type { Locale } from '@gahariel/schemas';
import type { StatusTone } from '@gahariel/ui';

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
  sent: {
    en: { label: 'Issued to client', tone: 'bronze' },
    kn: { label: 'ಗ್ರಾಹಕರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ', tone: 'bronze' },
  },
  issued: {
    en: { label: 'Issued agreement', tone: 'bronze' },
    kn: { label: 'ನೀಡಲಾದ ಒಪ್ಪಂದ', tone: 'bronze' },
  },
  accepted_in_app: {
    en: { label: 'Accepted in app', tone: 'verified' },
    kn: { label: 'ಆ್ಯಪ್‌ನಲ್ಲಿ ಒಪ್ಪಲಾಗಿದೆ', tone: 'verified' },
  },
  externally_agreed: {
    en: { label: 'Externally agreed (recorded)', tone: 'verified' },
    kn: { label: 'ಹೊರಗೆ ಒಪ್ಪಂದ ದಾಖಲಾಗಿದೆ', tone: 'verified' },
  },
  paid: {
    en: { label: 'Paid', tone: 'verified' },
    kn: { label: 'ಪಾವತಿಸಲಾಗಿದೆ', tone: 'verified' },
  },
  unpaid_liability: {
    en: { label: 'Unpaid / Credit due', tone: 'attention' },
    kn: { label: 'ಬಾಕಿ ಇದೆ', tone: 'attention' },
  },
  confirmed: {
    en: { label: 'Confirmed', tone: 'verified' },
    kn: { label: 'ದೃಢೀಕರಿಸಲಾಗಿದೆ', tone: 'verified' },
  },
  reversed: {
    en: { label: 'Reversed', tone: 'critical' },
    kn: { label: 'ರದ್ದುಪಡಿಸಲಾಗಿದೆ', tone: 'critical' },
  },
  archived: {
    en: { label: 'Archived', tone: 'neutral' },
    kn: { label: 'ಸಂಗ್ರಹಿಸಲಾಗಿದೆ', tone: 'neutral' },
  },
  in_progress: {
    en: { label: 'In progress', tone: 'bronze' },
    kn: { label: 'ಪ್ರಗತಿಯಲ್ಲಿದೆ', tone: 'bronze' },
  },
  present: {
    en: { label: 'Present (Full day)', tone: 'verified' },
    kn: { label: 'ಹಾಜರು (ಪೂರ್ಣ ದಿನ)', tone: 'verified' },
  },
  half_day: {
    en: { label: 'Half day', tone: 'attention' },
    kn: { label: 'ಅರ್ಧ ದಿನ', tone: 'attention' },
  },
  absent: {
    en: { label: 'Absent', tone: 'neutral' },
    kn: { label: 'ಗೈರು', tone: 'neutral' },
  },
  ok: {
    en: { label: 'Healthy', tone: 'verified' },
    kn: { label: 'ಸರಿಯಾಗಿದೆ', tone: 'verified' },
  },
  degraded: {
    en: { label: 'Needs attention', tone: 'attention' },
    kn: { label: 'ಗಮನ ಅಗತ್ಯವಿದೆ', tone: 'attention' },
  },
  deferred: {
    en: { label: 'Deferred (Local only)', tone: 'attention' },
    kn: { label: 'ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ (ಫೋನ್‌ನಲ್ಲಿ ಮಾತ್ರ)', tone: 'attention' },
  },
  scopelock_credit: {
    en: { label: 'Work change credit', tone: 'bronze' },
    kn: { label: 'ಕೆಲಸ ಕಡಿತ ಜಮಾ', tone: 'bronze' },
  },
  customer_payment: {
    en: { label: 'Customer receipt', tone: 'verified' },
    kn: { label: 'ಗ್ರಾಹಕರ ಪಾವತಿ', tone: 'verified' },
  },
  customer_refund: {
    en: { label: 'Refund paid', tone: 'critical' },
    kn: { label: 'ಮರುಪಾವತಿ ಮಾಡಲಾಗಿದೆ', tone: 'critical' },
  },
  open: {
    en: { label: 'Open commitment', tone: 'bronze' },
    kn: { label: 'ತೆರೆದ ಬದ್ಧತೆ', tone: 'bronze' },
  },
  partially_incurred: {
    en: { label: 'Partially incurred', tone: 'attention' },
    kn: { label: 'ಭಾಗಶಃ ಖರ್ಚಾಗಿದೆ', tone: 'attention' },
  },
  fully_incurred: {
    en: { label: 'Fully incurred', tone: 'verified' },
    kn: { label: 'ಸಂಪೂರ್ಣ ಖರ್ಚಾಗಿದೆ', tone: 'verified' },
  },
  cancelled: {
    en: { label: 'Cancelled', tone: 'neutral' },
    kn: { label: 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ', tone: 'neutral' },
  },
  estimated: {
    en: { label: 'Estimated recovery', tone: 'attention' },
    kn: { label: 'ಅಂದಾಜು ಮರುಪಡೆಯುವಿಕೆ', tone: 'attention' },
  },
  verified: {
    en: { label: 'Verified recovery', tone: 'verified' },
    kn: { label: 'ದೃಢೀಕೃತ ಮರುಪಡೆಯುವಿಕೆ', tone: 'verified' },
  },
  credited: {
    en: { label: 'Credited', tone: 'verified' },
    kn: { label: 'ಜಮಾ ಆಗಿದೆ', tone: 'verified' },
  },
  published: {
    en: { label: 'Published to homeowner', tone: 'verified' },
    kn: { label: 'ಮನೆ ಮಾಲೀಕರಿಗೆ ಪ್ರಕಟಿಸಲಾಗಿದೆ', tone: 'verified' },
  },
  corrected: {
    en: { label: 'Corrected update', tone: 'attention' },
    kn: { label: 'ತಿದ್ದಲಾದ ವರದಿ', tone: 'attention' },
  },
  partially_paid: {
    en: { label: 'Partially settled', tone: 'attention' },
    kn: { label: 'ಭಾಗಶಃ ಪಾವತಿ', tone: 'attention' },
  },
  void: {
    en: { label: 'Cancelled request', tone: 'neutral' },
    kn: { label: 'ರದ್ದಾದ ವಿನಂತಿ', tone: 'neutral' },
  },
  new: {
    en: { label: 'New enquiry', tone: 'bronze' },
    kn: { label: 'ಹೊಸ ವಿಚಾರಣೆ', tone: 'bronze' },
  },
  contacted: {
    en: { label: 'Contacted', tone: 'attention' },
    kn: { label: 'ಸಂಪರ್ಕಿಸಲಾಗಿದೆ', tone: 'attention' },
  },
  under_discussion: {
    en: { label: 'Under discussion', tone: 'bronze' },
    kn: { label: 'ಚರ್ಚೆಯಲ್ಲಿದೆ', tone: 'bronze' },
  },
  quoted: {
    en: { label: 'Quotation prepared', tone: 'bronze' },
    kn: { label: 'ಕೊಟೇಷನ್ ಸಿದ್ಧವಾಗಿದೆ', tone: 'bronze' },
  },
  converted: {
    en: { label: 'Converted to project', tone: 'verified' },
    kn: { label: 'ಯೋಜನೆಯಾಗಿ ಬದಲಾಗಿದೆ', tone: 'verified' },
  },
  closed_unsuccessful: {
    en: { label: 'Closed', tone: 'neutral' },
    kn: { label: 'ಮುಕ್ತಾಯ', tone: 'neutral' },
  },
  spam: {
    en: { label: 'Marked as spam', tone: 'critical' },
    kn: { label: 'ಸ್ಪ್ಯಾಮ್ ಗುರುತು', tone: 'critical' },
  },
  prepared: {
    en: { label: 'Prepared for review', tone: 'bronze' },
    kn: { label: 'ಸಿದ್ಧಪಡಿಸಲಾಗಿದೆ', tone: 'bronze' },
  },
  shortlisted: {
    en: { label: 'Shortlisted', tone: 'bronze' },
    kn: { label: 'ಆಯ್ಕೆಪಟ್ಟಿಯಲ್ಲಿದೆ', tone: 'bronze' },
  },
  negotiation: {
    en: { label: 'In negotiation', tone: 'attention' },
    kn: { label: 'ಮಾತುಕತೆ ಹಂತದಲ್ಲಿದೆ', tone: 'attention' },
  },
  won: {
    en: { label: 'Bid won', tone: 'verified' },
    kn: { label: 'ಬಿಡ್ ಗೆದ್ದಿದೆ', tone: 'verified' },
  },
  unsuccessful: {
    en: { label: 'Unsuccessful', tone: 'neutral' },
    kn: { label: 'ಆಯ್ಕೆಯಾಗಲಿಲ್ಲ', tone: 'neutral' },
  },
  expired: {
    en: { label: 'Expired', tone: 'neutral' },
    kn: { label: 'ಅವಧಿ ಮುಗಿದಿದೆ', tone: 'neutral' },
  },
  contractor_reported: {
    en: { label: 'Contractor-reported', tone: 'neutral' },
    kn: { label: 'ಗುತ್ತಿಗೆದಾರರು ವರದಿ ಮಾಡಿದ್ದು', tone: 'neutral' },
  },
  supervisor_verified: {
    en: { label: 'Supervisor-verified', tone: 'verified' },
    kn: { label: 'ಎಂಜಿನಿಯರ್ ದೃಢೀಕರಿಸಿದ್ದು', tone: 'verified' },
  },
  nirmaan_recorded: {
    en: { label: 'Recorded on Gahariel', tone: 'verified' },
    kn: { label: 'ಗಹಾರಿಯೆಲ್‌ನಲ್ಲಿ ದಾಖಲಾಗಿದೆ', tone: 'verified' },
  },
  ongoing: {
    en: { label: 'Ongoing site work', tone: 'bronze' },
    kn: { label: 'ನಡೆಯುತ್ತಿರುವ ಕೆಲಸ', tone: 'bronze' },
  },
  scheduled: {
    en: { label: 'Scheduled', tone: 'bronze' },
    kn: { label: 'ನಿಗದಿಯಾಗಿದೆ', tone: 'bronze' },
  },
  transferred: {
    en: { label: 'Transferred', tone: 'neutral' },
    kn: { label: 'ಬೇರೆ ಸೈಟ್‌ಗೆ ವರ್ಗಾವಣೆ', tone: 'neutral' },
  },
  replaced: {
    en: { label: 'Replaced', tone: 'neutral' },
    kn: { label: 'ಬದಲಿಸಲಾಗಿದೆ', tone: 'neutral' },
  },
  awaiting: {
    en: { label: 'Awaiting worker confirmation', tone: 'bronze' },
    kn: { label: 'ಕಾರ್ಮಿಕರ ದೃಢೀಕರಣಕ್ಕೆ ಬಾಕಿ', tone: 'bronze' },
  },
  acknowledged: {
    en: { label: 'Confirmed by worker', tone: 'verified' },
    kn: { label: 'ಕಾರ್ಮಿಕರು ಒಪ್ಪಿದ್ದಾರೆ', tone: 'verified' },
  },
  declined: {
    en: { label: 'Declined by worker', tone: 'critical' },
    kn: { label: 'ಕಾರ್ಮಿಕರು ನಿರಾಕರಿಸಿದ್ದಾರೆ', tone: 'critical' },
  },
  not_applicable: {
    en: { label: 'Direct crew', tone: 'neutral' },
    kn: { label: 'ನೇರ ತಂಡ', tone: 'neutral' },
  },
  unpaid: {
    en: { label: 'Unpaid leave', tone: 'neutral' },
    kn: { label: 'ವೇತನ ರಹಿತ ರಜೆ', tone: 'neutral' },
  },
  paid_configured: {
    en: { label: 'Paid (Configured)', tone: 'verified' },
    kn: { label: 'ವೇತನ ಸಹಿತ (ನಿಗದಿತ)', tone: 'verified' },
  },
  supplier_reported: {
    en: { label: 'Supplier dispatched', tone: 'attention' },
    kn: { label: 'ಪೂರೈಕೆದಾರರಿಂದ ರವಾನೆ', tone: 'attention' },
  },
  in_transit: {
    en: { label: 'In transit', tone: 'bronze' },
    kn: { label: 'ಸಾಗಣೆಯಲ್ಲಿದೆ', tone: 'bronze' },
  },
  partially_delivered: {
    en: { label: 'Partially received', tone: 'attention' },
    kn: { label: 'ಭಾಗಶಃ ಸ್ವೀಕರಿಸಲಾಗಿದೆ', tone: 'attention' },
  },
  delivered: {
    en: { label: 'Fully delivered', tone: 'verified' },
    kn: { label: 'ಪೂರ್ಣವಾಗಿ ತಲುಪಿದೆ', tone: 'verified' },
  },
  verified_received: {
    en: { label: 'Verified on site', tone: 'verified' },
    kn: { label: 'ಸೈಟ್‌ನಲ್ಲಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ', tone: 'verified' },
  },
  daily_wage: {
    en: { label: 'Daily wage', tone: 'neutral' },
    kn: { label: 'ದಿನಗೂಲಿ', tone: 'neutral' },
  },
  measured_piecework: {
    en: { label: 'Piecework', tone: 'bronze' },
    kn: { label: 'ಅಳತೆ ಕೆಲಸ', tone: 'bronze' },
  },
  trade_specialist: {
    en: { label: 'Trade specialist', tone: 'bronze' },
    kn: { label: 'ತಜ್ಞ ಕೆಲಸಗಾರ', tone: 'bronze' },
  },
  subcontractor: {
    en: { label: 'Subcontractor', tone: 'bronze' },
    kn: { label: 'ಉಪ-ಗುತ್ತಿಗೆದಾರ', tone: 'bronze' },
  },
  morning: {
    en: { label: 'Morning shift', tone: 'bronze' },
    kn: { label: 'ಬೆಳಗಿನ ಶಿಫ್ಟ್', tone: 'bronze' },
  },
  evening: {
    en: { label: 'Evening shift', tone: 'bronze' },
    kn: { label: 'ಸಂಜೆಯ ಶಿಫ್ಟ್', tone: 'bronze' },
  },
  night: {
    en: { label: 'Night shift', tone: 'attention' },
    kn: { label: 'ರಾತ್ರಿ ಶಿಫ್ಟ್', tone: 'attention' },
  },
  overnight: {
    en: { label: 'Overnight shift', tone: 'attention' },
    kn: { label: 'ಇಡೀ ರಾತ್ರಿ ಶಿಫ್ಟ್', tone: 'attention' },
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
  contractor_manager: { en: 'Operations Manager', kn: 'ಕಾರ್ಯಾಚರಣೆ ವ್ಯವಸ್ಥಾಪಕ' },
  customer: { en: 'Homeowner', kn: 'ಮನೆ ಮಾಲೀಕ' },
  worker_subcontractor: { en: 'Site Worker', kn: 'ಕಾರ್ಮಿಕ' },
  supervisor_engineer: { en: 'Site Supervisor', kn: 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕ' },
  supplier: { en: 'Supplier', kn: 'ಪೂರೈಕೆದಾರ' },
  accountant: { en: 'Accountant', kn: 'ಲೆಕ್ಕಪತ್ರಗಾರ' },
  platform_admin: { en: 'Founder Governance', kn: 'ಸ್ಥಾಪಕ ಆಡಳಿತ' },
};

export function humanizeRole(roleCode: string, locale: Locale): string {
  return ROLE_LABELS[roleCode]?.[locale] ?? roleCode.replace(/_/g, ' ');
}
