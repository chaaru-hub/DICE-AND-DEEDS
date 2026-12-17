/** Choices the host makes when creating a room. */

/** The total money the bank hands out at the start, shared equally between the players. */
export const TOTAL_CASH_OPTIONS = [10_000, 20_000, 30_000] as const;
/** A custom total: whole ₹1,000s within this range. */
export const CUSTOM_CASH_MIN = 5_000;
export const CUSTOM_CASH_MAX = 500_000;
export const CUSTOM_CASH_STEP = 1_000;

export function isValidTotalCash(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= CUSTOM_CASH_MIN &&
    value <= CUSTOM_CASH_MAX &&
    value % CUSTOM_CASH_STEP === 0
  );
}

/** How long a game can run; when time is up the richest player wins. */
export const GAME_LENGTH_OPTIONS = [60, 120] as const;
export type GameLength = (typeof GAME_LENGTH_OPTIONS)[number];

/** Every turn: this long to roll the dice, then this long to finish the turn. */
export const ROLL_SECONDS = 10;
export const PLAY_SECONDS = 40;

/** Rule switches the engine understands. */
export interface GameRules {
  /** Unbuilt cities pay double rent when one player owns the whole group. */
  doubleRentOnGroups: boolean;
  mortgagesAllowed: boolean;
  /** Houses go on one at a time across a colour group. */
  buildEvenly: boolean;
  /** Landing exactly on START pays twice the salary. */
  doubleSalaryOnStart: boolean;
}

export interface RoomSettings extends GameRules {
  name: string;
  /** Total money shared between the players when the game starts. */
  totalCash: number;
  /** Minutes the game runs before the richest player wins. */
  gameMinutes: GameLength;
}

export const DEFAULT_RULES: GameRules = {
  doubleRentOnGroups: true,
  mortgagesAllowed: true,
  buildEvenly: true,
  doubleSalaryOnStart: false,
};

export const DEFAULT_SETTINGS: RoomSettings = {
  name: '',
  totalCash: 30_000,
  gameMinutes: 60,
  ...DEFAULT_RULES,
};

/**
 * Each player's share of the total money, rounded down to a whole ₹100.
 * Whatever is left over stays in the bank.
 */
export function cashPerPlayer(totalCash: number, players: number): number {
  if (players < 1) return 0;
  return Math.floor(totalCash / players / 100) * 100;
}

export const RULE_LABELS: Record<keyof GameRules, { title: string; detail: string }> = {
  doubleRentOnGroups: {
    title: 'Double rent on full colour groups',
    detail: 'Own every city in a colour group and unbuilt cities pay double.',
  },
  mortgagesAllowed: {
    title: 'Mortgages allowed',
    detail: 'Players can mortgage cities for half their price to raise cash.',
  },
  buildEvenly: {
    title: 'Build evenly',
    detail: 'Houses must be added one at a time across a colour group.',
  },
  doubleSalaryOnStart: {
    title: 'Double salary on START',
    detail: 'Land exactly on START to collect twice the salary.',
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Turns untrusted input into valid settings, falling back to the defaults. */
export function cleanSettings(input: unknown): RoomSettings {
  const s = isRecord(input) ? input : {};
  const bool = (key: keyof GameRules): boolean => (typeof s[key] === 'boolean' ? (s[key] as boolean) : DEFAULT_RULES[key]);
  const cash = isValidTotalCash(s.totalCash) ? s.totalCash : DEFAULT_SETTINGS.totalCash;
  const minutes = GAME_LENGTH_OPTIONS.find((m) => m === s.gameMinutes) ?? DEFAULT_SETTINGS.gameMinutes;
  const name = typeof s.name === 'string' ? s.name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
  return {
    name,
    totalCash: cash,
    gameMinutes: minutes,
    doubleRentOnGroups: bool('doubleRentOnGroups'),
    mortgagesAllowed: bool('mortgagesAllowed'),
    buildEvenly: bool('buildEvenly'),
    doubleSalaryOnStart: bool('doubleSalaryOnStart'),
  };
}

export function rulesOf(settings: RoomSettings): GameRules {
  const { doubleRentOnGroups, mortgagesAllowed, buildEvenly, doubleSalaryOnStart } = settings;
  return { doubleRentOnGroups, mortgagesAllowed, buildEvenly, doubleSalaryOnStart };
}
