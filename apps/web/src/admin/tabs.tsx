import { useId, useMemo, useState, type ReactNode } from 'react';
import type { AdminProfileRow, PlayerRoomPlaytimeRow, PlayerStatsRow, RoomSummaryRow } from '@dnd/shared';
import { ROOM_STATUSES } from '@dnd/shared';
import { formatDateTime, formatDuration, formatPercent } from '../lib/format';
import type { Column, DateField } from '../lib/table';
import type { AdminData, SessionRow } from './dataSource';
import { DataTable } from './DataTable';
import { inputClass, Loading, Notice, StatusChip, WinnerDeed } from './ui';
import { useAsync } from './useAsync';

const s = (v: string | null | undefined) => v ?? '';
const n = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const time = (iso: string | null | undefined): number | null => (iso ? new Date(iso).getTime() : null);

function ErrorNotice({ error }: { error: string }) {
  return (
    <Notice tone="danger" title="Could not load this report">
      {error}
    </Notice>
  );
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

const profileColumns: Column<AdminProfileRow>[] = [
  { key: 'username', header: 'Username', sortValue: (r) => r.username, text: (r) => r.username, render: (r) => <span className="font-medium">{r.username}</span> },
  { key: 'display_name', header: 'Display name', sortValue: (r) => r.display_name, text: (r) => s(r.display_name) },
  { key: 'created_at', header: 'Signed up', sortValue: (r) => time(r.created_at), text: (r) => formatDateTime(r.created_at), align: 'right' },
  {
    key: 'last_login_at',
    header: 'Last login',
    sortValue: (r) => time(r.last_login_at),
    text: (r) => formatDateTime(r.last_login_at),
    render: (r) => (r.last_login_at ? formatDateTime(r.last_login_at) : <span className="text-ink-soft/60">Never</span>),
    align: 'right',
  },
  { key: 'is_admin', header: 'Admin', sortValue: (r) => r.is_admin, text: (r) => (r.is_admin ? 'Yes' : 'No'), render: (r) => (r.is_admin ? 'Yes' : '') },
];
const profileDates: DateField<AdminProfileRow>[] = [
  { label: 'Signed up', get: (r) => r.created_at },
  { label: 'Last login', get: (r) => r.last_login_at },
];
const profileSearch = (r: AdminProfileRow) => [r.username, r.display_name];

export function ProfilesTab({ data, refreshKey }: { data: AdminData; refreshKey: number }) {
  const state = useAsync(() => data.profiles(), `profiles-${refreshKey}`);
  if (state.status === 'loading') return <Loading what="profiles" />;
  if (state.status === 'error') return <ErrorNotice error={state.error} />;
  return (
    <DataTable
      name="profiles"
      noun="profiles"
      rows={state.data}
      columns={profileColumns}
      rowKey={(r) => r.id}
      searchPlaceholder="Username or display name"
      searchText={profileSearch}
      dateFields={profileDates}
      initialSort={{ key: 'created_at', direction: 'desc' }}
      emptyText="No one has signed up yet."
    />
  );
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

const roomDates: DateField<RoomSummaryRow>[] = [
  { label: 'Created', get: (r) => r.created_at },
  { label: 'Started', get: (r) => r.started_at },
  { label: 'Ended', get: (r) => r.ended_at },
];
const roomSearch = (r: RoomSummaryRow) => [r.code, r.host_username, r.winner_username];

function roomColumns(openRoom: (roomId: string) => void): Column<RoomSummaryRow>[] {
  return [
    {
      key: 'code',
      header: 'Room',
      sortValue: (r) => r.code,
      text: (r) => s(r.code),
      render: (r) => (
        <button
          type="button"
          onClick={() => r.room_id && openRoom(r.room_id)}
          className="font-semibold tracking-wide text-felt underline-offset-4 hover:underline"
          aria-label={`Open room ${s(r.code)}`}
        >
          {r.code}
        </button>
      ),
    },
    { key: 'host', header: 'Host', sortValue: (r) => r.host_username, text: (r) => s(r.host_username) },
    { key: 'status', header: 'Status', sortValue: (r) => r.status, text: (r) => s(r.status), render: (r) => <StatusChip status={r.status} /> },
    { key: 'created_at', header: 'Created', sortValue: (r) => time(r.created_at), text: (r) => formatDateTime(r.created_at), align: 'right' },
    { key: 'started_at', header: 'Started', sortValue: (r) => time(r.started_at), text: (r) => formatDateTime(r.started_at), align: 'right' },
    { key: 'ended_at', header: 'Ended', sortValue: (r) => time(r.ended_at), text: (r) => formatDateTime(r.ended_at), align: 'right' },
    { key: 'duration', header: 'Play time', sortValue: (r) => r.duration_seconds, text: (r) => formatDuration(r.duration_seconds), align: 'right' },
    { key: 'players', header: 'Players', sortValue: (r) => r.player_count, text: (r) => n(r.player_count), align: 'right' },
    {
      key: 'winner',
      header: 'Winner',
      sortValue: (r) => r.winner_username,
      text: (r) => s(r.winner_username),
      render: (r) => (r.status === 'finished' ? <WinnerDeed name={r.winner_username} /> : null),
    },
  ];
}

export function RoomsTab({ rooms, openRoom }: { rooms: RoomSummaryRow[]; openRoom: (roomId: string) => void }) {
  const [status, setStatus] = useState('all');
  const id = useId();
  const columns = useMemo(() => roomColumns(openRoom), [openRoom]);
  const rows = useMemo(() => (status === 'all' ? rooms : rooms.filter((r) => r.status === status)), [rooms, status]);

  return (
    <DataTable
      name="rooms"
      noun="rooms"
      rows={rows}
      columns={columns}
      rowKey={(r) => s(r.room_id)}
      searchPlaceholder="Room code, host or winner"
      searchText={roomSearch}
      dateFields={roomDates}
      initialSort={{ key: 'created_at', direction: 'desc' }}
      emptyText="No rooms have been created yet."
      toolbar={
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-xs font-medium text-ink-soft">
            Status
          </label>
          <select id={id} value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
            <option value="all">All</option>
            {ROOM_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st[0]?.toUpperCase() + st.slice(1)}
              </option>
            ))}
          </select>
        </div>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Room detail
// ---------------------------------------------------------------------------

const playtimeColumns: Column<PlayerRoomPlaytimeRow>[] = [
  { key: 'placement', header: 'Place', sortValue: (r) => r.placement, text: (r) => n(r.placement), align: 'right' },
  {
    key: 'username',
    header: 'Player',
    sortValue: (r) => r.username,
    text: (r) => s(r.username),
    render: (r) => (r.is_winner ? <WinnerDeed name={r.username} /> : <span className="font-medium">{r.username}</span>),
  },
  { key: 'joined_at', header: 'Joined', sortValue: (r) => time(r.joined_at), text: (r) => formatDateTime(r.joined_at), align: 'right' },
  { key: 'play', header: 'Play time', sortValue: (r) => r.play_seconds, text: (r) => formatDuration(r.play_seconds), align: 'right' },
  { key: 'winner', header: 'Winner', sortValue: (r) => r.is_winner, text: (r) => (r.is_winner ? 'Yes' : 'No'), render: (r) => (r.is_winner ? 'Yes' : '') },
];
const playtimeSearch = (r: PlayerRoomPlaytimeRow) => [r.username];
const playtimeDates: DateField<PlayerRoomPlaytimeRow>[] = [{ label: 'Joined', get: (r) => r.joined_at }];

interface SessionView extends SessionRow {
  username: string;
  seconds: number;
}
const sessionColumns: Column<SessionView>[] = [
  { key: 'username', header: 'Player', sortValue: (r) => r.username, text: (r) => r.username },
  { key: 'connected_at', header: 'Connected', sortValue: (r) => time(r.connected_at), text: (r) => formatDateTime(r.connected_at), align: 'right' },
  {
    key: 'disconnected_at',
    header: 'Disconnected',
    sortValue: (r) => time(r.disconnected_at),
    text: (r) => (r.disconnected_at ? formatDateTime(r.disconnected_at) : 'Still connected'),
    render: (r) => (r.disconnected_at ? formatDateTime(r.disconnected_at) : <span className="text-felt">Still connected</span>),
    align: 'right',
  },
  { key: 'seconds', header: 'Connected for', sortValue: (r) => r.seconds, text: (r) => formatDuration(r.seconds), align: 'right' },
];
const sessionSearch = (r: SessionView) => [r.username];
const sessionDates: DateField<SessionView>[] = [{ label: 'Connected', get: (r) => r.connected_at }];

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd className="num mt-0.5 text-sm font-medium">{children || <span className="text-ink-soft/60">None</span>}</dd>
    </div>
  );
}

export function RoomDetailTab(props: {
  data: AdminData;
  rooms: RoomSummaryRow[];
  roomId: string | null;
  selectRoom: (roomId: string) => void;
  refreshKey: number;
}) {
  const { rooms, roomId } = props;
  const pickerId = useId();
  const room = rooms.find((r) => r.room_id === roomId) ?? null;
  const sorted = useMemo(
    () => [...rooms].sort((a, b) => (time(b.created_at) ?? 0) - (time(a.created_at) ?? 0)),
    [rooms],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <label htmlFor={pickerId} className="text-xs font-medium text-ink-soft">
          Room
        </label>
        <select
          id={pickerId}
          value={roomId ?? ''}
          onChange={(e) => e.target.value && props.selectRoom(e.target.value)}
          className={`${inputClass} w-full max-w-md`}
        >
          <option value="">Choose a room</option>
          {sorted.map((r) => (
            <option key={s(r.room_id)} value={s(r.room_id)}>
              {r.code} ({r.status}, created {formatDateTime(r.created_at)})
            </option>
          ))}
        </select>
      </div>

      {!room ? (
        <Notice title="Choose a room to see who played and for how long.">
          You can also open a room from the Rooms tab by selecting its code.
        </Notice>
      ) : (
        <RoomDetail key={`${s(room.room_id)}-${props.refreshKey}`} data={props.data} room={room} />
      )}
    </div>
  );
}

function RoomDetail({ data, room }: { data: AdminData; room: RoomSummaryRow }) {
  const roomId = s(room.room_id);
  const state = useAsync(
    () => Promise.all([data.roomPlaytime(roomId), data.roomSessions(roomId)]),
    roomId,
  );

  const sessions = useMemo<SessionView[]>(() => {
    if (state.status !== 'ready') return [];
    const [players, raw] = state.data;
    const names = new Map(players.map((p) => [s(p.player_id), s(p.username)]));
    const now = Date.now();
    return raw.map((r) => ({
      ...r,
      username: names.get(r.player_id) ?? r.player_id,
      seconds: Math.max(0, ((r.disconnected_at ? new Date(r.disconnected_at).getTime() : now) - new Date(r.connected_at).getTime()) / 1000),
    }));
  }, [state]);

  return (
    <div className="space-y-8">
      <div className="rounded-lg border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-2xl font-semibold tracking-[0.12em]">{room.code}</h2>
          <StatusChip status={room.status} />
          {room.status === 'finished' && <WinnerDeed name={room.winner_username} />}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4 lg:grid-cols-8">
          <Fact label="Host">{s(room.host_username)}</Fact>
          <Fact label="Created">{formatDateTime(room.created_at)}</Fact>
          <Fact label="Started">{formatDateTime(room.started_at)}</Fact>
          <Fact label="Ended">{formatDateTime(room.ended_at)}</Fact>
          <Fact label={room.status === 'playing' ? 'Play time so far' : 'Play time'}>{formatDuration(room.duration_seconds)}</Fact>
          <Fact label="Players">{n(room.player_count)}</Fact>
          <Fact label="Turns">{n(room.turn_count)}</Fact>
          <Fact label="How it ended">{s(room.end_reason).replace(/_/g, ' ')}</Fact>
        </dl>
      </div>

      {state.status === 'loading' && <Loading what="players" />}
      {state.status === 'error' && <ErrorNotice error={state.error} />}
      {state.status === 'ready' && (
        <>
          <div>
            <h3 className="mb-1 text-base font-semibold">Players</h3>
            <p className="mb-3 text-sm text-ink-soft">
              Play time counts only while a player was connected between the start and end of the game.
            </p>
            <DataTable
              name={`room-${s(room.code)}-players`}
              noun="players"
              rows={state.data[0]}
              columns={playtimeColumns}
              rowKey={(r) => s(r.player_id)}
              searchPlaceholder="Username"
              searchText={playtimeSearch}
              dateFields={playtimeDates}
              initialSort={{ key: 'placement', direction: 'asc' }}
              emptyText="Nobody joined this room."
            />
          </div>
          <div>
            <h3 className="mb-1 text-base font-semibold">Connections</h3>
            <p className="mb-3 text-sm text-ink-soft">Each row is one connection, so a reconnect shows up as a new row.</p>
            <DataTable
              name={`room-${s(room.code)}-connections`}
              noun="connections"
              rows={sessions}
              columns={sessionColumns}
              rowKey={(r) => r.id}
              searchPlaceholder="Username"
              searchText={sessionSearch}
              dateFields={sessionDates}
              initialSort={{ key: 'connected_at', direction: 'asc' }}
              emptyText="No connections were recorded for this room."
            />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Player stats
// ---------------------------------------------------------------------------

const statsColumns: Column<PlayerStatsRow>[] = [
  { key: 'username', header: 'Player', sortValue: (r) => r.username, text: (r) => s(r.username), render: (r) => <span className="font-medium">{r.username}</span> },
  { key: 'games', header: 'Games', sortValue: (r) => r.games_played, text: (r) => n(r.games_played), align: 'right' },
  { key: 'wins', header: 'Wins', sortValue: (r) => r.wins, text: (r) => n(r.wins), align: 'right' },
  { key: 'win_rate', header: 'Win rate', sortValue: (r) => r.win_rate, text: (r) => formatPercent(r.win_rate), align: 'right' },
  { key: 'total', header: 'Total play time', sortValue: (r) => r.total_play_seconds, text: (r) => formatDuration(r.total_play_seconds), align: 'right' },
  { key: 'average', header: 'Average per game', sortValue: (r) => r.average_seconds_per_game, text: (r) => formatDuration(r.average_seconds_per_game), align: 'right' },
  {
    key: 'last_played_at',
    header: 'Last played',
    sortValue: (r) => time(r.last_played_at),
    text: (r) => formatDateTime(r.last_played_at),
    render: (r) => (r.last_played_at ? formatDateTime(r.last_played_at) : <span className="text-ink-soft/60">Never</span>),
    align: 'right',
  },
];
const statsSearch = (r: PlayerStatsRow) => [r.username];
const statsDates: DateField<PlayerStatsRow>[] = [{ label: 'Last played', get: (r) => r.last_played_at }];

export function PlayerStatsTab({ data, refreshKey }: { data: AdminData; refreshKey: number }) {
  const state = useAsync(() => data.playerStats(), `stats-${refreshKey}`);
  if (state.status === 'loading') return <Loading what="player stats" />;
  if (state.status === 'error') return <ErrorNotice error={state.error} />;
  return (
    <>
      <p className="mb-4 max-w-2xl text-sm text-ink-soft">
        Games and wins count finished games. Total play time also includes a game in progress; the average uses finished games only.
      </p>
      <DataTable
        name="player-stats"
        noun="players"
        rows={state.data}
        columns={statsColumns}
        rowKey={(r) => s(r.player_id)}
        searchPlaceholder="Username"
        searchText={statsSearch}
        dateFields={statsDates}
        initialSort={{ key: 'total', direction: 'desc' }}
        emptyText="No players yet."
      />
    </>
  );
}
