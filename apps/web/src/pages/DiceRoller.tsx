import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Button } from '../components/ui';
import { buildDie, faceUp } from '../game/scene/models';

const ROLL_MS = 1300;

/** Two 3D dice you can roll, from the Dice and Deeds dice design. Just for fun. */
export function DiceRoller() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rollRef = useRef<(() => void) | null>(null);
  const [values, setValues] = useState<[number, number]>([3, 5]);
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
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xbcc4d0, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(3, 8, 4);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 3.2, 4.6);
    camera.lookAt(0, 0.2, 0);

    const dice = [buildDie('#F2545B', '#ffffff'), buildDie('#ffffff', '#14161A')];
    const rest = [new THREE.Vector3(-0.55, 0.3, 0), new THREE.Vector3(0.55, 0.3, 0.1)];
    dice.forEach((d, i) => {
      d.scale.setScalar(1.6);
      d.position.copy(rest[i] ?? new THREE.Vector3());
      d.quaternion.copy(faceUp(i ? 5 : 3, i ? 0.4 : -0.3));
      scene.add(d);
    });

    let anim: { start: number; items: { from: THREE.Vector3; to: THREE.Vector3; axis: THREE.Vector3; spin: number; target: THREE.Quaternion }[]; done: () => void } | null = null;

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

    rollRef.current = () => {
      if (anim) return;
      const next: [number, number] = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      setRolling(true);
      anim = {
        start: performance.now(),
        items: dice.map((_, i) => ({
          from: new THREE.Vector3(i ? 2.6 : -2.6, 1.8, 1.2),
          to: (rest[i] ?? new THREE.Vector3()).clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, 0, (Math.random() - 0.5) * 0.3)),
          axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
          spin: Math.PI * (6 + Math.random() * 3),
          target: faceUp(next[i] ?? 1, (Math.random() - 0.5) * 0.8),
        })),
        done: () => {
          setValues(next);
          setRolling(false);
        },
      };
    };

    let frame = 0;
    const loop = (now: number) => {
      if (anim) {
        const t = Math.min(1, (now - anim.start) / ROLL_MS);
        const ease = 1 - Math.pow(1 - t, 3);
        anim.items.forEach((it, i) => {
          const d = dice[i];
          if (!d) return;
          d.position.lerpVectors(it.from, it.to, ease);
          const k = t * 3;
          const f = k % 1;
          d.position.y = 0.3 + (t < 1 ? 1.4 * Math.pow(0.4, Math.floor(k)) * 4 * f * (1 - f) : 0);
          d.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(it.axis, it.spin * Math.pow(1 - t, 2))).multiply(it.target);
        });
        if (t >= 1) {
          const finished = anim;
          anim = null;
          finished.done();
        }
      }
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      rollRef.current = null;
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshLambertMaterial) m.map?.dispose();
            m.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, []);

  const total = values[0] + values[1];
  return (
    <div className="rounded-3xl bg-surface p-5 shadow-xl">
      <div aria-hidden className="mb-3 flex h-1.5 overflow-hidden rounded-full">
        {['#7B5CFF', '#3A86FF', '#1FB5A6', '#FFC60A', '#FF9F1C', '#F2545B', '#E83E8C', '#14161A'].map((c) => (
          <span key={c} className="flex-1" style={{ background: c }} />
        ))}
      </div>
      {failed ? (
        <div className="flex h-48 items-center justify-center font-display text-6xl font-bold">
          {values[0]} · {values[1]}
        </div>
      ) : (
        <canvas ref={canvasRef} className="block h-48 w-full" aria-hidden />
      )}
      <div className="mt-2 flex items-center justify-center gap-3">
        <p aria-live="polite" className="font-display text-lg font-bold">
          {rolling ? 'Rolling…' : `You rolled ${total}${values[0] === values[1] ? ', doubles!' : ''}`}
        </p>
        <Button variant="dark" className="h-9" disabled={rolling} onClick={() => (failed ? setValues([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]) : rollRef.current?.())}>
          Roll the dice
        </Button>
      </div>
    </div>
  );
}
