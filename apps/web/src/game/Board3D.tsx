import { useEffect, useRef, useState } from 'react';
import type { GameView } from '@dnd/shared';
import type { LoggedEvent } from './useGame';
import { BoardScene } from './scene/BoardScene';

interface Props {
  game: GameView;
  latest: LoggedEvent[];
  view: 'angled' | 'top';
  onSpaceClick: (index: number) => void;
}

/** The 3D board. Drag to turn it, scroll to zoom, click a space to see its deed. */
export function Board3D({ game, latest, view, onSpaceClick }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const clickRef = useRef(onSpaceClick);
  clickRef.current = onSpaceClick;
  const played = useRef(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      sceneRef.current = new BoardScene(canvas, (i) => clickRef.current(i));
    } catch {
      setFailed(true);
    }
    return () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const fresh = latest.filter((e) => e.id > played.current);
    if (fresh.length > 0) {
      played.current = Math.max(...fresh.map((e) => e.id));
      sceneRef.current?.play(fresh.map((e) => e.event));
    }
  }, [latest]);

  useEffect(() => {
    sceneRef.current?.sync(game);
  }, [game]);

  useEffect(() => {
    sceneRef.current?.setView(view);
  }, [view]);

  if (failed) {
    return (
      <div role="alert" className="flex h-full items-center justify-center p-8 text-center text-sm text-ink-soft">
        This browser could not start 3D graphics (WebGL). You can still play from the panel.
      </div>
    );
  }
  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full touch-none"
      aria-label="3D game board. Drag to turn it, scroll to zoom, click a space to see its deed."
    />
  );
}
