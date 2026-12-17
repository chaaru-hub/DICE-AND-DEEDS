import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Avatar, Brand, Button, Notice, Pill, inputClass } from '../components/ui';
import { USERNAME_PATTERN, loadHistory, loadStats, saveUsername, type GameRecord, type PlayerStats } from '../lib/profile';

/** "1 h 05 min", "42 min", "under a minute". */
export function formatLength(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds < 60) return seconds > 0 ? 'under a minute' : '—';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** The result of one game for you, as a short label and a tone. */
export function resultOf(g: GameRecord): { text: string; tone: 'win' | 'plain' | 'muted' } {
  if (g.status === 'finished') {
    if (g.won) return { text: 'Won', tone: 'win' };
    if (g.placement) return { text: `${ordinal(g.placement)} of ${g.players}`, tone: 'plain' };
    return { text: 'Finished', tone: 'plain' };
  }
  if (g.status === 'playing') return { text: 'In progress', tone: 'plain' };
  if (g.status === 'waiting') return { text: 'Waiting to start', tone: 'muted' };
  return { text: 'Not finished', tone: 'muted' };
}

const END_REASON: Record<string, string> = {
  last_player_standing: 'last player standing',
  time_limit: 'time limit',
  abandoned: 'room closed',
};

function NameForm({ userId, current }: { userId: string; current: string }) {
  const auth = useAuth();
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const trimmed = name.trim();
  const valid = USERNAME_PATTERN.test(trimmed);
  const changed = trimmed !== current;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || !changed) return;
    setBusy(true);
    setMessage(null);
    const res = await saveUsername(userId, trimmed);
    setBusy(false);
    if (res.ok) {
      auth.setUsername(res.username);
      setName(res.username);
      setMessage({ ok: true, text: 'Saved. Other players see your new name in the next room you join.' });
    } else {
      setMessage({ ok: false, text: res.error });
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="rounded-2xl border border-line bg-surface p-5">
      <label htmlFor="profile-username" className="text-xs font-semibold">
        Player name
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          id="profile-username"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setMessage(null);
          }}
          maxLength={20}
          autoComplete="username"
          aria-describedby="profile-username-hint"
          aria-invalid={!valid}
          className={`${inputClass} min-w-0 flex-1`}
        />
        <Button type="submit" variant="primary" disabled={busy || !valid || !changed}>
          {busy ? 'Saving…' : 'Save name'}
        </Button>
      </div>
      <p id="profile-username-hint" className={`mt-2 text-xs ${valid ? 'text-ink-soft' : 'text-danger'}`}>
        3 to 20 letters, numbers or _. Names are unique: no two players can share one, even with different capitals.
      </p>
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={`mt-2 text-sm font-medium ${message.ok ? 'text-cta' : 'text-danger'}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3">
      <p className="text-[11px] font-semibold tracking-wider text-ink-soft">{label}</p>
      <p className="num font-display mt-1 text-2xl font-bold">{value}</p>
    </div>
  );
}

function History({ games }: { games: GameRecord[] }) {
  if (games.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-line bg-surface px-5 py-8 text-center text-sm text-ink-soft">
        No games yet. Start or join a room from the lobby, and your games will be listed here.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-line text-[11px] tracking-wider text-ink-soft">
          <tr>
            <th scope="col" className="px-4 py-2.5 font-semibold">WHEN</th>
            <th scope="col" className="px-4 py-2.5 font-semibold">ROOM</th>
            <th scope="col" className="px-4 py-2.5 font-semibold">RESULT</th>
            <th scope="col" className="px-4 py-2.5 font-semibold">WINNER</th>
            <th scope="col" className="px-4 py-2.5 text-right font-semibold">PLAYERS</th>
            <th scope="col" className="px-4 py-2.5 text-right font-semibold">GAME LENGTH</th>
            <th scope="col" className="px-4 py-2.5 text-right font-semibold">YOUR TIME</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {games.map((g) => {
            const r = resultOf(g);
            return (
              <tr key={g.roomId}>
                <td className="px-4 py-2.5 whitespace-nowrap text-ink-soft">{formatWhen(g.at)}</td>
                <td className="px-4 py-2.5 font-semibold tracking-[0.12em]">{g.code}</td>
                <td className="px-4 py-2.5">
                  <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.tone === 'win' ? 'bg-cta/15 text-cta' : r.tone === 'muted' ? 'bg-paper text-ink-soft' : 'bg-paper text-ink'
                    }`}
                  >
                    {r.text}
                  </span>
                  {g.endReason && g.status === 'finished' && <span className="ml-2 text-xs text-ink-soft">{END_REASON[g.endReason] ?? ''}</span>}
                </td>
                <td className="px-4 py-2.5">{g.winner ?? '—'}</td>
                <td className="num px-4 py-2.5 text-right">{g.players || '—'}</td>
                <td className="num px-4 py-2.5 text-right whitespace-nowrap">{formatLength(g.durationSeconds)}</td>
                <td className="num px-4 py-2.5 text-right whitespace-nowrap">{formatLength(g.playSeconds)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Your name, your numbers, and every room you have played in. */
export function ProfilePage() {
  const auth = useAuth();
  const userId = auth.userId ?? '';
  const name = auth.username ?? auth.email ?? 'Player';
  const demo = auth.token?.startsWith('dev:') ?? false;
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [games, setGames] = useState<GameRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || demo) return;
    let live = true;
    Promise.all([loadStats(userId), loadHistory(userId)])
      .then(([s, g]) => {
        if (!live) return;
        setStats(s);
        setGames(g);
      })
      .catch(() => {
        if (live) setError('Could not load your games. Check your connection and reload the page.');
      });
    return () => {
      live = false;
    };
  }, [userId, demo]);

  const winRate = stats && stats.gamesPlayed > 0 ? `${Math.round((stats.wins / stats.gamesPlayed) * 100)}%` : '—';

  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 sm:px-8">
      <header className="flex h-16 items-center justify-between">
        <Brand />
        <div className="flex items-center gap-3">
          <Link to="/" className="text-sm font-semibold hover:underline">
            ← Back to lobby
          </Link>
          <Button className="h-9" onClick={() => void auth.signOut()}>
            Sign out
          </Button>
        </div>
      </header>

      <section className="flex flex-wrap items-center gap-4 pt-6">
        <Avatar name={name} seat={4} size={64} />
        <div className="min-w-0">
          <Pill>PROFILE</Pill>
          <h1 className="font-display mt-2 truncate text-4xl font-bold sm:text-5xl">{name}</h1>
          {auth.email && <p className="mt-1 text-sm text-ink-soft">{auth.email}</p>}
        </div>
      </section>

      {demo ? (
        <div className="mt-8">
          <Notice title="This is a demo player.">Demo players cannot change their name or keep a game history. Sign in with an account to use your profile.</Notice>
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            {auth.username !== null ? <NameForm userId={userId} current={auth.username} /> : <p className="text-sm text-ink-soft">Loading your name…</p>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              <Stat label="GAMES PLAYED" value={stats ? String(stats.gamesPlayed) : '…'} />
              <Stat label="WINS" value={stats ? String(stats.wins) : '…'} />
              <Stat label="WIN RATE" value={stats ? winRate : '…'} />
              <Stat label="TIME PLAYED" value={stats ? formatLength(stats.totalPlaySeconds) : '…'} />
            </div>
          </div>

          <section aria-labelledby="history-h" className="mt-10">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="history-h" className="font-display text-2xl font-bold">
                Game history
              </h2>
              {games && games.length > 0 && <p className="text-xs text-ink-soft">Your last {games.length} rooms, newest first</p>}
            </div>
            <div className="mt-3">
              {error ? <Notice tone="danger" title={error} /> : games ? <History games={games} /> : <p className="py-8 text-center text-sm text-ink-soft">Loading your games…</p>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
