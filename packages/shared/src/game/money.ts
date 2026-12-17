/** The game's banknotes, from the GAME MONEY design. */
export const NOTE_VALUES = [500, 100, 50, 20, 10, 5, 1] as const;
export type NoteValue = (typeof NOTE_VALUES)[number];

export interface NoteBundle {
  value: NoteValue;
  count: number;
}

/**
 * A handful of small notes every player gets so they can make change
 * (₹200 in all: 5 × 1, 3 × 5, 4 × 10, 2 × 20, 2 × 50) plus five ₹100 notes.
 */
const SMALL_NOTES: Readonly<Record<NoteValue, number>> = { 500: 0, 100: 5, 50: 2, 20: 2, 10: 4, 5: 3, 1: 5 };
const SMALL_TOTAL = NOTE_VALUES.reduce((sum, v) => sum + v * SMALL_NOTES[v], 0);

/**
 * The notes that make up an amount, biggest first; only values that are used.
 * Large amounts get a mix of small notes for change, the rest in big notes.
 * The notes always add up to exactly the amount.
 */
export function notesFor(amount: number): NoteBundle[] {
  const counts: Record<NoteValue, number> = { 500: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 1: 0 };
  let rest = Math.max(0, Math.floor(amount));
  if (rest >= SMALL_TOTAL * 2) {
    for (const v of NOTE_VALUES) counts[v] = SMALL_NOTES[v];
    rest -= SMALL_TOTAL;
  }
  for (const v of NOTE_VALUES) {
    const n = Math.floor(rest / v);
    counts[v] += n;
    rest -= n * v;
  }
  return NOTE_VALUES.filter((v) => counts[v] > 0).map((value) => ({ value, count: counts[value] }));
}
