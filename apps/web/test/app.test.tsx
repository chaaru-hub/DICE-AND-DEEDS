import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '../src/game/useGame';
import { StaticAuthProvider, type AuthState } from '../src/auth/AuthProvider';

// Pretend the app is configured; no network is used by these tests.
vi.mock('../src/lib/supabase', () => ({ configError: null, supabase: {}, gameServerUrl: '' }));
const created = vi.hoisted(() => ({ payloads: [] as unknown[] }));
vi.mock('../src/game/useGame', () => ({
  useGame: (): GameClient => ({
    connection: 'online',
    ready: true,
    room: null,
    log: [],
    latest: [],
    gameOver: null,
    createRoom: (payload: unknown) => {
      created.payloads.push(payload);
      return Promise.resolve({ ok: false, error: 'test' });
    },
    joinRoom: () => Promise.resolve({ ok: false, error: 'test' }),
    leaveRoom: () => Promise.resolve({ ok: true, data: null }),
    startGame: () => Promise.resolve({ ok: false, error: 'test' }),
    resign: () => Promise.resolve({ ok: true, data: null }),
    act: () => Promise.resolve({ ok: true, data: null }),
    clearGameOver: () => undefined,
  }),
}));
const { App } = await import('../src/App');

const signedOut: AuthState = { status: 'signed-out', userId: null, username: null, email: null, token: null };
const signedIn: AuthState = { status: 'signed-in', userId: 'u1', username: 'CHAARU_08', email: 'player@example.com', token: 't' };

function renderAt(url: string, auth: AuthState) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <StaticAuthProvider value={auth}>
        <App />
      </StaticAuthProvider>
    </MemoryRouter>,
  );
}

describe('App routes', () => {
  it('shows a signed-out visitor the intro page', () => {
    renderAt('/', signedOut);
    expect(screen.getByRole('heading', { name: 'Roll. Buy. Build.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '24 cities, 8 colour groups' })).toBeInTheDocument();
    expect(screen.getByText('Bhopal, Indore, Nagpur')).toBeInTheDocument();
  });

  it('the log-in page', () => {
    renderAt('/login', signedOut);
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Log in' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows a signed-in player the lobby', () => {
    renderAt('/', signedIn);
    expect(screen.getByRole('heading', { name: 'Play Dice and Deeds' })).toBeInTheDocument();
    expect(screen.getByText('CHAARU_08')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start a room for 4 players' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Your pawn' })).toBeInTheDocument();
  });

  it('room setup: ₹10k, ₹20k, ₹30k or a custom amount, and a 1 or 2 hour game', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    renderAt('/', signedIn);
    await userEvent.click(screen.getByRole('button', { name: 'Start a room for 4 players' }));
    const money = screen.getByRole('radiogroup', { name: 'Total money' });
    expect(within(money).getAllByRole('radio').map((r) => r.textContent)).toEqual(['₹10,000', '₹20,000', '₹30,000', 'Custom']);
    expect(within(screen.getByRole('radiogroup', { name: 'Game length' })).getAllByRole('radio').map((r) => r.textContent)).toEqual(['1 hour', '2 hours']);
    expect(screen.getByText(/to roll the dice, then/)).toHaveTextContent('10 seconds to roll the dice, then 40 seconds to finish the turn.');

    await userEvent.click(within(money).getByRole('radio', { name: 'Custom' }));
    const input = screen.getByLabelText('Custom total money in rupees');
    await userEvent.type(input, '12345');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Create room' })).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, '50000');
    expect(screen.getByText(/₹25,000 each with 2 players, ₹12,500 each with 4/)).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Game length' })).getByRole('radio', { name: '2 hours' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create room' }));
    expect(created.payloads.at(-1)).toMatchObject({ maxPlayers: 4, settings: { totalCash: 50_000, gameMinutes: 120 } });
  });

  it('has no admin page: /admin goes to the lobby', () => {
    renderAt('/admin', signedIn);
    expect(screen.queryByText(/admin/i)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Play Dice and Deeds' })).toBeInTheDocument();
  });
});
