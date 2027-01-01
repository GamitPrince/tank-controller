/// <reference types="vite/client" />

// The settings src/api/client.ts reads (S-137, S-204). See dashboard/env.example.
interface ImportMetaEnv {
  readonly VITE_API_MODE?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_TOKEN?: string;
  readonly VITE_TANK_ID?: string;
  readonly VITE_DEVICE_ID?: string;
  readonly VITE_POLL_INTERVAL_MS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
