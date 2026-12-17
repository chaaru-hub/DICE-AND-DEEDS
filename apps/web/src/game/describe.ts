import { DECK_NAMES, cardById, formatRupees, spaceAt, type GameEvent } from '@dnd/shared';

/** One line for the game log. `name` turns a player id into a display name. */
export function describe(e: GameEvent, name: (id: string) => string): string {
  const space = (i: number) => spaceAt(i).name;
  const rs = formatRupees;
  switch (e.type) {
    case 'turn': {
      const who = name(e.playerId);
      return who === 'You' ? 'Your turn' : `${who}'s turn`;
    }
    case 'rolled':
      return `${name(e.playerId)} rolled ${e.dice[0]} + ${e.dice[1]}${e.dice[0] === e.dice[1] ? ' (doubles)' : ''}`;
    case 'moved':
      return `${name(e.playerId)} moved to ${space(e.to)}`;
    case 'salary':
      return `${name(e.playerId)} passed START and collected ${rs(e.amount)}`;
    case 'paid':
      return e.to
        ? `${name(e.from)} paid ${name(e.to)} ${rs(e.amount)}: ${e.reason}`
        : `${name(e.from)} paid ${rs(e.amount)}: ${e.reason}`;
    case 'received':
      return `${name(e.playerId)} received ${rs(e.amount)}`;
    case 'bought':
      return `${name(e.playerId)} bought ${space(e.space)} for ${rs(e.price)}`;
    case 'declined':
      return `${name(e.playerId)} passed on ${space(e.space)}`;
    case 'card': {
      const card = cardById(e.cardId);
      return `${name(e.playerId)} drew ${DECK_NAMES[card.deck]}: ${card.text}`;
    }
    case 'sent_to_pause':
      return `${name(e.playerId)} was sent to PAUSE`;
    case 'left_pause':
      return {
        doubles: `${name(e.playerId)} rolled doubles and left PAUSE`,
        fine: `${name(e.playerId)} paid the fine and left PAUSE`,
        pass: `${name(e.playerId)} used a pass to leave PAUSE`,
        forced: `${name(e.playerId)} paid the fine after three tries and left PAUSE`,
      }[e.how];
    case 'built':
      return e.houses === 5
        ? `${name(e.playerId)} built a hotel on ${space(e.space)}`
        : `${name(e.playerId)} built house ${e.houses} on ${space(e.space)}`;
    case 'sold_building':
      return `${name(e.playerId)} sold a building on ${space(e.space)}`;
    case 'mortgaged':
      return `${name(e.playerId)} mortgaged ${space(e.space)} for ${rs(e.amount)}`;
    case 'unmortgaged':
      return `${name(e.playerId)} paid ${rs(e.amount)} to unmortgage ${space(e.space)}`;
    case 'draw_due':
      return `${name(e.playerId)} landed on ${DECK_NAMES[e.deck]}: draw a card`;
    case 'rent_due':
      return `${name(e.playerId)} owes ${name(e.to)} ${rs(e.amount)} rent for ${space(e.space)}`;
    case 'owes':
      return `${name(e.playerId)} owes ${rs(e.amount)} and must raise the cash`;
    case 'bankrupt':
      return e.creditor
        ? `${name(e.playerId)} went bankrupt; everything goes to ${name(e.creditor)}`
        : `${name(e.playerId)} went bankrupt`;
    case 'game_over': {
      const who = e.winner ? name(e.winner) : null;
      return who === 'You' ? 'You win the game' : who ? `${who} wins the game` : 'The game is over';
    }
  }
}
