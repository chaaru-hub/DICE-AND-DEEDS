import { useEffect, useRef, useState } from 'react';
import type { DeckId, GameView } from '@dnd/shared';
import type { LoggedEvent } from './useGame';
import { BoardScene, type CameraView } from './scene/BoardScene';

interface Props {
  game: GameView;
  latest: LoggedEvent[];
  view: CameraView;
  /** Each change turns the board by this many steps (negative = left). */
  turn?: number;
  onSpaceClick: (index: number) => void;
  /** The stack to draw from now, lit up on the board. */
  drawFrom?: DeckId | null;
  /** True when this viewer is the one who draws (the stack is then clickable). */
  canDraw?: boolean;
  onDeckClick?: (deck: DeckId) => void;
  /** Called if this browser cannot show the 3D board. */
  onUnavailable?: () => void;
}

/** The 3D board. Drag to turn it, scroll to zoom, click a space to see its deed. */
export function Board3D({ game, latest, view, turn = 0, onSpaceClick, drawFrom = null, canDraw = false, onDeckClick, onUnavailable }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const clickRef = useRef(onSpaceClick);
  clickRef.current = onSpaceClick;
  const deckRef = useRef(onDeckClick);
  deckRef.current = onDeckClick;
  const failRef = useRef(onUnavailable);
  failRef.current = onUnavailable;
  const played = useRef(0);
  const turned = useRef(turn);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      sceneRef.current = new BoardScene(canvas, (i) => clickRef.current(i));
      sceneRef.current.onDeckClick = (deck) => deckRef.current?.(deck);
    } catch {
      setFailed(true);
      failRef.current?.();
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

  useEffect(() => {
    sceneRef.current?.setDrawable(drawFrom, canDraw);
  }, [drawFrom, canDraw]);

  useEffect(() => {
    const steps = turn - turned.current;
    turned.current = turn;
    for (let i = 0; i < Math.abs(steps); i++) sceneRef.current?.rotate(steps < 0 ? -1 : 1);
  }, [turn]);

  if (failed) {
    return (
      <div role="alert" className="flex h-full items-center justify-center p-8 text-center text-sm text-ink-soft">
        This browser could not start 3D graphics (WebGL). You can still play from the panels.
      </div>
    );
  }
  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full touch-none"
      aria-label="3D game board. Drag to turn it, scroll to zoom, click a space to see its details."
    />
  );
}
