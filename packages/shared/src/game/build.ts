import { GROUPS, groupMembers, spaceAt, type CitySpace } from './board';
import type { GameRules } from './settings';
import type { GamePlayer, PropertyState, TurnPhase } from './types';

interface BuildState {
  players: GamePlayer[];
  properties: Record<number, PropertyState>;
  current: string;
  phase: TurnPhase;
  housesLeft: number;
  hotelsLeft: number;
  rules: GameRules;
}

/** What building on a city next would be: a house (1st to 4th) or the hotel. */
export type BuildKind = 'house' | 'hotel';

export type BuildCheck =
  | { ok: true; city: CitySpace; kind: BuildKind; cost: number }
  | { ok: false; city: CitySpace | null; kind: BuildKind | null; cost: number; reason: string };

/**
 * Can this player build on this city right now, and what would it be?
 * The one source of the building rules: the server refuses with `reason`,
 * and the browser shows it before the player tries.
 */
export function buildCheck(s: BuildState, playerId: string, index: number): BuildCheck {
  const space = spaceAt(index);
  if (space.kind !== 'city') return { ok: false, city: null, kind: null, cost: 0, reason: 'Only cities can have houses and hotels.' };
  const city = space;
  const st = s.properties[index];
  const houses = st?.houses ?? 0;
  const kind: BuildKind = houses >= 4 ? 'hotel' : 'house';
  const cost = kind === 'hotel' ? city.hotelCost : city.houseCost;
  const no = (reason: string): BuildCheck => ({ ok: false, city, kind: houses >= 5 ? null : kind, cost, reason });

  if (s.current !== playerId || (s.phase !== 'roll' && s.phase !== 'end')) return no('You can build on your turn, before you roll or after your move.');
  if (st?.owner !== playerId) return no('You do not own this city.');
  const members = groupMembers(city.group);
  const missing = members.filter((m) => s.properties[m.index]?.owner !== playerId);
  if (missing.length > 0) {
    return no(`You need every city in the ${GROUPS[city.group].name.toLowerCase()} group first: ${missing.map((m) => m.name).join(', ')}.`);
  }
  if (members.some((m) => s.properties[m.index]?.mortgaged)) return no('Unmortgage the whole group before building.');
  if (houses >= 5) return no('This city already has a hotel.');
  const lowest = Math.min(...members.map((m) => s.properties[m.index]?.houses ?? 0));
  if (s.rules.buildEvenly && houses > lowest) {
    const behind = members.filter((m) => (s.properties[m.index]?.houses ?? 0) === lowest).map((m) => m.name);
    return no(`Build evenly: add to ${behind.join(' and ')} first.`);
  }
  if (kind === 'house' && s.housesLeft <= 0) return no('The bank has no houses left.');
  if (kind === 'hotel' && s.hotelsLeft <= 0) return no('The bank has no hotels left.');
  const cash = s.players.find((p) => p.id === playerId)?.cash ?? 0;
  if (cash < cost) return no('You do not have enough cash.');
  return { ok: true, city, kind, cost };
}
