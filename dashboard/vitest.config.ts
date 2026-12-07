import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    // Coverage instruments every line, which costs a screen that polls on a
    // real timer about three times its uninstrumented run. The default five
    // seconds is then too tight for the layout tests, which is a cost of
    // measuring, not a screen that hangs: the limit is here to catch a hang,
    // and twenty seconds still does.
    testTimeout: 20_000,
    setupFiles: ['./src/test/setup.ts'],
    // Coverage instruments every line, which costs a screen that polls on a
    // real timer about three times its uninstrumented run. The default five
    // seconds is then too tight for the layout tests, which is a cost of
    // measuring, not a screen that hangs: the limit is here to catch a hang,
    // and twenty seconds still does.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      // ADR-0008: the 80% gate counts all code including screens, so measure
      // every source file, not only the ones a test happens to import.
      all: true,
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/main.tsx',
        'src/test/**',
        'src/**/*.d.ts',
        'src/**/*.test.{ts,tsx}',
      ],
      reporter: ['text', 'cobertura'],
      reportsDirectory: 'coverage',
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
