/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" → use the in-browser mock API (until the backend is hosted). */
  readonly VITE_USE_MOCKS?: string;
  /** Base URL of the API (`/api` in dev, through the Vite proxy). When unset, the app falls back to mocks. */
  readonly VITE_API_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
