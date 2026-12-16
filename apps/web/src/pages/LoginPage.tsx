import { useState, type FormEvent } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Brand, Button, ColorBar, inputClass } from '../components/ui';
import { BoardPicture } from '../game/Pictures';
import { DEV_NAMES, devAuthEnabled, setDevPlayer } from '../lib/devAuth';
import { supabase } from '../lib/supabase';

type Mode = 'sign-in' | 'sign-up';

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold">
        {label}
      </label>
      {children}
    </div>
  );
}

export function LoginPage() {
  const auth = useAuth();
  const [params] = useSearchParams();
  const next = params.get('next')?.startsWith('/') ? (params.get('next') ?? '/') : '/';
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (auth.status === 'signed-in') return <Navigate to={next} replace />;

  const unconfirmed = error !== null && /email not confirmed/i.test(error);
  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
  };

  const resend = async () => {
    setBusy(true);
    const { error: err } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${window.location.origin}/login` },
    });
    setBusy(false);
    if (err) {
      setError(err.message);
    } else {
      setError(null);
      setInfo(`We sent a new confirmation link to ${email}. Open it, then log in here.`);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'sign-in') {
        // The login is recorded by AuthProvider once the session arrives.
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { username: username.trim() },
            // The confirmation link brings the player back here.
            emailRedirectTo: `${window.location.origin}/login`,
          },
        });
        if (err) throw err;
        // No session means Supabase wants the email confirmed first.
        if (!data.session) setInfo('Check your email to confirm your account, then log in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => switchTo(m)}
      className={`h-9 flex-1 rounded-lg text-sm font-semibold transition-colors ${mode === m ? 'bg-night text-white' : 'text-ink hover:bg-paper'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Form */}
      <div className="flex flex-col bg-paper px-6 py-6 sm:px-10">
        <Brand />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <div role="tablist" aria-label="Log in or sign up" className="flex gap-1 rounded-xl border border-line bg-surface p-1">
            {tab('sign-in', 'Log in')}
            {tab('sign-up', 'Sign up')}
          </div>

          <h1 className="font-display mt-8 text-4xl font-bold">{mode === 'sign-in' ? 'Welcome back' : 'Create your account'}</h1>
          <p className="mt-2 text-sm text-ink-soft">
            {mode === 'sign-in' ? 'Log in to rejoin your rooms and keep rolling.' : 'Pick a player name and start your first room in a minute.'}
          </p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode === 'sign-up' && (
              <Field id="username" label="Player name">
                <input
                  id="username"
                  required
                  minLength={3}
                  maxLength={20}
                  pattern="[A-Za-z0-9_]+"
                  title="3 to 20 letters, numbers or _"
                  placeholder="e.g. Chaaru"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={inputClass}
                  autoComplete="username"
                />
              </Field>
            )}
            <Field id="email" label="Email">
              <input id="email" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} autoComplete="email" />
            </Field>
            <Field id="password" label="Password">
              <input
                id="password"
                type="password"
                required
                minLength={8}
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
                autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
              />
            </Field>

            {error && !unconfirmed && (
              <p role="alert" className="rounded-lg bg-[#FDECEC] px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            {unconfirmed && (
              <div role="alert" className="rounded-lg bg-[#FDECEC] px-3 py-2 text-sm text-danger">
                Confirm your email first: open the link we sent to {email}, then log in again.{' '}
                <button type="button" onClick={() => void resend()} disabled={busy} className="font-semibold underline underline-offset-2">
                  Resend the email
                </button>
              </div>
            )}
            {info && (
              <p role="status" className="rounded-lg bg-[#E8F6F4] px-3 py-2 text-sm text-[#146B61]">
                {info}
              </p>
            )}

            <Button type="submit" variant="primary" disabled={busy} className="w-full">
              {busy ? 'Please wait…' : mode === 'sign-in' ? 'Log in' : 'Create account'}
            </Button>
          </form>

          {devAuthEnabled && (
            <div className="mt-6">
              <div className="flex items-center gap-3 text-xs text-ink-soft">
                <span className="h-px flex-1 bg-line" /> local testing <span className="h-px flex-1 bg-line" />
              </div>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {DEV_NAMES.map((n) => (
                  <Button key={n} className="h-8 px-3 text-xs" onClick={() => setDevPlayer(n)}>
                    Play as {n}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
        <p className="text-center text-xs text-ink-soft">By continuing you agree to play fair. Dice and Deeds is an independent game.</p>
      </div>

      {/* Showcase */}
      <div className="hidden flex-col justify-center bg-night px-12 py-10 text-white lg:flex">
        <div className="mx-auto w-full max-w-lg">
          <ColorBar className="w-40" />
          <h2 className="font-display mt-6 text-4xl leading-tight font-bold">Your seat at the table is waiting.</h2>
          <p className="mt-4 max-w-md text-sm text-white/70">Sign in to keep your rooms, wins and play time. Buy cities from Surat to Mumbai and outlast your rivals.</p>
          <BoardPicture className="mt-8" />
        </div>
      </div>
    </div>
  );
}
