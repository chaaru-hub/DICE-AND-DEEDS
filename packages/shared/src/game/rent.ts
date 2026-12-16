import { METRO_RENT, OWNABLE_INDEXES, UTILITY_MULTIPLIER, groupMembers, isOwnable, spaceAt } from './board';
import type { GameRules } from './settings';
import type { PropertyState } from './types';

interface RentState {
  properties: Record<number, PropertyState>;
  rules: GameRules;
}

/** Rent due on a space right now (utilities use the dice total). Shared by server and browser. */
export function rentFor(s: RentState, index: number, diceTotal: number): number {
  const space = spaceAt(index);
  const st = s.properties[index];
  if (!isOwnable(space) || !st?.owner || st.mortgaged) return 0;
  const owner = st.owner;
  if (space.kind === 'city') {
    if (st.houses > 0) return space.rent[st.houses] ?? 0;
    const wholeGroup = groupMembers(space.group).every((m) => s.properties[m.index]?.owner === owner);
    return space.rent[0] * (s.rules.doubleRentOnGroups && wholeGroup ? 2 : 1);
  }
  const sameKind = OWNABLE_INDEXES.filter((i) => spaceAt(i).kind === space.kind && s.properties[i]?.owner === owner).length;
  if (space.kind === 'metro') return METRO_RENT[sameKind] ?? 0;
  return (UTILITY_MULTIPLIER[sameKind] ?? 0) * diceTotal;
}
