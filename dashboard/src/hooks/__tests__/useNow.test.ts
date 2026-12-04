import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TICK_MS, monotonicNow, useNow } from '../useNow';

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('advances once a tick so the ages on screen move', () => {
    const { result } = renderHook(() => useNow());
    const first = result.current;

    act(() => {
      vi.advanceTimersByTime(TICK_MS);
    });

    expect(result.current).toBeGreaterThan(first);
  });

  it('stops ticking once unmounted', () => {
    const { result, unmount } = renderHook(() => useNow());
    unmount();
    const last = result.current;

    act(() => {
      vi.advanceTimersByTime(TICK_MS * 5);
    });

    expect(result.current).toBe(last);
  });
});

describe('monotonicNow', () => {
  it('does not go backwards when the wall clock does', () => {
    const before = monotonicNow();
    vi.setSystemTime(new Date(0));
    expect(monotonicNow()).toBeGreaterThanOrEqual(before);
  });
});
