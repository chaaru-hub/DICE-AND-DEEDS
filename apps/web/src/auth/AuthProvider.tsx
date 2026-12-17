import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { DEV_PLAYERS } from '@dnd/shared';
import { getDevPlayer, setDevPlayer } from '../lib/devAuth';
import { gameServerUrl, supabase } from '../lib/supabase';

export interface AuthState {
  status: 'loading' | 'signed-out' | 'signed-in';
  userId: string | null;
  username: string | null;
  email: string | null;
  /** Sent to the game server: a Supabase access token, or "dev:<name>" in local testing. */
  token: string | null;
}

interface AuthContextValue extends AuthState {
  signOut: () => Promise<void>;
  /** Shows a new username straight away, after the profile page has saved it. */
  setUsername: (username: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const signedOut: AuthState = { status: 'signed-out', userId: null, username: null, email: null, token: null };

/** Tells the game server a sign-in happened, so it records last_login_at. */
export async function recordLogin(accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${gameServerUrl}/api/login`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    return res.ok;
  } catch {
    // The game server being down must not block signing in.
    return false;
  }
}

const RECORDED_KEY = 'dnd:recorded-login';

/**
 * Records each real sign-in once, however it happened (password, email
 * confirmation link, ...). Supabase changes last_sign_in_at only on a new
 * sign-in, not on token refresh, so it identifies the sign-in. If the game
 * server was down, it is retried on the next page load.
 */
async function recordNewSignIn(session: Session): Promise<void> {
  const key = `${session.user.id}:${session.user.last_sign_in_at ?? ''}`;
  if (localStorage.getItem(RECORDED_KEY) === key) return;
  if (await recordLogin(session.access_token)) localStorage.setItem(RECORDED_KEY, key);
}

function devState(name: string): AuthState {
  return { status: 'signed-in', userId: DEV_PLAYERS[name] ?? null, username: name, email: null, token: `dev:${name}` };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => {
    const dev = getDevPlayer();
    return dev ? devState(dev) : { ...signedOut, status: 'loading' };
  });

  useEffect(() => {
    let active = true;

    const apply = async (session: Session | null) => {
      const dev = getDevPlayer();
      if (dev) {
        if (active) setState(devState(dev));
        return;
      }
      if (!session) {
        if (active) setState(signedOut);
        return;
      }
      void recordNewSignIn(session);
      const { data } = await supabase.from('profiles').select('id, username').eq('id', session.user.id).maybeSingle();
      if (active) {
        setState({
          status: 'signed-in',
          userId: session.user.id,
          username: data?.username ?? null,
          email: session.user.email ?? null,
          token: session.access_token,
        });
      }
    };

    // Read the stored session straight away, then follow later changes.
    void supabase.auth.getSession().then(({ data: current }) => apply(current.session));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return; // handled by getSession above
      // Run outside the auth callback, as supabase-js recommends.
      setTimeout(() => void apply(session), 0);
    });
    const onDev = () => void supabase.auth.getSession().then(({ data: current }) => apply(current.session));
    window.addEventListener('dnd:dev-player', onDev);
    return () => {
      active = false;
      data.subscription.unsubscribe();
      window.removeEventListener('dnd:dev-player', onDev);
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      signOut: async () => {
        if (getDevPlayer()) {
          setDevPlayer(null);
          return;
        }
        await supabase.auth.signOut();
      },
      setUsername: (username: string) => setState((s) => (s.status === 'signed-in' ? { ...s, username } : s)),
    }),
    [state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Fixed auth state, for tests and previews. */
export function StaticAuthProvider({ value, children }: { value: AuthState; children: ReactNode }) {
  const ctx = useMemo<AuthContextValue>(() => ({ ...value, signOut: () => Promise.resolve(), setUsername: () => undefined }), [value]);
  return <AuthContext.Provider value={ctx}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
