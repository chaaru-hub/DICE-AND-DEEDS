import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PAWNS,
  RULE_LABELS,
  CUSTOM_CASH_MAX,
  CUSTOM_CASH_MIN,
  CUSTOM_CASH_STEP,
  GAME_LENGTH_OPTIONS,
  PLAY_SECONDS,
  ROLL_SECONDS,
  TOTAL_CASH_OPTIONS,
  cashPerPlayer,
  isValidTotalCash,
  formatRupees,
  type Ack,
  type GameOverView,
  type GameRules,
  type PawnShape,
  type RoomSettings,
  type RoomView,
} from '@dnd/shared';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Avatar, Brand, Button, ColorBar, Loading, Notice, Pill, Segmented, Toggle, inputClass } from '../components/ui';
import { clearSavedJoinCode, savedJoinCode } from '../pages/Landing';
import { GameScreen } from './GameScreen';
import { WinnerScreen } from './WinnerScreen';
import { BoardPicture } from './Pictures';
import { SpinningPawn } from './SpinningPawn';
import { useGame, type GameClient } from './useGame';

const PLAYER_COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS);
const RULE_KEYS = Object.keys(RULE_LABELS) as (keyof GameRules)[];

export const lengthText = (minutes: number) => (minutes === 60 ? '1 hour' : `${minutes / 60} hours`);
export const TURN_TIME_TEXT = `${ROLL_SECONDS} s to roll · ${PLAY_SECONDS} s to play`;
const rulesOn = (s: RoomSettings) => RULE_KEYS.filter((k) => s[k]).length;
export const roomSummary = (players: number, s: RoomSettings) =>
  `${players} players · ${formatRupees(s.totalCash)} shared · ${lengthText(s.gameMinutes)} game · ${rulesOn(s)} rules on`;

function TopBar({ right }: { right?: ReactNode }) {
  return (
    <header className="flex h-16 items-center justify-between">
      <Brand />
      <div className="flex items-center gap-3">{right}</div>
    </header>
  );
}

function Account() {
  const auth = useAuth();
  const name = auth.username ?? auth.email ?? 'Player';
  return (
    <>
      <Link to="/profile" className="flex items-center gap-2 rounded-lg px-1 py-0.5 text-sm hover:bg-surface" title="Your profile: name and game history">
        <Avatar name={name} seat={4} size={30} />
        <span className="hidden font-medium sm:inline">{name}</span>
      </Link>
      <Link to="/profile" className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-sm font-semibold hover:border-ink/30">
        Profile
      </Link>
      <Button className="h-9" onClick={() => void auth.signOut()}>
        Sign out
      </Button>
    </>
  );
}

/** Lobby, room settings, waiting room and game, for the signed-in player. */
export function PlayPage() {
  const auth = useAuth();
  const client = useGame(auth.token);
  const me = auth.userId ?? '';
  const [pawn, setPawn] = useState<PawnShape>('Classic');
  const [setup, setSetup] = useState<{ maxPlayers: number } | null>(null);

  // Each new screen opens at the top.
  const screenKey = client.gameOver ? 'over' : `${client.room?.status ?? 'none'}-${setup ? 'setup' : 'lobby'}`;
  useEffect(() => {
    window.scrollTo?.({ top: 0 });
  }, [screenKey]);

  if (client.connection === 'unauthorized') {
    return (
      <Shell>
        <Notice tone="danger" title="The game server did not accept your sign-in.">
          Sign out and sign in again.
        </Notice>
      </Shell>
    );
  }
  if (client.gameOver) {
    const playedWith = client.gameOver.players.length;
    return (
      <WinnerScreen
        result={client.gameOver}
        me={me}
        onLobby={client.clearGameOver}
        onPlayAgain={() => {
          client.clearGameOver();
          setSetup({ maxPlayers: Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, playedWith)) });
        }}
      />
    );
  }
  const room = client.room;
  if (room?.status === 'playing' && room.game) return <GameScreen room={room} game={room.game} me={me} client={client} />;
  if (client.connection === 'online' && !client.ready) return <Loading what="your game" />;

  const offline =
    client.connection !== 'online' ? (
      <div className="mb-4">
        <Notice title={client.connection === 'connecting' ? 'Connecting to the game server…' : 'Not connected to the game server.'}>
          {client.connection === 'offline' && 'Check that the game server is running. This page reconnects by itself.'}
        </Notice>
      </div>
    ) : null;

  if (room?.status === 'waiting') {
    return (
      <Shell right={<Account />}>
        {offline}
        <WaitingRoom room={room} me={me} client={client} />
      </Shell>
    );
  }
  if (setup) {
    return (
      <Shell
        right={
          <button type="button" onClick={() => setSetup(null)} className="text-sm font-semibold hover:underline">
            ← Back to lobby
          </button>
        }
      >
        {offline}
        <RoomSetup client={client} pawn={pawn} initialPlayers={setup.maxPlayers} onCancel={() => setSetup(null)} />
      </Shell>
    );
  }
  return (
    <Shell right={<Account />}>
      {offline}
      <Lobby client={client} pawn={pawn} setPawn={setPawn} onStart={(maxPlayers) => setSetup({ maxPlayers })} />
    </Shell>
  );
}

function Shell({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 sm:px-8">
      <TopBar right={right} />
      {children}
      <p className="mt-10 text-xs text-ink-soft">Dice and Deeds is an independent game with original artwork, names and rules.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

function Lobby({ client, pawn, setPawn, onStart }: { client: GameClient; pawn: PawnShape; setPawn: (p: PawnShape) => void; onStart: (maxPlayers: number) => void }) {
  const [maxPlayers, setMaxPlayers] = useState(4);
  // A code typed on the intro page before signing in.
  const [code, setCode] = useState(savedJoinCode);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await client.joinRoom(code, pawn);
    setBusy(false);
    clearSavedJoinCode(); // used once
    if (!res.ok) setError(res.error);
  };

  return (
    <div>
      <section className="grid items-center gap-8 pt-6 md:grid-cols-[1fr_420px]">
        <div>
          <Pill>LOBBY · 2 TO 8 PLAYERS</Pill>
          <h1 className="font-display mt-4 text-5xl leading-[1.05] font-bold sm:text-6xl">
            Play Dice <span className="block">and Deeds</span>
          </h1>
          <p className="mt-4 max-w-md text-ink-soft">Start a room and share its code, or join a friend's room. The room's money is shared equally between the players when the game starts.</p>
        </div>
        <BoardPicture className="hidden md:block" />
      </section>

      <section aria-labelledby="pawn-h" className="mt-10">
        <div className="flex items-baseline justify-between">
          <h2 id="pawn-h" className="font-display text-xl font-bold">
            Your pawn
          </h2>
          <p className="text-xs text-ink-soft">
            Selected: <span className="font-semibold text-ink">{pawn}</span>
          </p>
        </div>
        <div role="radiogroup" aria-label="Your pawn" className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-8">
          {PAWNS.map((p, i) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={pawn === p}
              onClick={() => setPawn(p)}
              className={`flex flex-col items-center rounded-xl border bg-surface px-2 pt-3 pb-2 transition-colors ${pawn === p ? 'border-ink ring-2 ring-ink' : 'border-line hover:border-ink/30'}`}
            >
              <SpinningPawn shape={p} index={i} className="size-20" />
              <span className="mt-1 text-xs font-semibold">{p}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <section aria-labelledby="start-h" className="rounded-2xl bg-night p-6 text-white">
          <ColorBar />
          <h2 id="start-h" className="font-display mt-5 text-2xl font-bold">
            Start a room
          </h2>
          <p className="mt-1 text-sm text-white/65">You get a six-letter code to share with friends.</p>
          <p className="mt-5 text-xs font-semibold text-white/80">Players, up to</p>
          <div className="mt-2">
            <Segmented label="Players, up to" options={PLAYER_COUNTS} value={maxPlayers} onChange={setMaxPlayers} dark />
          </div>
          <Button variant="primary" className="mt-6 w-full" disabled={client.connection !== 'online'} onClick={() => onStart(maxPlayers)}>
            Start a room for {maxPlayers} players
          </Button>
        </section>

        <form onSubmit={join} aria-labelledby="join-h" className="rounded-2xl border border-line bg-surface p-6">
          <ColorBar reverse />
          <h2 id="join-h" className="font-display mt-5 text-2xl font-bold">
            Join a room
          </h2>
          <p className="mt-1 text-sm text-ink-soft">Got a code from a friend? Enter it to take your seat.</p>
          <label htmlFor="code" className="mt-5 block text-xs font-semibold">
            Room code
          </label>
          <input
            id="code"
            value={code}
            onChange={(e) => {
              clearSavedJoinCode();
              setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6));
            }}
            placeholder="A B C D E F"
            autoComplete="off"
            className={`${inputClass} mt-2 h-12 text-lg font-semibold tracking-[0.35em]`}
          />
          <Button type="submit" variant="dark" className="mt-6 w-full" disabled={busy || code.length !== 6 || client.connection !== 'online'}>
            Join room
          </Button>
          {error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Room settings (step 2 of 2) and the waiting room
// ---------------------------------------------------------------------------

function Card({ dot, title, children }: { dot: string; title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-2xl border border-line bg-surface p-6">
      <h2 className="flex items-center gap-2 font-semibold">
        <span aria-hidden className="size-2.5 rounded-full" style={{ background: dot }} />
        {title}
      </h2>
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-xs font-semibold">{children}</p>;
}

/** The dark summary panel with the room code and the seats. */
function TablePanel({
  code,
  settings,
  maxPlayers,
  seats,
  children,
}: {
  code: string | null;
  settings: RoomSettings;
  maxPlayers: number;
  seats: { name: string; seat: number; offline?: boolean }[];
  children: ReactNode;
}) {
  return (
    <aside className="rounded-2xl bg-night p-6 text-white lg:sticky lg:top-6">
      <ColorBar />
      <p className="mt-5 text-[11px] font-semibold tracking-wider text-white/60">ROOM CODE</p>
      <p className="font-display text-5xl font-bold tracking-[0.12em]">{code ?? '······'}</p>
      <p className="mt-1 text-xs text-white/60">{code ? 'Share this code so friends can join.' : 'Your code appears once the room is created.'}</p>
      <p className="font-display mt-5 text-xl font-bold">{settings.name || 'Untitled table'}</p>
      <p className="mt-1 text-xs text-white/60">{roomSummary(maxPlayers, settings)}</p>
      <ul className="mt-4 grid grid-cols-4 gap-2">
        {Array.from({ length: MAX_PLAYERS }, (_, i) => {
          const taken = seats[i];
          const open = i < maxPlayers;
          return (
            <li key={i} className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border text-[11px] ${open ? 'border-white/15 bg-white/5' : 'border-white/5 text-white/30'}`}>
              {taken ? (
                <>
                  <Avatar name={taken.name} seat={taken.seat} size={26} />
                  <span className="max-w-full truncate px-1">{taken.name}</span>
                </>
              ) : (
                <>
                  <span aria-hidden className="size-6 rounded-full border border-dashed border-white/25" />
                  {open ? 'Open' : 'Off'}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-6 space-y-2">{children}</div>
    </aside>
  );
}

function RoomSetup({ client, pawn, initialPlayers, onCancel }: { client: GameClient; pawn: PawnShape; initialPlayers: number; onCancel: () => void }) {
  const auth = useAuth();
  const myName = auth.username ?? 'You';
  const [maxPlayers, setMaxPlayers] = useState(initialPlayers);
  const [settings, setSettings] = useState<RoomSettings>({ ...DEFAULT_SETTINGS, name: `${myName}'s table` });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<RoomSettings>) => setSettings((s) => ({ ...s, ...patch }));
  // Custom money: typed in by the host, used once it is a valid amount.
  const [custom, setCustom] = useState(false);
  const [customText, setCustomText] = useState('');
  const customValue = Number(customText.replace(/[^0-9]/g, ''));
  const customOk = isValidTotalCash(customValue);
  const cashOk = !custom || customOk;

  const create = async () => {
    setBusy(true);
    setError(null);
    const res: Ack<RoomView> = await client.createRoom({ maxPlayers, pawn, settings });
    setBusy(false);
    if (!res.ok) setError(res.error);
  };

  return (
    <div className="pt-4">
      <Pill>NEW ROOM · STEP 2 OF 2</Pill>
      <h1 className="font-display mt-4 text-5xl font-bold">Room settings</h1>
      <p className="mt-2 text-ink-soft">Set up the table before your friends join. Settings are fixed once the room is created.</p>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Card dot="#7B5CFF" title="The table">
            <div>
              <label htmlFor="room-name" className="mb-2 block text-xs font-semibold">
                Room name
              </label>
              <input id="room-name" maxLength={40} value={settings.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} />
            </div>
            <div>
              <Label>Players, up to</Label>
              <Segmented label="Players, up to" options={PLAYER_COUNTS} value={maxPlayers} onChange={setMaxPlayers} />
            </div>
          </Card>

          <Card dot="#FFC60A" title="Money and time">
            <div>
              <Label>Total money</Label>
              <Segmented<number | 'custom'>
                label="Total money"
                options={[...TOTAL_CASH_OPTIONS, 'custom']}
                value={custom ? 'custom' : settings.totalCash}
                onChange={(v) => {
                  if (v === 'custom') {
                    setCustom(true);
                    if (customOk) set({ totalCash: customValue });
                  } else {
                    setCustom(false);
                    set({ totalCash: v });
                  }
                }}
                render={(v) => (v === 'custom' ? 'Custom' : formatRupees(v))}
              />
              {custom && (
                <div className="mt-2">
                  <label htmlFor="custom-cash" className="sr-only">
                    Custom total money in rupees
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">₹</span>
                    <input
                      id="custom-cash"
                      autoFocus
                      inputMode="numeric"
                      placeholder="e.g. 50000"
                      value={customText}
                      onChange={(e) => {
                        const text = e.target.value.replace(/[^0-9]/g, '').slice(0, 7);
                        setCustomText(text);
                        const n = Number(text);
                        if (isValidTotalCash(n)) set({ totalCash: n });
                      }}
                      aria-invalid={customText !== '' && !customOk}
                      aria-describedby="custom-cash-hint"
                      className={`${inputClass} max-w-48`}
                    />
                  </div>
                  <p id="custom-cash-hint" className={`mt-1 text-xs ${customText !== '' && !customOk ? 'text-danger' : 'text-ink-soft'}`}>
                    {formatRupees(CUSTOM_CASH_MIN)} to {formatRupees(CUSTOM_CASH_MAX)}, in whole {formatRupees(CUSTOM_CASH_STEP)}s.
                  </p>
                </div>
              )}
              {cashOk && (
                <p className="mt-2 text-xs text-ink-soft">
                  Shared equally between the players when the game starts: {formatRupees(cashPerPlayer(settings.totalCash, MIN_PLAYERS))} each with {MIN_PLAYERS} players
                  {maxPlayers > MIN_PLAYERS && <>, {formatRupees(cashPerPlayer(settings.totalCash, maxPlayers))} each with {maxPlayers}</>}.
                </p>
              )}
            </div>
            <div>
              <Label>Game length</Label>
              <Segmented label="Game length" options={GAME_LENGTH_OPTIONS} value={settings.gameMinutes} onChange={(v) => set({ gameMinutes: v })} render={lengthText} />
              <p className="mt-2 text-xs text-ink-soft">When time is up, every player's cash, cities and buildings are added up and the richest player wins.</p>
            </div>
            <div>
              <Label>Turn time</Label>
              <p className="text-sm">
                <span className="font-semibold">{ROLL_SECONDS} seconds</span> to roll the dice, then <span className="font-semibold">{PLAY_SECONDS} seconds</span> to finish the turn.
              </p>
              <p className="mt-1 text-xs text-ink-soft">If time runs out, the game rolls or finishes the turn for that player (it never buys).</p>
            </div>
          </Card>

          <Card dot="#F2545B" title="House rules">
            <ul className="-my-2 divide-y divide-line">
              {RULE_KEYS.map((k) => (
                <li key={k} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="text-sm font-semibold">{RULE_LABELS[k].title}</p>
                    <p className="text-xs text-ink-soft">{RULE_LABELS[k].detail}</p>
                  </div>
                  <Toggle label={RULE_LABELS[k].title} checked={settings[k]} onChange={(v) => set({ [k]: v })} />
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <TablePanel code={null} settings={settings} maxPlayers={maxPlayers} seats={[{ name: myName, seat: 0 }]}>
          <Button variant="primary" className="w-full" disabled={busy || !cashOk || client.connection !== 'online'} onClick={() => void create()}>
            {busy ? 'Creating…' : 'Create room'}
          </Button>
          <Button variant="ghost" className="w-full text-white/80 hover:text-white" onClick={onCancel}>
            Cancel
          </Button>
          {error && (
            <p role="alert" className="text-sm text-[#FF9B9E]">
              {error}
            </p>
          )}
        </TablePanel>
      </div>
    </div>
  );
}

function WaitingRoom({ room, me, client }: { room: RoomView; me: string; client: GameClient }) {
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const isHost = room.hostId === me;
  const s = room.settings;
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
  const rows: [string, string][] = [
    ['Players, up to', String(room.maxPlayers)],
    ['Total money', formatRupees(s.totalCash)],
    [`Each player gets (${room.players.length} now)`, formatRupees(cashPerPlayer(s.totalCash, room.players.length))],
    ['Game length', lengthText(s.gameMinutes)],
    ['Turn time', TURN_TIME_TEXT],
    ...RULE_KEYS.map((k): [string, string] => [RULE_LABELS[k].title, s[k] ? 'On' : 'Off']),
  ];

  return (
    <div className="pt-4">
      <Pill>WAITING FOR PLAYERS</Pill>
      <h1 className="font-display mt-4 text-5xl font-bold">{s.name || 'Your table'}</h1>
      <p className="mt-2 text-ink-soft">{isHost ? 'Share the code. Start the game when everyone has a seat.' : 'You have a seat. The host starts the game.'}</p>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_380px]">
        <Card dot="#1FB5A6" title="Table settings">
          <dl className="-my-2 divide-y divide-line">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between py-2.5 text-sm">
                <dt className="text-ink-soft">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <TablePanel
          code={room.code}
          settings={s}
          maxPlayers={room.maxPlayers}
          seats={room.players.map((p) => ({ name: p.username ?? `Player ${p.seat + 1}`, seat: p.seat }))}
        >
          <Button className="w-full border-white/20 bg-transparent text-white hover:border-white/50" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy code'}
          </Button>
          {isHost ? (
            <Button variant="primary" className="w-full" disabled={room.players.length < 2} onClick={() => void start()}>
              {room.players.length < 2 ? 'Waiting for players…' : `Start the game (${room.players.length} players)`}
            </Button>
          ) : (
            <p className="py-2 text-center text-sm text-white/70">Waiting for the host to start.</p>
          )}
          <Button variant="ghost" className="w-full text-white/80 hover:text-white" onClick={() => void client.leaveRoom()}>
            Leave room
          </Button>
          {error && (
            <p role="alert" className="text-sm text-[#FF9B9E]">
              {error}
            </p>
          )}
        </TablePanel>
      </div>
    </div>
  );
}

