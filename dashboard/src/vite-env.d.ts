/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the FastAPI backend answers. No URL is hardcoded in the source. */
  readonly VITE_BACKEND_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
