import { useState } from 'react';
import { usePreferences } from '../../state/PreferencesContext.js';
import { Reveal } from './Reveal.js';

const COPY = {
  en: {
    kicker: 'Site Reality vs. Gahariel Protocol',
    title: 'Quiet architectural order replaces WhatsApp chaos.',
  },
  kn: {
    kicker: 'ವಾಸ್ತವ vs ಗಹರಿಯೆಲ್',
    title: 'ವಾಟ್ಸಾಪ್ ಗೊಂದಲದ ಬದಲು ಶಾಂತ ಶಿಸ್ತು.',
  },
} as const;

const REALITY = [
  {
    title: 'Buried verbal change requests',
    body: 'Tile upgrades and wall shifts vanish in 400-message chats, causing ₹5L handover disputes.',
  },
  {
    title: 'Lost paper cement challans',
    body: 'Rain-damaged slips disappear before billing, silently inflating material spend by 12%.',
  },
  {
    title: 'Saturday evening wage friction',
    body: 'Handwritten muster notebooks create weekly arguments between contractors and maistries.',
  },
] as const;

const PROTOCOL = [
  {
    title: 'Signed ScopeLock versions',
    body: 'Every upgrade computes exact integer-paise cost and days upfront, locked with digital consent.',
  },
  {
    title: 'Kannada VoiceOS photo challans',
    body: 'Supervisors speak naturally at the plot gate—material ledgers update with geo-stamped proof.',
  },
  {
    title: 'Exact Paise Saturday Accounts',
    body: 'Daily shift logs roll cleanly into Saturday UPI payout sheets with zero rounding drift.',
  },
] as const;

const FAQS = [
  {
    q: 'Why does Gahariel prioritize spoken Kannada alongside English?',
    a: 'Most Bengaluru residential sites are run by experienced supervisors and maistries who think and speak in Kannada. VoiceOS lets them log deliveries and crew attendance in 10 seconds without wrestling English forms.',
  },
  {
    q: 'Can homeowners ever see contractor vendor rates or profit margins?',
    a: 'Never. ProfitGuard enforces strict role boundaries: homeowners see milestone progress, verified material brand photos, and approved ScopeLock totals, while supplier trade discounts and net margins remain strictly private to the contractor.',
  },
  {
    q: 'What happens on outskirts plots with 0 bars of mobile signal?',
    a: 'Gahariel is offline-first. Supervisors mark attendance, record voice notes, and attach challan photos with zero signal—entries stay safely queued on the phone and sync automatically once 4G or Wi-Fi returns.',
  },
  {
    q: 'How does ScopeLock prevent mid-project cost disputes?',
    a: 'Whenever a homeowner requests a change—such as upgrading Kota stone to Italian marble—ScopeLock records the exact integer-paise delta and schedule impact, requiring digital sign-off before execution begins.',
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
