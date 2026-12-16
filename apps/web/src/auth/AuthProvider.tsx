import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { gameServerUrl, supabase } from '../lib/supabase';

export interface AuthState {
  status: 'loading' | 'signed-out' | 'signed-in';
  session: Session | null;
  username: string | null;
}

interface AuthContextValue extends AuthState {
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', session: null, username: null });

  useEffect(() => {
    let active = true;

    const apply = async (session: Session | null) => {
      if (!session) {
        if (active) setState({ status: 'signed-out', session: null, username: null });
        return;
      }
      void recordNewSignIn(session);
      const { data } = await supabase
        .from('profiles')
        .select('id, username')
        .eq('id', session.user.id)
        .maybeSingle();
      if (active) setState({ status: 'signed-in', session, username: data?.username ?? null });
    };

    // Read the stored session straight away, then follow later changes.
    void supabase.auth.getSession().then(({ data: current }) => apply(current.session));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return; // handled by getSession above
      // Run outside the auth callback, as supabase-js recommends.
      setTimeout(() => void apply(session), 0);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      signOut: async () => {
        await supabase.auth.signOut();
      },
    }),
    [state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Fixed auth state, for tests and previews. */
export function StaticAuthProvider({ value, children }: { value: AuthState; children: ReactNode }) {
  const ctx = useMemo<AuthContextValue>(() => ({ ...value, signOut: () => Promise.resolve() }), [value]);
  return <AuthContext.Provider value={ctx}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
