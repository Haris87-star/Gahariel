# Gahariel Android — Architectural Editorial Design System (`v0.13.0` Proposal)

> **Goal:** Replace generic box-after-box administration cards with a cohesive, unmistakable **Architectural Editorial Construction OS** — grounded directly in `docs/REFERENCE_ANALYSIS.md` (`phanik_ig_*` obsidian editorial hierarchy & recessed input bars, `riyam_design1_*` calm warm-monochrome rhythm, `crownzdesigns_*` asymmetric bento grids, `nolanpierce_design_*` clear tabular rupee hierarchy, `tamimalarafat_*` 7 mandatory states).
> **Zero Invented Data:** Every number, status, count, and label comes strictly from real backend/local state. No synthetic progress percentages, KPIs, or placeholder mockups.

---

## 1. Layout & Composition Principles

1. **No Rounded-Card Soup:** Eliminate repetitive bordered rounded rectangles wrapping every list row. Use **open canvas backgrounds** (`#101113` dark / `#F6F3EC` light) structured with **hairline dividers** (`1px`, subtle gold/warm-slate tint at `14–22%`), **generous vertical rhythm** (`24–32dp` between sections), and **tonal recessed surfaces** (`#181A1E` / `#EFECE4`) strictly for interactive focal blocks.
2. **Asymmetric Bento Rhythm:** Lead dashboards with **one dominant anchor block** (display metric + breakdown bar) paired beside compact stacked secondary tiles — never three identical equal-width boxes.
3. **Editorial Index Numbering:** Prefix primary portfolio rows with crisp muted numerals (`01`, `02`, `03`...) in the spirit of architectural monographs (`phanik_ig_*`).
4. **Honest Navigation & Role Focus:** Each workspace adopts the geometry its user actually needs:
   - **Contractor / Sites:** Portfolio Masthead → Asymmetric Bento Summary → Horizontal Quick-Action Rail → Architectural Ledger List.
   - **VoiceOS / Simple Mode:** Site Context Pill → Centered Concentric Acoustic Mic Deck → 2×2 Tonal Touch-Action Grid → Recessed Secondary Command Bar.

---

## 2. Typography Scale (Tabular Numerals & Kannada Parity)

| Role                  | Size / Weight                          | Tracking | Usage                                     |
| --------------------- | -------------------------------------- | -------- | ----------------------------------------- |
| **Hero Numeral**      | `44sp` / `w300–w700`, `tabularFigures` | `-1.2`   | Active sites count, Weekly net cashflow   |
| **Display Masthead**  | `24sp` / `w700`                        | `-0.4`   | Screen title (`Portfolio`, `VoiceOS`)     |
| **Eyebrow / Section** | `10.5sp` / `w800`, uppercase           | `+1.4`   | `ACTIVE SITES`, `COMPLETED & HANDED OVER` |
| **Row Headline**      | `15.5sp` / `w600`                      | `0`      | Site name, client name, worker name       |
| **Meta / Code**       | `12sp` / `w500`                        | `+0.2`   | Site code, city, trade label              |
| **Rupee Value**       | `tabularFigures`                       | `0`      | Exact integer-paise INR formatting        |

_Kannada copy automatically uses native font metrics with comfortable `1.35×` line height so vowel signs never clip._

---

## 3. Spacing, Radius & Surface System

- **Grid base:** `4dp` (`8`, `12`, `16`, `20`, `24`, `32`).
- **Screen horizontal gutter:** `20dp` (more editorial breathing room than cramped `12–16dp`).
- **Surface Hierarchy (Dark — Imperial Noir):**
  - Canvas: `#101113` (Imperial Black)
  - Elevated Bento Surface: `#17191D` (borderless or ultra-subtle `1px` `rgba(198,164,119,0.16)`)
  - Recessed Prompt / Input Bar: `#0B0C0E` with `1px` `rgba(198,164,119,0.22)`
  - Hairline Divider: `rgba(241,237,230,0.09)`
- **Surface Hierarchy (Light — Architectural Ivory):**
  - Canvas: `#F6F3EC`
  - Elevated Bento Surface: `#FFFFFF`
  - Recessed Prompt / Input Bar: `#ECE7DC`
  - Hairline Divider: `rgba(16,17,19,0.09)`

---

## 4. Screen 1 & 2 Pilot Scope (For Visual Approval Before Full Rollout)

1. **`contractor_workspace.dart` (`_OperationsTab` — Contractor Dashboard & Sites):**
   - Editorial Masthead (no enclosing card) with live sync status dot & compact **`+ New Site`** button.
   - **Asymmetric Bento Grid:** Tall left tile (Active Site count in `44sp` + subtle Active/Completed proportional bar using real counts only) + stacked right column (Workforce count tile + Sync status tile).
   - **Horizontal Quick-Action Rail:** `Attendance`, `Expense`, `Payment`, `VoiceOS` — directly wired to existing sheets & tab switcher.
   - **Architectural Ledger Site List:** Open-canvas rows with `01`, `02` index numbers, hairline dividers, bold name, code/city meta, crisp status tag, separated into **ACTIVE** vs **COMPLETED & HANDED OVER**.
2. **`simple_mode_screen.dart` (VoiceOS Studio Console):**
   - Compact Target Site Context Pill (explicitly distinguishes Active vs Completed sites — never silently treating a completed site as active).
   - **Centered Concentric Acoustic Orb** (`136dp` core button inside concentric champagne-gold hairline rings reflecting `idle` / `listening` / `processing` / `confirming` / `error`).
   - **2×2 Tonal Bento Touch Grid** (large `>= 92dp` targets for non-literate users).
   - **Recessed Secondary Command Bar** docked cleanly below as text fallback.

_Wait for founder visual feedback on real Vivo V2348 screenshots of `v0.13.0` before rolling this exact grammar across Clients, Labour, Money, Project Details, and Web._
