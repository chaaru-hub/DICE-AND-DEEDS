import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES, OWNABLE_INDEXES, type GameOverView, type GameView, type PropertyState } from '@dnd/shared';
import { WinnerScreen, breakdownFor, shortLength } from '../src/game/WinnerScreen';

function finalBoard(): GameView {
  const properties: Record<number, PropertyState> = {};
  for (const i of OWNABLE_INDEXES) properties[i] = { owner: null, houses: 0, mortgaged: false };
  properties[1] = { owner: 'mira', houses: 2, mortgaged: false }; // Surat ₹600 + 2 houses
  properties[3] = { owner: 'mira', houses: 5, mortgaged: false }; // Vadodara ₹600 + hotel
  properties[5] = { owner: 'mira', houses: 0, mortgaged: true }; // Metro South ₹2,000, mortgaged (₹1,000)
  properties[6] = { owner: 'arjun', houses: 0, mortgaged: false }; // Agra ₹1,000
  return {
    players: [
      { id: 'mira', seat: 0, pawn: 'Gem', cash: 18_450, position: 0, inPause: false, pauseTurns: 0, pausePasses: [], bankrupt: false },
      { id: 'arjun', seat: 1, pawn: 'Pin', cash: 20_350, position: 6, inPause: false, pauseTurns: 0, pausePasses: [], bankrupt: false },
      { id: 'kabir', seat: 2, pawn: 'Cone', cash: 0, position: 9, inPause: false, pauseTurns: 0, pausePasses: [], bankrupt: true },
    ],
    properties,
    current: 'mira',
    phase: 'over',
    doubles: 0,
    dice: [3, 4],
    debt: null,
    rentDue: null,
    drawFrom: null,
    pendingMove: null,
    housesLeft: 30,
    hotelsLeft: 11,
    turn: 64,
    lastCard: null,
    winner: 'mira',
    rules: DEFAULT_RULES,
  };
}

// Mira: 18,450 cash + 600 + 600 + 1,000 (mortgaged) + 2 × 200 + hotel (500 + 4 × 200) = 22,350.
const result: GameOverView = {
  code: 'KQZMRT',
  winnerId: 'mira',
  reason: 'time_limit',
  results: [
    { player_id: 'mira', final_cash: 18_450, final_net_worth: 22_350, placement: 1, is_winner: true, is_bankrupt: false },
    { player_id: 'arjun', final_cash: 20_350, final_net_worth: 21_350, placement: 2, is_winner: false, is_bankrupt: false },
    { player_id: 'kabir', final_cash: 0, final_net_worth: 0, placement: 3, is_winner: false, is_bankrupt: true },
  ],
  players: [
    { playerId: 'mira', username: 'Mira', seat: 0, pawn: 'Gem' },
    { playerId: 'arjun', username: 'Arjun', seat: 1, pawn: 'Pin' },
    { playerId: 'kabir', username: 'Kabir', seat: 2, pawn: 'Cone' },
  ],
  game: finalBoard(),
  turns: 64,
  durationSeconds: 72 * 60,
  rentReceived: { mira: 14_300, arjun: 900 },
};

describe('winner screen', () => {
  it("adds up the winner's worth exactly as the server ranked it", () => {
    const b = breakdownFor(result, 'mira');
    expect(b.cash + b.propertyValue + b.houseValue + b.hotelValue).toBe(22_350);
    expect(b.properties.map((p) => [p.name, p.value, p.mortgaged])).toEqual([
      ['Surat', 600, false],
      ['Vadodara', 600, false],
      ['Metro South', 1_000, true],
    ]);
    expect([b.houses, b.hotels]).toEqual([2, 1]);
  });

  it('shows the winner card, the standings and the numbers of the game', () => {
    render(<WinnerScreen result={result} me="arjun" onPlayAgain={() => undefined} onLobby={() => undefined} />, { wrapper: MemoryRouter });
    const card = screen.getByRole('region', { name: 'Mira' });
    expect(within(card).getByText('WINNER')).toBeInTheDocument();
    expect(within(card).getByText('Room KQZMRT · 1h 12m · 64 turns')).toBeInTheDocument();
    expect(within(card).getByText('₹22,350')).toBeInTheDocument();
    expect(within(card).getByText('2 houses × ₹200')).toBeInTheDocument();
    expect(within(card).getByText('Time ran out: the richest player wins.')).toBeInTheDocument();

    const standings = within(screen.getByRole('region', { name: 'FINAL STANDINGS' })).getAllByRole('listitem');
    expect(standings.map((li) => li.textContent)).toEqual(['1MMira₹22,350', '2AArjun (you)₹21,350', '3KKabirBankrupt']);

    expect(screen.getByText('3 of 24')).toBeInTheDocument(); // Surat, Vadodara and Agra; Metro South is not a city
    expect(screen.getByText('₹14,300')).toBeInTheDocument();
    expect(screen.getByText('Rent collected by Mira')).toBeInTheDocument();
  });

  it('play again and back to lobby', async () => {
    const again = vi.fn();
    const lobby = vi.fn();
    render(<WinnerScreen result={result} me="mira" onPlayAgain={again} onLobby={lobby} />, { wrapper: MemoryRouter });
    expect(screen.getByRole('heading', { name: 'Mira (you)' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Play again' }));
    await userEvent.click(screen.getByRole('button', { name: 'Back to lobby' }));
    expect(again).toHaveBeenCalledOnce();
    expect(lobby).toHaveBeenCalledOnce();
  });

  it('formats the game length', () => {
    expect(shortLength(30)).toBe('under a minute');
    expect(shortLength(42 * 60)).toBe('42m');
    expect(shortLength(72 * 60)).toBe('1h 12m');
  });
});
