/** Choices the host makes when creating a room. */

export const STARTING_CASH_OPTIONS = [10_000, 15_000, 20_000, 25_000] as const;
export const TURN_TIMER_OPTIONS = [0, 30, 60, 90] as const;
export type TurnTimer = (typeof TURN_TIMER_OPTIONS)[number];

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
  startingCash: number;
  /** Seconds per turn; 0 means no timer. */
  turnTimerSec: TurnTimer;
}

export const DEFAULT_RULES: GameRules = {
  doubleRentOnGroups: true,
  mortgagesAllowed: true,
  buildEvenly: true,
  doubleSalaryOnStart: false,
};

export const DEFAULT_SETTINGS: RoomSettings = {
  name: '',
  startingCash: 15_000,
  turnTimerSec: 60,
  ...DEFAULT_RULES,
};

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
  const cash = STARTING_CASH_OPTIONS.find((c) => c === s.startingCash) ?? DEFAULT_SETTINGS.startingCash;
  const timer = TURN_TIMER_OPTIONS.find((t) => t === s.turnTimerSec) ?? DEFAULT_SETTINGS.turnTimerSec;
  const name = typeof s.name === 'string' ? s.name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
  return {
    name,
    startingCash: cash,
    turnTimerSec: timer,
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
