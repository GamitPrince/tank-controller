import { describe, expect, it } from 'vitest';

import { MAX_BACKOFF_MS, backoffMs } from '../backoff';

describe('backoffMs', () => {
  it('waits the base interval while nothing has failed', () => {
    expect(backoffMs(0, 5000)).toBe(5000);
    expect(backoffMs(-1, 5000)).toBe(5000);
  });

  it('doubles with each consecutive failure', () => {
    expect(backoffMs(1, 5000)).toBe(5000);
    expect(backoffMs(2, 5000)).toBe(10_000);
    expect(backoffMs(3, 5000)).toBe(20_000);
  });

  it('caps at 30 s however long the outage lasts', () => {
    expect(backoffMs(4, 5000)).toBe(MAX_BACKOFF_MS);
    expect(backoffMs(20, 5000)).toBe(MAX_BACKOFF_MS);
    expect(backoffMs(200, 5000)).toBe(MAX_BACKOFF_MS);
  });

  it('honours a cap given to it', () => {
    expect(backoffMs(10, 1000, 4000)).toBe(4000);
  });
});
