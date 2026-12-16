import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { PAWNS } from '@dnd/shared';
import { deckTop } from '../game/scene/boardTexture';
import { buildBuilding, buildPawn } from '../game/scene/models';
import { PAWN_COLORS } from '../game/scene/snapshots';

interface Piece {
  object: THREE.Object3D;
  /** Home position as a fraction of the visible width/height (-0.5..0.5). */
  home: [number, number];
  depth: number;
  /** Drift size (world units) and speeds. */
  amp: [number, number];
  speed: [number, number];
  phase: number;
  spin: number;
  tilt: number;
}

// Where things float: the open space around the text, the nav and the dice
// card (x and y are fractions of the hero, -0.5..0.5; z is depth).
const HOMES: [number, number, number][] = [
  [-0.12, 0.36, -2], // Classic: gap above the headline
  [0.04, 0.12, -3], // Pin: between the text and the dice card
  [-0.52, 0.12, 0], // Cone: left edge
  [-0.3, -0.43, 0], // Capsule: under the buttons
  [0.53, 0.3, -1], // Tower: right edge
  [0.13, -0.47, -1], // Gem: bottom, between the text and the card
  [0.5, -0.36, 0], // Ring: bottom right edge
  [-0.5, -0.4, -1], // Blocks: bottom left
];

function deckCard(text: string, bg: string, fg: string, key: 'luck' | 'fund'): THREE.Group {
  const tex = new THREE.CanvasTexture(deckTop(text, bg, fg, key));
  tex.colorSpace = THREE.SRGBColorSpace;
  const side = new THREE.MeshStandardMaterial({ color: bg, roughness: 0.5 });
  const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
  // Thin box: the big face (+y) carries the artwork.
  const card = new THREE.Mesh(new THREE.BoxGeometry(2, 0.04, 1.3), [side, side, face, side, side, side]);
  card.rotation.x = Math.PI / 2.4;
  const holder = new THREE.Group();
  holder.add(card);
  return holder;
}

/**
 * Pawns, card decks and buildings drifting slowly around the intro, in 3D,
 * behind the text. Still for people who prefer reduced motion.
 */
export function FloatingPieces() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return; // no WebGL: the page simply has no floating pieces
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc9d0dc, 1.8));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 6, 8);
    scene.add(key);
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0, 16);

    const pieces: Piece[] = [];
    const add = (object: THREE.Object3D, home: [number, number], depth: number, scale: number, i: number) => {
      object.scale.setScalar(scale);
      scene.add(object);
      pieces.push({
        object,
        home,
        depth,
        amp: [0.25 + (i % 3) * 0.12, 0.2 + ((i + 1) % 3) * 0.1],
        speed: [0.18 + (i % 4) * 0.05, 0.22 + ((i + 2) % 4) * 0.04],
        phase: i * 1.7,
        spin: (i % 2 ? 1 : -1) * (0.25 + (i % 3) * 0.1),
        tilt: 0.25 + (i % 4) * 0.08,
      });
    };

    PAWNS.forEach((shape, i) => {
      const [c, a] = PAWN_COLORS[shape];
      const [hx, hy, d] = HOMES[i] ?? [0, 0, 0];
      add(buildPawn(shape, c, a), [hx, hy], d, 1.6, i);
    });
    add(deckCard('Lucky Draw', '#FF9F1C', '#14161A', 'luck'), [-0.55, -0.14], -1, 0.95, 8);
    add(deckCard('City Fund', '#14161A', '#FFFFFF', 'fund'), [0.56, -0.02], -2, 0.95, 9);
    const house = buildBuilding(2, '#3A86FF', false);
    if (house) add(house, [-0.06, 0.45], -9, 1.8, 10);
    const hotel = buildBuilding(5, '#E83E8C', false);
    if (hotel) add(hotel, [0.0, -0.48], -9, 1.8, 11);
    const villa = buildBuilding(3, '#1FB5A6', false);
    if (villa) add(villa, [0.32, -0.49], -7, 1.7, 12);

    let halfW = 8;
    let halfH = 5;
    const resize = () => {
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
      halfW = halfH * camera.aspect;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    // Lean the scene a little towards the mouse.
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      mouse.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove);

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let visible = true;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
    });
    io.observe(canvas);

    const place = (time: number) => {
      const t = time / 1000;
      mouse.x += (mouse.tx - mouse.x) * 0.05;
      mouse.y += (mouse.ty - mouse.y) * 0.05;
      camera.position.x = mouse.x * 0.8;
      camera.position.y = -mouse.y * 0.5;
      camera.lookAt(0, 0, 0);
      for (const p of pieces) {
        const scale = (16 - p.depth) / 16; // further back needs a wider spread to reach the edges
        p.object.position.set(
          p.home[0] * 2 * halfW * scale + Math.sin(t * p.speed[0] + p.phase) * p.amp[0],
          p.home[1] * 2 * halfH * scale + Math.sin(t * p.speed[1] + p.phase * 1.3) * p.amp[1],
          p.depth + Math.sin(t * 0.3 + p.phase) * 0.8,
        );
        p.object.rotation.set(Math.sin(t * 0.5 + p.phase) * p.tilt, t * p.spin + p.phase, Math.cos(t * 0.4 + p.phase) * p.tilt * 0.6);
      }
    };

    let frame = 0;
    const loop = (now: number) => {
      if (visible) {
        place(reduceMotion ? 0 : now);
        renderer.render(scene, camera);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('pointermove', onMove);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial) m.map?.dispose();
            m.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
