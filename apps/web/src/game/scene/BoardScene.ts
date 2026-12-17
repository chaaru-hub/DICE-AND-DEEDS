/**
 * The 3D board: shows the server's game state and animates what happens.
 * It never decides anything about the game; it only draws.
 */
import * as THREE from 'three';
import {
  BOARD_SIZE,
  GROUPS,
  PAWNS,
  SEAT_COLORS,
  SPACES,
  DECK_NAMES,
  cardById,
  isOwnable,
  type DeckId,
  type GameEvent,
  type GameView,
  type PawnShape,
} from '@dnd/shared';
import { deckTop, drawBoard, place, spaceAtPoint } from './boardTexture';
import { buildBuilding, buildDie, buildPawn, faceUp, lambert, shadowed } from './models';

const PAWN_SCALE = 0.3;
const HOP_MS = 150;
const DIRECT_MS = 700;
const DICE_MS = 1100;
/** A drawn card: lifted off its stack, turned over, floated over the board, then put away. */
const CARD_LIFT_MS = 450;
const CARD_TO_VIEW_MS = 750;
const CARD_HOLD_MS = 2600;
const CARD_AWAY_MS = 450;
const CARD_MS = CARD_LIFT_MS + CARD_TO_VIEW_MS + CARD_HOLD_MS + CARD_AWAY_MS;
const DECK_TOP_Y = 0.015 + 8 * 0.032 + 0.03;

const DECK_STYLE: Record<DeckId, { bg: string; fg: string; key: 'luck' | 'fund' }> = {
  luck: { bg: '#FF9F1C', fg: '#14161A', key: 'luck' },
  fund: { bg: '#14161A', fg: '#FFFFFF', key: 'fund' },
};

/** The face of a drawn card: which deck, then what it says, in large type. */
function cardFace(cardId: string): HTMLCanvasElement {
  const card = cardById(cardId);
  const { bg, fg } = DECK_STYLE[card.deck];
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 666;
  const x = c.getContext('2d');
  if (!x) return c;
  x.fillStyle = bg;
  x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = fg;
  x.globalAlpha = 0.35;
  x.lineWidth = 4;
  x.strokeRect(28, 28, c.width - 56, c.height - 56);
  x.globalAlpha = 1;
  x.fillStyle = fg;
  x.font = '700 40px "Space Grotesk",Inter,sans-serif';
  x.textBaseline = 'top';
  x.fillText(DECK_NAMES[card.deck].toUpperCase(), 64, 66);
  // The card's text, wrapped to fit, as large as it can be.
  const maxW = c.width - 128;
  let size = 64;
  let lines: string[] = [];
  for (; size >= 34; size -= 4) {
    x.font = `700 ${size}px "Space Grotesk",Inter,sans-serif`;
    lines = [];
    let line = '';
    for (const word of card.text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (x.measureText(next).width > maxW && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    if (lines.length * size * 1.18 <= c.height - 240) break;
  }
  const top = 150 + (c.height - 240 - lines.length * size * 1.18) / 2;
  lines.forEach((l, i) => x.fillText(l, 64, top + i * size * 1.18));
  x.globalAlpha = 0.7;
  x.font = '500 26px Inter,sans-serif';
  x.fillText('Dice and Deeds', 64, c.height - 92);
  x.globalAlpha = 1;
  return c;
}

type Anim =
  | { kind: 'dice'; values: [number, number] }
  | { kind: 'card'; cardId: string }
  | { kind: 'move'; playerId: string; from: number; to: number; direct: boolean };

interface PawnInfo {
  group: THREE.Group;
  seat: number;
}

function isPawnShape(value: string | null): value is PawnShape {
  return PAWNS.some((p) => p === value);
}

/** Centre of a space in world units, plus its rotation. */
function spaceCentre(i: number): { x: number; z: number; rot: number } {
  const [px, py, rot] = place(i);
  return { x: (px - 500) / 100, z: (py - 500) / 100, rot: (-rot * Math.PI) / 180 };
}

/** Where a seat's pawn stands on a space, so pawns don't overlap. */
function pawnSpot(i: number, seat: number): THREE.Vector3 {
  const { x, z, rot } = spaceCentre(i);
  const corner = i % 10 === 0;
  let lx: number;
  let lz: number;
  if (corner) {
    lx = ((seat % 3) - 1) * 0.36;
    lz = (Math.floor(seat / 3) - 1) * 0.36;
  } else {
    lx = (seat % 2 === 0 ? -1 : 1) * 0.17;
    lz = -0.52 + Math.floor(seat / 2) * 0.28;
  }
  const v = new THREE.Vector3(lx, 0, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot);
  return new THREE.Vector3(x + v.x, 0, z + v.z);
}

function cellGroup(i: number, parent: THREE.Object3D): THREE.Group {
  const { x, z, rot } = spaceCentre(i);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  parent.add(g);
  return g;
}

export type CameraView = 'angled' | 'top' | 'low';

export interface SceneOptions {
  /** Drag, zoom and click. Off for decorative boards. */
  interactive?: boolean;
  /** Slowly turn the board (decorative boards). */
  autoRotate?: boolean;
  /** Needed to read the picture back (snapshots). */
  preserveDrawingBuffer?: boolean;
  /** Fixed pixel size, for a canvas that is not on the page. */
  fixedSize?: [number, number];
  /** Below 1 moves the camera closer (e.g. 0.75). */
  zoom?: number;
}

export class BoardScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  private readonly gBuildings = new THREE.Group();
  private readonly gOwners = new THREE.Group();
  private readonly gPawns = new THREE.Group();
  private readonly slab: THREE.Mesh;
  private readonly dice: [THREE.Mesh, THREE.Mesh];
  private readonly pawns = new Map<string, PawnInfo>();
  private readonly queue: Anim[] = [];
  private current: { anim: Anim; start: number; extra: Record<string, unknown> } | null = null;
  private state: GameView | null = null;
  private frame = 0;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;
  private readonly orbit = { az: 0.35, ph: 0.82, r: 15.5 };
  private readonly target = { az: 0.35, ph: 0.82, r: 15.5 };
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private view: CameraView = 'angled';
  private lastFrame = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly decks = {} as Record<DeckId, THREE.Group>;
  private readonly glows = {} as Record<DeckId, THREE.Mesh>;
  /** The stack the current player has to draw from, and whether this viewer may click it. */
  private drawable: { deck: DeckId; clickable: boolean } | null = null;
  /** Called when the viewer clicks a stack they may draw from. */
  onDeckClick: ((deck: DeckId) => void) | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onSpaceClick: (index: number) => void,
    private readonly options: SceneOptions = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: options.preserveDrawingBuffer ?? false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const s = this.scene;
    s.add(new THREE.AmbientLight(0xffffff, 1.9));
    s.add(new THREE.HemisphereLight(0xffffff, 0xc9d0dc, 0.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.3);
    sun.position.set(2.5, 14, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
    sun.shadow.bias = -0.0006;
    s.add(sun);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.18 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.62;
    ground.receiveShadow = true;
    s.add(ground);

    const base = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.24, 10.5), lambert(0x1b2a4a));
    base.position.y = -0.5;
    s.add(shadowed(base));

    const tex = new THREE.CanvasTexture(drawBoard());
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const side = lambert(0xffffff);
    this.slab = new THREE.Mesh(new THREE.BoxGeometry(10, 0.34, 10), [side, side, new THREE.MeshLambertMaterial({ map: tex }), side, side, side]);
    this.slab.position.y = -0.17;
    s.add(shadowed(this.slab, true, true));
    // Re-draw once the web fonts have loaded.
    if (document.fonts) {
      void document.fonts.ready.then(() => {
        if (this.disposed) return;
        tex.image = drawBoard();
        tex.needsUpdate = true;
      });
    }

    for (const [w, d, x, z] of [[10, 0.06, 0, -4.97], [10, 0.06, 0, 4.97], [0.06, 10, -4.97, 0], [0.06, 10, 4.97, 0]] as const) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), lambert(0x14161a));
      rim.position.set(x, 0.025, z);
      s.add(rim);
    }

    // Raised colour bars on the cities.
    for (const space of SPACES) {
      if (space.kind !== 'city') continue;
      const g = cellGroup(space.index, s);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.07, 0.15), lambert(GROUPS[space.group].color));
      bar.position.set(0, 0.035, 0.62);
      g.add(shadowed(bar));
    }

    // The two card decks.
    const deck = (cx: number, cz: number, color: string, text: string, fg: string, key: 'luck' | 'fund', rot: number) => {
      const g = new THREE.Group();
      for (let n = 0; n < 9; n++) {
        const sd = lambert(color);
        let top: THREE.Material = sd;
        if (n === 8) {
          const t = new THREE.CanvasTexture(deckTop(text, color, fg, key));
          t.colorSpace = THREE.SRGBColorSpace;
          top = new THREE.MeshLambertMaterial({ map: t });
        }
        const b = new THREE.Mesh(new THREE.BoxGeometry(2, 0.03, 1.3), [sd, sd, top, sd, sd, sd]);
        b.position.set(Math.sin(n * 7.3) * 0.015, 0.015 + n * 0.032, Math.cos(n * 5.1) * 0.015);
        b.rotation.y = Math.sin(n * 3.7) * 0.02;
        g.add(shadowed(b));
      }
      g.position.set(cx, 0, cz);
      g.rotation.y = rot;
      s.add(g);
      this.decks[key] = g;
      // A soft glow under the stack, shown when it is time to draw from it.
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(2.5, 1.8),
        new THREE.MeshBasicMaterial({ color: 0xffc60a, transparent: true, opacity: 0, depthWrite: false }),
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(cx, 0.006, cz);
      glow.rotation.z = rot;
      glow.visible = false;
      s.add(glow);
      this.glows[key] = glow;
    };
    deck(-2.0, 0.9, '#FF9F1C', 'Lucky Draw', '#14161A', 'luck', 0.04);
    deck(0.3, 0.9, '#14161A', 'City Fund', '#FFFFFF', 'fund', -0.04);

    this.dice = [buildDie('#F2545B', '#ffffff'), buildDie('#ffffff', '#14161A')];
    this.dice[0].position.set(1.9, 0.3, -0.4);
    this.dice[1].position.set(2.7, 0.3, 0.1);
    this.dice[0].quaternion.copy(faceUp(5, -0.35));
    this.dice[1].quaternion.copy(faceUp(2, 0.3));
    s.add(...this.dice);

    s.add(this.gBuildings, this.gOwners, this.gPawns);

    if (options.interactive !== false) {
      canvas.addEventListener('pointerdown', this.onPointerDown);
      canvas.addEventListener('pointermove', this.onPointerMove);
      canvas.addEventListener('pointerup', this.onPointerUp);
      canvas.addEventListener('wheel', this.onWheel, { passive: false });
    }
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.orbit.r = this.target.r; // start at the fitted distance, no zoom-in on load
    this.lastFrame = performance.now();
    this.loop(this.lastFrame);
  }

  /** Points the camera from straight above or back to the angled view. */
  setView(view: CameraView): void {
    this.view = view;
    const ph = { top: 0.02, angled: 0.82, low: 1.12 }[view];
    Object.assign(this.target, { az: view === 'top' ? 0 : this.target.az, ph, r: this.fitRadius(view) });
  }

  /** Turns the board a quarter-ish step left (-1) or right (+1). */
  rotate(direction: -1 | 1): void {
    this.target.az += direction * (Math.PI / 4);
  }

  /** Draws one frame now, at the target camera (for snapshots). */
  renderNow(): void {
    Object.assign(this.orbit, this.target);
    this.placeCamera();
    this.renderer.render(this.scene, this.camera);
  }

  /** Shows the server's state. Pawn positions catch up once animations finish. */
  sync(game: GameView): void {
    this.state = game;
    this.ensurePawns(game);
    this.drawBuildings(game);
    for (const p of game.players) {
      const pawn = this.pawns.get(p.id);
      if (pawn) pawn.group.visible = !p.bankrupt;
    }
    if (!this.current && this.queue.length === 0) this.snapPawns();
  }

  /** Lights up the stack to draw from (null: none). Only a clickable stack responds to clicks. */
  setDrawable(deck: DeckId | null, clickable: boolean): void {
    this.drawable = deck ? { deck, clickable } : null;
    for (const key of ['luck', 'fund'] as const) {
      const glow = this.glows[key];
      if (glow) glow.visible = key === deck;
      const g = this.decks[key];
      if (g && key !== deck) g.position.y = 0;
    }
  }

  /** Animates a batch of events from the server. */
  play(events: readonly GameEvent[]): void {
    for (const e of events) {
      if (e.type === 'rolled') this.queue.push({ kind: 'dice', values: e.dice });
      if (e.type === 'card') this.queue.push({ kind: 'card', cardId: e.cardId });
      if (e.type === 'moved') this.queue.push({ kind: 'move', playerId: e.playerId, from: e.from, to: e.to, direct: e.direct });
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshBasicMaterial || m instanceof THREE.MeshStandardMaterial) m.map?.dispose();
          m.dispose();
        }
      }
    });
    this.renderer.dispose();
  }

  // -------------------------------------------------------------------------

  private ensurePawns(game: GameView): void {
    for (const p of game.players) {
      if (this.pawns.has(p.id)) continue;
      const shape: PawnShape = isPawnShape(p.pawn) ? p.pawn : (PAWNS[p.seat % PAWNS.length] ?? 'Classic');
      const [color, accent] = SEAT_COLORS[p.seat % SEAT_COLORS.length] ?? ['#14161A', '#F4F5F7'];
      const group = buildPawn(shape, color, accent);
      group.scale.setScalar(PAWN_SCALE);
      group.position.copy(pawnSpot(p.position, p.seat));
      this.gPawns.add(group);
      this.pawns.set(p.id, { group, seat: p.seat });
    }
  }

  private snapPawns(): void {
    if (!this.state) return;
    for (const p of this.state.players) {
      const pawn = this.pawns.get(p.id);
      if (pawn) pawn.group.position.copy(pawnSpot(p.position, p.seat));
    }
  }

  private drawBuildings(game: GameView): void {
    // Free the previous buildings and markers before drawing new ones.
    for (const group of [this.gBuildings, this.gOwners]) {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) m.dispose();
        }
      });
      group.clear();
    }
    for (const space of SPACES) {
      if (!isOwnable(space)) continue;
      const st = game.properties[space.index];
      if (!st?.owner) continue;
      const seat = game.players.find((p) => p.id === st.owner)?.seat ?? 0;
      const color = SEAT_COLORS[seat % SEAT_COLORS.length]?.[0] ?? '#14161A';
      // Owner's colour along the inner edge of the space; faded when mortgaged.
      const g = cellGroup(space.index, this.gOwners);
      const marker = new THREE.Mesh(
        new THREE.BoxGeometry(0.74, 0.04, 0.1),
        new THREE.MeshLambertMaterial({ color: st.mortgaged ? '#9AA1AD' : color, transparent: st.mortgaged, opacity: st.mortgaged ? 0.7 : 1 }),
      );
      marker.position.set(0, 0.02, -0.64);
      g.add(marker);
      if (space.kind === 'city' && st.houses > 0) {
        const building = buildBuilding(st.houses, GROUPS[space.group].color, space.group === 8);
        if (building) {
          const cg = cellGroup(space.index, this.gBuildings);
          building.position.set(0, 0, 0.36);
          cg.add(building);
        }
      }
    }
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.step(now);
    const d = this.drawable;
    if (d) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 260);
      const glow = this.glows[d.deck];
      if (glow?.material instanceof THREE.MeshBasicMaterial) glow.material.opacity = 0.35 + 0.4 * pulse;
      const g = this.decks[d.deck];
      if (g) g.position.y = 0.04 + 0.06 * pulse;
    }
    const o = this.orbit;
    const t = this.target;
    // Ease by elapsed time, so slow frame rates still settle quickly.
    const k = 1 - Math.exp(-Math.min(0.5, (now - this.lastFrame) / 1000) * 7);
    const dt = Math.min(0.5, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (this.options.autoRotate && !this.drag) t.az += dt * 0.12;
    if (!this.drag) {
      o.az += (t.az - o.az) * k;
      o.ph += (t.ph - o.ph) * k;
      o.r += (t.r - o.r) * k;
    }
    this.placeCamera();
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.loop);
  };

  private placeCamera(): void {
    const o = this.orbit;
    this.camera.position.set(o.r * Math.sin(o.ph) * Math.sin(o.az), o.r * Math.cos(o.ph), o.r * Math.sin(o.ph) * Math.cos(o.az));
    this.camera.lookAt(0, -0.3, 0);
  }

  private step(now: number): void {
    if (!this.current) {
      const anim = this.queue.shift();
      if (!anim) return;
      this.current = { anim, start: now, extra: {} };
      if (anim.kind === 'dice') this.startDice(anim.values);
    }
    const cur = this.current;
    if (!cur) return;
    const elapsed = now - cur.start;
    const a = cur.anim;
    if (a.kind === 'dice') {
      const done = this.stepDice(elapsed, cur.extra);
      if (done) this.current = null;
      return;
    }
    if (a.kind === 'card') {
      const done = this.stepCard(a.cardId, elapsed, cur.extra);
      if (done) this.current = null;
      return;
    }
    const pawn = this.pawns.get(a.playerId);
    if (!pawn) {
      this.current = null;
      return;
    }
    if (a.direct) {
      const t = Math.min(1, elapsed / DIRECT_MS);
      const from = pawnSpot(a.from, pawn.seat);
      const to = pawnSpot(a.to, pawn.seat);
      pawn.group.position.lerpVectors(from, to, t);
      pawn.group.position.y = Math.sin(t * Math.PI) * 1.6;
      if (t >= 1) this.finishMove();
      return;
    }
    const forward = (a.to - a.from + BOARD_SIZE) % BOARD_SIZE;
    const backward = (a.from - a.to + BOARD_SIZE) % BOARD_SIZE;
    const goBack = backward < forward && backward <= 3;
    const steps = goBack ? backward : forward;
    if (steps === 0) {
      this.finishMove();
      return;
    }
    const progress = Math.min(steps, elapsed / HOP_MS);
    const k = Math.floor(progress);
    const f = progress - k;
    const dir = goBack ? -1 : 1;
    const at = (n: number) => pawnSpot((a.from + dir * n + BOARD_SIZE) % BOARD_SIZE, pawn.seat);
    pawn.group.position.lerpVectors(at(k), at(Math.min(steps, k + 1)), f);
    pawn.group.position.y = Math.sin(f * Math.PI) * 0.35;
    if (progress >= steps) this.finishMove();
  }

  private finishMove(): void {
    this.current = null;
    if (this.queue.length === 0) this.snapPawns();
  }

  private startDice(values: [number, number]): void {
    const cur = this.current;
    if (!cur) return;
    cur.extra.items = this.dice.map((m, i) => ({
      from: new THREE.Vector3(i ? 3.6 : 0.8, 1.6, i ? 2.4 : 2.6),
      to: new THREE.Vector3(i ? 2.7 + Math.random() * 0.3 : 1.8 + Math.random() * 0.3, 0.3, -0.5 + Math.random() * 0.9),
      axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      spin: Math.PI * (6 + Math.random() * 3),
      target: faceUp(values[i] ?? 1, (Math.random() - 0.5) * 0.9),
      mesh: m,
    }));
  }

  private stepDice(elapsed: number, extra: Record<string, unknown>): boolean {
    const items = extra.items;
    if (!Array.isArray(items)) return true;
    const t = Math.min(1, elapsed / DICE_MS);
    const ease = 1 - Math.pow(1 - t, 3);
    for (const it of items as { from: THREE.Vector3; to: THREE.Vector3; axis: THREE.Vector3; spin: number; target: THREE.Quaternion; mesh: THREE.Mesh }[]) {
      it.mesh.position.lerpVectors(it.from, it.to, ease);
      const k = t * 3;
      const f = k % 1;
      it.mesh.position.y = 0.3 + (t < 1 ? 1.2 * Math.pow(0.42, Math.floor(k)) * 4 * f * (1 - f) : 0);
      const spin = new THREE.Quaternion().setFromAxisAngle(it.axis, it.spin * Math.pow(1 - t, 2));
      it.mesh.quaternion.copy(spin).multiply(it.target);
    }
    return t >= 1;
  }

  /**
   * The drawn card: lifts off its stack, turns face up as it comes towards
   * the viewer, floats over the board while it is read, then is put away.
   */
  private stepCard(cardId: string, elapsed: number, extra: Record<string, unknown>): boolean {
    let mesh = extra.mesh instanceof THREE.Mesh ? extra.mesh : null;
    const card = cardById(cardId);
    const deck = this.decks[card.deck];
    if (!mesh) {
      const { bg, fg, key } = DECK_STYLE[card.deck];
      const back = new THREE.CanvasTexture(deckTop(DECK_NAMES[card.deck], bg, fg, key));
      back.colorSpace = THREE.SRGBColorSpace;
      const face = new THREE.CanvasTexture(cardFace(cardId));
      face.colorSpace = THREE.SRGBColorSpace;
      face.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const side = new THREE.MeshBasicMaterial({ color: bg, transparent: true });
      // Back art on top (as on the stack), the card's text underneath.
      const mats = [side, side, new THREE.MeshBasicMaterial({ map: back, transparent: true }), new THREE.MeshBasicMaterial({ map: face, transparent: true }), side, side];
      mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 0.02, 1.3), mats);
      mesh.renderOrder = 10;
      this.scene.add(mesh);
      extra.mesh = mesh;
      extra.from = new THREE.Vector3(deck?.position.x ?? 0, DECK_TOP_Y, deck?.position.z ?? 0);
      extra.fromQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, deck?.rotation.y ?? 0, 0));
    }
    const from = extra.from instanceof THREE.Vector3 ? extra.from : new THREE.Vector3();
    const fromQ = extra.fromQ instanceof THREE.Quaternion ? extra.fromQ : new THREE.Quaternion();
    const ease = (t: number) => -(Math.cos(Math.PI * Math.min(1, Math.max(0, t))) - 1) / 2;

    // Where it floats: in front of the camera, face towards the viewer, sized to be read.
    const cam = this.camera;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const dist = 6;
    const viewH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const scale = Math.min((viewH * cam.aspect * 0.5) / 2, (viewH * 0.55) / 1.3);
    const bob = Math.sin(elapsed / 520) * 0.04;
    const floatAt = cam.position.clone().addScaledVector(forward, dist).addScaledVector(up, bob);
    // The card's text is on its underside (-y), so -y faces the viewer: y along the camera's forward, its top towards the camera's up.
    const floatQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, forward, new THREE.Vector3().crossVectors(right, forward)));

    const lifted = from.clone().add(new THREE.Vector3(0, 0.9, 0));
    let o = 1;
    if (elapsed < CARD_LIFT_MS) {
      const t = ease(elapsed / CARD_LIFT_MS);
      mesh.position.lerpVectors(from, lifted, t);
      mesh.quaternion.copy(fromQ);
      mesh.scale.setScalar(1);
    } else if (elapsed < CARD_LIFT_MS + CARD_TO_VIEW_MS) {
      const t = ease((elapsed - CARD_LIFT_MS) / CARD_TO_VIEW_MS);
      mesh.position.lerpVectors(lifted, floatAt, t);
      mesh.position.y += Math.sin(t * Math.PI) * 0.6;
      mesh.quaternion.slerpQuaternions(fromQ, floatQ, t);
      mesh.scale.setScalar(1 + (scale - 1) * t);
    } else if (elapsed < CARD_MS - CARD_AWAY_MS) {
      mesh.position.copy(floatAt);
      mesh.quaternion.copy(floatQ);
      mesh.scale.setScalar(scale);
    } else {
      const t = ease((elapsed - (CARD_MS - CARD_AWAY_MS)) / CARD_AWAY_MS);
      mesh.position.copy(floatAt).addScaledVector(up, 0.8 * t);
      mesh.quaternion.copy(floatQ);
      mesh.scale.setScalar(scale * (1 - 0.15 * t));
      o = 1 - t;
    }
    const mats: THREE.Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) m.opacity = o;
    if (elapsed >= CARD_MS) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      for (const m of mats) {
        if (m instanceof THREE.MeshBasicMaterial) m.map?.dispose();
        m.dispose();
      }
      return true;
    }
    return false;
  }

  /** Camera distance that fits the whole board in the current view. */
  private fitRadius(view: CameraView = this.view): number {
    const aspect = this.camera.aspect || 1;
    const zoom = this.options.zoom ?? 1;
    return zoom * this.baseRadius(view, aspect);
  }

  private baseRadius(view: CameraView, aspect: number): number {
    // The angled and low views see the board corner-on, so they need more width.
    if (view === 'top') return 17 * Math.max(1, 1.05 / aspect);
    if (view === 'low') return 15 * Math.max(1, 1.15 / aspect);
    return 16 * Math.max(1, 1.2 / aspect);
  }

  private resize(): void {
    const [fw, fh] = this.options.fixedSize ?? [0, 0];
    const w = fw || this.canvas.clientWidth || 1;
    const h = fh || this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.target.r = this.fitRadius();
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.canvas.setPointerCapture(e.pointerId);
    this.drag = { x: e.clientX, y: e.clientY, moved: false };
  };

  private onPointerMove = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d) {
      this.canvas.style.cursor = this.deckUnder(e.clientX, e.clientY) || this.spaceUnder(e.clientX, e.clientY) !== null ? 'pointer' : 'grab';
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (d.moved) {
      this.target.az -= dx * 0.006;
      this.target.ph = Math.min(1.45, Math.max(0.02, this.target.ph - dy * 0.006));
      this.orbit.az = this.target.az;
      this.orbit.ph = this.target.ph;
      d.x = e.clientX;
      d.y = e.clientY;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const d = this.drag;
    this.drag = null;
    if (d && !d.moved) {
      const deck = this.deckUnder(e.clientX, e.clientY);
      if (deck) {
        this.onDeckClick?.(deck);
        return;
      }
      const i = this.spaceUnder(e.clientX, e.clientY);
      if (i !== null) this.onSpaceClick(i);
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.target.r = Math.min(28, Math.max(6, this.target.r * (1 + e.deltaY * 0.001)));
  };

  /** The stack under the pointer, only when this viewer may draw from it now. */
  private deckUnder(clientX: number, clientY: number): DeckId | null {
    const d = this.drawable;
    if (!d?.clickable) return null;
    const g = this.decks[d.deck];
    if (!g) return null;
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.intersectObject(g, true).length > 0 ? d.deck : null;
  }

  private spaceUnder(clientX: number, clientY: number): number | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.slab, false)[0];
    if (!hit) return null;
    return spaceAtPoint(hit.point.x * 100 + 500, hit.point.z * 100 + 500);
  }
}
