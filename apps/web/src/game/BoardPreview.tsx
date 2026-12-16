import { useMemo, useState } from 'react';
import { OWNABLE_INDEXES, PAWNS, type GameView, type PropertyState } from '@dnd/shared';
import { Board3D } from './Board3D';
import { DeedCard } from './DeedCard';

/**
 * DEVELOPMENT ONLY (/dev/board): the 3D board with sample owners, houses,
 * hotels, a mortgaged city and all eight pawns, to check how it all looks.
 */
export function BoardPreview() {
  const [deed, setDeed] = useState<number | null>(null);
  const [view, setView] = useState<'angled' | 'top'>('angled');
  const game = useMemo<GameView>(() => {
    const properties: Record<number, PropertyState> = {};
    for (const i of OWNABLE_INDEXES) properties[i] = { owner: null, houses: 0, mortgaged: false };
    const own = (i: number, owner: string, houses = 0, mortgaged = false) => {
      properties[i] = { owner, houses, mortgaged };
    };
    own(1, 'p0', 1);
    own(3, 'p0', 2);
    own(6, 'p1', 3);
    own(8, 'p1', 4);
    own(9, 'p1', 5);
    own(11, 'p2', 0, true);
    own(5, 'p3');
    own(12, 'p2');
    own(37, 'p4', 5);
    own(39, 'p4', 4);
    own(31, 'p5', 2);
    own(32, 'p5', 3);
    own(34, 'p5', 5);
    const positions = [0, 7, 10, 16, 20, 24, 30, 39];
    return {
      players: PAWNS.map((pawn, seat) => ({
        id: `p${seat}`,
        seat,
        pawn,
        cash: 15000,
        position: positions[seat] ?? 0,
        inPause: seat === 2,
        pauseTurns: 0,
        pausePasses: [],
        bankrupt: false,
      })),
      properties,
      current: 'p0',
      phase: 'roll',
      doubles: 0,
      dice: null,
      debt: null,
      pendingMove: null,
      housesLeft: 20,
      hotelsLeft: 9,
      turn: 1,
      lastCard: null,
      winner: null,
    };
  }, []);

  return (
    <div className="relative h-[calc(100vh-3.5rem)] bg-gradient-to-b from-[#F3F5F9] to-[#DCE1EA]">
      <Board3D game={game} latest={[]} view={view} onSpaceClick={setDeed} />
      <div className="absolute top-3 left-3 flex gap-2">
        <button type="button" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" onClick={() => setView(view === 'top' ? 'angled' : 'top')}>
          {view === 'top' ? 'Angled view' : 'Top view'}
        </button>
      </div>
      {deed !== null && <DeedCard index={deed} property={game.properties[deed]} ownerName={null} onClose={() => setDeed(null)} />}
    </div>
  );
}
