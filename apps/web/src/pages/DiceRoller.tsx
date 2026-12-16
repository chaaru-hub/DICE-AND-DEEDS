import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { Button } from '../components/ui';
import { buildSmoothDie, faceUp } from '../game/scene/models';

/** Development only: add ?slowdice to the address to watch a throw in slow motion. */
const SLOW = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('slowdice') ? 10 : 1;
const THROW_MS = 1700 * SLOW;
/** Fraction of the throw spent flying in, before the bounces. */
const FLIGHT = 0.6;
/** Where each die is launched from: just off the left and right edges of the hero. */
const LAUNCH = [
  { x: -0.05, y: 0.62 }, // left circle
  { x: 1.05, y: 0.57 }, // right circle
] as const;
/** Each die is this share of the landing zone's width. */
const DIE_SHARE = 0.24;

interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  axis: THREE.Vector3;
  spin: number;
  target: THREE.Quaternion;
}

interface Props {
  /** The hero element: the dice fly across all of it. */
  stage: HTMLElement | null;
}

/**
 * The dice card. On every roll one die is launched from the left edge of the
 * page and one from the right; they fly across, tumbling, and land in the card.
 */
export function DiceRoller({ stage }: Props) {
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rollRef = useRef<(() => void) | null>(null);
  const [values, setValues] = useState<[number, number]>([5, 3]);
  const [rolling, setRolling] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const zone = zoneRef.current;
    if (!canvas || !zone || !stage) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc7cdd8, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 6;
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xffffff, 0.9);
    rim.position.set(-20, 10, -15);
    scene.add(rim);

    // An invisible floor across the whole hero that only shows the dice shadows.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.14 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // Looking down at the floor from the front, like a player at the table.
    const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 400);
    camera.position.set(0, 60, 70);
    camera.lookAt(0, 0, 0);

    const dice = [buildSmoothDie('#F2545B', '#FFFFFF'), buildSmoothDie('#FFFFFF', '#14161A')];
    for (const d of dice) {
      d.visible = false; // until the first throw
      scene.add(d);
    }

    const raycaster = new THREE.Raycaster();
    /** The floor point under a pixel of the hero. */
    const floorAt = (px: number, py: number, w: number, h: number): THREE.Vector3 => {
      raycaster.setFromCamera(new THREE.Vector2((px / w) * 2 - 1, -(py / h) * 2 + 1), camera);
      return raycaster.ray.intersectPlane(floorPlane, new THREE.Vector3()) ?? new THREE.Vector3();
    };

    /** Landing spots and die size, measured from the card's landing zone on the page. */
    const layout = () => {
      const s = stage.getBoundingClientRect();
      const z = zone.getBoundingClientRect();
      const w = s.width || 1;
      const h = s.height || 1;
      const cx = z.left - s.left + z.width / 2;
      const cy = z.top - s.top + z.height * 0.55;
      const centre = floorAt(cx, cy, w, h);
      const edge = floorAt(cx + z.width * DIE_SHARE, cy, w, h);
      const size = centre.distanceTo(edge); // world units for one die
      const rest = [
        centre.clone().add(new THREE.Vector3(-size * 0.72, size / 2, 0)),
        centre.clone().add(new THREE.Vector3(size * 0.72, size / 2, -size * 0.1)),
      ];
      const launch = LAUNCH.map((p, i) => {
        const v = floorAt(p.x * w, p.y * h, w, h);
        v.y = size * (0.8 + i * 0.15);
        return v;
      });
      return { size, rest, launch, centre };
    };

    let current: { start: number; size: number; flights: Flight[]; done: () => void } | null = null;
    let settled: { quaternions: THREE.Quaternion[] } | null = null;

    const placeSettled = () => {
      // Keep resting dice in the card when the page is resized.
      if (!settled || current) return;
      const { size, rest } = layout();
      dice.forEach((d, i) => {
        d.scale.setScalar(size);
        d.position.copy(rest[i] ?? new THREE.Vector3());
      });
    };

    const resize = () => {
      const w = stage.clientWidth || 1;
      const h = stage.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      placeSettled();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    resize();

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    rollRef.current = () => {
      if (current) return;
      const next: [number, number] = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      const { size, rest, launch, centre } = layout();
      // Light from above the landing zone so the shadows fall nicely.
      key.position.set(centre.x + 8, 30, centre.z + 12);
      key.target.position.copy(centre);
      const half = size * 40;
      Object.assign(key.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 120 });
      key.shadow.camera.updateProjectionMatrix();

      const flights: Flight[] = dice.map((_, i) => ({
        from: launch[i] ?? new THREE.Vector3(),
        to: (rest[i] ?? new THREE.Vector3()).clone().add(new THREE.Vector3((Math.random() - 0.5) * size * 0.2, 0, (Math.random() - 0.5) * size * 0.25)),
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: Math.PI * (8 + Math.random() * 4),
        target: faceUp(next[i] ?? 1, (Math.random() - 0.5) * 0.9),
      }));
      dice.forEach((d) => {
        d.visible = true;
        d.scale.setScalar(size);
      });
      setRolling(true);
      const finish = () => {
        settled = { quaternions: flights.map((f) => f.target) };
        setValues(next);
        setRolling(false);
      };
      if (reduceMotion) {
        flights.forEach((f, i) => {
          dice[i]?.position.copy(f.to);
          dice[i]?.quaternion.copy(f.target);
        });
        finish();
        return;
      }
      current = { start: performance.now(), size, flights, done: finish };
    };

    const spinQ = new THREE.Quaternion();
    let frame = 0;
    const loop = (now: number) => {
      const c = current;
      if (c) {
        const t = Math.min(1, (now - c.start) / THROW_MS);
        c.flights.forEach((f, i) => {
          const d = dice[i];
          if (!d) return;
          // Fast off the hand, slowing as it lands.
          const p = 1 - Math.pow(1 - t, 2.4);
          d.position.x = f.from.x + (f.to.x - f.from.x) * p;
          d.position.z = f.from.z + (f.to.z - f.from.z) * p;
          if (t < FLIGHT) {
            const u = t / FLIGHT;
            d.position.y = f.from.y + (f.to.y - f.from.y) * u + c.size * 1.3 * Math.sin(Math.PI * u);
          } else {
            const k = ((t - FLIGHT) / (1 - FLIGHT)) * 3;
            const fr = k % 1;
            d.position.y = f.to.y + (t < 1 ? c.size * 0.9 * Math.pow(0.36, Math.floor(k)) * 4 * fr * (1 - fr) : 0);
          }
          spinQ.setFromAxisAngle(f.axis, f.spin * Math.pow(1 - t, 2.2));
          d.quaternion.copy(spinQ).multiply(f.target);
        });
        if (t >= 1) {
          current = null;
          c.done();
        }
      }
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    // The first throw happens on its own, once the page has settled.
    const first = setTimeout(() => rollRef.current?.(), 500);

    return () => {
      clearTimeout(first);
      cancelAnimationFrame(frame);
      ro.disconnect();
      rollRef.current = null;
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) m.map?.dispose();
            m.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, [stage]);

  const total = values[0] + values[1];
  return (
    <div className="relative rounded-[2rem] bg-surface/90 p-7 shadow-2xl backdrop-blur">
      <div aria-hidden className="mb-2 flex h-1.5 overflow-hidden rounded-full">
        {['#7B5CFF', '#3A86FF', '#1FB5A6', '#FFC60A', '#FF9F1C', '#F2545B', '#E83E8C', '#14161A'].map((c) => (
          <span key={c} className="flex-1" style={{ background: c }} />
        ))}
      </div>
      {/* The dice land here; they are drawn on a layer over the whole hero. */}
      <div ref={zoneRef} className="flex h-96 items-center justify-center">
        {failed && (
          <span className="font-display text-7xl font-bold">
            {values[0]} · {values[1]}
          </span>
        )}
      </div>
      <div className="mt-1 flex items-center justify-center gap-3">
        <p aria-live="polite" className="font-display min-w-48 text-right text-2xl font-bold">
          {rolling ? 'Rolling…' : `You rolled ${total}${values[0] === values[1] ? ', doubles!' : ''}`}
        </p>
        <Button
          variant="dark"
          className="h-12 px-6 text-base"
          disabled={rolling}
          onClick={() => (failed ? setValues([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]) : rollRef.current?.())}
        >
          Roll the dice
        </Button>
      </div>
      {stage &&
        createPortal(<canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 z-20 h-full w-full" />, stage)}
    </div>
  );
}
