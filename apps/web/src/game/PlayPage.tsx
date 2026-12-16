import { useState, type FormEvent } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS, PAWNS, formatRupees, seatColor, type Ack, type GameOverView, type RoomView } from '@dnd/shared';
import { useAuth } from '../auth/AuthProvider';
import { Button, Loading, Notice, inputClass } from '../components/ui';
import { GameScreen } from './GameScreen';
import { useGame, type GameClient } from './useGame';

/** Lobby, waiting room and game, for the signed-in player. */
export function PlayPage() {
  const auth = useAuth();
  const client = useGame(auth.token);
  const me = auth.userId ?? '';

  if (client.connection === 'unauthorized') {
    return <Notice tone="danger" title="The game server did not accept your sign-in.">Sign out and sign in again.</Notice>;
  }
  if (client.gameOver) return <GameOver result={client.gameOver} room={client.room} me={me} onDone={client.clearGameOver} />;
  const room = client.room;
  if (room?.status === 'playing' && room.game) return <GameScreen room={room} game={room.game} me={me} client={client} />;
  if (client.connection === 'online' && !client.ready) return <Loading what="your game" />;
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {client.connection !== 'online' && (
        <div className="mb-4">
          <Notice title={client.connection === 'connecting' ? 'Connecting to the game server…' : 'Not connected to the game server.'}>
            {client.connection === 'offline' && 'Check that the game server is running. This page reconnects by itself.'}
          </Notice>
        </div>
      )}
      {room?.status === 'waiting' ? <WaitingRoom room={room} me={me} client={client} /> : <Lobby client={client} />}
    </div>
  );
}

function PawnPicker({ value, onChange }: { value: string; onChange: (p: string) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">Your pawn</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {PAWNS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={value === p}
            onClick={() => onChange(p)}
            className={`h-9 rounded-md border px-3 text-sm ${value === p ? 'border-ink bg-ink text-white' : 'border-line bg-surface hover:border-ink-soft/40'}`}
          >
            {p}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Lobby({ client }: { client: GameClient }) {
  const [pawn, setPawn] = useState<string>('Classic');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<Ack<RoomView>>) => {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) setError(res.error);
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    void run(() => client.joinRoom(code.trim().toUpperCase(), pawn));
  };

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">Play Dice and Deeds</h1>
      <p className="mt-1 text-ink-soft">Start a room and share its code, or join a friend's room. Everyone starts with {formatRupees(15000)}.</p>
      <div className="mt-6">
        <PawnPicker value={pawn} onChange={setPawn} />
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="font-semibold">Start a room</h2>
          <label htmlFor="max" className="mt-3 block text-sm">Players</label>
          <select id="max" value={maxPlayers} onChange={(e) => setMaxPlayers(Number(e.target.value))} className={`${inputClass} mt-1`}>
            {Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS).map((n) => (
              <option key={n} value={n}>Up to {n}</option>
            ))}
          </select>
          <Button variant="primary" className="mt-4" disabled={busy || client.connection !== 'online'} onClick={() => void run(() => client.createRoom({ maxPlayers, pawn }))}>
            Start a room
          </Button>
        </section>
        <form onSubmit={join} className="rounded-xl border border-line bg-surface p-5">
          <h2 className="font-semibold">Join a room</h2>
          <label htmlFor="code" className="mt-3 block text-sm">Room code</label>
          <input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6))}
            placeholder="ABCDEF"
            autoComplete="off"
            className={`${inputClass} mt-1 w-40 font-semibold tracking-[0.2em]`}
          />
          <div>
            <Button type="submit" variant="primary" className="mt-4" disabled={busy || code.length !== 6 || client.connection !== 'online'}>
              Join
            </Button>
          </div>
        </form>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function WaitingRoom({ room, me, client }: { room: RoomView; me: string; client: GameClient }) {
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const isHost = room.hostId === me;
  const start = async () => {
    setError(null);
    const res = await client.startGame();
    if (!res.ok) setError(res.error);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be blocked; the code is on screen anyway.
    }
  };

  return (
    <div className="max-w-xl">
      <p className="text-sm text-ink-soft">Room code</p>
      <div className="flex items-center gap-3">
        <p className="text-5xl font-semibold tracking-[0.18em]">{room.code}</p>
        <Button onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</Button>
      </div>
      <p className="mt-2 text-sm text-ink-soft">Share this code. Up to {room.maxPlayers} players.</p>

      <h2 className="mt-6 font-semibold">Players ({room.players.length})</h2>
      <ul className="mt-2 space-y-1.5">
        {room.players.map((p) => (
          <li key={p.playerId} className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2">
            <span aria-hidden className="size-3 rounded-full" style={{ background: seatColor(p.seat) }} />
            <span className="flex-1 text-sm font-medium">
              {p.username ?? `Player ${p.seat + 1}`}
              {p.playerId === me && <span className="ml-1 text-xs text-ink-soft">(you)</span>}
              {p.playerId === room.hostId && <span className="ml-1 text-xs text-ink-soft">· host</span>}
            </span>
            <span className="text-xs text-ink-soft">{p.pawn ?? 'Classic'}{p.connected ? '' : ' · offline'}</span>
          </li>
        ))}
      </ul>

      <div className="mt-6 flex gap-2">
        {isHost ? (
          <Button variant="primary" disabled={room.players.length < 2} onClick={() => void start()}>
            {room.players.length < 2 ? 'Waiting for players…' : 'Start the game'}
          </Button>
        ) : (
          <p className="self-center text-sm text-ink-soft">Waiting for the host to start.</p>
        )}
        <Button onClick={() => void client.leaveRoom()}>Leave room</Button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function GameOver({ result, room, me, onDone }: { result: GameOverView; room: RoomView | null; me: string; onDone: () => void }) {
  const name = (id: string) => room?.players.find((p) => p.playerId === id)?.username ?? 'A player';
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">
        {result.winnerId === me ? 'You won!' : result.winnerId ? `${name(result.winnerId)} wins` : 'Game over'}
      </h1>
      <p className="mt-1 text-ink-soft">{result.reason === 'time_limit' ? 'Time ran out; the richest player wins.' : 'Last player standing.'}</p>
      <ol className="mt-6 space-y-1.5">
        {result.results.map((r) => (
          <li key={r.player_id} className="flex items-center justify-between rounded-lg border border-line bg-surface px-4 py-2 text-sm">
            <span>
              <span className="num mr-2 font-semibold">{r.placement}.</span>
              {name(r.player_id)}
              {r.player_id === me && <span className="ml-1 text-ink-soft">(you)</span>}
              {r.is_bankrupt && <span className="ml-1 text-ink-soft">· bankrupt</span>}
            </span>
            <span className="num font-semibold">{formatRupees(r.final_net_worth)}</span>
          </li>
        ))}
      </ol>
      <Button variant="primary" className="mt-6" onClick={onDone}>
        Back to the lobby
      </Button>
    </div>
  );
}
