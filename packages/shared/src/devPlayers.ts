/**
 * Demo players from supabase/seed.sql. Used only by the local-testing
 * sign-in (DEV_FAKE_AUTH on the server, VITE_DEV_FAKE_AUTH in the web app),
 * which is off by default and refused in production.
 */
export const DEV_PLAYERS: Readonly<Record<string, string>> = {
  mira: '5eed0000-0000-4000-8000-000000000001',
  tobias: '5eed0000-0000-4000-8000-000000000002',
  priya: '5eed0000-0000-4000-8000-000000000003',
  kofi: '5eed0000-0000-4000-8000-000000000004',
  lena: '5eed0000-0000-4000-8000-000000000005',
};

/** The 8 pawn shapes, in the order players pick them. */
export const PAWNS = ['Classic', 'Pin', 'Cone', 'Capsule', 'Tower', 'Gem', 'Ring', 'Blocks'] as const;
export type PawnShape = (typeof PAWNS)[number];

/** Player colours by seat: [body, accent]. */
export const SEAT_COLORS: readonly (readonly [string, string])[] = [
  ['#F2545B', '#14161A'],
  ['#3A86FF', '#14161A'],
  ['#1FB5A6', '#14161A'],
  ['#FFC60A', '#14161A'],
  ['#7B5CFF', '#14161A'],
  ['#FF9F1C', '#14161A'],
  ['#E83E8C', '#14161A'],
  ['#14161A', '#F4F5F7'],
];

export function seatColor(seat: number): string {
  return SEAT_COLORS[seat % SEAT_COLORS.length]?.[0] ?? '#14161A';
}
