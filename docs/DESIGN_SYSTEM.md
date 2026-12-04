# Design System — Imperial Noir

**Identity:** Handcrafted architectural luxury paired with uncompromising site readability and Kannada-first usability.

---

## 1. Official Design Tokens

| Token Name            | Hex       | Role                                                                                                           |
| :-------------------- | :-------- | :------------------------------------------------------------------------------------------------------------- |
| `--nn-imperial-black` | `#101113` | Primary application canvas, header/rail surfaces, high-contrast dark background                                |
| `--nn-graphite`       | `#242528` | Elevated surfaces, cards, sheets, input wells                                                                  |
| `--nn-brushed-bronze` | `#C6A477` | Signature architectural hairline borders, active indicators, primary CTA fills (with `#101113` text), monogram |
| `--nn-pearl-ivory`    | `#F1EDE6` | Primary readable text on dark surfaces; warm architectural paper surface for printable quotes/contracts        |
| `--nn-platinum-grey`  | `#929395` | Secondary metadata, timestamps, subtle dividers (large/secondary only; check contrast)                         |

**Semantic Status Tokens (Restrained Architectural Tones — NO Neon):**

- `--nn-status-verified`: `#3D7A5A` (Muted Emerald — approved, synced, passed inspection)
- `--nn-status-attention`: `#C68B3C` (Warm Amber — pending review, offline queued)
- `--nn-status-critical`: `#B54B4B` (Architectural Terracotta Crimson — disputed, rejected, blocked, error)

---

## 2. Typography & Font Licensing

All fonts MUST be **locally bundled** under `packages/ui/fonts/` as `woff2` subsets (with `SIL Open Font License 1.1` included in `packages/ui/fonts/LICENSE.txt`) so slow-3G and offline PWAs never suffer FOUT or external font CDN failures:

1. **Interface & Numerals:** `Manrope` (weights 400, 500, 600, 700) with `font-variant-numeric: tabular-nums` on all INR currency figures and tables.
2. **Editorial & Brand Headings:** `Cormorant Garamond` (weights 500, 600) used strictly for public business titles, contract cover headers, and architectural section headings—never for dense forms or small mobile labels.
3. **Kannada Script:** `Noto Sans Kannada` (weights 400, 500, 600, 700) paired with `line-height: 1.55` to prevent ascender/ottakshara clipping.

---

## 3. Custom Architectural `NN` Monogram

- Bespoke geometric SVG monogram (`packages/ui/components/NirmaanMonogram.tsx`) inspired by interlocking structural columns and load-bearing lintels (`1.5px` architectural stroke in `#C6A477` over `#101113`).
- Provided in 3 sizes (`24px` favicon/nav, `48px` header, `96px` splash/contract seal) with `aria-hidden="true"` when paired with wordmark.

---

## 4. Contrast & Accessibility Rules (WCAG 2.2 AA)

- **Critical Bronze Contrast Guardrail:** `#C6A477` on `#242528` has a contrast ratio of roughly `~5.4:1` (passes AA normal text, tight on small bold text), while `#C6A477` on `#F1EDE6` fails contrast completely. Therefore:
  - **NEVER** render `#C6A477` text on light (`#F1EDE6`) surfaces (use `#101113` or `#6E522B` dark bronze on paper surfaces).
  - **Primary Buttons:** `#C6A477` fill with `#101113` bold text (`> 7.5:1` contrast).
  - **Minimum Body Text:** `15px` (`0.9375rem`) for English, `16px` (`1rem`) for Kannada; minimum `12px` strictly forbidden for interactive labels.
- **Touch Targets:** Minimum `48x48px` on all interactive buttons, tabs, and checkboxes; `>= 64px` height for primary site & VoiceOS action buttons.
- **Simplified High-Contrast Accessibility Mode (`data-contrast="high"`):**
  - Available via one-tap toggle in top bar & login screen (persisted per user + localStorage).
  - Switches canvas to pure `#000000` (or `#FFFFFF` light paper option) with `#FFFFFF` text, `2px` crisp `#F1EDE6` borders, disables translucent overlays and subtle shadows, enlarges primary labels (`>= 18px`), and replaces subtle icon buttons with bold icon+label tiles.
- **Reduced Motion:** `MotionConfig reducedMotion="user"` wraps the root app; transitions are subtle (`<= 220ms`, opacity/transform only).

---

## 5. Human-Centred Role Architecture & Zero AI Slop Standards

Nirmaan Nexus must look and operate like a bespoke architectural construction platform—never a generic SaaS template:

- **Prohibited Visual & Content Anti-Patterns:**
  - Reusing the same generic KPI-grid + table dashboard template across every user role.
  - Excessive rounded pill cards, translucent glassmorphism layers, neon glows, multi-stop gradients, or decorative sparklines.
  - Unnecessary status/category badges, random decorative icons, or gratuitous entrance animations.
  - Artificial marketing hyperbole, repetitive feature blurbs, fake user counts, invented testimonials, placeholder buttons, or unnatural literal Kannada translations.
- **Role-Specific Design Grammar:**
  1. **Contractor (Standard):** Operational command center prioritizing fast entry, separated ProfitGuard financial buckets, and ScopeLock pipeline state.
  2. **Contractor (Simplified / Literacy-Independent Mode):** Prominent centered Microphone CTA (`ಮಾತನಾಡಿ` / Speak) above a compact 2-column grid of recognizable operational icons (`Expenses`, `Payments`, `Workers`, `Attendance`, `Sites`, `Listen to accounts`) using crisp, natural local Kannada labels (`>= 64px` touch targets), zero lengthy Kannada paragraphs or dev phase vocabulary, large numeric `0–9` keypad + binary Save/Fix confirmation screens (never relying on fleeting toast error reading), worker avatar photos (with consent) + spoken audio cues & replay controls (staged with VoiceOS in Phase 7).
     _(Rule: Automated Axe WCAG 2.2 AA compliance is necessary but NEVER sufficient to claim literacy-independent usability until representative non-literate user trials confirm task completion.)_
  3. **Homeowner / Customer:** Calm editorial progress dossier focused on confidence—project photographs, milestones, upcoming activities, pending work-change approvals, payment transparency, construction documents, and building passport—without technical `DTO` phrasing or contractor cost clutter.
  4. **Worker / Subcontractor:** Lightweight mobile-first view prioritizing assigned site work, attendance, wage/payment clarity, materials requests, site photos, and spoken cues with oversized controls.
  5. **Supplier:** Focused purchase-order & delivery-challan fulfillment workflow.
  6. **Founder Command Centre:** Distinct platform-governance layout (infra health, hosting quotas, tenant lifecycle, security events, audit stream, release/backup state) separated visually and structurally from contractor operations.
- **Mobile Navigation & Landing Craft Rules:**
  - Public landing pages foreground customer/homeowner/contractor value and architectural storytelling rather than internal phase numbers, `P0/P1/P2` tags, or 20-card grids.
  - Mobile layouts (`320px`, `360px`, `390px`, `430px`) keep headers single-row and compact via an accessible drawer/menu for secondary preferences, anchor bottom navigation with `env(safe-area-inset-bottom)`, and reserve `main` bottom padding so fixed navigation never obscures scrolled content.
  - Raw database enum labels (`contractor_approved`, `implemented`, `planning`, etc.) MUST be mapped to human-readable EN/KN status labels in every user-facing workspace.

---

## 6. Mandatory Phase Visual & Craft Quality Gate

Before any phase is approved, engineering MUST:

1. Render and visually inspect desktop (`1440px`) and mobile (`320px`/`360px`/`390px`/`430px`) screens, verifying scrolling clearance above fixed bottom bars.
2. Exercise every implemented interactive control and verify live backend behavior where applicable.
3. Run accessibility (`@axe-core/playwright` WCAG 2.2 AA), responsive overflow, and console-error checks.
4. Review English and Kannada phrasing for clarity and check for leftover placeholder/stub content.
5. **Explicitly report any remaining generic, unfinished, or rough design elements** rather than claiming perfection.

---

## 7. Phase 5 Simplicity-First Progressive Disclosure & Table Accessibility

- **Maximum Backend Capability with Minimum Frontend Complexity:** Operational modules keep complete transactional capability while primary landing workspaces expose 4 clear categories (`Projects`, `Workers`, `Money`, `Customers`) and contextual `<details>` drawers / modal selectors to avoid visual density and repetitive chrome.
- **Keyboard-Accessible Scrollable Data Tables (`DataTable`):** Horizontally scrollable table wrappers explicitly bind `role="region"`, `aria-label={caption}`, `tabIndex={0}`, and high-contrast focus outlines (`focus-visible:outline-[#C6A477]`) so keyboard/Safari mobile users satisfy WCAG 2.2 AA (`scrollable-region-focusable`).
- **Print-Safe Document Studio & Bilingual EN/KN Restraint:** Declarative template styling renders cleanly on high-contrast Pearl Ivory (`#F1EDE6`) / Obsidian Ink (`#101113`) print sheets using user-selected `#RRGGBB` border/header accents without unsafe HTML, paired with crisp Pearl-on-Obsidian QR code SVGs (`#101113` on `#F1EDE6`) and strictly natural Kannada/English copy (`ADR-033`).
