/**
 * The two card decks: Lucky Draw and City Fund. Original card texts.
 */

export type DeckId = 'luck' | 'fund';

export type CardEffect =
  | { type: 'collect'; amount: number }
  | { type: 'pay'; amount: number }
  | { type: 'collect_from_each'; amount: number }
  | { type: 'pay_each'; amount: number }
  | { type: 'move_to'; space: number }
  | { type: 'move_back'; spaces: number }
  | { type: 'nearest_metro' }
  | { type: 'go_to_pause' }
  | { type: 'pause_pass' }
  | { type: 'repairs'; perHouse: number; perHotel: number };

export interface Card {
  id: string;
  deck: DeckId;
  text: string;
  effect: CardEffect;
}

export const DECK_NAMES: Record<DeckId, string> = {
  luck: 'Lucky Draw',
  fund: 'City Fund',
};

const card = (deck: DeckId, n: number, text: string, effect: CardEffect): Card => ({
  id: `${deck}-${n}`,
  deck,
  text,
  effect,
});

export const CARDS: readonly Card[] = [
  card('luck', 1, 'The street food stall you backed is a hit. Collect ₹500.', { type: 'collect', amount: 500 }),
  card('luck', 2, 'Your scooter needs a new clutch. Pay ₹300.', { type: 'pay', amount: 300 }),
  card('luck', 3, 'Catch the overnight express to Kochi. Collect ₹2,000 if you pass START.', { type: 'move_to', space: 21 }),
  card('luck', 4, 'The monsoon floods your buildings. Pay ₹400 for each house and ₹1,150 for each hotel you own.', { type: 'repairs', perHouse: 400, perHotel: 1150 }),
  card('luck', 5, 'Hop on Metro North. Collect ₹2,000 if you pass START.', { type: 'move_to', space: 25 }),
  card('luck', 6, 'Wedding season! Every player sends you ₹200 as a gift.', { type: 'collect_from_each', amount: 200 }),
  card('luck', 7, 'Fly to Mumbai for a business meeting. Collect ₹2,000 if you pass START.', { type: 'move_to', space: 39 }),
  card('luck', 8, 'Wrong turn in traffic. Go back 3 spaces.', { type: 'move_back', spaces: 3 }),
  card('luck', 9, 'Ride to the nearest Metro line. If someone owns it, pay them double the rent.', { type: 'nearest_metro' }),
  card('luck', 10, 'Caught speeding on the expressway. Go straight to PAUSE.', { type: 'go_to_pause' }),
  card('luck', 11, 'Your fixed deposit matures. Collect ₹1,500.', { type: 'collect', amount: 1500 }),
  card('luck', 12, 'A friend vouches for you. Keep this card and use it to leave PAUSE for free.', { type: 'pause_pass' }),
  card('luck', 13, 'Head back to START and collect ₹2,000.', { type: 'move_to', space: 0 }),
  card('luck', 14, 'You treat everyone to chai and samosas. Pay each player ₹100.', { type: 'pay_each', amount: 100 }),
  card('luck', 15, 'Take the slow road to Bhopal. Collect ₹2,000 if you pass START.', { type: 'move_to', space: 11 }),

  card('fund', 1, 'Your app gets a five-star review. Collect ₹250.', { type: 'collect', amount: 250 }),
  card('fund', 2, 'Clinic visit. Pay ₹500.', { type: 'pay', amount: 500 }),
  card('fund', 3, 'Diwali bonus. Collect ₹1,000.', { type: 'collect', amount: 1000 }),
  card('fund', 4, 'Your GST refund comes through. Collect ₹200.', { type: 'collect', amount: 200 }),
  card('fund', 5, 'Hospital bill. Pay ₹1,000.', { type: 'pay', amount: 1000 }),
  card('fund', 6, 'A favourite aunt leaves you ₹1,000.', { type: 'collect', amount: 1000 }),
  card('fund', 7, 'Property tax review. Pay ₹250 for each house and ₹1,000 for each hotel you own.', { type: 'repairs', perHouse: 250, perHotel: 1000 }),
  card('fund', 8, 'Your startup shares pay out. Collect ₹2,000.', { type: 'collect', amount: 2000 }),
  card('fund', 9, 'You win a community clean-up award. Keep this card and use it to leave PAUSE for free.', { type: 'pause_pass' }),
  card('fund', 10, 'The Sensex rallies. Collect ₹500.', { type: 'collect', amount: 500 }),
  card('fund', 11, 'You sell your old bike. Collect ₹450.', { type: 'collect', amount: 450 }),
  card('fund', 12, 'Ride to the nearest Metro line. If someone owns it, pay them double the rent.', { type: 'nearest_metro' }),
  card('fund', 13, 'Tax inspectors want a word. Go straight to PAUSE.', { type: 'go_to_pause' }),
  card('fund', 14, 'Your rangoli wins the colony contest. Collect ₹110.', { type: 'collect', amount: 110 }),
  card('fund', 15, 'Head back to START and collect ₹2,000.', { type: 'move_to', space: 0 }),
  card('fund', 16, 'Cricket tickets for the whole group. Pay each player ₹50.', { type: 'pay_each', amount: 50 }),
];

export function cardById(id: string): Card {
  const found = CARDS.find((c) => c.id === id);
  if (!found) throw new Error(`unknown card ${id}`);
  return found;
}

export function deckCards(deck: DeckId): Card[] {
  return CARDS.filter((c) => c.deck === deck);
}
