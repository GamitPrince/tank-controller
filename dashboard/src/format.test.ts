import { describe, it, expect } from 'vitest';
import { getTimeAgo } from './format';

describe('getTimeAgo', () => {
  it('formats seconds', () => {
    const now = Date.now();
    const result = getTimeAgo(now - 30 * 1000);
    expect(result).toBe('30 s ago');
  });

  it('formats minutes', () => {
    const now = Date.now();
    const result = getTimeAgo(now - 5 * 60 * 1000);
    expect(result).toBe('5 m ago');
  });

  it('formats minutes and seconds', () => {
    const now = Date.now();
    const result = getTimeAgo(now - (2 * 60 + 30) * 1000);
    expect(result).toBe('2 m 30 s ago');
  });

  it('formats hours', () => {
    const now = Date.now();
    const result = getTimeAgo(now - 2 * 60 * 60 * 1000);
    expect(result).toBe('2 h ago');
  });

  it('returns "time unknown" for negative timestamps', () => {
    const result = getTimeAgo(Date.now() + 1000);
    expect(result).toBe('time unknown');
  });

  it('handles zero age', () => {
    const now = Date.now();
    const result = getTimeAgo(now);
    expect(result).toBe('0 s ago');
  });
});
