/**
 * Still pictures for the login page and lobby: the board with a game in
 * progress, and each pawn on its own. Rendered once in the browser and cached.
 */
import * as THREE from 'three';
import { DEFAULT_RULES, OWNABLE_INDEXES, PAWNS, type GameView, type PawnShape, type PropertyState } from '@dnd/shared';
import { BoardScene } from './BoardScene';
import { buildPawn } from './models';

/** A believable game in progress: owners, houses, hotels and all eight pawns. */
export function sampleGame(): GameView {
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
    rentDue: null,
    drawFrom: null,
    pendingMove: null,
    housesLeft: 20,
    hotelsLeft: 9,
    turn: 1,
    lastCard: null,
    winner: null,
    rules: DEFAULT_RULES,
  };
}

function render<T>(make: () => T): T | null {
  try {
    return make();
  } catch {
    return null; // no WebGL: pages fall back to plain colour
  }
}

let boardImage: Promise<string | null> | null = null;

/** A picture of the board, angled, as a data URL (cached). */
export function boardSnapshot(): Promise<string | null> {
  boardImage ??= (async () => {
    await document.fonts?.ready;
    return render(() => {
      const canvas = document.createElement('canvas');
      const size: [number, number] = [960, 640];
      canvas.width = size[0];
      canvas.height = size[1];
      const scene = new BoardScene(canvas, () => undefined, { interactive: false, preserveDrawingBuffer: true, fixedSize: size, zoom: 0.86 });
      scene.sync(sampleGame());
      scene.renderNow();
      const url = canvas.toDataURL('image/png');
      scene.dispose();
      return url;
    });
  })();
  return boardImage;
}

/** Each pawn in the colour it has on the pawn sheet. */
export const PAWN_COLORS: Record<PawnShape, [string, string]> = {
  Classic: ['#7B5CFF', '#14161A'],
  Pin: ['#3A86FF', '#14161A'],
  Cone: ['#1FB5A6', '#14161A'],
  Capsule: ['#FFC60A', '#14161A'],
  Tower: ['#FF9F1C', '#14161A'],
  Gem: ['#F2545B', '#14161A'],
  Ring: ['#E83E8C', '#14161A'],
  Blocks: ['#14161A', '#F4F5F7'],
};

let pawnImages: Promise<Partial<Record<PawnShape, string>>> | null = null;

/** One picture per pawn shape, as data URLs (cached). */
export function pawnSnapshots(): Promise<Partial<Record<PawnShape, string>>> {
  pawnImages ??= Promise.resolve(
    render(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 240;
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setSize(240, 240, false);
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0xbcc4d0, 2.2));
      const sun = new THREE.DirectionalLight(0xffffff, 1.6);
      sun.position.set(2, 5, 4);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
      camera.position.set(0, 1.25, 3.2);
      camera.lookAt(0, 0.55, 0);
      const out: Partial<Record<PawnShape, string>> = {};
      for (const shape of PAWNS) {
        const [c, a] = PAWN_COLORS[shape];
        const pawn = buildPawn(shape, c, a);
        pawn.rotation.y = 0.5;
        scene.add(pawn);
        renderer.render(scene, camera);
        out[shape] = canvas.toDataURL('image/png');
        scene.remove(pawn);
      }
      renderer.dispose();
      return out;
    }) ?? {},
  );
  return pawnImages;
}
