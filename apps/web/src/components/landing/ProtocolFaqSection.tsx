import { useState } from 'react';
import { usePreferences } from '../../state/PreferencesContext.js';
import { Reveal } from './Reveal.js';

const COPY = {
  en: {
    kicker: 'Site Reality vs. Gahariel Protocol',
    title: 'Where residential builds usually bleed money.',
  },
  kn: {
    kicker: 'ವಾಸ್ತವ vs ಗಹರಿಯೆಲ್',
    title: 'ವಸತಿ ನಿರ್ಮಾಣ ಸಾಮಾನ್ಯವಾಗಿ ಹಣ ಎಲ್ಲೆಲ್ಲಿ ಸೋರುತ್ತದೆ.',
  },
} as const;

const REALITY = [
  {
    title: 'Verbal WhatsApp promises',
    body: '“Tile upgrade free, sir” sits in a chat thread and becomes a ₹5 lakh argument at handover. Nothing was ever locked.',
  },
  {
    title: 'Lost paper challans',
    body: 'Cement slips soak in the rain and vanish before billing. Material spend quietly inflates by 12%.',
  },
  {
    title: 'Saturday wage disputes',
    body: 'Handwritten muster notebooks, overwritten hazri, and weekly fights between contractor and maistri.',
  },
  {
    title: 'Exposed contractor rates',
    body: 'Once a homeowner sees supplier discounts, every bag of cement gets renegotiated mid-build.',
  },
] as const;

const PROTOCOL = [
  {
    title: 'Signed ScopeLock versions',
    body: 'Every extra is priced to the paise and dated before work starts — the granite upgrade locks at +₹1,42,000, not debated later.',
  },
  {
    title: 'Kannada voice photo challans',
    body: 'Supervisors speak naturally at the plot gate — material ledgers update with geo-stamped proof.',
  },
  {
    title: 'Exact-paise Saturday Accounts',
    body: 'Daily hazri rolls into a Saturday UPI sheet both sides can read. Zero rounding, zero missing rupees.',
  },
  {
    title: 'Private contractor ledger',
    body: 'Supplier rates and net margin stay in the contractor’s book. Homeowners see milestones, receipts, and approved totals only.',
  },
] as const;

const FAQS = [
  {
    q: 'Can I log site entries by speaking Kannada?',
    a: 'Yes. Supervisors speak naturally — “6 ಮೇಸ್ತ್ರಿ ಫುಲ್ ಶಿಫ್ಟ್” — and Gahariel reads back the quantity and amount before posting. English works the same way. No forms to fight at the gate.',
  },
  {
    q: 'What if the plot has no signal?',
    a: 'Work offline. Hazri, voice notes, and photo challans queue on the phone and sync to Edge D1 automatically when 4G or Wi-Fi returns. Nothing is lost at 0 bars.',
  },
  {
    q: 'Can a homeowner see my supplier rates or margin?',
    a: 'No. ProfitGuard separates the books: homeowners see milestones, geo-stamped receipts, and approved extras. Purchase rates, labour payouts, and net margin stay private to the contractor.',
  },
  {
    q: 'Why does Gahariel insist on integer paise?',
    a: 'Because ₹1,42,000.00 means exactly that. Every rate, extra, and wage is stored in paise — no floating-point drift and no rounding games at billing or on Saturday.',
  },
  {
    q: 'Does it work on Android and the web?',
    a: 'Yes — one account, one ledger. Log hazri by voice on an Android phone at the plot, approve a ScopeLock on the web at night, and the homeowner sees the same numbers in the morning.',
  },
] as const;

export function ProtocolFaqSection() {
  const { locale } = usePreferences();
  const copy = COPY[locale];
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <>
      <section id="clarity" className="section-band travertine">
        <div className="container">
          <Reveal>
            <div className="sec-eyebrow">{copy.kicker}</div>
            <h2 className="sec-title serif">{copy.title}</h2>
          </Reveal>

          <Reveal>
            <div className="compare-cols">
              <div className="compare-panel liquid-glass">
                <div className="compare-tag">TRADITIONAL VERBAL &amp; WHATSAPP SITES</div>
                <ul className="compare-list">
                  {REALITY.map((item) => (
                    <li key={item.title}>
                      <strong>{item.title}</strong>
                      {item.body}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="compare-panel liquid-glass-strong accent">
                <div className="compare-tag accent">GAHARIEL APPEND-ONLY PROTOCOL</div>
                <ul className="compare-list">
                  {PROTOCOL.map((item) => (
                    <li key={item.title}>
                      <strong>{item.title}</strong>
                      {item.body}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section id="questions" className="section-band">
        <div className="container">
          <Reveal>
            <div className="sec-eyebrow">Common Questions</div>
            <h2 className="sec-title serif">Straight answers for Bengaluru builds.</h2>
            <div className="faq-list">
              {FAQS.map((faq, index) => {
                const open = openFaq === index;
                return (
                  <div className={`faq-item ${open ? 'open' : ''}`} key={faq.q}>
                    <button
                      className="faq-q"
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenFaq(open ? null : index)}
                    >
                      <span>{faq.q}</span>
                      <span className="faq-icon" aria-hidden="true">
                        +
                      </span>
                    </button>
                    <div className="faq-a">{faq.a}</div>
                  </div>
                );
              })}
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
