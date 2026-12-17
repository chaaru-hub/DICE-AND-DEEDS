import { describe, expect, it } from 'vitest';
import { NOTE_VALUES, TOTAL_CASH_OPTIONS, cashPerPlayer, notesFor } from '@dnd/shared';

const sum = (amount: number) => notesFor(amount).reduce((t, b) => t + b.value * b.count, 0);

describe('notesFor', () => {
  it('always adds up to exactly the amount', () => {
    for (const total of TOTAL_CASH_OPTIONS) {
      for (let players = 2; players <= 8; players++) {
        const share = cashPerPlayer(total, players);
        expect(sum(share)).toBe(share);
      }
    }
    for (const amount of [0, 1, 7, 99, 388, 1234, 15_000]) expect(sum(amount)).toBe(amount);
  });

  it('gives a share small notes for change and the rest in big notes', () => {
    expect(notesFor(30_000)).toEqual([
      { value: 500, count: 58 },
      { value: 100, count: 8 },
      { value: 50, count: 2 },
      { value: 20, count: 2 },
      { value: 10, count: 4 },
      { value: 5, count: 3 },
      { value: 1, count: 5 },
    ]);
  });

  it('lists only note values that are used, biggest first', () => {
    expect(notesFor(160)).toEqual([
      { value: 100, count: 1 },
      { value: 50, count: 1 },
      { value: 10, count: 1 },
    ]);
    const values = notesFor(12_345).map((b) => b.value);
    expect(values).toEqual(NOTE_VALUES.filter((v) => values.includes(v)));
  });
});
