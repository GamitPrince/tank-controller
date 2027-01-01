import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { assertBuildable } from './src/api/buildRules';

/** Where the dev server sends /v1 when VITE_API_PROXY_TARGET is not set. */
const DEFAULT_API_TARGET = 'http://127.0.0.1:8000';

/** Stops a build that would put the developer's token into the files. */
function refuseFixedToken(mode: string): Plugin {
  return {
    name: 'refuse-fixed-token',
    apply: 'build',
    buildStart: () => assertBuildable(loadEnv(mode, process.cwd())),
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), refuseFixedToken(mode)],
  resolve: {
    // Mirrors the "paths" entry in tsconfig.json and the alias in
    // vitest.config.ts. All three have to agree or a build resolves imports
    // the type-checker accepted.
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    // The backend has no CORS rule (S-137 [Confirm] 2), so in development the
    // browser calls /v1 on this server and Vite passes it on to the backend.
    // Only the read routes are used; the proxy itself forwards whatever it gets.
    proxy: {
      '/v1': loadEnv(mode, process.cwd(), '').VITE_API_PROXY_TARGET || DEFAULT_API_TARGET,
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  preview: {
    port: 4173,
  },
}));
