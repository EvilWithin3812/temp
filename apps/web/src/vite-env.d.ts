/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" → use the in-browser mock API (until the backend is hosted). */
  readonly VITE_USE_MOCKS?: string;
  /** Base URL of the hosted API. When unset, the app falls back to mocks. */
  readonly VITE_API_URL?: string;
  /** Comma list of modules (e.g. "auth") that use the real API; the rest stay mocked. Needs VITE_API_URL. */
  readonly VITE_API_MODULES?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
