# Gahariel — Reference Analysis & Unified Design System Plan

> **Generated:** 2026-12-25
> **Source Bundle:** `GAHARIEL_ALL_REFERENCES_UNDER_20MB.zip` (7 JPGs + 23 compressed MP4s + 11 social URLs)
> **Method:** Local deterministic OpenCV (`cv2`) + Pillow (`PIL`) keyframe extraction (4 evenly spaced frames per MP4 into 4 compact contact sheets + 1 JPG contact sheet) + HTTP OpenGraph metadata check. Zero paid APIs, zero fabricated observations.

---

## 1. Visual Media Inventory & Observations

### A. Still Images (7 JPGs — `sheet_jpgs.jpg`)

| Filename                               | Resolution  | Observed Content                                                                                                                                                                     | Design / Product Relevance                                                                                                                                                   |
| -------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anuragtech_ai_20261225_081817662.jpg` | `1080×1350` | Engineering infographic: _"Vibe Coders, Create These 15 Files Before You Start Working On Your New Project"_ (`CONSTRAINTS.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `FLOW.md`, etc.). | Confirms documentation discipline already covered by `AGENTS.md`, `DECISION_LOG.md`, `PROGRESS.md`. Not a UI layout mockup.                                                  |
| `phanik_ig_20261225_081714138.jpg`     | `1440×1800` | Carousel cover: _"10 Antigravity Commands"_ on dark background with bold white/red condensed headline & circular arrow CTA.                                                          | Cover editorial styling only. Do not copy red accent (keep Gahariel Brushed Bronze `#C6A477`).                                                                               |
| `phanik_ig_20261225_081714139.jpg`     | `1440×1800` | Dark slide showing numbered italic serif headings (`01 /plan.`, `02 /grill-me.`), subtle hairline grid, recessed rounded input preview cards.                                        | **High fit for Gahariel Imperial Noir:** Pairs editorial serif numbering (`Cormorant Garamond`) with clean sans body (`Manrope`) and calm recessed input cards on `#101113`. |
| `phanik_ig_20261225_081714141.jpg`     | `1440×1800` | Continuation (`03 /goal.`, `04 /swarm.`), same dark obsidian grid + recessed card system.                                                                                            | Consistent editorial card rhythm for feature storytelling & onboarding steps.                                                                                                |
| `phanik_ig_20261225_081714142.jpg`     | `1440×1800` | Continuation (`05 /browser.`, `06 /btw.`).                                                                                                                                           | Same system; confirms generous vertical breathing room.                                                                                                                      |
| `phanik_ig_20261225_081714144.jpg`     | `1440×1800` | Continuation (`07 /learn.`, `08 /automation.`).                                                                                                                                      | Same system; clean section dividers without heavy card borders.                                                                                                              |
| `phanik_ig_20261225_081714156.jpg`     | `1440×1800` | Continuation (`09 /generative_ui.`, `10 /compact.`).                                                                                                                                 | Same system; sharp contrast between headline, muted helper copy, and interactive container.                                                                                  |

### B. Videos (23 MP4s — 4 Keyframes Each at 5%, 35%, 65%, 92%)

#### Tier 1 — Directly Applicable UI / UX / Engineering Patterns

| Filename                                    | Spec                | Sampled Timestamps (s)     | Observed Content                                                                                                                                                          | Gahariel Application                                                                                                                                                                                     |
| ------------------------------------------- | ------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tamimalarafat_20261225_081728985.mp4`      | `270×480`, `48.8s`  | `[2.4, 17.0, 31.6, 44.8]`  | _"Your app has 7 screens you never designed"_ — **Empty, Loading, Error, Success, Disabled, Offline** (_"Keep what they've seen, and say you're offline"_), **Skeleton**. | **Core UX standard across Web + Flutter:** Preserve previously fetched data under an honest offline banner; add clean skeleton loaders & explicit empty/error/disabled states on every workspace screen. |
| `riyam_design1_20261225_081632164.mp4`      | `270×480`, `28.9s`  | `[1.4, 10.0, 18.8, 26.5]`  | Architecture studio landing page (_"arqen studio"_): editorial serif + bold headline, warm monochrome photography grid, calm whitespace.                                  | **Public website & Brand presentation:** Reinforces Gahariel's architectural Imperial Noir restraint (`Cormorant Garamond` + `Manrope` on `#101113`).                                                    |
| `crownzdesigns_20261225_081705153.mp4`      | `270×480`, `27.5s`  | `[1.4, 9.6, 17.9, 25.2]`   | _"20 Animated Hero Sections"_ — Grid Beams, Bento Build, Dashboard Rise, Split Screen Slide-in, Floating Phone.                                                           | **Public flagship website:** Use restrained split-screen / bento showcase & static/reduced-motion phone preview frame for real product previews.                                                         |
| `nolanpierce_design_20261225_081513078.mp4` | `270×480`, `35.2s`  | `[1.8, 12.2, 22.9, 32.4]`  | Mobile-first financial/value comparison cards & structured invoice-style summary (_"Take control of your money"_).                                                        | **Finance / Saturday Accounts / Quotations:** Clear visual separation of line items, totals, and primary action.                                                                                         |
| `aiwithvimal_tamil_20261225_081447719.mp4`  | `270×480`, `132.4s` | `[6.5, 46.2, 86.0, 121.8]` | _"10 things a software engineer checks"_ — Bot protection, CI/CD, Auth, Authz, Security, Rate limits, Edge cases, Performance, Costs, Monitoring.                         | **Phase E release gate checklist:** Maps directly to Gahariel's `AGENTS.md` security & zero-cost invariants.                                                                                             |
| `baqar_dev_20261225_081812095.mp4`          | `270×480`, `42.0s`  | `[2.0, 14.6, 27.2, 38.6]`  | Pre-launch checks: _Page speed_ and _Secret scan_.                                                                                                                        | Verify bundle sizes, lazy routes, and zero tracked secrets before release.                                                                                                                               |

#### Tier 2 — Informational / Dev Tooling / Off-Topic Reels

| Filename                                      | Spec               | Sampled Timestamps (s)    | Observed Content                                                         | Status                                                                                    |
| --------------------------------------------- | ------------------ | ------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `lakeer_ai_20261225_081830396.mp4`            | `270×480`, `47.9s` | `[2.4, 16.8, 31.0, 44.0]` | Spec-driven workflow (`SPEC -> PLAN -> TASK 1..4`).                      | Informational workflow pattern.                                                           |
| `madhavaraj__20261225_081424419.mp4`          | `270×480`, `38.8s` | `[1.9, 13.5, 25.1, 35.6]` | Security prompt tips (`07 /protect-against-xss`, `16 /secure-database`). | Already enforced in `apps/api`.                                                           |
| `nish_developer_20261225_081349936.mp4`       | `270×480`, `35.8s` | `[1.8, 12.5, 23.1, 32.9]` | Code dependency graph / token reduction concept (_SpannerCG_).           | Matches AI-credit discipline.                                                             |
| `code_banger_20261225_081326225.mp4`          | `270×480`, `37.8s` | `[1.9, 13.1, 24.5, 34.6]` | Self-hosted WhatsApp OTP gateway (_OpenWA-OTP_).                         | **Not adopted** — keep passkeys + ADR-013 secure auth; no unofficial WhatsApp automation. |
| `farhannrakhangi_20261225_081753394.mp4`      | `270×480`, `35.0s` | `[1.8, 12.2, 22.8, 32.1]` | Zero-cost mobile app build/install promo (`$0`).                         | Already exceeded by signed Flutter APK + AAB.                                             |
| `aaditya_co_20261225_081323066.mp4`           | `270×480`, `55.2s` | `[2.8, 19.2, 35.9, 50.8]` | Startup infra/pricing explainer reel.                                    | Informational only.                                                                       |
| `aiwithragulvasudevan_20261225_081720465.mp4` | `270×480`, `58.0s` | `[2.9, 20.2, 37.6, 53.2]` | Reel on protecting code/apps from cloning.                               | Informational (see server-authoritative anti-piracy in `AGENTS.md`).                      |
| `kruksi_ai_20261225_081802054.mp4`            | `270×480`, `31.0s` | `[1.5, 10.8, 20.1, 28.5]` | 3D website agency demo promo.                                            | Not relevant to task-critical construction OS.                                            |
| `phanik_ig_20261225_081714166.mp4`            | `384×480`, `15.0s` | `[0.8, 5.2, 9.8, 13.8]`   | Outro promo pointing to setup guide library.                             | Not a UI design mockup.                                                                   |
| `powerhouse_18_20261225_081653006.mp4`        | `270×480`, `30.2s` | `[1.5, 10.5, 19.6, 27.8]` | Hackathon free API directory reel.                                       | Not relevant.                                                                             |
| `preffinity_official_20261225_081355422.mp4`  | `270×480`, `50.0s` | `[2.5, 17.5, 32.5, 46.0]` | AI agent plugins/skills promo.                                           | Not a UI design mockup.                                                                   |
| `sachin_raghav__20261225_081431472.mp4`       | `270×480`, `61.4s` | `[3.0, 21.4, 39.9, 56.4]` | Multi-agent IDE switcher (_Orca_) promo.                                 | Not a UI design mockup.                                                                   |
| `shammuspace_20261225_081320080.mp4`          | `270×480`, `40.9s` | `[2.0, 14.2, 26.5, 37.5]` | Lead-finder radar animation reel.                                        | Not aligned with Imperial Noir restraint.                                                 |
| `sohelshaik_10_20261225_081413870.mp4`        | `270×480`, `74.0s` | `[3.6, 25.9, 48.0, 68.0]` | Free LLM API setup tutorial.                                             | Not relevant (no paid/external AI APIs in Gahariel).                                      |
| `wdf_ai_20261225_081342882.mp4`               | `270×480`, `42.2s` | `[2.0, 14.8, 27.4, 38.8]` | Code review skill reel (_"Top Devs Never Push Code Directly"_).          | Informational workflow note.                                                              |
| `aditya_nizara_20261225_081659384.mp4`        | `270×480`, `19.8s` | `[0.9, 6.9, 12.8, 18.1]`  | Windows DXCache cleanup tip.                                             | Unrelated to Gahariel.                                                                    |
| `trickpilot_20261225_081604896.mp4`           | `270×480`, `45.9s` | `[2.2, 16.0, 29.8, 42.1]` | Windows RAM reservation tip.                                             | Unrelated to Gahariel.                                                                    |

---

## 2. External Social Links (6 Facebook + 5 Instagram)

Checked via HTTP OpenGraph metadata on `2026-12-25` (no login-wall bypassing).

| #    | URL                                             | Status          | Accessible Metadata Summary                                                                    |
| ---- | ----------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------- |
| FB-1 | `https://www.facebook.com/share/r/1BhSCdbEGN/`  | `Metadata only` | Reel: _"Don't open Claude Code again until you install these 5..."_ (AI dev tooling).          |
| FB-2 | `https://www.facebook.com/share/r/1A37UVFDNr/`  | `Metadata only` | Reel: _"Launching app on play store with Claude ai"_.                                          |
| FB-3 | `https://www.facebook.com/share/v/1EJEA21X8a/`  | `INACCESSIBLE`  | TLS handshake timeout (`_ssl.c:1064: The handshake operation timed out`). Content not guessed. |
| FB-4 | `https://www.facebook.com/share/r/1AC3RjUrXH/`  | `Metadata only` | Reel: _"If your API key is in your vibe-coded Replit app, someone el..."_ (secrets hygiene).   |
| FB-5 | `https://www.facebook.com/share/v/1DZ7ALevJb/`  | `Metadata only` | Reel: _"5 Claude Plugin to make your Claude 10x."_ (AI dev tooling).                           |
| FB-6 | `https://www.facebook.com/share/v/14vqS7KYQKB/` | `Metadata only` | Reel: _"Top 1% people use these tools. AI Iceberg."_ (AI dev tooling).                         |
| IG-1 | `https://www.instagram.com/reel/DhU_LEUCaGN/`   | `Metadata only` | `@nanolearny`: _"How to secure your..."_ (security reel).                                      |
| IG-2 | `https://www.instagram.com/reel/DhVvJr-RRra/`   | `Metadata only` | `@samajhgaya.tech`: *VibeCode 101                                                              | AI, System Design, DevOps*. |
| IG-3 | `https://www.instagram.com/reel/DhSZLBKyEXm/`   | `Metadata only` | `@ahmadw.ai`: _"Comment FAST..."_ (AI dev tooling).                                            |
| IG-4 | `https://www.instagram.com/reel/DhVLCrdtKaS/`   | `Metadata only` | `@veriqon.qa`: _Software Testing & QA_.                                                        |
| IG-5 | `https://www.instagram.com/reel/DhV1hQhouxc/`   | `Metadata only` | `@m.hassan.bin.khalid`: Software engineering reel.                                             |

_Note: Social video bodies require interactive/authenticated playback; no unverified visual details were invented._

---

## 3. Unified Gahariel Design System Directives (Applied Across Web + Android)

Based strictly on the Tier-1 references and `AGENTS.md`:

1. **Palette & Typography (Unchanged Official Tokens):**
   - Imperial Black `#101113`, Graphite `#242528`, Brushed Bronze `#C6A477` (accents/borders/large headings/dark-on-bronze badges only), Pearl Ivory `#F1EDE6`, Platinum Grey `#929395`.
   - Locally bundled `Cormorant Garamond` (editorial headings & section numerals inspired by `phanik_ig_*` and `riyam_design1_*`), `Manrope` (UI/body), `Noto Sans Kannada` (native Kannada legibility).
2. **The 7 Mandatory App States (from `tamimalarafat_20261225_081728985.mp4`):**
   - Standardize reusable **Empty**, **Loading (Skeleton)**, **Error (Retry)**, **Success**, **Disabled**, **Offline (Preserve cached data + honest banner)** components across Flutter (`apps/mobile/lib/core/ui/state_views.dart`) and Web (`apps/web/src/components/`).
3. **Calm Card Hierarchy & Editorial Numbering (from `phanik_ig_*` + `nolanpierce_design_*`):**
   - Replace repetitive thick outlined boxes with calm tonal surfaces (`#242528` / `#18191D`), hairline subtle dividers (`rgba(198,164,119,0.22)`), clear tabular Indian rupee (`₹`) alignment, and concise section numbers on key marketing/onboarding flows.
4. **Motion & Accessibility:**
   - Respect `prefers-reduced-motion: reduce` globally on Web and avoid heavy animations on affordable Android devices. Maintain High-Contrast toggle (`data-contrast="high"`) and `>= 48x48px` touch targets.
