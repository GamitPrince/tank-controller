# S-126: Colour Code with Text

**Story ID:** S-126  
**Goal:** Implement the colour design system for the dashboard—extract colour tokens from P1-26 Figma designs, build reusable colour + text components, and apply colour coding to all signal tiles (green/amber/red/grey) with text labels for accessibility.  
**Phase:** Phase 1 — read-only monitoring, accessible design  

## Component(s)

- Dashboard (TypeScript/React SPA, `dashboard/`)
- Design system (colour tokens, theme module)

## Review flags

- One non-author collaborator approval required (prinz-assists, QA lead)
- Not a safety story (EE approval not required)

## Decisions already made

- ADR-0008: Design: colour plus text, tablet usable with gloves; high contrast for 50°C outdoor ambient
- P1-26 (Figma): designs in `Dark Theme/` and `Light Theme/` folders at repo root; colour palette defined
- S-125: Main tank screen uses placeholder colours; real tokens needed
- S-083, S-084: Liveness states: live (green), stale (grey), time-unknown (grey)
- Quality states: good (green), out-of-range (amber), failed-sensor (red), fault (grey/red)
- No blue element (outdoor site readability, colour-blindness accommodation)

## Files to create or change

**New:**
- `dashboard/src/theme/colors.ts` — colour tokens (hex/RGB values) extracted from P1-26 designs
- `dashboard/src/theme/colorTokens.ts` — WCAG contrast ratios, palette exports
- `dashboard/src/components/ColorCode.tsx` — reusable colour swatch component with text label
- `dashboard/src/utils/colorMapping.ts` — quality/liveness → colour lookup functions
- `dashboard/src/components/__tests__/ColorCode.test.tsx` — snapshot tests for each state
- `dashboard/src/utils/__tests__/colorMapping.test.ts` — quality/liveness mapping tests

**Update:**
- `dashboard/src/components/MetricTile.tsx` — apply colour tokens and text labels (from S-125 placeholder)
- `dashboard/src/theme/index.ts` — export colour tokens for app-wide use
- `dashboard/tailwind.config.js` or `dashboard/vite.config.ts` — theme/CSS variable configuration (if using Tailwind or CSS-in-JS)

## Interfaces touched

**No API changes.** This story is design system only; uses data from S-125 (`quality`, `liveness` values).

**Data structures:**
```typescript
// Colour token type
{
  name: "green-good" | "amber-warning" | "red-critical" | "grey-stale" | "grey-unknown",
  hex: string,       // e.g. "#22c55e"
  rgb: string,       // e.g. "rgb(34, 197, 94)"
  textColor: string, // "white" or "black" for contrast
  wcagAA: boolean,   // passes WCAG AA (4.5:1 contrast ratio)?
}

// Quality → colour mapping
quality: "good" → green
quality: "out-of-range" → amber
quality: "failed-sensor" → red
quality: "fault" → grey or red

// Liveness → colour mapping
liveness: "live" → no change (colour per quality)
liveness: "stale" → grey (override quality colour)
liveness: "time-unknown" → grey (override quality colour)
```

## Acceptance criteria

1. ✓ **Colour palette extracted from P1-26 designs:**
   - Four base colours: green (good/live), amber (warning), red (critical), grey (stale/unknown)
   - Hex and RGB values documented
   - No blue element used

2. ✓ **Contrast ratio compliance:**
   - All text on colours meets WCAG AA (4.5:1 for normal text, 3:1 for large text)
   - High-contrast mode for 50°C outdoor ambient (readable at distance, in bright sunlight)
   - Tested with axe-core or lighthouse-ci

3. ✓ **Colour + text labels:**
   - Every signal tile shows both colour and text: "Live" (green), "Stale" (grey), "Failed" (red), "Out of range" (amber)
   - Text is primary; colour is secondary (not colour-only encoding)
   - Font size ≥14px; line height ≥1.4

4. ✓ **Quality and liveness mapped:**
   - `quality: "good"` + `liveness: "live"` → green + "Live"
   - `quality: "good"` + `liveness: "stale"` → grey + "Stale"
   - `quality: "failed-sensor"` → red + "Failed"
   - `quality: "out-of-range"` → amber + "Out of range"
   - `liveness: "time-unknown"` → grey + "Unknown time"

5. ✓ **Reusable components:**
   - `ColorCode.tsx` exports swatch for use in multiple places (tiles, banners, legends)
   - Colour mapping functions testable independently
   - Tokens exportable as CSS variables or Tailwind config

6. ✓ **Unit tests at ≥80% coverage:**
   - Vitest + RTL
   - Snapshot tests: each colour state (good, stale, failed, out-of-range) × text label
   - WCAG contrast ratio tests (automated)
   - Quality/liveness mapping tests

7. ✓ **Dark and Light theme support:**
   - Colours defined for both themes (extract from P1-26 `Dark Theme/` and `Light Theme/` folders)
   - Text colour adapts (white on dark, black on light)
   - Toggle between themes (optional for Phase 1; at least support both)

## Test plan (local simulator)

**Unit tests (Vitest + RTL, run in CI):**
1. ColorCode component: render green/amber/red/grey with text labels; snapshot each
2. Colour contrast: axe-core audit each colour + text pair for WCAG AA compliance
3. Quality/liveness mapping: 4 quality × 3 liveness = 12 cases, verify correct colour + text
4. Dark/Light theme: render same component in both themes, verify text colour adapts

**Manual Playwright e2e (against real simulator):**
1. Navigate to main screen (S-125)
2. Verify metric tiles show colour + text (not colour alone)
3. Change device quality to "failed-sensor" (via simulator fault injection) → verify red + "Failed"
4. Wait 31 s without update → verify grey + "Stale"
5. Test colour contrast in browser DevTools Accessibility audit

**Accessibility spot-check (manual):**
1. Display colours on a printed page; check readability without colour (B&W printout)
2. Simulate colour blindness (Sim Daltonism plugin or Figma plugin)
3. Verify text labels are present and readable

## Out of scope

- Multi-theme switching UI (Phase 2)
- Dynamic colour adjustment based on ambient light (Phase 2)
- Colour legend or key on screen (shown in P1-21/22 together)
- Animation or transitions on colour change (Phase 2)
- Customization by user or customer (Phase 2)

## Open questions

**Decided 5 Dec 2026 (tech lead): ignore the P1-26 designs and build this as an industrial
application.** The palette now follows the ISA-101 / High Performance HMI convention instead of
the Figma frames. Questions 1 and 2 below are settled by that; 3 and 4 stand as built; 5 and 6
remain open.

`[Confirm]` ~~**1**~~ **— Settled. Where the colours come from: the convention, not the mockups.**
The P1-26 folders hold eight PNG screenshots per theme and no token sheet, and measured straight
most of their colours fail AA as text (`#4ecf27` is 2.04:1 on white, `#d54243` is 3.64:1 on
`#202020`). The first cut kept their hues and shifted lightness to clear AA. The tech lead then
set the designs aside entirely, so the palette is now built from process-industry convention —
neutral grey grounds, amber for a reading outside its range, red for a fault or a raised alarm,
grey for a reading that is no longer current — with lightness walked until every role clears AA.
The mockups are no longer the reference for colour.

`[Confirm]` ~~**2**~~ **— Settled: a typed module, matching S-125.** S-125 styles with inline
`CSSProperties` and no Tailwind or CSS-in-JS, so the tokens are a typed module (`src/theme/`)
re-exported from `src/theme/index.ts`. No Tailwind config, no CSS variables: introducing either
would change S-125's styling approach, which this story had no mandate for.

`[Confirm]` **3 — Grey for both stale and time-unknown: yes, and deliberately not blue.** Both
mean the same thing to an operator — the value is not a reading of now — so they share the grey
and are told apart by their words ("Not current", "Time not known") and by a dashed edge. The
suggested light blue or purple is rejected: criterion 1 forbids blue, blue washes out in
sunlight, and protanopia and deuteranopia both tend to read blue as grey, so it would be a
distinction that disappears for exactly the readers the text labels serve.

`[Confirm]` **4 — Wording kept from S-125, against criterion 4's table.** Criterion 4 reads
`good` + `stale` as "grey + Stale". The tile instead keeps the quality's own word ("Good") and
prints the liveness beside it ("Not current"). The colour is the same grey either way; the
operator gets both facts rather than one word that conflates them. Say so if the table was meant
literally. One exception was added deliberately: a **raised contact now reads "Alarm", not
"Good"** — a red badge saying "Good" is the sensor's view rather than the plant's, and on a tile
the two read as a contradiction. The sensor's own health is still in the accessible name.

`[Confirm]` ~~**5**~~ **— Settled 5 Dec 2026: the tank mimic is retinted, no cyan.** P1-26 drew
the level gauge in cyan `#11e4f3`, against criterion 1's "no blue". In fact S-125 never shipped
that cyan — it drew the fill in `colors.good`, so the product standing in the tank was green,
which rule 2 forbids just as plainly: product in a vessel is not a status. `TankGraphic` now uses
three neutral `vessel` tokens — `empty`, `material` and `mark` — the way a P&ID or a mimic panel
has always drawn material. All three read against one another at 3:1 or better, *including where
a graduation crosses the fill*, which is the contrast that actually matters: the level line is
what an operator reads from across the floor. Tested.

`[Confirm]` **6 — Theme switching is not wired.** Both palettes ship and every component takes a
`palette`, but the app always renders `day` (the pilot site is outdoors in daylight). A switch is
listed out of scope for Phase 1, and is now wiring rather than a redesign.

## Note on the acceptance criteria

Criterion 1 says "four base colours: green (good/live), amber, red, grey". All four exist and are
tested, but the ISA-101 rule above changes where they are *used*: green is a small outlined mark
on an otherwise grey tile rather than a tile-filling colour, because painting a healthy plant
green is what stops an operator noticing the tile that goes red. Criterion 4's twelve
quality/liveness combinations are actually fifteen — the API has five qualities (`good`, `stale`,
`out_of_range`, `fault`, `unconfigured`), not four — and all fifteen are tested.

## PR checklist notes

- [ ] Spec requirements met: four states, text labels on every tile
- [ ] Contrast ratios: WCAG AA verified for every role of every state, in both themes
- [ ] Colour + text: not colour-only encoding; text readable at 14 px and above
- [ ] Quality/liveness mapping: all 15 cases tested (5 qualities × 3 livenesses)
- [ ] Day/night palettes defined; every component takes one
- [ ] ColorCode: reusable, snapshot tests for each state and variant
- [ ] ISA-101: a normal tile stays grey, and only an abnormal state tints or fills
- [ ] Unit tests pass at ≥80% coverage (Vitest + RTL)
- [ ] No blue element (asserted by test over every token)
- [ ] No hardcoded colours in components (all from theme tokens)
- [ ] CHANGELOG.md updated
- [ ] AI-written code is readable and reviewed by a human (prinz-assists)
