import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Recharts sizes a chart from its container, and jsdom does no layout: every
// element measures 0, so ResponsiveContainer renders nothing and a test can
// assert neither a line nor an axis.
//
// Giving the container a size has to be done two ways, because
// ResponsiveContainer reads whichever arrives first: the box it measures
// itself, and the one its ResizeObserver reports. The stub below reports a
// size immediately rather than waiting for a layout that never happens.
const CHART_WIDTH = 800;
const CHART_HEIGHT = 300;

for (const property of ['offsetWidth', 'clientWidth'] as const) {
  Object.defineProperty(HTMLElement.prototype, property, {
    configurable: true,
    value: CHART_WIDTH,
  });
}

for (const property of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, property, {
    configurable: true,
    value: CHART_HEIGHT,
  });
}

HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect(): DOMRect {
  return {
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
    top: 0,
    left: 0,
    right: CHART_WIDTH,
    bottom: CHART_HEIGHT,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect;
};

class SizeReportingResizeObserver implements ResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}

  observe(target: Element): void {
    const contentRect = {
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      top: 0,
      left: 0,
      right: CHART_WIDTH,
      bottom: CHART_HEIGHT,
      x: 0,
      y: 0,
    };

    this.callback(
      [{ target, contentRect } as unknown as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }

  unobserve(): void {}
  disconnect(): void {}
}

global.ResizeObserver = SizeReportingResizeObserver;
