/**
 * The tile, in every state it can be in.
 *
 * The snapshots cover each quality against each liveness, which is what the
 * test plan asks for, and the assertions above them pin the two behaviours a
 * snapshot would let slide: a stale value must say so, and a quality that
 * carries no value must show no figure.
 */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Liveness, Quality } from '../../api/types';
import { makeValue } from '../../test/fixtures';
import { signalById } from '../../signals/catalog';
import { colors } from '../../theme/colors';
import { MetricTile } from '../MetricTile';

const QUALITIES: readonly Quality[] = [
  'good',
  'stale',
  'out_of_range',
  'fault',
  'unconfigured',
];
const LIVENESSES: readonly Liveness[] = ['live', 'stale', 'time-unknown'];

const TEMPERATURE = signalById(2001)!;
const CONTACT = signalById(3016)!;

function renderTile(
  quality: Quality,
  liveness: Liveness,
  value: number | boolean | null = 8550,
  signal = TEMPERATURE,
) {
  return render(
    <MetricTile
      signal={signal}
      value={makeValue(signal.id, { quality, liveness, value })}
      ageMs={2400}
      liveness={liveness}
    />,
  );
}

/** The element holding the figure: the second child of the tile. */
function figureOf(testId: string): HTMLElement {
  const tile = screen.getByTestId(`tile-${testId}`);
  const figure = tile.children[1];
  if (!(figure instanceof HTMLElement)) {
    throw new Error('the tile has no figure element');
  }
  return figure;
}

describe('MetricTile', () => {
  it('shows the label, the scaled figure and the unit', () => {
    renderTile('good', 'live');
    const tile = screen.getByTestId('tile-temp_product_upper_a');
    expect(tile).toHaveTextContent('Upper A');
    expect(tile).toHaveTextContent('85.5');
    expect(tile).toHaveTextContent('°C');
  });

  it('shows the quality in words as well as in colour', () => {
    renderTile('out_of_range', 'live');
    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('Out of range');
  });

  it('shows the age', () => {
    renderTile('good', 'live');
    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('2 s ago');
  });

  describe('never shows stale data as live', () => {
    it('says a stale value is not current', () => {
      renderTile('good', 'stale');
      const tile = screen.getByTestId('tile-temp_product_upper_a');
      expect(tile).toHaveTextContent('Not current');
      expect(tile).not.toHaveTextContent('Live');
      expect(tile.dataset.current).toBe('false');
    });

    it('says a value whose time is not known is not current', () => {
      renderTile('good', 'time-unknown');
      const tile = screen.getByTestId('tile-temp_product_upper_a');
      expect(tile).toHaveTextContent('Time not known');
      expect(tile.dataset.current).toBe('false');
    });

    it('calls only a live value live', () => {
      renderTile('good', 'live');
      const tile = screen.getByTestId('tile-temp_product_upper_a');
      expect(tile).toHaveTextContent('Live');
      expect(tile.dataset.current).toBe('true');
    });

    it('greys the figure of a value that is no longer current', () => {
      renderTile('good', 'stale');
      // The figure wears the stale grey and not the good green, so the tile
      // does not look like a healthy current reading at a glance either.
      expect(figureOf('temp_product_upper_a')).toHaveStyle({ color: colors.stale });
      expect(figureOf('temp_product_upper_a')).not.toHaveStyle({ color: colors.good });
    });

    it('leaves a current good figure in plain text, not in the stale grey', () => {
      // S-126: a normal reading is not coloured at all — ISA-101 keeps colour
      // for what is wrong. What matters here is that it is not greyed out.
      renderTile('good', 'live');
      expect(figureOf('temp_product_upper_a')).toHaveStyle({ color: colors.text });
      expect(figureOf('temp_product_upper_a')).not.toHaveStyle({ color: colors.stale });
    });

    it('says it in the accessible name too, so a screen reader cannot be misled', () => {
      renderTile('good', 'stale');
      expect(screen.getByRole('group').getAttribute('aria-label')).toContain('Not current');
    });
  });

  describe('a quality that carries no value', () => {
    it('prints no figure for a fault, only the word', () => {
      renderTile('fault', 'live', null);
      const tile = screen.getByTestId('tile-temp_product_upper_a');
      expect(tile).toHaveTextContent('Fault');
      expect(tile).not.toHaveTextContent('85.5');
    });

    it('prints no figure for an unconfigured signal', () => {
      renderTile('unconfigured', 'live', null);
      const tile = screen.getByTestId('tile-temp_product_upper_a');
      expect(tile).toHaveTextContent('Not configured');
      expect(tile).not.toHaveTextContent('85.5');
    });
  });

  describe('a signal the device has not sent', () => {
    it('says there is no reading rather than showing a blank', () => {
      render(<MetricTile signal={TEMPERATURE} value={null} ageMs={null} liveness={null} />);
      const tile = screen.getByTestId('tile-temp_product_upper_a');
      expect(tile).toHaveTextContent('No reading');
      expect(tile).toHaveTextContent('age unknown');
      expect(tile.dataset.liveness).toBe('none');
    });

    it('is still named for a screen reader', () => {
      render(<MetricTile signal={TEMPERATURE} value={null} ageMs={null} liveness={null} />);
      expect(screen.getByRole('group').getAttribute('aria-label')).toBe(
        'Upper A (0°): No reading',
      );
    });
  });

  describe('a contact', () => {
    it('reads a closed normally-closed alarm contact as the alarm', () => {
      renderTile('good', 'live', true, CONTACT);
      expect(screen.getByTestId('tile-alarm_dry_run')).toHaveTextContent('Alarm');
    });

    it('reads an open one as normal', () => {
      renderTile('good', 'live', false, CONTACT);
      expect(screen.getByTestId('tile-alarm_dry_run')).toHaveTextContent('Normal');
    });

    it('shows a raised alarm in red, not in the healthy green of its quality', () => {
      // The sensor is good and what it reports is bad. Colouring this tile by
      // quality alone would sit it in the same green as the contacts beside it
      // reading Normal.
      renderTile('good', 'live', true, CONTACT);
      const tile = screen.getByTestId('tile-alarm_dry_run');
      expect(tile.dataset.raised).toBe('true');
      expect(figureOf('alarm_dry_run')).toHaveStyle({ color: colors.fault });
      expect(figureOf('alarm_dry_run')).not.toHaveStyle({ color: colors.good });
    });

    it('leaves an untripped contact alone, with no alarm colour on it', () => {
      renderTile('good', 'live', false, CONTACT);
      const tile = screen.getByTestId('tile-alarm_dry_run');
      expect(tile.dataset.raised).toBe('false');
      expect(tile).toHaveStyle({ background: colors.surface });
      expect(figureOf('alarm_dry_run')).toHaveStyle({ color: colors.text });
    });

    it('greys a raised alarm that is no longer current', () => {
      renderTile('good', 'stale', true, CONTACT);
      expect(figureOf('alarm_dry_run')).toHaveStyle({ color: colors.stale });
    });

    it('does not redden a running pump, whose true means running', () => {
      const pump = signalById(3022)!;
      renderTile('good', 'live', true, pump);
      const tile = screen.getByTestId('tile-status_inlet_pump');
      expect(tile.dataset.raised).toBe('false');
      expect(tile).toHaveStyle({ background: colors.surface });
      expect(figureOf('status_inlet_pump')).not.toHaveStyle({ color: colors.fault });
    });
  });

  it('is at least 48 px in both directions, for a gloved hand', () => {
    const { container } = renderTile('good', 'live');
    const tile = container.firstElementChild as HTMLElement;
    expect(Number.parseInt(tile.style.minHeight, 10)).toBeGreaterThanOrEqual(48);
    expect(Number.parseInt(tile.style.minWidth, 10)).toBeGreaterThanOrEqual(48);
  });

  describe('snapshots: every quality against every liveness', () => {
    for (const quality of QUALITIES) {
      for (const liveness of LIVENESSES) {
        it(`${quality} and ${liveness}`, () => {
          const value = quality === 'fault' || quality === 'unconfigured' ? null : 8550;
          const { container } = renderTile(quality, liveness, value);
          expect(container.firstChild).toMatchSnapshot();
        });
      }
    }
  });
});
