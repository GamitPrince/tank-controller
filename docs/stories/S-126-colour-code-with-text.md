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

`[Confirm]` — Extract colours from P1-26 `Dark Theme/` and `Light Theme/` folders? Are the hex values in design files or should they be measured from screenshots?

`[Confirm]` — Should the colour palette be exported as:
  - Tailwind config (if using Tailwind CSS)?
  - CSS variables (if using plain CSS)?
  - Emotion/styled-components theme (if using JS-in-CSS)?
  
(Plan: match whatever S-125 used; likely CSS variables or Tailwind.)

`[Confirm]` — Is grey the right choice for both stale and time-unknown? Or should time-unknown be a different colour (e.g. light blue or purple)?

## PR checklist notes

- [ ] Spec requirements met: four colours extracted, text labels on every tile
- [ ] Contrast ratios: WCAG AA (4.5:1) verified for all colour + text pairs
- [ ] Colour + text: not colour-only encoding; text is readable ≥14px
- [ ] Quality/liveness mapping: 12 cases tested (good/stale/failed/out-of-range × live/stale/unknown)
- [ ] Dark/Light theme support: colours defined for both; text colour adapts
- [ ] ColorCode component: reusable, snapshot tests for each state
- [ ] Unit tests pass at ≥80% coverage (Vitest + RTL)
- [ ] Axe-core audit: all colours pass WCAG AA
- [ ] No blue element
- [ ] No hardcoded colours in components (all from theme tokens)
- [ ] CHANGELOG.md updated
- [ ] AI-written code is readable and reviewed by a human (prinz-assists)
