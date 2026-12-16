import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { PawnShape } from '@dnd/shared';
import { buildPawn } from './scene/models';
import { PAWN_COLORS } from './scene/snapshots';

/**
 * One shared WebGL renderer draws every spinning pawn on the page: each frame
 * it renders each visible pawn and copies the picture into that card's own
 * 2D canvas. Far lighter than one 3D view per card.
 */
const SIZE = 256;

interface Target {
  ctx: CanvasRenderingContext2D;
  shape: PawnShape;
  offset: number;
  visible: boolean;
}

class PawnSpinner {
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  private readonly pawns = new Map<PawnShape, THREE.Group>();
  private readonly targets = new Set<Target>();
  private frame = 0;
  readonly reduceMotion = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

  /** False if this browser cannot do WebGL. */
  start(): boolean {
    if (this.renderer) return true;
    try {
      const canvas = document.createElement('canvas');
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      return false;
    }
    this.renderer.setSize(SIZE, SIZE, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xbcc4d0, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(2, 5, 4);
    this.scene.add(sun);
    this.camera.position.set(0, 1.2, 3.3);
    this.camera.lookAt(0, 0.55, 0);
    return true;
  }

  add(target: Target): void {
    this.targets.add(target);
    if (!this.frame) this.frame = requestAnimationFrame(this.loop);
  }

  remove(target: Target): void {
    this.targets.delete(target);
    if (this.targets.size === 0 && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  private pawn(shape: PawnShape): THREE.Group {
    let p = this.pawns.get(shape);
    if (!p) {
      const [c, a] = PAWN_COLORS[shape];
      p = buildPawn(shape, c, a);
      p.visible = false;
      this.scene.add(p);
      this.pawns.set(shape, p);
    }
    return p;
  }

  private loop = (now: number): void => {
    const r = this.renderer;
    if (!r) return;
    const angle = this.reduceMotion ? 0.5 : now / 1000 * 0.9;
    for (const t of this.targets) {
      if (!t.visible) continue;
      const pawn = this.pawn(t.shape);
      for (const p of this.pawns.values()) p.visible = p === pawn;
      pawn.rotation.y = angle + t.offset;
      pawn.position.y = this.reduceMotion ? 0 : Math.sin(now / 1000 * 1.6 + t.offset) * 0.04;
      r.render(this.scene, this.camera);
      t.ctx.clearRect(0, 0, SIZE, SIZE);
      t.ctx.drawImage(r.domElement, 0, 0, SIZE, SIZE);
    }
    this.frame = this.targets.size > 0 ? requestAnimationFrame(this.loop) : 0;
  };
}

let spinner: PawnSpinner | null = null;
const getSpinner = () => (spinner ??= new PawnSpinner());

/** A pawn turning slowly in 3D, drawn into a small canvas. */
export function SpinningPawn({ shape, index, className = 'size-24' }: { shape: PawnShape; index: number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const s = getSpinner();
    if (!s.start()) {
      setFailed(true);
      return;
    }
    // Each pawn starts at a different angle so the row does not turn in lockstep.
    const target: Target = { ctx, shape, offset: index * 0.8, visible: true };
    const io = new IntersectionObserver(([entry]) => {
      target.visible = entry?.isIntersecting ?? true;
    });
    io.observe(canvas);
    s.add(target);
    return () => {
      io.disconnect();
      s.remove(target);
    };
  }, [shape, index]);

  if (failed) {
    return <span aria-hidden className="m-5 inline-block size-10 rounded-full" style={{ background: PAWN_COLORS[shape][0] }} />;
  }
  return <canvas ref={canvasRef} width={SIZE} height={SIZE} aria-hidden className={className} />;
}
