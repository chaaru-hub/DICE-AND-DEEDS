import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Session } from '@supabase/supabase-js';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminProfileRow, PlayerRoomPlaytimeRow, PlayerStatsRow, RoomSummaryRow } from '@dnd/shared';
import { AdminPage } from '../src/admin/AdminPage';
import type { AdminData, SessionRow } from '../src/admin/dataSource';
import { StaticAuthProvider, type AuthState } from '../src/auth/AuthProvider';
import { formatDateTime } from '../src/lib/format';

const signedIn: AuthState = {
  status: 'signed-in',
  session: { user: { id: 'admin-id', email: 'admin@example.com' } } as unknown as Session,
  username: 'admin',
};

const profiles: AdminProfileRow[] = [
  { id: 'p1', username: 'alice', display_name: 'Alice', is_admin: true, created_at: '2026-12-01T09:00:00Z', last_login_at: '2026-12-15T09:00:00Z' },
  { id: 'p2', username: 'bob', display_name: null, is_admin: false, created_at: '2026-12-10T09:00:00Z', last_login_at: null },
];

const rooms: RoomSummaryRow[] = [
  {
    room_id: 'r1', code: 'FINISH', host_username: 'alice', status: 'finished', created_at: '2026-12-14T10:00:00Z',
    started_at: '2026-12-14T10:05:00Z', ended_at: '2026-12-14T11:05:00Z', duration_seconds: 3600, player_count: 2,
    winner_username: 'alice', end_reason: 'last_player_standing', turn_count: 40,
  },
  {
    room_id: 'r2', code: 'WAITIN', host_username: 'bob', status: 'waiting', created_at: '2026-12-15T10:00:00Z',
    started_at: null, ended_at: null, duration_seconds: null, player_count: 1, winner_username: null, end_reason: null, turn_count: 0,
  },
];

const playtime: PlayerRoomPlaytimeRow[] = [
  { room_id: 'r1', room_code: 'FINISH', room_status: 'finished', player_id: 'p1', username: 'alice', joined_at: '2026-12-14T10:00:00Z', play_seconds: 3600, placement: 1, is_winner: true },
  { room_id: 'r1', room_code: 'FINISH', room_status: 'finished', player_id: 'p2', username: 'bob', joined_at: '2026-12-14T10:01:00Z', play_seconds: 2400, placement: 2, is_winner: false },
];

const sessions: SessionRow[] = [
  { id: 's1', player_id: 'p2', connected_at: '2026-12-14T10:05:00Z', disconnected_at: '2026-12-14T10:25:00Z' },
  { id: 's2', player_id: 'p2', connected_at: '2026-12-14T10:45:00Z', disconnected_at: '2026-12-14T11:05:00Z' },
];

const stats: PlayerStatsRow[] = [
  { player_id: 'p1', username: 'alice', games_played: 1, wins: 1, win_rate: 1, total_play_seconds: 3600, average_seconds_per_game: 3600, last_played_at: '2026-12-14T11:05:00Z' },
  { player_id: 'p2', username: 'bob', games_played: 1, wins: 0, win_rate: 0, total_play_seconds: 2400, average_seconds_per_game: 2400, last_played_at: '2026-12-14T11:05:00Z' },
];

function fakeData(overrides: Partial<AdminData> = {}): AdminData {
  return {
    isAdmin: () => Promise.resolve(true),
    profiles: () => Promise.resolve(profiles),
    rooms: () => Promise.resolve(rooms),
    roomPlaytime: (id) => Promise.resolve(playtime.filter((p) => p.room_id === id)),
    roomSessions: () => Promise.resolve(sessions),
    playerStats: () => Promise.resolve(stats),
    ...overrides,
  };
}

function renderAdmin(data: AdminData, auth: AuthState = signedIn, url = '/admin') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <StaticAuthProvider value={auth}>
        <AdminPage data={data} />
      </StaticAuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe('admin page access', () => {
  it('asks signed-out visitors to sign in and loads nothing', () => {
    const data = fakeData({ isAdmin: vi.fn(() => Promise.resolve(true)) });
    renderAdmin(data, { status: 'signed-out', session: null, username: null });
    expect(screen.getByText('Sign in to see the admin report.')).toBeInTheDocument();
    expect(data.isAdmin).not.toHaveBeenCalled();
  });

  it('shows nothing but a notice to a non-admin', async () => {
    const rooms = vi.fn(() => Promise.resolve([]));
    renderAdmin(fakeData({ isAdmin: () => Promise.resolve(false), rooms }));
    expect(await screen.findByText('This page is for admins only.')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(rooms).not.toHaveBeenCalled();
  });
});

describe('admin report', () => {
  it('has the four tabs and opens on Rooms with hh:mm:ss durations and the winner', async () => {
    renderAdmin(fakeData());
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Profiles', 'Rooms', 'Room detail', 'Player stats']);
    const table = await screen.findByRole('table', { name: 'rooms' });
    const finished = within(table).getByRole('button', { name: 'Open room FINISH' }).closest('tr');
    expect(finished).not.toBeNull();
    expect(within(finished as HTMLElement).getByText('01:00:00')).toBeInTheDocument();
    expect(within(finished as HTMLElement).getByText('alice', { selector: 'span' })).toBeInTheDocument();
  });

  it('filters rooms by username and by date', async () => {
    const user = userEvent.setup();
    renderAdmin(fakeData());
    await screen.findByRole('table', { name: 'rooms' });

    await user.type(screen.getByLabelText('Search'), 'bob');
    expect(screen.getByText('1 of 2 rooms')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open room WAITIN' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open room FINISH' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await user.type(screen.getByLabelText('To'), '2026-12-14');
    expect(screen.getByText('1 of 2 rooms')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open room FINISH' })).toBeInTheDocument();
  });

  it('sorts when a column header is clicked', async () => {
    const user = userEvent.setup();
    renderAdmin(fakeData(), signedIn, '/admin?tab=profiles');
    const table = await screen.findByRole('table', { name: 'profiles' });
    const names = () => within(table).getAllByRole('row').slice(1).map((r) => r.querySelector('td')?.textContent);
    expect(names()).toEqual(['bob', 'alice']); // newest sign-up first
    await user.click(within(table).getByRole('button', { name: /Username/ }));
    expect(names()).toEqual(['alice', 'bob']);
    expect(within(table).getByRole('columnheader', { name: /Username/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  it('opens a room from the Rooms tab and shows play time and reconnects', async () => {
    const user = userEvent.setup();
    renderAdmin(fakeData());
    await user.click(await screen.findByRole('button', { name: 'Open room FINISH' }));

    expect(screen.getByRole('tab', { name: 'Room detail' })).toHaveAttribute('aria-selected', 'true');
    const players = await screen.findByRole('table', { name: 'room-FINISH-players' });
    const bob = within(players).getByText('bob').closest('tr') as HTMLElement;
    expect(within(bob).getByText('00:40:00')).toBeInTheDocument();
    const connections = screen.getByRole('table', { name: 'room-FINISH-connections' });
    expect(within(connections).getAllByText('bob')).toHaveLength(2);
    expect(within(connections).getAllByText('00:20:00')).toHaveLength(2);
  });

  it('shows player stats with win rate and total play time', async () => {
    renderAdmin(fakeData(), signedIn, '/admin?tab=stats');
    const table = await screen.findByRole('table', { name: 'player-stats' });
    const alice = within(table).getByText('alice').closest('tr') as HTMLElement;
    expect(within(alice).getByText('100.0%')).toBeInTheDocument();
    expect(within(alice).getAllByText('01:00:00')).toHaveLength(2);
  });

  it('exports the filtered, sorted table as CSV', async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob);
      return 'blob:test';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    renderAdmin(fakeData(), signedIn, '/admin?tab=stats');
    await screen.findByRole('table', { name: 'player-stats' });
    await user.type(screen.getByLabelText('Search'), 'bob');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(click).toHaveBeenCalledTimes(1);
    const text = (await blobs[0]?.text())?.replace(/^﻿/, '');
    expect(text).toBe(
      'Player,Games,Wins,Win rate,Total play time,Average per game,Last played\r\n' +
        `bob,1,0,0.0%,00:40:00,00:40:00,${formatDateTime('2026-12-14T11:05:00Z')}\r\n`,
    );
  });

  it('shows a clear error when the database refuses', async () => {
    renderAdmin(fakeData({ profiles: () => Promise.reject(new Error('admin only')) }), signedIn, '/admin?tab=profiles');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('admin only'));
  });
});
