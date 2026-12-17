/**
 * The Dice and Deeds board: 40 spaces, numbered clockwise from START (0).
 * Prices, rents and mortgage values come from the title deed cards.
 * All amounts are in rupees (₹).
 */

export const BOARD_SIZE = 40;
export const STARTING_CASH = 15_000;
export const START_SALARY = 2_000;
export const PAUSE_SPACE = 10;
export const DETOUR_SPACE = 30;
export const PAUSE_FINE = 500;
export const MAX_PAUSE_TURNS = 3;
/** More houses since every colour has three cities (24 in all). */
export const HOUSE_LIMIT = 36;
export const HOTEL_LIMIT = 12;
/** Unmortgaging costs the mortgage value plus 10%. */
export const MORTGAGE_INTEREST = 0.1;

export type GroupId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface ColorGroup {
  id: GroupId;
  name: string;
  color: string;
  /** Text colour that reads on `color`. */
  ink: string;
}

export const GROUPS: Record<GroupId, ColorGroup> = {
  1: { id: 1, name: 'Violet', color: '#7B5CFF', ink: '#FFFFFF' },
  2: { id: 2, name: 'Blue', color: '#3A86FF', ink: '#FFFFFF' },
  3: { id: 3, name: 'Teal', color: '#1FB5A6', ink: '#14161A' },
  4: { id: 4, name: 'Yellow', color: '#FFC60A', ink: '#14161A' },
  5: { id: 5, name: 'Orange', color: '#FF9F1C', ink: '#14161A' },
  6: { id: 6, name: 'Red', color: '#F2545B', ink: '#FFFFFF' },
  7: { id: 7, name: 'Pink', color: '#E83E8C', ink: '#FFFFFF' },
  8: { id: 8, name: 'Black', color: '#14161A', ink: '#FFFFFF' },
};

/** Rent with 0, 1, 2, 3, 4 houses and a hotel. */
export type RentTable = readonly [number, number, number, number, number, number];

export interface CitySpace {
  kind: 'city';
  index: number;
  name: string;
  group: GroupId;
  price: number;
  rent: RentTable;
  houseCost: number;
  hotelCost: number;
  mortgage: number;
}
export interface MetroSpace {
  kind: 'metro';
  index: number;
  name: string;
  price: number;
  mortgage: number;
}
export interface UtilitySpace {
  kind: 'utility';
  index: number;
  name: string;
  price: number;
  mortgage: number;
}
export interface CardSpace {
  kind: 'luck' | 'fund';
  index: number;
  name: string;
}
export interface CornerSpace {
  kind: 'start' | 'pause' | 'rest' | 'detour';
  index: number;
  name: string;
}

export type Space = CitySpace | MetroSpace | UtilitySpace | CardSpace | CornerSpace;
export type OwnableSpace = CitySpace | MetroSpace | UtilitySpace;

const HOUSE = 200;
const HOTEL = 500;

function city(index: number, name: string, group: GroupId, price: number, rent: RentTable, mortgage: number): CitySpace {
  return { kind: 'city', index, name, group, price, rent, houseCost: HOUSE, hotelCost: HOTEL, mortgage };
}
const metro = (index: number, name: string): MetroSpace => ({ kind: 'metro', index, name, price: 2000, mortgage: 1000 });
const utility = (index: number, name: string): UtilitySpace => ({ kind: 'utility', index, name, price: 1500, mortgage: 750 });
const luck = (index: number): CardSpace => ({ kind: 'luck', index, name: 'Lucky Draw' });
const fund = (index: number): CardSpace => ({ kind: 'fund', index, name: 'City Fund' });

const R_VIOLET: RentTable = [20, 100, 300, 900, 1600, 2500];
const R_VIOLET_TOP: RentTable = [25, 125, 375, 1125, 2000, 3125];
const R_BLUE: RentTable = [30, 150, 450, 1350, 2400, 3750];
const R_BLUE_TOP: RentTable = [40, 200, 600, 1800, 3200, 5000];
const R_TEAL: RentTable = [50, 250, 750, 2250, 4000, 6250];
const R_YELLOW: RentTable = [60, 300, 900, 2700, 4800, 7500];
const R_YELLOW_TOP: RentTable = [70, 350, 1050, 3150, 5600, 8750];
const R_ORANGE: RentTable = [70, 350, 1050, 3150, 5600, 8750];
const R_ORANGE_TOP: RentTable = [80, 400, 1200, 3600, 6400, 10000];
const R_RED: RentTable = [90, 450, 1350, 4050, 7200, 11250];
const R_PINK: RentTable = [100, 500, 1500, 4500, 8000, 12500];
const R_PINK_TOP: RentTable = [110, 550, 1650, 4950, 8800, 13750];
const R_DELHI: RentTable = [120, 600, 1800, 5400, 9600, 15000];
const R_MUMBAI: RentTable = [130, 650, 1950, 5850, 10400, 16250];

export const SPACES: readonly Space[] = [
  { kind: 'start', index: 0, name: 'START' },
  city(1, 'Surat', 1, 600, R_VIOLET, 300),
  luck(2),
  city(3, 'Vadodara', 1, 600, R_VIOLET, 300),
  city(4, 'Ahmedabad', 1, 800, R_VIOLET_TOP, 400),
  metro(5, 'Metro South'), // bottom edge
  city(6, 'Agra', 2, 1000, R_BLUE, 500),
  fund(7),
  city(8, 'Jaipur', 2, 1000, R_BLUE, 500),
  city(9, 'Amritsar', 2, 1200, R_BLUE_TOP, 600),
  { kind: 'pause', index: 10, name: 'PAUSE' },
  city(11, 'Bhopal', 3, 1400, R_TEAL, 700),
  utility(12, 'Power'),
  city(13, 'Indore', 3, 1400, R_TEAL, 700),
  city(14, 'Nagpur', 3, 1600, R_TEAL, 800),
  metro(15, 'Metro West'), // left edge
  city(16, 'Lucknow', 4, 1800, R_YELLOW, 900),
  luck(17),
  city(18, 'Kanpur', 4, 1800, R_YELLOW, 900),
  city(19, 'Patna', 4, 2000, R_YELLOW_TOP, 1000),
  { kind: 'rest', index: 20, name: 'REST' },
  city(21, 'Kochi', 5, 2200, R_ORANGE, 1100),
  fund(22),
  city(23, 'Mysuru', 5, 2200, R_ORANGE, 1100),
  city(24, 'Coimbatore', 5, 2400, R_ORANGE_TOP, 1200),
  metro(25, 'Metro North'), // top edge
  city(26, 'Visakhapatnam', 6, 2600, R_RED, 1300),
  city(27, 'Vijayawada', 6, 2600, R_RED, 1300),
  utility(28, 'Water'),
  city(29, 'Tirupati', 6, 2800, R_RED, 1400),
  { kind: 'detour', index: 30, name: 'DETOUR' },
  city(31, 'Hyderabad', 7, 3000, R_PINK, 1500),
  city(32, 'Chennai', 7, 3000, R_PINK, 1500),
  fund(33),
  city(34, 'Bengaluru', 7, 3200, R_PINK_TOP, 1600),
  metro(35, 'Metro East'), // right edge
  luck(36),
  city(37, 'Delhi', 8, 3500, R_DELHI, 1750),
  city(38, 'Kolkata', 8, 3500, R_DELHI, 1750),
  city(39, 'Mumbai', 8, 4000, R_MUMBAI, 2000),
];

/** Metro rent by number of lines the owner holds (1 to 4). */
export const METRO_RENT = [0, 250, 500, 1000, 2000] as const;
/** Utility rent multiplier of the dice total, by number owned (1 or 2). */
export const UTILITY_MULTIPLIER = [0, 4, 10] as const;

export function isOwnable(space: Space): space is OwnableSpace {
  return space.kind === 'city' || space.kind === 'metro' || space.kind === 'utility';
}

export function spaceAt(index: number): Space {
  const space = SPACES[((index % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE];
  if (!space) throw new Error(`no space ${index}`);
  return space;
}

export const OWNABLE_INDEXES: readonly number[] = SPACES.filter(isOwnable).map((s) => s.index);
export const METRO_INDEXES: readonly number[] = SPACES.filter((s) => s.kind === 'metro').map((s) => s.index);

export function groupMembers(group: GroupId): CitySpace[] {
  return SPACES.filter((s): s is CitySpace => s.kind === 'city' && s.group === group);
}

export function formatRupees(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}
