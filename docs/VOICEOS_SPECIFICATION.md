# Nirmaan VoiceOS Specification — Literacy-Independent Operation

VoiceOS ensures contractors, maistris, and site workers who cannot read or write comfortably can operate core daily workflows without typing.

---

## 1. Core UX & Interaction Model

1. **Photo-First Site Selection:** Projects display large site cover photographs + spoken Kannada/English site names on tap (audio icon next to every site card) so users do not need to read project codes.
2. **Oversized Persistent Microphone FAB:** Minimum `72x72px` circular bronze-ringed button anchored at thumb reach on mobile (`contractor` and `worker` workspaces).
3. **Iconographic Workflow Cards:** Large (`>= 80px`) recognizable icons for primary voice intents:
   - Cement / Materials Purchase (Expense)
   - Worker Attendance (Check-in / Half-day / Full-day)
   - Cash Received / Payment
   - Site Photo / Audio Note
4. **Spoken Interpretation + Binary Confirmation:**
   - Example: Contractor speaks in Kannada: _"ಹತ್ತು ಚೀಲ ಸಿಮೆಂಟ್ ತಂದಿದ್ದೀವಿ, ಒಂದು ಚೀಲಕ್ಕೆ ಮುನ್ನೂರ ಐವತ್ತು ರೂಪಾಯಿ"_ ("10 bags cement bought at ₹350 per bag").
   - System parses a `voice_drafts` record (`qty = 10`, `item = "Cement"`, `unit_rate_paise = 35000`, `total_paise = 350000` / ₹3,500).
   - System **speaks back** in Kannada (or plays prerecorded audio + numeric readout): _"ಹತ್ತು ಚೀಲ ಸಿಮೆಂಟ್. ಒಟ್ಟು ಮೂರು ಸಾವಿರದ ಐನೂರು ರೂಪಾಯಿ. ಸೇವ್ ಮಾಡಲಾ?"_
   - Screen shows ONLY **large Visual Summary** (Cement icon, `10`, `₹3,500`) + **Green Checkmark ("ಹೌದು / Save")** and **Red Cross / Pencil ("ಬದಲಿಸಿ / Fix")**.

---

## 2. Technical Honesty: Browser Speech Limitations & Fallbacks

Based on verified Chrome/Android Web Speech API behavior:

- **Online-Only Cloud Dependency:** `window.SpeechRecognition` / `webkitSpeechRecognition` with `lang = 'kn-IN'` on Chrome for Android streams audio to Google speech servers and **fails with `event.error === 'network'` when offline**. We MUST NEVER claim offline Kannada speech-to-text in the browser.
- **Browser Compatibility:** iOS Safari and Firefox Android have partial or missing `SpeechRecognition` support for `kn-IN`.
- **TTS Availability:** `window.speechSynthesis` relies on Android OS _Speech Services by Google_ having the Kannada (`kn-IN` / `kn_IN`) voice pack installed.

### Required Failure & Edge-Case Handling Matrix

| Condition                            | Detection                                                                            | Behavior & Fallback                                                                                                                                                                                                                                                |
| :----------------------------------- | :----------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **No Internet Connection**           | `!navigator.onLine` or `SpeechRecognition` `network` error                           | Immediately switch to **Offline Audio-Note Mode** (`MediaRecorder` -> IndexedDB blob) + large visual keypad for entering ₹ amount & category icon, speaking prerecorded offline Kannada audio cue (_"ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. ಧ್ವನಿ ದಾಖಲಿಸಲಾಗಿದೆ / No internet; voice note saved"_). |
| **Unsupported Browser**              | `!(SpeechRecognition                                                                 |                                                                                                                                                                                                                                                                    | webkitSpeechRecognition)` | Hide live transcription button; present `MediaRecorder` Voice Note + large Icon & Keypad flow seamlessly. |
| **Microphone Permission Denied**     | `NotAllowedError` / `service-not-allowed`                                            | Play/show visual illustration of Android Chrome mic permission prompt + offer touch-only icon/number flow.                                                                                                                                                         |
| **Background Construction Noise**    | Low recognition confidence (`< 0.65`) or `no-speech` / `audio-capture`               | Prompt in Kannada to move briefly aside or tap the **Big Number Keypad**; save audio clip for manager review if needed.                                                                                                                                            |
| **Ambiguous / Misunderstood Amount** | User taps "Fix / ಬದಲಿಸಿ" or parser detects ambiguity (e.g., unit price vs total price) | Open **Guided Correction Sheet** with `+/-` stepper buttons and large `0-9` calculator keypad reading each digit aloud on tap.                                                                                                                                     |
| **Unavailable `kn-IN` TTS Voice**    | `speechSynthesis.getVoices()` lacks `kn*` after `voiceschanged`                      | Use **locally cached prerecorded Kannada audio clips** (OPUS/MP3 bundled in `apps/web` & Service Worker) for core prompts, confirmations, and digits `0–9`, `"thousand"`, `"hundred"`, `"rupees"`.                                                                 |
| **Interrupted Recording**            | `visibilitychange` / incoming phone call / `pagehide`                                | Auto-save partial audio buffer to IndexedDB draft and notify user on return rather than silently discarding.                                                                                                                                                       |
| **Duplicate Voice Submissions**      | User taps Confirm twice or network retries                                           | Client disables Confirm button immediately after tap and attaches a unique `client_mutation_id` (`Idempotency-Key`) per `voice_drafts` confirmation.                                                                                                               |

---

## 3. Kannada/English Intent & Number Parser (`packages/domain`)

- Supports Kannada digits/words (`ಒಂದು`..`ಸಾವಿರ`, `ಲಕ್ಷ`), English numbers, and code-mixed Kannada+English phrases (e.g., `"10 bag cement 350 rupees"`, `"5 mason full day"`).
- **Mandatory Guardrail:** Parser output is **advisory only**. It produces a structured `VoiceDraftProposal` (`confidence`, `category`, `quantity_milli`, `unit_rate_paise`, `total_paise`, `ambiguity_flags[]`). If `ambiguity_flags.length > 0`, the UI highlights the ambiguous field and disables one-tap auto-save until the user verifies it.

---

## 4. Voice-First Extensions Across Core Modules (Phased Delivery)

### 4.1 Literacy-Independent Operating Standards (Phase 7 Core)

- **Full Audio-Visual Pairing:** Every primary screen provides spoken Kannada navigation prompts, spoken field instructions, a persistent **Replay ("ಕೇಳಿ")** control, worker photos (uploaded strictly with worker permission) paired with spoken name callouts, and spoken financial summaries reading customer dues, expenses, and worker wages clearly.
- **No Toast Dependency:** Critical confirmation, correction, and error recovery happen inside full-screen high-contrast Confirm (`ಹೌದು` — Green Checkmark) / Fix (`ಬದಲಿಸಿ` — Pencil) / Cancel (`ರದ್ದು`) overlays that explain errors in plain spoken & visual Kannada rather than fleeting notifications or technical error strings.
- **No Silent Language Substitution:** If Android `kn-IN` speech synthesis is missing, play locally bundled / consented prerecorded Kannada audio clips rather than silently speaking English or another language.

### 4.2 LabourTrack Scheduling, Leave & Saturday Settlement via Voice (Phases 6–7)

- Accepts simple Kannada commands specifying **worker + action** across worker selection, full/half-day leave & emergency absence recording, shift assignment (morning/evening/night/overnight), site transfers, replacement workers, attendance, spoken wage summaries, and Saturday weekly settlements (e.g., _"ಮಂಜುನಾಥ್‌ಗೆ ಇಂದು 500 ರೂಪಾಯಿ ಅಡ್ವಾನ್ಸ್ ಕೊಟ್ಟೆ"_ / _"ಶನಿವಾರದ ಕೂಲಿ ಲೆಕ್ಕ ಕೊಡಿ"_).
- Enforces spoken read-back confirmation of worker identity, site/shift, transaction type, previous balance, and resulting balance or allowance before committing any financially consequential change. Prevents duplicate same-shift attendance or duplicate advances, supports workers/contractors who cannot read or write, keeps wages strictly separated from general expenses, and requires **zero paid external APIs** for core scheduling.

### 4.3 Voice-to-Quotation, ScopeLock & ClientConnect Daily Updates (Phases 5–7)

- **Quotations & Billing:** Parses spoken work descriptions, dimensions/units (`sqft`, `cft`, `bags`, etc.), rates, labour/material charges, and payment acknowledgements into editable `draft` records using deterministic `packages/domain` math. Must trigger spoken/visual clarification prompts whenever rates, units, or amounts are ambiguous—never fabricating defaults, GST classifications, legal terms, or client consent.
- **ScopeLock Change Requests:** Supports voice-drafted extra/changed/cancelled work with customer provenance, labour/material cost delta, schedule impact, and recoverable material credits; verbal input never counts as verified customer acceptance until authenticated customer approval creates an append-only contract revision.
- **ClientConnect Daily Updates:** Converts contractor-confirmed spoken updates into homeowner-safe milestone/photo/payment progress reports (stripping contractor private cost/margin fields), shared only via manually initiated authenticated WhatsApp links—never public unrestricted URLs.

### 4.4 MaterialPulse & OCR Future Safeguards (Phases 6–8+)

- Supports future voice material requests and receipt photo OCR strictly as unconfirmed `draft` rows after accuracy/privacy validation, preserving private contractor supplier pricing and avoiding continuous background mic recording.

## 5. Voice Privacy, Consent & Retention Policy

1. **Explicit Consent:** First microphone activation displays a clear visual + spoken Kannada notice explaining that online speech uses browser speech services and recorded fallback clips are accessible only to authorized project managers. Workers must explicitly consent before profile photos appear in visual selectors.
2. **Zero Unnecessary Retention & No Continuous Listening:** Recording activates ONLY on explicit mic tap/hold (never continuous background listening). When live `SpeechRecognition` succeeds and the user confirms the structured draft, **no raw audio recording is uploaded**.
3. **Fallback Audio Expiry:** When `audio_note_fallback` is stored once private object storage is approved, `retention_expires_at` defaults to **30 days** post-confirmation (or **7 days** if discarded), purged automatically unless explicitly attached to a disputed ScopeLock claim.

---

## 6. Finalized Initial Language Scope (`kn` / `en` Only) & Voice Architecture (`ADR-033`)

_(Initial release is strictly scoped to **Kannada (`kn` / `kn-IN`) and English (`en` / `en-IN`) only**, including EN-KN code-mixed speech and confirmed KN <-> EN commercial document output. Zero speech/LLM transcription pipelines or automated audio charges exist prior to Phase 7.)_

- **Focused Initial Language Scope (Zero Premature Multi-Language Bloat):**
  - Initial Nirmaan Nexus releases support **strictly Kannada and English** across UI copy, printable sheets, notifications, prerecorded voice cues, and planned Phase 7 speech parsing.
  - **Hindi, Tamil, Telugu, Malayalam, Marathi, and additional languages are explicitly excluded** from the initial release to protect linguistic quality, audio-clip polish, and rural/semi-urban Karnataka usability.
  - Internal locale dictionaries, numeric parsers, and unit lexicons remain modularly structured so potential regional expansion can be **reevaluated 6–9 months post-launch** if validated by contractor demand.
- **Natural Speech Tolerance (Repetitions, Self-Corrections & Contradictions):**
  - Spoken transcripts routinely contain hesitation, repeated numerals (`"ಐನೂರು... ಐನೂರು ರೂಪಾಯಿ"`), or mid-sentence corrections (`"ನಾಲ್ಕು ನೂರು... ಅಲ್ಲ ಐದು ನೂರು ರೂಪಾಯಿ"`).
  - The planned Phase 7 transcript normalizer MUST extract superseded/contradicted clauses into `ambiguity_flags[]`, highlight conflicting values visually + aurally, and require explicit binary user confirmation before populating any `draft` amount or quantity.
- **Voice-Assisted Individual Work-Item Rate Revisions:** Authorized contractors may speak itemized rate updates on saved quotation drafts, competitive bids, or ScopeLock revision lines (naming work item + revised rate/unit), creating a diffed revision preview with old rate vs proposed rate and recalculated contract delta rather than silently mutating finalized agreements.
