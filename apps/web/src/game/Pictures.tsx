import { useEffect, useState } from 'react';
import type { PawnShape } from '@dnd/shared';
import { boardSnapshot, pawnSnapshots } from './scene/snapshots';

/** A still picture of the board in play, in a rounded card. */
export function BoardPicture({ className = '' }: { className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void boardSnapshot().then((url) => active && setSrc(url));
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className={`overflow-hidden rounded-2xl bg-gradient-to-b from-[#F3F5F9] to-[#DCE1EA] shadow-lg ${className}`}>
      {src ? (
        <img src={src} alt="The Dice and Deeds board with a game in progress" className="block h-full w-full object-cover" />
      ) : (
        <div className="aspect-[3/2]" />
      )}
    </div>
  );
}

export function usePawnPictures(): Partial<Record<PawnShape, string>> {
  const [pics, setPics] = useState<Partial<Record<PawnShape, string>>>({});
  useEffect(() => {
    let active = true;
    void pawnSnapshots().then((p) => active && setPics(p));
    return () => {
      active = false;
    };
  }, []);
  return pics;
}
