import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Button } from '../components/ui';
import { buildSmoothDie, faceUp } from '../game/scene/models';

const THROW_MS = 1800;
/** Fraction of the throw spent flying in, before the bounces. */
const FLIGHT = 0.55;

interface Throw {
  start: number;
  done: () => void;
  items: { from: THREE.Vector3; to: THREE.Vector3; axis: THREE.Vector3; spin: number; target: THREE.Quaternion }[];
}

/**
 * Two 3D dice that are thrown at the screen from far behind the page,
 * tumble towards you, bounce and settle. From the Dice and Deeds dice design.
 */
export function DiceRoller() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rollRef = useRef<(() => void) | null>(null);
  const [values, setValues] = useState<[number, number]>([5, 3]);
  const [rolling, setRolling] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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
    key.position.set(2.5, 6, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 20 });
    key.shadow.radius = 6;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.9);
    rim.position.set(-4, 2, -3);
    scene.add(rim);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
    camera.position.set(0, 2.7, 4.4);
    camera.lookAt(0, 0.35, 0);

    const dice = [buildSmoothDie('#F2545B', '#FFFFFF'), buildSmoothDie('#FFFFFF', '#14161A')];
    const rest = [new THREE.Vector3(-0.72, 0.5, 0.05), new THREE.Vector3(0.72, 0.5, -0.1)];
    dice.forEach((d, i) => {
      d.position.set(0, -50, 0); // out of sight until the first throw
      scene.add(d);
    });

    let current: Throw | null = null;

    const resize = () => {
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    rollRef.current = () => {
      if (current) return;
      const next: [number, number] = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      setRolling(true);
      const finish = () => {
        setValues(next);
        setRolling(false);
      };
      const items = dice.map((_, i) => ({
        // Far behind the page and a little high, as if thrown from across a table.
        from: new THREE.Vector3((i ? 0.9 : -0.9) + (Math.random() - 0.5) * 0.8, 2.4 + Math.random(), -18 - Math.random() * 4),
        to: (rest[i] ?? new THREE.Vector3()).clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0, (Math.random() - 0.5) * 0.3)),
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: Math.PI * (9 + Math.random() * 4),
        target: faceUp(next[i] ?? 1, (Math.random() - 0.5) * 0.9),
      }));
      if (reduceMotion) {
        items.forEach((it, i) => {
          dice[i]?.position.copy(it.to);
          dice[i]?.quaternion.copy(it.target);
        });
        finish();
        return;
      }
      current = { start: performance.now(), done: finish, items };
    };

    const spinQ = new THREE.Quaternion();
    let frame = 0;
    const loop = (now: number) => {
      const c = current;
      if (c) {
        const t = Math.min(1, (now - c.start) / THROW_MS);
        c.items.forEach((it, i) => {
          const d = dice[i];
          if (!d) return;
          // Fly in fast, slowing as it lands.
          const p = 1 - Math.pow(1 - t, 3);
          d.position.x = it.from.x + (it.to.x - it.from.x) * p;
          d.position.z = it.from.z + (it.to.z - it.from.z) * p;
          if (t < FLIGHT) {
            const u = t / FLIGHT;
            d.position.y = it.from.y + (it.to.y - it.from.y) * u + 1.8 * Math.sin(Math.PI * u);
          } else {
            // Two or three smaller bounces.
            const k = ((t - FLIGHT) / (1 - FLIGHT)) * 3;
            const f = k % 1;
            d.position.y = it.to.y + (t < 1 ? 0.9 * Math.pow(0.36, Math.floor(k)) * 4 * f * (1 - f) : 0);
          }
          spinQ.setFromAxisAngle(it.axis, it.spin * Math.pow(1 - t, 2.2));
          d.quaternion.copy(spinQ).multiply(it.target);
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

    // The first throw happens on its own.
    const first = setTimeout(() => rollRef.current?.(), 350);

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
  }, []);

  const total = values[0] + values[1];
  return (
    <div className="relative rounded-[2rem] bg-surface/90 p-7 shadow-2xl backdrop-blur">
      <div aria-hidden className="mb-2 flex h-1.5 overflow-hidden rounded-full">
        {['#7B5CFF', '#3A86FF', '#1FB5A6', '#FFC60A', '#FF9F1C', '#F2545B', '#E83E8C', '#14161A'].map((c) => (
          <span key={c} className="flex-1" style={{ background: c }} />
        ))}
      </div>
      {failed ? (
        <div className="flex h-96 items-center justify-center font-display text-7xl font-bold">
          {values[0]} · {values[1]}
        </div>
      ) : (
        <canvas ref={canvasRef} className="block h-96 w-full" aria-hidden />
      )}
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
    </div>
  );
}
