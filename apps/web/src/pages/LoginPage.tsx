import { useState, type FormEvent } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { Button, inputClass, Notice } from '../components/ui';
import { useAuth } from '../auth/AuthProvider';
import { DEV_NAMES, devAuthEnabled, setDevPlayer } from '../lib/devAuth';
import { supabase } from '../lib/supabase';

type Mode = 'sign-in' | 'sign-up';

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
      setInfo(`We sent a new confirmation link to ${email}. Open it, then sign in here.`);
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
        if (!data.session) setInfo('Check your email to confirm your account, then sign in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm pt-10">
      <h1 className="text-2xl font-semibold tracking-tight">{mode === 'sign-in' ? 'Sign in' : 'Create your account'}</h1>
      <form onSubmit={submit} className="mt-6 space-y-4">
        {mode === 'sign-up' && (
          <div className="flex flex-col gap-1">
            <label htmlFor="username" className="text-sm font-medium">
              Username
            </label>
            <input
              id="username"
              required
              minLength={3}
              maxLength={20}
              pattern="[A-Za-z0-9_]+"
              title="3 to 20 letters, numbers or _"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={inputClass}
              autoComplete="username"
            />
            <p className="text-xs text-ink-soft">3 to 20 letters, numbers or _. Other players see this.</p>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="text-sm font-medium">
            Email
          </label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} autoComplete="email" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="password" className="text-sm font-medium">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
          />
        </div>
        {error && !unconfirmed && (
          <Notice tone="danger" title={mode === 'sign-in' ? 'Could not sign in' : 'Could not create the account'}>
            {error}
          </Notice>
        )}
        {unconfirmed && (
          <Notice tone="danger" title="Confirm your email first">
            <p>Open the confirmation link we emailed to {email}, then sign in again.</p>
            <button
              type="button"
              onClick={() => void resend()}
              disabled={busy}
              className="mt-2 font-medium text-felt underline underline-offset-4 disabled:opacity-50"
            >
              Resend confirmation email
            </button>
          </Notice>
        )}
        {info && <Notice title={info} />}
        <Button type="submit" variant="primary" disabled={busy} className="w-full justify-center">
          {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-ink-soft">
        {mode === 'sign-in' ? 'New to Dice and Deeds? ' : 'Already have an account? '}
        <button
          type="button"
          className="font-medium text-felt underline underline-offset-4"
          onClick={() => {
            setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in');
            setError(null);
            setInfo(null);
          }}
        >
          {mode === 'sign-in' ? 'Create an account' : 'Sign in'}
        </button>
      </p>
      {devAuthEnabled && (
        <section className="mt-8 rounded-lg border border-dashed border-line p-4">
          <h2 className="text-sm font-semibold">Local testing</h2>
          <p className="mt-1 text-xs text-ink-soft">Play as a demo player in this tab. Open more tabs to add more players. Only works in development.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {DEV_NAMES.map((n) => (
              <Button key={n} onClick={() => setDevPlayer(n)}>
                {n}
              </Button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
