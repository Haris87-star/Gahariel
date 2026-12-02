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

## 4. Voice Privacy, Consent & Retention Policy

1. **Explicit Consent:** First microphone activation displays a clear visual + spoken Kannada notice explaining that online speech uses browser speech services and recorded fallback clips are accessible only to authorized project managers.
2. **Zero Unnecessary Retention:** When live `SpeechRecognition` succeeds and the user confirms the structured draft, **no raw audio recording is uploaded**.
3. **Fallback Audio Expiry:** When `audio_note_fallback` is uploaded to R2, `retention_expires_at` defaults to **30 days** post-confirmation (or **7 days** if discarded), purged automatically unless explicitly attached to a disputed ScopeLock claim.
