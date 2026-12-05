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
  darkPalette,
  lightPalette,
  statePalette,
} from '../../theme/colors';
import { MIN_TEXT_PX, contrastRatio, inkOn, WCAG_AA_NORMAL } from '../../theme/colorTokens';
import { qualityCode } from '../../utils/colorMapping';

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
    'matches the snapshot for %s on the dark palette',
    (state: ColorState) => {
      const { container } = render(
        <ColorCode state={state} icon="●" label={`State ${state}`} palette={darkPalette} />,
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

  it.each(COLOR_STATES)('prints %s inline at AA on its own tint', (state: ColorState) => {
    const { container } = render(<ColorCode state={state} label="x" />);
    const chip = container.firstChild as HTMLElement;
    const { foreground, surface } = statePalette(state, lightPalette);
    expect(chip.style.color).toBe(hexToCss(foreground));
    expect(chip.style.background).toBe(hexToCss(surface));
    expect(contrastRatio(foreground, surface)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
  });

  it.each(COLOR_STATES)('prints %s solid at AA on its own fill', (state: ColorState) => {
    const { container } = render(<ColorCode state={state} label="x" variant="solid" />);
    const chip = container.firstChild as HTMLElement;
    const { foreground } = statePalette(state, lightPalette);
    expect(chip.style.background).toBe(hexToCss(foreground));
    expect(chip.style.color).toBe(hexToCss(inkOn(foreground)));
  });

  it('uses the dark palette when it is given one', () => {
    const { container } = render(<ColorCode state="good" label="Good" palette={darkPalette} />);
    const chip = container.firstChild as HTMLElement;
    expect(chip.style.color).toBe(hexToCss(darkPalette.good));
    expect(chip.style.color).not.toBe(hexToCss(lightPalette.good));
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
