/**
 * The swatch, in every state and both themes.
 *
 * The snapshots exist so a change to a colour or a word shows up as a diff a
 * reviewer reads, rather than as a screenshot nobody compares.
 */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ColorCode } from '../ColorCode';
import {
  COLOR_STATES,
  type ColorState,
  nightPalette,
  dayPalette,
  statePalette,
} from '../../theme/colors';
import { MIN_TEXT_PX, contrastRatio, inkOn, WCAG_AA_NORMAL } from '../../theme/colorTokens';
import { isAbnormal, isDegraded, qualityCode } from '../../utils/colorMapping';

describe('ColorCode', () => {
  it.each(COLOR_STATES)('renders %s with its word', (state: ColorState) => {
    render(<ColorCode state={state} label={`State ${state}`} icon="●" />);
    const chip = screen.getByTestId(`colorcode-${state}`);
    expect(chip).toHaveAttribute('data-state', state);
    expect(chip).toHaveTextContent(`State ${state}`);
  });

  it.each(COLOR_STATES)('matches the snapshot for %s, inline', (state: ColorState) => {
    const code = { state, icon: '●', label: `State ${state}` };
    const { container } = render(<ColorCode {...code} />);
    expect(container.firstChild).toMatchSnapshot();
  });

  it.each(COLOR_STATES)('matches the snapshot for %s, solid', (state: ColorState) => {
    const { container } = render(
      <ColorCode state={state} icon="●" label={`State ${state}`} variant="solid" />,
    );
    expect(container.firstChild).toMatchSnapshot();
  });

  it.each(COLOR_STATES)(
    'matches the snapshot for %s on the night palette',
    (state: ColorState) => {
      const { container } = render(
        <ColorCode state={state} icon="●" label={`State ${state}`} palette={nightPalette} />,
      );
      expect(container.firstChild).toMatchSnapshot();
    },
  );

  it('shows the word even when no mark is given', () => {
    render(<ColorCode state="good" label="Good" />);
    expect(screen.getByTestId('colorcode-good')).toHaveTextContent('Good');
  });

  it('hides the mark from a screen reader, which reads the word instead', () => {
    const { container } = render(<ColorCode state="fault" icon="✕" label="Fault" />);
    const mark = container.querySelector('[aria-hidden="true"]');
    expect(mark).not.toBeNull();
    expect(mark).toHaveTextContent('✕');
  });

  it('takes a longer reading as a title', () => {
    render(<ColorCode state="stale" label="Stale" title="Last read 4 min ago" />);
    expect(screen.getByTestId('colorcode-stale')).toHaveAttribute(
      'title',
      'Last read 4 min ago',
    );
  });

  it('takes a test id of its own', () => {
    render(<ColorCode state="good" label="Good" testId="legend-good" />);
    expect(screen.getByTestId('legend-good')).toBeInTheDocument();
  });

  it('never sets its text below the readable floor', () => {
    const { container } = render(<ColorCode state="good" label="Good" />);
    const chip = container.firstChild as HTMLElement;
    expect(chip.style.fontSize).toBe(`${MIN_TEXT_PX}px`);
    expect(Number(chip.style.lineHeight)).toBeGreaterThanOrEqual(1.4);
  });

  it.each(COLOR_STATES)('prints %s outlined at AA on the panel', (state: ColorState) => {
    const { container } = render(<ColorCode state={state} label="x" variant="outline" />);
    const chip = container.firstChild as HTMLElement;
    const { ink, edge } = statePalette(state, dayPalette);
    expect(chip.style.color).toBe(hexToCss(ink));
    expect(chip.style.background).toBe('transparent');
    expect(chip.style.borderColor).toBe(hexToCss(edge));
    expect(contrastRatio(ink, dayPalette.surface)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
  });

  it.each(COLOR_STATES)('prints %s solid at AA on its own fill', (state: ColorState) => {
    const { container } = render(<ColorCode state={state} label="x" variant="solid" />);
    const chip = container.firstChild as HTMLElement;
    const { fill } = statePalette(state, dayPalette);
    expect(chip.style.background).toBe(hexToCss(fill));
    expect(chip.style.color).toBe(hexToCss(inkOn(fill)));
  });

  // ISA-101: only an abnormal state earns a block of colour, and a reading you
  // cannot trust is marked without using colour at all.
  it.each(COLOR_STATES)('gives %s the weight its state earns', (state: ColorState) => {
    const { container } = render(<ColorCode state={state} label="x" />);
    const chip = container.firstChild as HTMLElement;
    const expected = isAbnormal(state) ? 'solid' : 'outline';
    expect(chip.getAttribute('data-variant')).toBe(expected);
    expect(chip.style.background).toBe(
      expected === 'solid' ? hexToCss(statePalette(state, dayPalette).fill) : 'transparent',
    );
  });

  it.each(COLOR_STATES)(
    'dashes %s’s edge only when the reading is doubtful',
    (state: ColorState) => {
      const { container } = render(<ColorCode state={state} label="x" />);
      const chip = container.firstChild as HTMLElement;
      expect(chip.style.borderStyle).toBe(isDegraded(state) ? 'dashed' : 'solid');
    },
  );

  it('uses the night palette when it is given one', () => {
    const { container } = render(
      <ColorCode state="good" label="Good" palette={nightPalette} />,
    );
    const chip = container.firstChild as HTMLElement;
    expect(chip.style.color).toBe(hexToCss(nightPalette.good));
    expect(chip.style.color).not.toBe(hexToCss(dayPalette.good));
  });

  it('carries the quality words the tiles use', () => {
    const code = qualityCode('out_of_range');
    render(<ColorCode state={code.state} icon={code.icon} label={code.label} />);
    expect(screen.getByTestId('colorcode-warning')).toHaveTextContent('Out of range');
  });
});

/** jsdom reports inline colours as `rgb(r, g, b)`. */
function hexToCss(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}
