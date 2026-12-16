/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_GAME_SERVER_URL?: string;
  /** "1" enables demo-player sign-in in dev mode (local testing only). */
  readonly VITE_DEV_FAKE_AUTH?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
