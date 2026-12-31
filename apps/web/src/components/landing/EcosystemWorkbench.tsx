import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { motion } from 'motion/react';
import { usePreferences } from '../../state/PreferencesContext.js';
import { Reveal } from './Reveal.js';

type WorkbenchTab = 'voiceos' | 'scopelock' | 'profitguard' | 'offline';

const COPY = {
  en: {
    kicker: 'The Living OS Workbench',
    title: 'Built for dusty sites, not boardrooms.',
    lead: 'No office dashboards with forty menus. These are the same four tools our Bengaluru supervisors open at 8 AM — voice entries, locked extras, Saturday money, and offline hazri.',
  },
  kn: {
    kicker: 'ಗಹರಿಯೆಲ್ ಲೈವ್ ವರ್ಕ್‌ಬೆಂಚ್',
    title: 'ಬೋರ್ಡ್‌ರೂಮ್‌ಗಲ್ಲ, ಧೂಳಿನ ಸೈಟ್‌ಗಾಗಿ ನಿರ್ಮಿಸಲಾಗಿದೆ.',
    lead: 'ನಲ್ವತ್ತು ಮೆನುಗಳ ಕಚೇರಿ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ಗಳಲ್ಲ. ಬೆಂಗಳೂರಿನ ನಮ್ಮ ಸೂಪರ್‌ವೈಸರ್‌ಗಳು ಬೆಳಿಗ್ಗೆ 8 ಗಂಟೆಗೆ ತೆರೆಯುವ ಅದೇ ನಾಲ್ಕು ಸಾಧನಗಳು — ಧ್ವನಿ ದಾಖಲೆಗಳು, ಲಾಕ್ ಆದ ಹೆಚ್ಚುವರಿ ಕೆಲಸ, ಶನಿವಾರದ ಹಣ ಮತ್ತು ಆಫ್‌ಲೈನ್ ಹಾಜರಿ.',
  },
} as const;

const VOICE_DATA = [
  {
    tag: 'Kannada · Bidarahalli Site Supervisor',
    main: '“ಬಿದರಹಳ್ಳಿ ಸೈಟ್‌ಗೆ 20 ಬ್ಯಾಗ್ ಅಲ್ಟ್ರಾಟೆಕ್ ಸಿಮೆಂಟ್ ಬಂತು, 6 ಮೇಸ್ತ್ರಿ ಫುಲ್ ಶಿಫ್ಟ್”',
    sub: '20 bags UltraTech cement unloaded at Bidarahalli site, 6 masons full shift',
    id: 'Challan #418',
    acoustic: 'Bidarahalli Site · 20 bags cement · 6 masons · Parsed in 0.4s',
    rows: [
      ['Material Delivery', '20 Bags UltraTech Cement (₹395/bag)', '₹7,900.00'],
      ['Saturday Accounts', '6 Masons · Full Shift (₹900/day)', '₹5,400.00'],
      ['Exact Paise Total', '1,330,000 paise · Bidarahalli Verified', '₹13,300.00'],
    ] as readonly (readonly [string, string, string])[],
  },
  {
    tag: 'English · East Gate Delivery',
    main: '“Unloaded 2,000 wire-cut clay bricks and 4 helpers half shift”',
    sub: 'Photo challan attached · Geo-stamped at plot gate',
    id: 'Challan #419',
    acoustic: 'East Gate · 2,000 bricks · 4 helpers · Parsed in 0.3s',
    rows: [
      ['Material Delivery', '2,000 Wire-Cut Clay Bricks (₹11.50/pc)', '₹23,000.00'],
      ['Saturday Accounts', '4 Helpers · Half Shift (₹350/half)', '₹1,400.00'],
      ['Exact Paise Total', '2,440,000 paise · Gate Geo-Stamped', '₹24,400.00'],
    ] as readonly (readonly [string, string, string])[],
  },
  {
    tag: 'Kannada · Plumbing & M-Sand',
    main: '“1 ಲೋಡ್ ವಾಶ್ಡ್ ಎಂ-ಸ್ಯಾಂಡ್ ಇಳಿಸಿದ್ದಾರೆ, ಇಬ್ಬರು ಪ್ಲಂಬರ್ ಫುಲ್ ಡೇ”',
    sub: '1 load washed M-sand unloaded, 2 plumbers full day',
    id: 'Challan #420',
    acoustic: 'Bidarahalli · 1 load M-sand · 2 plumbers · Parsed in 0.4s',
    rows: [
      ['Material Delivery', '1 Load Washed M-Sand (400 cft)', '₹18,500.00'],
      ['Saturday Accounts', '2 Plumbers · Full Shift (₹1,050/day)', '₹2,100.00'],
      ['Exact Paise Total', '2,060,000 paise · Kannada VoiceOS', '₹20,600.00'],
    ] as readonly (readonly [string, string, string])[],
  },
] as const;

const SCOPE_COST = { marble: 142000, pergola: 112000 } as const;
const SCOPE_DAYS = { marble: 3, pergola: 3 } as const;

interface JournalEntry {
  label: string;
  synced: boolean;
  time: string;
}

const JOURNAL_CHIPS = [
  '20 Bags Cement Delivery (#421)',
  '8 Masons Morning Attendance',
  'Geo-Stamped Photo Challan',
] as const;

function playGentleChime() {
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(659.25, ac.currentTime + 0.14);
    gain.gain.setValueAtTime(0.04, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.26);
  } catch {
    // Audio is decorative on the public landing; ignore autoplay restrictions.
  }
}

export function EcosystemWorkbench() {
  const { locale } = usePreferences();
  const copy = COPY[locale];
  const [tab, setTab] = useState<WorkbenchTab>('voiceos');
  const [voiceIdx, setVoiceIdx] = useState(0);
  const [scope, setScope] = useState({ marble: true, pergola: false });
  const [slidePct, setSlidePct] = useState(0);
  const [slideLocked, setSlideLocked] = useState(false);
  const [revision, setRevision] = useState(2);
  const [pgSplit, setPgSplit] = useState(50);
  const [pgSeg, setPgSeg] = useState<'owner' | 'split' | 'contractor'>('split');
  const [isOffline, setIsOffline] = useState(false);
  const [journal, setJournal] = useState<JournalEntry[]>([
    { label: 'Morning Muster · 11 Crew Present', synced: true, time: '8:35 AM' },
  ]);

  const slideTrackRef = useRef<HTMLDivElement | null>(null);
  const slidingRef = useRef(false);
  const pgWrapRef = useRef<HTMLDivElement | null>(null);
  const draggingPgRef = useRef(false);

  const scopeTotal = (scope.marble ? SCOPE_COST.marble : 0) + (scope.pergola ? SCOPE_COST.pergola : 0);
  const scopeDays = (scope.marble ? SCOPE_DAYS.marble : 0) + (scope.pergola ? SCOPE_DAYS.pergola : 0);
  const pendingCount = journal.filter((entry) => !entry.synced).length;

  function selectVoice(index: number) {
    setVoiceIdx(index);
    playGentleChime();
  }

  function setSlideByPct(pct: number) {
    if (slideLocked) return;
    const clamped = Math.max(0, Math.min(100, pct));
    if (clamped > 86) {
      setSlidePct(100);
      setSlideLocked(true);
      playGentleChime();
      return;
    }
    setSlidePct(clamped);
  }

  function resetSlider(nextRevision = false) {
    slidingRef.current = false;
    setSlidePct(0);
    setSlideLocked(false);
    if (nextRevision) setRevision((prev) => prev + 1);
  }

  function toggleScope(key: 'marble' | 'pergola') {
    setScope((prev) => ({ ...prev, [key]: !prev[key] }));
    // Any scope change invalidates a prior approval: unlock, reset the
    // thumb, clear the locked banner, and open the next draft revision.
    if (slideLocked) {
      resetSlider(true);
    } else {
      slidingRef.current = false;
      setSlidePct(0);
    }
  }

  function endSlide() {
    slidingRef.current = false;
    if (!slideLocked) setSlidePct(0);
  }

  function onSlideMove(event: PointerEvent<HTMLDivElement>) {
    if (!slidingRef.current || slideLocked) return;
    const track = slideTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const max = rect.width - 52;
    if (max <= 0) return;
    const x = Math.max(0, Math.min(max, event.clientX - rect.left - 26));
    setSlideByPct((x / max) * 100);
  }

  function onPgMove(event: PointerEvent<HTMLDivElement>) {
    if (!draggingPgRef.current) return;
    const wrap = pgWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const pct = Math.max(8, Math.min(92, ((event.clientX - rect.left) / rect.width) * 100));
    setPgSplit(Math.round(pct));
    setPgSeg(pct > 75 ? 'owner' : pct < 25 ? 'contractor' : 'split');
  }

  function toggleNetwork() {
    const nextOffline = !isOffline;
    setIsOffline(nextOffline);
    if (!nextOffline) {
      journal.forEach((entry, index) => {
        if (entry.synced) return;
        window.setTimeout(() => {
          setJournal((prev) => {
            const syncIndex = prev.findIndex((item) => !item.synced);
            if (syncIndex < 0) return prev;
            return prev.map((item, itemIndex) => (itemIndex === syncIndex ? { ...item, synced: true } : item));
          });
        }, index * 220);
      });
    }
  }

  function addJournalEntry(label: string) {
    setJournal((prev) => [{ label, synced: !isOffline, time: 'Just now' }, ...prev]);
  }

  const voice = VOICE_DATA[voiceIdx] ?? VOICE_DATA[0]!;
  const thumbLeft = `calc(5px + (100% - 52px) * ${slidePct / 100})`;

  return (
    <section id="ecosystem" className="section-band travertine">
      <div className="container">
        <Reveal>
          <div className="sec-eyebrow">{copy.kicker}</div>
          <h2 className="sec-title serif">{copy.title}</h2>
          <p className="sec-lead">{copy.lead}</p>
        </Reveal>

        <Reveal>
          <div className="wb-tabs liquid-glass" role="tablist" aria-label="Living OS Modules">
            {(
              [
                ['voiceos', '01 VoiceOS (EN/KN)'],
                ['scopelock', '02 ScopeLock'],
                ['profitguard', '03 ProfitGuard'],
                ['offline', '04 Offline Journal'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                className={`wb-tab ${tab === value ? 'active' : ''}`}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
              >
                {tab === value ? (
                  <motion.span
                    layoutId="wb-tab-pill"
                    className="wb-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="wb-tab-label">{label}</span>
              </button>
            ))}
          </div>
        </Reveal>

        <Reveal>
          <div className="wb-stage liquid-glass-strong">
            <div className={`wb-pane ${tab === 'voiceos' ? 'active' : ''}`}>
              <div className="wb-grid-2">
                <div>
                  <h3 className="serif pane-title">Speak the hazri. We write the ledger — to the paise.</h3>
                  <p className="pane-lead">
                    Tap a sample site note. Gahariel hears Kannada or English, reads back the quantity, and posts a
                    challan and wage row in exact integer paise — nothing typed.
                  </p>
                  {VOICE_DATA.map((item, index) => (
                    <button
                      key={item.id}
                      className={`voice-chip ${voiceIdx === index ? 'active' : ''}`}
                      type="button"
                      aria-pressed={voiceIdx === index}
                      onClick={() => selectVoice(index)}
                    >
                      <span className="voice-lang-tag">{item.tag}</span>
                      <div className="voice-main">{item.main}</div>
                      <div className="voice-sub">{item.sub}</div>
                    </button>
                  ))}
                </div>
                <div className="wb-ledger-col">
                  <div className="ledger-sheet mono">
                    <div className="ledger-head">
                      <span className="ledger-tag sage">VERIFIED SITE LEDGER · INTEGER PAISE</span>
                      <span className="ledger-status">✓ Voice transcript verified</span>
                      <span className="ledger-id">{voice.id}</span>
                    </div>
                    <div className="ledger-acoustic">
                      <span className="ledger-acoustic-bars" aria-hidden="true">
                        {Array.from({ length: 12 }, (_, index) => (
                          <i key={index} />
                        ))}
                      </span>
                      <span>{voice.acoustic}</span>
                    </div>
                    <div className="ledger-rows">
                      {voice.rows.map(([title, sub, amount], rowIndex) => (
                        <div className={`ledger-row ${rowIndex === 2 ? 'total' : ''}`} key={title}>
                          <div>
                            <div>{title}</div>
                            <div className="row-sub">{sub}</div>
                          </div>
                          <strong>{amount}</strong>
                        </div>
                      ))}
                    </div>
                    <div className="ledger-foot">
                      <span>Synced to General Ledger · Integer Paise Verified</span>
                      <span>Bidarahalli</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className={`wb-pane ${tab === 'scopelock' ? 'active' : ''}`}>
              <div className="wb-grid-2">
                <div>
                  <h3 className="serif pane-title">Agree the extra before work starts. Not after.</h3>
                  <p className="pane-lead">
                    Upgrade verandah flooring from vitrified tile to flamed Sadarahalli granite (+₹1,42,000). The
                    exact delta and schedule impact lock with both signatures — no shouting at handover.
                  </p>
                  <button
                    className={`scope-option ${scope.marble ? 'selected' : ''}`}
                    type="button"
                    aria-pressed={scope.marble}
                    onClick={() => toggleScope('marble')}
                  >
                    <div>
                      <div className="scope-title">
                        Verandah flooring: <s>vitrified tile</s> → flamed Sadarahalli granite
                      </div>
                      <div className="scope-meta mono">+₹1,42,000.00 · +3 days</div>
                    </div>
                    <span className="toggle-track" aria-hidden="true">
                      <span className="toggle-knob" />
                    </span>
                  </button>
                  <button
                    className={`scope-option ${scope.pergola ? 'selected' : ''}`}
                    type="button"
                    aria-pressed={scope.pergola}
                    onClick={() => toggleScope('pergola')}
                  >
                    <div>
                      <div className="scope-title">Courtyard Teak &amp; Mangalore Tile Pergola</div>
                      <div className="scope-meta mono">+₹1,12,000.00 · +3 days</div>
                    </div>
                    <span className="toggle-track" aria-hidden="true">
                      <span className="toggle-knob" />
                    </span>
                  </button>
                </div>
                <div className="ledger-sheet mono">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                      marginBottom: 12,
                    }}
                  >
                    <span className="ledger-tag terra">SCOPELOCK CHANGE ORDER · v1.{revision}</span>
                    <span className={slideLocked ? 'badge-sage' : 'badge-amber'}>
                      {slideLocked ? `Locked v1.${revision}` : `Draft v1.${revision} · Pending Approval`}
                    </span>
                  </div>
                  <div className="ledger-row">
                    <span className="row-label">Approved Delta (INR)</span>
                    <strong className="ledger-big">+₹{scopeTotal.toLocaleString('en-IN')}.00</strong>
                  </div>
                  <div className="ledger-row">
                    <span className="row-label">Schedule Impact</span>
                    <strong>
                      +{scopeDays} Calendar Day{scopeDays === 1 ? '' : 's'}
                    </strong>
                  </div>
                  <div className="ledger-row">
                    <span className="row-label">Signatories</span>
                    <span>Ananya Rao · Mahesh</span>
                  </div>
                  <div style={{ marginTop: 18 }}>
                    <div
                      ref={slideTrackRef}
                      className={`slide-approve-track ${slideLocked ? 'locked' : ''}`}
                      onPointerMove={onSlideMove}
                      onPointerUp={endSlide}
                      onPointerCancel={endSlide}
                    >
                      <div className="slide-fill" style={{ width: `${slideLocked ? 100 : slidePct}%` }} />
                      <div
                        className="slide-thumb"
                        role="slider"
                        tabIndex={0}
                        aria-label={`Slide to approve ScopeLock v1.${revision}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={slideLocked ? 100 : Math.round(slidePct)}
                        style={{ left: slideLocked ? 'calc(100% - 47px)' : thumbLeft }}
                        onPointerDown={(event) => {
                          if (slideLocked) return;
                          event.preventDefault();
                          slidingRef.current = true;
                          event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={onSlideMove}
                        onPointerUp={endSlide}
                        onPointerCancel={endSlide}
                        onKeyDown={(event) => {
                          if (event.key === 'ArrowRight') setSlideByPct(slidePct + 10);
                          if (event.key === 'ArrowLeft') setSlideByPct(slidePct - 10);
                        }}
                      >
                        {slideLocked ? '✓' : '→'}
                      </div>
                      <span className="slide-text">
                        {slideLocked ? 'Approved & Locked' : `Slide to Approve · Lock v1.${revision}`}
                      </span>
                    </div>
                    {slideLocked ? (
                      <div className="signed-row">
                        <span className="signed-note">
                          ✓ Locked v1.{revision} · SHA-256: 9f4e2c1a...b8d0 · Append-Only Record
                        </span>
                        <button
                          type="button"
                          className="scope-reset-link"
                          onClick={() => resetSlider(true)}
                          aria-label="Reset slider and edit scope"
                        >
                          Reset / Edit Scope
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className={`wb-pane ${tab === 'profitguard' ? 'active' : ''}`}>
              <div className="pg-head">
                <div>
                  <h3 className="serif pane-title">Homeowners see receipts. Contractors keep their margins.</h3>
                  <p className="pane-lead" style={{ marginBottom: 0, marginTop: 4 }}>
                    Drag the split. One side is the homeowner’s clear view — milestones, approved extras,
                    geo-stamped receipts. The other is your private purchase rates, labour payout, and net margin.
                  </p>
                </div>
                <div className="seg-control" role="group" aria-label="ProfitGuard view">
                  <button
                    className={`seg-btn ${pgSeg === 'owner' ? 'active' : ''}`}
                    type="button"
                    onClick={() => {
                      setPgSplit(88);
                      setPgSeg('owner');
                    }}
                  >
                    Homeowner
                  </button>
                  <button
                    className={`seg-btn ${pgSeg === 'split' ? 'active' : ''}`}
                    type="button"
                    onClick={() => {
                      setPgSplit(50);
                      setPgSeg('split');
                    }}
                  >
                    Split 50/50
                  </button>
                  <button
                    className={`seg-btn ${pgSeg === 'contractor' ? 'active' : ''}`}
                    type="button"
                    onClick={() => {
                      setPgSplit(12);
                      setPgSeg('contractor');
                    }}
                  >
                    Contractor
                  </button>
                </div>
              </div>
              <div
                ref={pgWrapRef}
                className="pg-curtain-wrap mono"
                onPointerMove={onPgMove}
                onPointerUp={() => {
                  draggingPgRef.current = false;
                }}
              >
                <div className="pg-side pg-left" style={{ clipPath: `inset(0 ${100 - pgSplit}% 0 0)` }}>
                  <span className="badge-sage" style={{ alignSelf: 'flex-start', marginBottom: 12 }}>
                    HOMEOWNER CLARITY VIEW
                  </span>
                  <div className="pg-inner-left">
                    <div className="ledger-row">
                      <span className="row-label">Milestone Progress</span>
                      <strong>84% · Roof &amp; Finishes</strong>
                    </div>
                    <div className="ledger-row">
                      <span className="row-label">Approved ScopeLock v1.2</span>
                      <strong>+₹1,42,000.00</strong>
                    </div>
                    <div className="ledger-row">
                      <span className="row-label">Challan Receipts</span>
                      <span style={{ color: 'var(--ink-muted)' }}>Geo-stamped · Verified at gate</span>
                    </div>
                  </div>
                </div>
                <div className="pg-side pg-right">
                  <span className="badge-amber" style={{ marginBottom: 12 }}>
                    CONTRACTOR PRIVATE LEDGER
                  </span>
                  <div className="pg-inner-right">
                    <div className="ledger-row">
                      <span className="row-label">Supplier Cement Rate</span>
                      <strong>₹382 / bag (Trade)</strong>
                    </div>
                    <div className="ledger-row">
                      <span className="row-label">Crew Wage Cost (Week)</span>
                      <strong>₹42,600.00</strong>
                    </div>
                    <div className="ledger-row">
                      <span className="row-label">Protected Gross Margin</span>
                      <strong style={{ color: 'var(--sage)' }}>17.8% · ₹25,41,840</strong>
                    </div>
                  </div>
                </div>
                <div
                  className="pg-divider"
                  style={{ left: `${pgSplit}%` }}
                  role="slider"
                  tabIndex={0}
                  aria-label="Drag ProfitGuard divider"
                  aria-valuemin={10}
                  aria-valuemax={90}
                  aria-valuenow={pgSplit}
                  onPointerDown={(event) => {
                    draggingPgRef.current = true;
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowLeft') setPgSplit((v) => Math.max(8, v - 2));
                    if (event.key === 'ArrowRight') setPgSplit((v) => Math.min(92, v + 2));
                  }}
                >
                  <div className="pg-handle liquid-glass-strong">↔</div>
                </div>
              </div>
            </div>

            <div className={`wb-pane ${tab === 'offline' ? 'active' : ''}`}>
              <div className="wb-grid-2">
                <div>
                  <h3 className="serif pane-title">Zero bars? Work continues. Syncs when signal returns.</h3>
                  <p className="pane-lead">
                    Mark hazri, cement bags, and photo challans offline at an outskirts plot. Entries queue on the
                    phone and sync cleanly to Edge D1 the moment 4G returns.
                  </p>
                  <button
                    className={`scope-option ${!isOffline ? 'selected' : ''}`}
                    type="button"
                    aria-pressed={!isOffline}
                    onClick={toggleNetwork}
                  >
                    <div>
                      <div className={`net-title ${isOffline ? 'offline' : 'online'}`}>
                        {isOffline ? 'Site Network: 0 Bars Offline' : 'Site Network: Online (4G)'}
                      </div>
                      <div className="net-sub">Click to simulate 0 Bars Offline</div>
                    </div>
                    <span className="toggle-track" aria-hidden="true">
                      <span className="toggle-knob" />
                    </span>
                  </button>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                    {JOURNAL_CHIPS.map((label) => (
                      <button key={label} className="journal-chip" type="button" onClick={() => addJournalEntry(label)}>
                        + {label.replace(' (#421)', '')}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="ledger-sheet">
                  <div className="ledger-head">
                    <span className="ledger-tag" style={{ color: 'var(--ink-slate)' }}>
                      LOCAL DEVICE QUEUE
                    </span>
                    <span
                      className="ledger-id"
                      style={{ fontWeight: 700, color: pendingCount ? 'var(--terracotta)' : 'var(--sage)' }}
                    >
                      {pendingCount ? `${pendingCount} queued on device` : 'All entries synced to Edge D1'}
                    </span>
                  </div>
                  {journal.map((entry, index) => (
                    <div className="queue-item" key={`${entry.label}-${index}`}>
                      <div>
                        <div className="queue-label">{entry.label}</div>
                        <div className="queue-time">{entry.time}</div>
                      </div>
                      <span className={entry.synced ? 'badge-sage' : 'badge-amber'}>
                        {entry.synced ? '✓ Synced' : 'Queued Offline'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
