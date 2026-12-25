# Gahariel Reference Bundle Audit (`GAHARIEL_ALL_REFERENCES_UNDER_20MB.zip`)

> **Date:** 2026-12-25
> **Status:** Initial inventory & brief extracted; visual frame-by-frame review and external link inspection pending explicit phase kickoff (AI-credit discipline).

## 1. Archive Contents

- `MASTER_BRIEF.md` (7,006 bytes) — Defines a 5-phase design & engineering elevation across (1) public website, (2) authenticated web app, and (3) standalone Flutter Android app (`com.gahariel.app`). Emphasizes approved Imperial Noir palette (`#101113`, `#242528`, `#C6A477`, `#F1EDE6`, `#929395`), Manrope / Cormorant / Noto Sans Kannada typography, low-cost engineering, and strict AI-credit discipline.
- `README.txt` (402 bytes) — Confirms 23 compressed H.264 MP4 videos (max 640px wide, 12 fps, low-bitrate mono AAC) + 7 still JPG images.
- `REFERENCE_LINKS.txt` (711 bytes) — 6 Facebook share URLs + 5 Instagram reel URLs.
- `MEDIA/` — 30 files (23 MP4s, 7 JPGs). Not committed to Git.

## 2. Honest Status & Limitations

- **Already Completed (Skipped per founder instruction):** Core standalone Flutter app (`v0.12.9` / `v0.12.10`), live Cloudflare Worker deployment (`https://gahariel.gahariel-api.workers.dev`), D1 migration `0019`, full isolated QA physical-device E2E (`Vivo V2348`, `10BE8X145P00238`), offline sync reconciliation, and 6-role RBAC `403` isolation.
- **Not Yet Inspected (Leftover):**
  - Individual frame review of the 23 compressed MP4s and 7 JPGs in `MEDIA/` (extract keyframes locally with `ffmpeg` first if available, to minimize AI credit usage).
  - External 6 Facebook + 5 Instagram URLs (social platforms typically gate reels behind login; open only via authenticated browser if needed, otherwise request downloaded copies).
- **Acoustic VoiceOS Status (`2026-12-25`):**
  - `com.gahariel.app` on Vivo V2348 has `RECORD_AUDIO: granted=true` and `GoogleTTSRecognitionService` configured.
  - `SimpleModeScreen` hardened in `v0.12.10` (`_submittedCurrentListen` duplicate guard, `ListenMode.dictation`, `pauseFor: 3s`, `listenFor: 15s`, sanitized `[VOICEOS]` logcat diagnostics).
  - **Honest Blocker for Automated Kannada Acoustic Playback:** Host Windows machine only has `en-US` TTS voices (`Microsoft David Desktop`, `Microsoft Zira Desktop`); no `kn-IN` TTS voice is installed. Acoustic laptop-speaker playback for Kannada commands is therefore `BLOCKED` until a `kn-IN` voice or recorded Kannada audio clips are supplied.
