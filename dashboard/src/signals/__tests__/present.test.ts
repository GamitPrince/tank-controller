import { describe, expect, it } from 'vitest';

import { colors } from '../../theme/colors';
import { signalById } from '../catalog';
import {
  ageAt,
  formatAge,
  formatValue,
  hasValue,
  isCurrent,
  isRaised,
  livenessText,
  qualityPresentation,
  tilePalette,
} from '../present';

function spec(id: number) {
  const found = signalById(id);
  if (found === undefined) {
    throw new Error(`the catalogue has no signal ${id}`);
  }
  return found;
}

describe('formatValue', () => {
  it('scales a loop current to milliamps', () => {
    expect(formatValue(spec(1001), 'good', 14_800)).toBe('14.80');
  });

  it('scales a PT100 to degrees', () => {
    expect(formatValue(spec(2001), 'good', 8550)).toBe('85.5');
  });

  it('shows the alarm word for a closed normally-closed contact', () => {
    expect(formatValue(spec(3016), 'good', true)).toBe('Alarm');
    expect(formatValue(spec(3016), 'good', false)).toBe('Normal');
  });

  it('shows running and stopped for an equipment contact', () => {
    expect(formatValue(spec(3022), 'good', true)).toBe('Running');
    expect(formatValue(spec(3022), 'good', false)).toBe('Stopped');
  });

  it('prints nothing for a quality that carries no value', () => {
    expect(formatValue(spec(2001), 'fault', null)).toBeNull();
    expect(formatValue(spec(2001), 'unconfigured', null)).toBeNull();
  });

  it('prints nothing when the value is missing even though the quality allows one', () => {
    expect(formatValue(spec(2001), 'good', null)).toBeNull();
  });

  it('still prints an out-of-range reading, because it is flagged not hidden', () => {
    expect(formatValue(spec(2001), 'out_of_range', 21_000)).toBe('210.0');
  });

  it('refuses a boolean where the signal expects a number', () => {
    expect(formatValue(spec(2001), 'good', true)).toBeNull();
  });
});

describe('hasValue', () => {
  it('matches the backend list of qualities without a value', () => {
    expect(hasValue('good')).toBe(true);
    expect(hasValue('stale')).toBe(true);
    expect(hasValue('out_of_range')).toBe(true);
    expect(hasValue('fault')).toBe(false);
    expect(hasValue('unconfigured')).toBe(false);
  });
});

describe('formatAge', () => {
  it('counts seconds', () => {
    expect(formatAge(0)).toBe('0 s ago');
    expect(formatAge(2400)).toBe('2 s ago');
    expect(formatAge(35_000)).toBe('35 s ago');
  });

  it('switches to minutes and hours', () => {
    expect(formatAge(60_000)).toBe('1 min ago');
    expect(formatAge(3_599_000)).toBe('59 min ago');
    expect(formatAge(3_600_000)).toBe('1 h ago');
  });

  it('says so when there is no age', () => {
    expect(formatAge(null)).toBe('age unknown');
    expect(formatAge(Number.POSITIVE_INFINITY)).toBe('age unknown');
  });
});

describe('ageAt', () => {
  it('adds the scan age and the reading age', () => {
    expect(ageAt(1000, 250, 1002)).toBe(2250);
  });

  it('clamps a scan from the future to zero', () => {
    expect(ageAt(1010, 0, 1000)).toBe(0);
  });
});

describe('qualityPresentation', () => {
  it('gives every quality a mark and a word, so colour never stands alone', () => {
    for (const quality of ['good', 'stale', 'out_of_range', 'fault', 'unconfigured'] as const) {
      const presentation = qualityPresentation(quality);
      expect(presentation.icon.length).toBeGreaterThan(0);
      expect(presentation.text.length).toBeGreaterThan(0);
    }
  });
});

describe('isRaised', () => {
  it('counts a closed normally-closed alarm contact as raised', () => {
    expect(isRaised(spec(3016), 'good', true)).toBe(true);
    expect(isRaised(spec(3013), 'good', true)).toBe(true);
  });

  it('counts a tripped safety-chain switch as raised', () => {
    expect(isRaised(spec(3001), 'good', true)).toBe(true);
  });

  it('does not count an untripped contact', () => {
    expect(isRaised(spec(3016), 'good', false)).toBe(false);
  });

  it('does not count equipment status, however it reads', () => {
    // A running pump is not an alarm, so a true here must not turn the tile
    // red; the two contact senses are deliberately not harmonised.
    expect(isRaised(spec(3022), 'good', true)).toBe(false);
    expect(isRaised(spec(3022), 'good', false)).toBe(false);
  });

  it('does not count a measurement', () => {
    expect(isRaised(spec(2001), 'good', 8550)).toBe(false);
  });

  it('does not count a contact whose quality carries no value', () => {
    expect(isRaised(spec(3016), 'fault', null)).toBe(false);
    expect(isRaised(spec(3016), 'unconfigured', null)).toBe(false);
  });
});

describe('tilePalette', () => {
  it('keeps the quality colours while the value is current', () => {
    expect(tilePalette('good', 'live').foreground).toBe(colors.good);
    expect(tilePalette('out_of_range', 'live').foreground).toBe(colors.warning);
  });

  it('turns a raised alarm red even though its quality is good', () => {
    expect(tilePalette('good', 'live', true).foreground).toBe(colors.fault);
    expect(tilePalette('good', 'live', true).surface).toBe(colors.faultSurface);
  });

  it('greys a raised alarm that is no longer current, rather than shouting', () => {
    // A value that is not current says nothing about the plant, so it must
    // neither alarm nor reassure.
    expect(tilePalette('good', 'stale', true).foreground).toBe(colors.stale);
  });

  it('greys a good value that is no longer current', () => {
    expect(tilePalette('good', 'stale').foreground).toBe(colors.stale);
    expect(tilePalette('good', 'time-unknown').foreground).toBe(colors.stale);
  });

  it('greys a faulty value that is no longer current too', () => {
    expect(tilePalette('fault', 'stale').foreground).toBe(colors.stale);
  });
});

describe('isCurrent and livenessText', () => {
  it('counts only live as current', () => {
    expect(isCurrent('live')).toBe(true);
    expect(isCurrent('stale')).toBe(false);
    expect(isCurrent('time-unknown')).toBe(false);
  });

  it('names each liveness in words', () => {
    expect(livenessText('live')).toBe('Live');
    expect(livenessText('stale')).toBe('Not current');
    expect(livenessText('time-unknown')).toBe('Time not known');
  });
});
