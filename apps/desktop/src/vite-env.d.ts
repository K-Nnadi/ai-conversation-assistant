/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_NETWORK_DETAILS?: string;
  readonly NETWORK_DETAILS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
