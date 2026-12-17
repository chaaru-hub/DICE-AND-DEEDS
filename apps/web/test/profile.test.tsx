import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaticAuthProvider, type AuthState } from '../src/auth/AuthProvider';
import type { GameRecord } from '../src/lib/profile';

vi.mock('../src/lib/supabase', () => ({ configError: null, supabase: {}, gameServerUrl: '' }));
const api = vi.hoisted(() => ({
  saveUsername: vi.fn(),
  loadStats: vi.fn(),
  loadHistory: vi.fn(),
}));
vi.mock('../src/lib/profile', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/lib/profile')>();
  return { ...real, ...api };
});
const { App } = await import('../src/App');
const { formatLength, resultOf } = await import('../src/pages/ProfilePage');

const me: AuthState = { status: 'signed-in', userId: 'u1', username: 'CHAARU_08', email: 'player@example.com', token: 'jwt' };

const game = (over: Partial<GameRecord>): GameRecord => ({
  roomId: 'r1',
  code: 'LUCKYD',
  status: 'finished',
  at: '2026-12-16T10:00:00.000Z',
  players: 4,
  durationSeconds: 3900,
  playSeconds: 3600,
  placement: 1,
  won: true,
  winner: 'CHAARU_08',
  endReason: 'last_player_standing',
  ...over,
});

function open(auth: AuthState = me) {
  return render(
    <MemoryRouter initialEntries={['/profile']}>
      <StaticAuthProvider value={auth}>
        <App />
      </StaticAuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  api.saveUsername.mockReset();
  api.loadStats.mockResolvedValue({ gamesPlayed: 3, wins: 1, totalPlaySeconds: 7260 });
  api.loadHistory.mockResolvedValue([
    game({}),
    game({ roomId: 'r2', code: 'DEEDSX', won: false, placement: 2, players: 3, winner: 'priya', endReason: 'time_limit' }),
    game({ roomId: 'r3', code: 'WAITUP', status: 'waiting', placement: null, won: false, winner: null, durationSeconds: null, playSeconds: 0 }),
  ]);
});

describe('profile page', () => {
  it('shows your name, your numbers and your games', async () => {
    open();
    expect(screen.getByRole('heading', { name: 'CHAARU_08' })).toBeInTheDocument();
    expect(await screen.findByText('33%')).toBeInTheDocument(); // 1 win in 3 games
    expect(screen.getByText('2 h 01 min')).toBeInTheDocument();
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(4); // header + 3 games
    expect(within(rows[1] as HTMLElement).getByText('Won')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('2nd of 3')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('priya')).toBeInTheDocument();
    expect(within(rows[3] as HTMLElement).getByText('Waiting to start')).toBeInTheDocument();
    expect(api.loadHistory).toHaveBeenCalledWith('u1');
  });

  it('changes the username', async () => {
    api.saveUsername.mockResolvedValue({ ok: true, username: 'Chaaru_King' });
    open();
    const input = screen.getByLabelText('Player name');
    const save = screen.getByRole('button', { name: 'Save name' });
    expect(save).toBeDisabled(); // nothing changed yet
    await userEvent.clear(input);
    await userEvent.type(input, 'Chaaru_King');
    await userEvent.click(save);
    expect(api.saveUsername).toHaveBeenCalledWith('u1', 'Chaaru_King');
    expect(await screen.findByText(/Saved\. Other players see your new name/)).toBeInTheDocument();
  });

  it('refuses a bad name before sending it, and shows the server refusal for a taken one', async () => {
    api.saveUsername.mockResolvedValue({ ok: false, error: '"priya" is taken. Try another name.' });
    open();
    const input = screen.getByLabelText('Player name');
    await userEvent.clear(input);
    await userEvent.type(input, 'no spaces!');
    expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await userEvent.clear(input);
    await userEvent.type(input, 'priya');
    await userEvent.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('"priya" is taken. Try another name.');
  });

  it('an empty history says how to get started', async () => {
    api.loadHistory.mockResolvedValue([]);
    open();
    expect(await screen.findByText(/No games yet/)).toBeInTheDocument();
  });

  it('demo players see a note instead', () => {
    open({ ...me, userId: null, email: null, username: 'mira', token: 'dev:mira' });
    expect(screen.getByText('This is a demo player.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Player name')).not.toBeInTheDocument();
    expect(api.loadHistory).not.toHaveBeenCalled();
  });

  it('signed-out visitors go to log in', () => {
    open({ status: 'signed-out', userId: null, username: null, email: null, token: null });
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });
});

describe('profile helpers', () => {
  it('formats lengths', () => {
    expect(formatLength(null)).toBe('—');
    expect(formatLength(20)).toBe('under a minute');
    expect(formatLength(42 * 60)).toBe('42 min');
    expect(formatLength(3900)).toBe('1 h 05 min');
  });
  it('labels results', () => {
    expect(resultOf(game({ status: 'playing' })).text).toBe('In progress');
    expect(resultOf(game({ status: 'abandoned', won: false })).text).toBe('Not finished');
    expect(resultOf(game({ won: false, placement: 3, players: 4 })).text).toBe('3rd of 4');
  });
});
