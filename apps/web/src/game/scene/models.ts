/**
 * Pawns, houses, hotels and dice, ported from the Dice and Deeds pawn, board
 * and dice-roll designs.
 */
import * as THREE from 'three';
import type { PawnShape } from '@dnd/shared';

export function lambert(color: THREE.ColorRepresentation): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color });
}

function standard(color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.05, ...extra });
}

export function shadowed<T extends THREE.Object3D>(object: T, cast = true, receive = true): T {
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return object;
}

/** A box with rounded edges. */
export function roundedBox(w: number, h: number, d: number, r: number, seg: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  if (!p || !n) return g;
  const hx = w / 2 - r;
  const hy = h / 2 - r;
  const hz = d / 2 - r;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i));
    c.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
    const dir = v.clone().sub(c);
    if (dir.lengthSq() > 1e-9) {
      dir.normalize();
      v.copy(c).addScaledVector(dir, r);
      n.setXYZ(i, dir.x, dir.y, dir.z);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Pawns
// ---------------------------------------------------------------------------

function lathe(points: [number, number][], color: string, seg = 48): THREE.Mesh {
  const g = new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  return new THREE.Mesh(g, standard(color));
}

function at(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}

function baseDisc(c: string, a: string): THREE.Group {
  const g = new THREE.Group();
  g.add(lathe([[0, 0], [0.44, 0], [0.46, 0.02], [0.46, 0.06], [0.43, 0.09], [0, 0.09]], c));
  const ring = at(new THREE.TorusGeometry(0.455, 0.012, 8, 48), standard(a), 0, 0.04, 0);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  return g;
}

function flatRing(radius: number, tube: number, color: string, y: number): THREE.Mesh {
  const t = at(new THREE.TorusGeometry(radius, tube, 12, 48), standard(color), 0, y, 0);
  t.rotation.x = Math.PI / 2;
  return t;
}

const PAWN_BUILDERS: Record<PawnShape, (c: string, a: string) => THREE.Group> = {
  Classic: (c, a) => {
    const g = baseDisc(c, a);
    g.add(lathe([[0, 0.09], [0.3, 0.09], [0.2, 0.2], [0.12, 0.4], [0.17, 0.5], [0.26, 0.52], [0.26, 0.56], [0.12, 0.6]], c));
    g.add(at(new THREE.SphereGeometry(0.22, 32, 24), standard(c), 0, 0.78, 0));
    return g;
  },
  Pin: (c, a) => {
    const g = baseDisc(c, a);
    g.add(lathe([[0, 0.09], [0.1, 0.09], [0.07, 0.4], [0.05, 0.55]], c));
    g.add(at(new THREE.SphereGeometry(0.3, 40, 28), standard(c), 0, 0.85, 0));
    return g;
  },
  Cone: (c, a) => {
    const g = baseDisc(c, a);
    g.add(lathe([[0, 0.09], [0.34, 0.09], [0.3, 0.2], [0.2, 0.55], [0.1, 0.9], [0.04, 1.12], [0, 1.15]], c, 56));
    g.add(flatRing(0.265, 0.03, a, 0.3));
    return g;
  },
  Capsule: (c, a) => {
    const g = baseDisc(c, a);
    const pts: [number, number][] = [[0, 0.09], [0.28, 0.09], [0.28, 0.7]];
    for (let i = 0; i <= 16; i++) {
      const t = ((i / 16) * Math.PI) / 2;
      pts.push([0.28 * Math.cos(t), 0.7 + 0.28 * Math.sin(t)]);
    }
    g.add(lathe(pts, c));
    g.add(flatRing(0.285, 0.035, a, 0.5));
    return g;
  },
  Tower: (c, a) => {
    const g = baseDisc(c, a);
    g.add(at(new THREE.CylinderGeometry(0.32, 0.34, 0.3, 40), standard(c), 0, 0.24, 0));
    g.add(at(new THREE.CylinderGeometry(0.24, 0.26, 0.26, 40), standard(a), 0, 0.52, 0));
    g.add(at(new THREE.CylinderGeometry(0.19, 0.2, 0.3, 40), standard(c), 0, 0.8, 0));
    g.add(at(new THREE.SphereGeometry(0.19, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), standard(a), 0, 0.95, 0));
    return g;
  },
  Gem: (c, a) => {
    const g = baseDisc(c, a);
    g.add(lathe([[0, 0.09], [0.14, 0.09], [0.08, 0.3], [0.08, 0.4]], a));
    const gem = at(new THREE.OctahedronGeometry(0.34, 0), standard(c, { roughness: 0.2, metalness: 0.15, flatShading: true }), 0, 0.78, 0);
    gem.scale.set(1, 1.5, 1);
    gem.rotation.y = Math.PI / 4;
    g.add(gem);
    return g;
  },
  Ring: (c, a) => {
    const g = baseDisc(c, a);
    g.add(lathe([[0, 0.09], [0.12, 0.09], [0.08, 0.35], [0.08, 0.45]], c));
    g.add(at(new THREE.TorusGeometry(0.3, 0.085, 20, 56), standard(c), 0, 0.78, 0));
    g.add(at(new THREE.SphereGeometry(0.085, 20, 16), standard(a), 0, 1.08, 0));
    return g;
  },
  Blocks: (c, a) => {
    const g = baseDisc(c, a);
    g.add(at(roundedBox(0.56, 0.3, 0.56, 0.08, 12), standard(c), 0, 0.25, 0));
    const m2 = at(roundedBox(0.42, 0.28, 0.42, 0.07, 12), standard(a), 0, 0.53, 0);
    m2.rotation.y = 0.45;
    g.add(m2);
    const m3 = at(roundedBox(0.3, 0.26, 0.3, 0.06, 12), standard(c), 0, 0.79, 0);
    m3.rotation.y = 0.9;
    g.add(m3);
    return g;
  },
};

export function buildPawn(shape: PawnShape, color: string, accent: string): THREE.Group {
  return shadowed(PAWN_BUILDERS[shape](color, accent));
}

// ---------------------------------------------------------------------------
// Houses and hotels: four build stages and a hotel, in the group colour
// ---------------------------------------------------------------------------

const GLASS = 0xeaf2f7;

function hbox(w: number, h: number, d: number, c: THREE.ColorRepresentation, x: number, y: number, z: number, flat = false): THREE.Mesh {
  const material = flat ? new THREE.MeshBasicMaterial({ color: c }) : lambert(c);
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  b.position.set(x, y, z);
  if (!flat) {
    b.castShadow = true;
    b.receiveShadow = true;
  }
  return b;
}

function windows(g: THREE.Group, list: [number, number, number, number?, number?][]): void {
  for (const [x, y, z, w, h] of list) g.add(hbox(w ?? 0.2, h ?? 0.16, 0.02, GLASS, x, y, z, true));
}

type C = THREE.ColorRepresentation;
const STAGES: ((c: C, a: C) => THREE.Group)[] = [
  (c, a) => {
    const g = new THREE.Group();
    g.add(hbox(0.9, 0.5, 0.8, c, 0, 0.25, 0), hbox(1.0, 0.06, 0.9, a, 0, 0.53, 0), hbox(0.2, 0.34, 0.02, a, -0.2, 0.17, 0.41, true));
    windows(g, [[0.2, 0.3, 0.41, 0.28, 0.2]]);
    return g;
  },
  (c, a) => {
    const g = new THREE.Group();
    g.add(
      hbox(0.9, 0.5, 0.8, c, -0.2, 0.25, 0),
      hbox(0.6, 0.38, 0.7, c, 0.55, 0.19, 0.05),
      hbox(1.0, 0.06, 0.9, a, -0.2, 0.53, 0),
      hbox(0.7, 0.05, 0.8, a, 0.55, 0.405, 0.05),
      hbox(0.2, 0.34, 0.02, a, -0.4, 0.17, 0.41, true),
    );
    windows(g, [[0.0, 0.3, 0.41, 0.2, 0.2], [0.55, 0.22, 0.41, 0.34, 0.18]]);
    return g;
  },
  (c, a) => {
    const g = new THREE.Group();
    g.add(
      hbox(1.5, 0.5, 0.8, c, 0, 0.25, 0),
      hbox(0.9, 0.46, 0.8, c, -0.3, 0.73, 0),
      hbox(1.6, 0.05, 0.9, a, 0, 0.525, 0),
      hbox(1.0, 0.06, 0.9, a, -0.3, 0.99, 0),
      hbox(0.5, 0.04, 0.35, a, 0.45, 0.52, 0.28),
      hbox(0.2, 0.34, 0.02, a, 0.2, 0.17, 0.41, true),
    );
    windows(g, [[-0.55, 0.3, 0.41, 0.22, 0.2], [-0.1, 0.3, 0.41, 0.22, 0.2], [-0.55, 0.75, 0.41, 0.22, 0.22], [-0.05, 0.75, 0.41, 0.22, 0.22]]);
    return g;
  },
  (c, a) => {
    const g = new THREE.Group();
    g.add(
      hbox(1.6, 0.5, 0.9, c, 0, 0.25, 0),
      hbox(1.1, 0.46, 0.85, c, -0.2, 0.73, 0),
      hbox(0.7, 0.42, 0.8, c, -0.4, 1.17, 0),
      hbox(1.7, 0.05, 1.0, a, 0, 0.525, 0),
      hbox(1.2, 0.05, 0.95, a, -0.2, 0.975, 0),
      hbox(0.8, 0.06, 0.9, a, -0.4, 1.41, 0),
      hbox(0.06, 0.3, 0.06, a, -0.7, 1.59, 0.4),
      hbox(0.06, 0.3, 0.06, a, -0.1, 1.59, 0.4),
      hbox(0.76, 0.04, 0.06, a, -0.4, 1.76, 0.4),
      hbox(0.5, 0.05, 0.4, a, 0.6, 0.52, 0.3),
      hbox(0.2, 0.34, 0.02, a, 0.15, 0.17, 0.46, true),
    );
    windows(g, [
      [-0.6, 0.3, 0.46, 0.22, 0.2], [-0.15, 0.3, 0.46, 0.22, 0.2], [0.45, 0.3, 0.46, 0.22, 0.2],
      [-0.6, 0.75, 0.435, 0.22, 0.22], [-0.2, 0.75, 0.435, 0.22, 0.22], [0.1, 0.75, 0.435, 0.18, 0.22],
      [-0.55, 1.19, 0.41, 0.2, 0.22], [-0.25, 1.19, 0.41, 0.2, 0.22],
    ]);
    return g;
  },
  (c, a) => {
    const g = new THREE.Group();
    g.add(
      hbox(1.7, 0.3, 0.95, c, 0, 0.15, 0),
      hbox(1.8, 0.05, 1.05, a, 0, 0.325, 0),
      hbox(1.1, 1.5, 0.7, c, -0.15, 1.1, 0),
      hbox(1.2, 0.06, 0.8, a, -0.15, 1.88, 0),
      hbox(0.8, 0.16, 0.5, a, -0.15, 1.99, 0),
      hbox(0.5, 0.06, 0.06, 0xffffff, -0.15, 2.12, 0.2, true),
      hbox(0.7, 0.05, 0.35, a, 0.15, 0.23, 0.55),
      hbox(0.06, 0.2, 0.06, a, -0.15, 0.12, 0.7),
      hbox(0.06, 0.2, 0.06, a, 0.45, 0.12, 0.7),
      hbox(0.3, 0.2, 0.02, GLASS, 0.15, 0.12, 0.476, true),
    );
    for (let r = 0; r < 5; r++) {
      for (let k = -2; k <= 2; k++) g.add(hbox(0.12, 0.16, 0.02, GLASS, -0.15 + k * 0.2, 0.55 + r * 0.27, 0.355, true));
      g.add(hbox(0.02, 0.16, 0.3, GLASS, 0.405, 0.55 + r * 0.27, 0, true), hbox(0.02, 0.16, 0.3, GLASS, -0.705, 0.55 + r * 0.27, 0, true));
    }
    return g;
  },
];

/** Buildings for 1-4 houses or a hotel (5), in the city group's colour. */
export function buildBuilding(houses: number, groupColor: string, darkGroup: boolean): THREE.Group | null {
  const make = STAGES[houses - 1];
  if (!make) return null;
  const roof = darkGroup ? 0xf4f5f7 : new THREE.Color(groupColor).multiplyScalar(0.55).getHex();
  const g = make(groupColor, roof);
  const s = houses === 5 ? 0.26 : 0.3;
  g.scale.set(s, s, s);
  return g;
}

// ---------------------------------------------------------------------------
// Dice
// ---------------------------------------------------------------------------

const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
};

function pipTexture(n: number, bg: string, fg: string, size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  if (x) {
    const k = size / 256;
    x.fillStyle = bg;
    x.fillRect(0, 0, size, size);
    for (const [px, py] of PIPS[n] ?? []) {
      const cx = (64 + px * 64) * k;
      const cy = (64 + py * 64) * k;
      const r = (n === 1 ? 30 : 21) * k;
      // A soft rim makes each pip read as a small dent in the cube.
      const g = x.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.1, cx, cy, r);
      g.addColorStop(0, fg);
      g.addColorStop(0.8, fg);
      g.addColorStop(1, 'rgba(0,0,0,0.35)');
      x.fillStyle = g;
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function pipMaterial(n: number, bg: string, fg: string): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ map: pipTexture(n, bg, fg, 256) });
}

/** Face order +x, -x, +y, -y, +z, -z; opposite faces sum to 7. */
const FACES = [3, 4, 5, 2, 1, 6] as const;
const NORMALS: Record<number, THREE.Vector3> = {
  3: new THREE.Vector3(1, 0, 0),
  4: new THREE.Vector3(-1, 0, 0),
  5: new THREE.Vector3(0, 1, 0),
  2: new THREE.Vector3(0, -1, 0),
  1: new THREE.Vector3(0, 0, 1),
  6: new THREE.Vector3(0, 0, -1),
};
const UP = new THREE.Vector3(0, 1, 0);

export function buildDie(bg: string, fg: string): THREE.Mesh {
  const m = new THREE.Mesh(roundedBox(0.6, 0.6, 0.6, 0.11, 20), FACES.map((n) => pipMaterial(n, bg, fg)));
  m.castShadow = true;
  return m;
}

/** A large, glossy die with well-rounded edges, for close-up shots. */
export function buildSmoothDie(bg: string, fg: string): THREE.Mesh {
  const m = new THREE.Mesh(
    roundedBox(1, 1, 1, 0.2, 40),
    FACES.map((n) => new THREE.MeshStandardMaterial({ map: pipTexture(n, bg, fg, 512), roughness: 0.28, metalness: 0 })),
  );
  m.castShadow = true;
  return m;
}

/** Orientation that shows `value` on top, turned by `yaw`. */
export function faceUp(value: number, yaw: number): THREE.Quaternion {
  const normal = NORMALS[value] ?? UP;
  const q = new THREE.Quaternion().setFromUnitVectors(normal, UP);
  return new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(q);
}
