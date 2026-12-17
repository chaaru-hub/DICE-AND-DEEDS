import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '../src/game/useGame';
import { StaticAuthProvider, type AuthState } from '../src/auth/AuthProvider';

// Pretend the app is configured; no network is used by these tests.
vi.mock('../src/lib/supabase', () => ({ configError: null, supabase: {}, gameServerUrl: '' }));
vi.mock('../src/game/useGame', () => ({
  useGame: (): GameClient => ({
    connection: 'online',
    ready: true,
    room: null,
    log: [],
    latest: [],
    gameOver: null,
    createRoom: () => Promise.resolve({ ok: false, error: 'test' }),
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

  it('has no admin page: /admin goes to the lobby', () => {
    renderAt('/admin', signedIn);
    expect(screen.queryByText(/admin/i)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Play Dice and Deeds' })).toBeInTheDocument();
  });
});
