import { afterEach, beforeEach, expect, vi, type MockInstance } from 'vitest';

const CONSOLE = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** In every test of a file: nothing gets into the browser's storage, a cookie, the address or the console. */
export function expectNoLeaks(): void {
  let watched: MockInstance[] = [];

  beforeEach(() => {
    watched = [
      ...CONSOLE.map((method) => vi.spyOn(console, method)),
      vi.spyOn(Storage.prototype, 'setItem'),
      vi.spyOn(document, 'cookie', 'set'),
    ];
  });

  afterEach(() => {
    watched.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    expect(window.location.search + window.location.hash).toBe('');
    vi.restoreAllMocks();
  });
}
