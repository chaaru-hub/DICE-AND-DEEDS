import { render, screen } from '@testing-library/react';
import type { Session } from '@supabase/supabase-js';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { StaticAuthProvider, type AuthState } from '../src/auth/AuthProvider';

// Pretend the app is configured; no network is used by these tests.
vi.mock('../src/lib/supabase', () => ({ configError: null, supabase: {}, gameServerUrl: '' }));
const { App } = await import('../src/App');

const signedOut: AuthState = { status: 'signed-out', session: null, username: null };
const signedIn: AuthState = {
  status: 'signed-in',
  session: { user: { id: 'u1', email: 'player@example.com' } } as unknown as Session,
  username: 'CHAARU_08',
};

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
  it('sends a signed-out visitor to sign in', () => {
    renderAt('/', signedOut);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('welcomes a signed-in player by username', () => {
    renderAt('/', signedIn);
    expect(screen.getByRole('heading', { name: 'Welcome, CHAARU_08' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('has no admin page any more: /admin goes to the home page', () => {
    renderAt('/admin', signedIn);
    expect(screen.queryByText(/admin/i)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Welcome, CHAARU_08' })).toBeInTheDocument();
  });
});
