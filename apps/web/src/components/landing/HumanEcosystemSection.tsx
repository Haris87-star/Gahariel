import { useState } from 'react';
import { usePreferences } from '../../state/PreferencesContext.js';
import { Reveal } from './Reveal.js';

const COPY = {
  en: {
    kicker: '8-Person Human Ecosystem',
    title: 'One site. Eight clear boundaries.',
    lead: 'Pick a role. This is the morning view each person actually gets — and the line Gahariel never crosses.',
    boundary: 'DATA VISIBILITY BOUNDARY',
    time: 'Tuesday · 9:42 AM',
  },
  kn: {
    kicker: '8 ಜನರ ಮಾನವ ವ್ಯವಸ್ಥೆ',
    title: 'ಒಂದು ಸೈಟ್. ಎಂಟು ಸ್ಪಷ್ಟ ಗಡಿಗಳು.',
    lead: 'ಯಾವುದೇ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ. ಪ್ರತಿಯೊಬ್ಬರೂ ಬೆಳಿಗ್ಗೆ ನಿಜವಾಗಿಯೂ ನೋಡುವ ಪರದೆ ಇದು — ಮತ್ತು ಗಹಾರಿಯೆಲ್ ಎಂದಿಗೂ ದಾಟದ ರೇಖೆ.',
    boundary: 'DATA VISIBILITY BOUNDARY',
    time: 'Tuesday · 9:42 AM',
  },
} as const;

const ROLES = [
  {
    name: 'Homeowner',
    badge: 'Clarity Portal · EN / ಕನ್ನಡ',
    desc: 'Follows milestone progress, reviews geo-stamped material photos, and approves ScopeLock upgrades without phone chaos.',
    flow: 'Sees milestones, verified photos, and ScopeLock deltas. Contractor supplier rates remain strictly hidden.',
    privacy: 'Margins hidden',
    heading: 'Good morning, Ananya',
    cards: [
      ['Verandah Granite Upgrade (v1.2)', 'Ready for your sign-off · +₹1,42,000'],
      ['Roof & Tile Milestone', '6 site photos verified by Supervisor Ramesh'],
    ],
  },
  {
    name: 'Contractor',
    badge: 'Business OS · Private Margins',
    desc: 'Runs multiple residential builds calmly—protecting trade discounts, tracking Saturday crew payouts, and locking scope early.',
    flow: 'Full access to supplier trade rates, crew advances, and live net project margin.',
    privacy: 'Private ledger',
    heading: '3 Active Bengaluru Builds',
    cards: [
      ['Courtyard Estate Net Margin', '17.8% healthy · ₹0 unapproved extras'],
      ['Saturday Crew Settlement', '₹42,600 ready for 14 workers'],
    ],
  },
  {
    name: 'Project Manager',
    badge: 'Schedule & BOQ Control',
    desc: 'Coordinates drawings, BOQ quantities, and milestone handoffs between the architect, site supervisor, and suppliers.',
    flow: 'Tracks schedule slippage, BOQ variance, and snag clearances across all 4 levels.',
    privacy: 'Operations & BOQ',
    heading: 'Schedule & Snag Tracker',
    cards: [
      ['Level 03 Brick Verandah', 'On schedule · 0 open snags'],
      ['Plunge Pool Waterproofing', 'Passed 48-hour ponding test'],
    ],
  },
  {
    name: 'Site Supervisor',
    badge: 'VoiceOS · Offline First',
    desc: 'Speaks naturally in Kannada or English at the plot gate to log hazri, cement bags, and sand loads in 10 seconds — no typing.',
    flow: 'Logs site deliveries and crew muster even at 0 bars. Cannot view contractor profit margins.',
    privacy: 'Site operations',
    heading: 'ನಮಸ್ಕಾರ ರಮೇಶ್ · East Gate',
    cards: [
      ['VoiceOS Ready (ಕನ್ನಡ)', 'Tap mic to log cement, steel, or attendance'],
      ['Morning Crew Present', '6 Masons · 4 Helpers · 2 Plumbers'],
    ],
  },
  {
    name: 'Accountant',
    badge: 'Exact Paise Ledger',
    desc: 'Reconciles supplier GST bills, retention amounts, and Saturday crew wages with zero floating-point rounding drift.',
    flow: 'Receives pre-categorized photo challans and approved ScopeLock totals in integer paise.',
    privacy: 'Financial audit',
    heading: 'Weekly Reconciliation',
    cards: [
      ['Pending Supplier Challans', '4 matched · 0 rate discrepancies'],
      ['Saturday Accounts Batch', '₹42,600.00 balanced to exact paise'],
    ],
  },
  {
    name: 'Crew & Masons',
    badge: 'Kannada Wage Clarity',
    desc: 'Sees daily shift confirmations in simple Kannada so Saturday evening UPI payouts are predictable and dispute-free.',
    flow: 'Sees only personal verified shifts, advances, and upcoming Saturday payout.',
    privacy: 'Personal wages',
    heading: 'ನಿಮ್ಮ ಈ ವಾರದ ಹಾಜರಾತಿ',
    cards: [
      ['Confirmed Shifts', '5.5 Days verified · ₹4,950 earned'],
      ['Saturday UPI Payout', 'Scheduled Saturday 6:00 PM'],
    ],
  },
  {
    name: 'Material Suppliers',
    badge: 'Geo-Stamped Challans',
    desc: 'Receives instant digital proof of delivery at the plot gate so GST invoices match cleanly and settle faster.',
    flow: 'Sees only own purchase orders, gate-verified challans, and invoice payment status.',
    privacy: 'Own deliveries',
    heading: 'Sri Balaji Traders',
    cards: [
      ['Challan #418 · 20 Bags UltraTech', 'Verified at Bidarahalli gate · ₹7,900.00'],
      ['Invoice Settlement', 'Matched & scheduled for Friday'],
    ],
  },
  {
    name: 'Founder Command Centre',
    badge: 'Passkey Governance',
    desc: 'Monitors platform health, Edge D1 ledger integrity, and reliability across every active residential build.',
    flow: 'Hardware passkey-protected system status, audit logs, and zero-drift verification.',
    privacy: 'Platform governance',
    heading: 'Founder Command Centre',
    cards: [
      ['System Health Check', 'All Edge D1 ledgers healthy · 0 paise drift'],
      ['Active Sites Today', '14 Residential Builds · 99.98% Sync'],
    ],
  },
] as const;

export function HumanEcosystemSection() {
  const { locale } = usePreferences();
  const copy = COPY[locale];
  const [activeRole, setActiveRole] = useState(0);
  const role = ROLES[activeRole] ?? ROLES[0]!;

  return (
    <section id="stakeholders" className="section-band">
      <div className="container">
        <Reveal>
          <div className="sec-eyebrow">{copy.kicker}</div>
          <h2 className="sec-title serif">{copy.title}</h2>
          <p className="sec-lead">{copy.lead}</p>
        </Reveal>

        <Reveal>
          <div className="role-rail liquid-glass" role="tablist" aria-label="8 Site Roles">
            {ROLES.map((item, index) => (
              <button
                key={item.name}
                className={`role-pill ${activeRole === index ? 'active' : ''}`}
                type="button"
                role="tab"
                aria-selected={activeRole === index}
                onClick={() => setActiveRole(index)}
              >
                {item.name}
              </button>
            ))}
          </div>
        </Reveal>

        <Reveal>
          <div className="role-showcase">
            <div>
              <span className="badge-sage" style={{ marginBottom: 10 }}>
                {role.badge}
              </span>
              <h3 className="serif role-name">{role.name}</h3>
              <p className="role-desc">{role.desc}</p>
              <div className="role-flow-box">
                <div className="role-flow-tag">{copy.boundary}</div>
                <div className="role-flow">{role.flow}</div>
              </div>
            </div>

            <div className="device-frame liquid-glass-strong">
              <div className="device-bar">
                <span style={{ fontWeight: 600 }}>{copy.time}</span>
                <span>{role.privacy}</span>
              </div>
              <div className="device-heading">{role.heading}</div>
              <div className="device-cards">
                {role.cards.map(([title, sub]) => (
                  <div className="device-card" key={title}>
                    <div className="device-card-title">{title}</div>
                    <div className="device-card-sub">{sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
