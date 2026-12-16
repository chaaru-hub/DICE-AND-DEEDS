import { useMemo, useState } from 'react';
import { Board3D } from './Board3D';
import { DeedCard } from './DeedCard';
import type { CameraView } from './scene/BoardScene';
import { sampleGame } from './scene/snapshots';

/**
 * DEVELOPMENT ONLY (/dev/board): the 3D board with sample owners, houses,
 * hotels, a mortgaged city and all eight pawns, to check how it all looks.
 */
export function BoardPreview() {
  const [deed, setDeed] = useState<number | null>(null);
  const [view, setView] = useState<CameraView>('angled');
  const game = useMemo(sampleGame, []);
  return (
    <div className="relative h-screen bg-gradient-to-b from-[#F3F5F9] to-[#DCE1EA]">
      <Board3D game={game} latest={[]} view={view} onSpaceClick={setDeed} />
      <div className="absolute top-3 left-3 flex gap-2">
        {(['top', 'angled', 'low'] as const).map((v) => (
          <button key={v} type="button" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" onClick={() => setView(v)}>
            {v}
          </button>
        ))}
      </div>
      {deed !== null && <DeedCard index={deed} property={game.properties[deed]} ownerName={null} onClose={() => setDeed(null)} />}
    </div>
  );
}
