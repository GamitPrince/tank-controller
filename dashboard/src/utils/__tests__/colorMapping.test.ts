/**
 * Every quality against every liveness, so the precedence is pinned.
 *
 * The rule that matters is the first one: a value that is not current goes
 * grey whatever its quality said. These tests are the reason nobody has to
 * read the tile's markup to know that holds.
 */

import { describe, expect, it } from 'vitest';

import type { Liveness, Quality } from '../../api/types';
import { COLOR_STATES } from '../../theme/colors';
import {
  ALL_LIVENESSES,
  ALL_QUALITIES,
  codeFor,
  isCurrent,
  livenessLabel,
  qualityCode,
} from '../colorMapping';

describe('quality on its own', () => {
  it.each([
    ['good', 'good', '✓', 'Good'],
    ['out_of_range', 'warning', '⚠', 'Out of range'],
    ['fault', 'fault', '✕', 'Fault'],
    ['stale', 'stale', '—', 'Stale'],
    ['unconfigured', 'unknown', '?', 'Not configured'],
  ] as const)('maps %s to %s with a mark and a word', (quality, state, icon, label) => {
    expect(qualityCode(quality)).toEqual({ state, icon, label });
  });

  it('gives every quality a mark and a word, never colour alone', () => {
    for (const quality of ALL_QUALITIES) {
      const code = qualityCode(quality);
      expect(code.icon.length).toBeGreaterThan(0);
      expect(code.label.length).toBeGreaterThan(0);
      expect(COLOR_STATES).toContain(code.state);
    }
  });

  it('gives each quality a distinct word', () => {
    const labels = ALL_QUALITIES.map((q) => qualityCode(q).label);
    expect(new Set(labels).size).toBe(ALL_QUALITIES.length);
  });
});

describe('liveness', () => {
  it.each([
    ['live', 'Live'],
    ['stale', 'Not current'],
    ['time-unknown', 'Time not known'],
  ] as const)('calls %s "%s"', (liveness, label) => {
    expect(livenessLabel(liveness)).toBe(label);
  });

  it('counts only live as current', () => {
    expect(isCurrent('live')).toBe(true);
    expect(isCurrent('stale')).toBe(false);
    expect(isCurrent('time-unknown')).toBe(false);
  });
});

describe('quality against liveness', () => {
  it('covers every combination', () => {
    expect(ALL_QUALITIES.length * ALL_LIVENESSES.length).toBe(15);
  });

  it.each(ALL_QUALITIES)('%s keeps its own colour only while live', (quality: Quality) => {
    expect(codeFor(quality, 'live').state).toBe(qualityCode(quality).state);
  });

  it.each(ALL_QUALITIES)('%s goes grey once it is not current', (quality: Quality) => {
    expect(codeFor(quality, 'stale').state).toBe('stale');
    expect(codeFor(quality, 'time-unknown').state).toBe('stale');
  });

  it.each(ALL_QUALITIES)('%s keeps its mark and word when it goes grey', (quality: Quality) => {
    for (const liveness of ALL_LIVENESSES) {
      const code = codeFor(quality, liveness);
      expect(code.icon).toBe(qualityCode(quality).icon);
      expect(code.label).toBe(qualityCode(quality).label);
    }
  });

  it('never leaves a non-current value in green or red', () => {
    for (const quality of ALL_QUALITIES) {
      for (const liveness of ALL_LIVENESSES) {
        if (isCurrent(liveness)) {
          continue;
        }
        expect(codeFor(quality, liveness, true).state).toBe('stale');
      }
    }
  });
});

describe('a raised alarm', () => {
  it('turns a good live reading red, because the contact is the alarm', () => {
    expect(codeFor('good', 'live', true).state).toBe('fault');
  });

  it('says "Alarm", never "Good", once it has gone red', () => {
    // A red badge reading "Good" is a contradiction on a plant floor.
    const code = codeFor('good', 'live', true);
    expect(code.label).toBe('Alarm');
    expect(code.icon).toBe('✕');
  });

  it('is outranked by liveness', () => {
    expect(codeFor('good', 'stale', true).state).toBe('stale');
  });

  it('changes nothing when it is not raised', () => {
    expect(codeFor('good', 'live', false)).toEqual(qualityCode('good'));
  });
});

describe('the exported lists', () => {
  it('name every quality and liveness exactly once', () => {
    const qualities: Quality[] = ['good', 'stale', 'out_of_range', 'fault', 'unconfigured'];
    const livenesses: Liveness[] = ['live', 'stale', 'time-unknown'];
    expect([...ALL_QUALITIES].sort()).toEqual([...qualities].sort());
    expect([...ALL_LIVENESSES].sort()).toEqual([...livenesses].sort());
  });
});
