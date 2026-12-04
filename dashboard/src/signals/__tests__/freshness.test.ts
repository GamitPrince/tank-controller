/**
 * The rule the screen exists to keep: never show stale data as live.
 *
 * These are the tests that matter most in S-125, so they are written against
 * the judgement itself rather than against rendered markup.
 */

import { describe, expect, it } from 'vitest';

import { makeLatest } from '../../test/fixtures';
import {
  STALE_ALLOWANCE_S,
  effectiveLiveness,
  judgeDevice,
  judgeReading,
  serverNow,
} from '../freshness';

const MS_PER_S = 1000;

describe('effectiveLiveness', () => {
  it('keeps a fresh live reading live', () => {
    expect(effectiveLiveness('live', 2 * MS_PER_S)).toBe('live');
  });

  it('turns a live reading stale once it reaches the allowance', () => {
    expect(effectiveLiveness('live', STALE_ALLOWANCE_S * MS_PER_S)).toBe('stale');
  });

  it('turns a live reading stale well past the allowance', () => {
    expect(effectiveLiveness('live', 120 * MS_PER_S)).toBe('stale');
  });

  it('never promotes a stale reading back to live, however fresh it looks', () => {
    expect(effectiveLiveness('stale', 0)).toBe('stale');
  });

  it('leaves a reading whose time is not known alone, at any age', () => {
    expect(effectiveLiveness('time-unknown', 0)).toBe('time-unknown');
    expect(effectiveLiveness('time-unknown', 600 * MS_PER_S)).toBe('time-unknown');
  });

  it('is monotone: no age makes any reading more current', () => {
    const ages = [0, 1, 14_999, 15_000, 60_000];
    for (const reported of ['live', 'stale', 'time-unknown'] as const) {
      for (const ageMs of ages) {
        const got = effectiveLiveness(reported, ageMs);
        if (reported !== 'live') {
          expect(got).toBe(reported);
        } else {
          expect(['live', 'stale']).toContain(got);
        }
      }
    }
  });
});

describe('serverNow', () => {
  it('carries the backend clock forward by how long the body was held', () => {
    const latest = makeLatest();
    expect(serverNow(latest, 0)).toBe(latest.server_time);
    expect(serverNow(latest, 5000)).toBe(latest.server_time + 5);
  });
});

describe('judgeReading', () => {
  const latest = makeLatest();
  const scanTime = latest.last_t as number;

  it('reports a reading just taken as live, with its own age', () => {
    const judged = judgeReading(latest, scanTime, 'live', 120, 0);
    // One second between the scan and the body, plus the reading's 120 ms.
    expect(judged.ageMs).toBe(1120);
    expect(judged.liveness).toBe('live');
  });

  it('ages the reading as the browser holds the body', () => {
    const judged = judgeReading(latest, scanTime, 'live', 120, 10_000);
    expect(judged.ageMs).toBe(11_120);
    expect(judged.liveness).toBe('live');
  });

  it('turns the reading stale once the dropout passes the allowance', () => {
    // This is the dropout case: the body still says `live`, nothing new has
    // arrived, and the screen must stop calling it live anyway.
    const judged = judgeReading(latest, scanTime, 'live', 120, 20_000);
    expect(judged.ageMs).toBe(21_120);
    expect(judged.liveness).toBe('stale');
  });

  it('never reports a negative age for a scan stamped ahead of the clock', () => {
    const judged = judgeReading(latest, scanTime + 30, 'live', 0, 0);
    expect(judged.ageMs).toBe(0);
  });
});

describe('judgeDevice', () => {
  it('ages the device the same way', () => {
    const latest = makeLatest();
    expect(judgeDevice(latest, 0).liveness).toBe('live');
    expect(judgeDevice(latest, 0).ageMs).toBe(1000);
    expect(judgeDevice(latest, 30_000).liveness).toBe('stale');
  });

  it('calls a device with no timed scan stale, with no age to show', () => {
    const latest = makeLatest({ last_t: null, device: 'stale' });
    const judged = judgeDevice(latest, 0);
    expect(judged.liveness).toBe('stale');
    expect(Number.isFinite(judged.ageMs)).toBe(false);
  });

  it('keeps a device whose clock is not set as time-unknown', () => {
    const latest = makeLatest({ last_t: null, device: 'time-unknown' });
    expect(judgeDevice(latest, 0).liveness).toBe('time-unknown');
  });

  it('keeps a timed device whose clock is not set as time-unknown', () => {
    const latest = makeLatest({ device: 'time-unknown' });
    expect(judgeDevice(latest, 0).liveness).toBe('time-unknown');
    expect(judgeDevice(latest, 60_000).liveness).toBe('time-unknown');
  });
});
