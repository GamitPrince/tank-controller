import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The coverage gate (scripts/check_coverage.py) reads dashboard/coverage.xml.
// Vitest will not empty the project root, so the Cobertura report is written
// into coverage/ and ci.sh copies it up. ADR-0008 counts all dashboard code
// including the screens, so nothing under src/ is excluded except the entry
// point and the generated type declarations.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reportsDirectory: 'coverage',
      reporter: [['cobertura', { file: 'coverage.xml' }], 'text-summary'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/vite-env.d.ts', 'src/test/**', 'src/**/*.test.{ts,tsx}'],
    },
  },
});
