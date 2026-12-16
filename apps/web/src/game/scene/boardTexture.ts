/**
 * Draws the flat board artwork (from "Dice and Deeds 3D board.html") onto a
 * canvas, in a 1000 x 1000 board space.
 */
import { GROUPS, SPACES, formatRupees } from '@dnd/shared';

export const INK = '#14161A';
const MUT = '#5B6270';
const LINE = '#D5D9E0';
const BG = '#F4F5F7';

/** Centre [x, y] and rotation (degrees) of a space in 1000px board space. */
export function place(i: number): [number, number, number] {
  if (i === 0) return [930, 930, 0];
  if (i === 10) return [70, 930, 0];
  if (i === 20) return [70, 70, 0];
  if (i === 30) return [930, 70, 0];
  if (i < 10) return [900 - 80 * i, 930, 0];
  if (i < 20) return [70, 900 - 80 * (i - 10), 90];
  if (i < 30) return [100 + 80 * (i - 20), 70, 180];
  return [930, 100 + 80 * (i - 30), 270];
}

/** Which space is at a point in 1000px board space, or null for the centre. */
export function spaceAtPoint(bx: number, by: number): number | null {
  const clampI = (v: number) => Math.min(9, Math.max(1, v));
  if (by > 860) {
    if (bx > 860) return 0;
    if (bx < 140) return 10;
    return clampI(Math.round((900 - bx) / 80));
  }
  if (by < 140) {
    if (bx < 140) return 20;
    if (bx > 860) return 30;
    return 20 + clampI(Math.round((bx - 100) / 80));
  }
  if (bx < 140) return 10 + clampI(Math.round((900 - by) / 80));
  if (bx > 860) return 30 + clampI(Math.round((by - 100) / 80));
  return null;
}

type IconKey = 'metro' | 'power' | 'water' | 'luck' | 'fund' | 'toll' | 'arrow' | 'pause' | 'cup';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const a = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + a, y);
  ctx.arcTo(x + w, y, x + w, y + h, a);
  ctx.arcTo(x + w, y + h, x, y + h, a);
  ctx.arcTo(x, y + h, x, y, a);
  ctx.arcTo(x, y, x + w, y, a);
  ctx.closePath();
}

export function icon(ctx: CanvasRenderingContext2D, key: IconKey, x: number, y: number, size: number, col: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 36, size / 36);
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  switch (key) {
    case 'metro':
      roundRect(ctx, 8, 4, 20, 22, 5);
      ctx.moveTo(8, 16);
      ctx.lineTo(28, 16);
      ctx.moveTo(12, 30);
      ctx.lineTo(9, 33);
      ctx.moveTo(24, 30);
      ctx.lineTo(27, 33);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(14, 21, 1.2, 0, 7);
      ctx.arc(22, 21, 1.2, 0, 7);
      ctx.fill();
      break;
    case 'power':
      ctx.moveTo(20, 3);
      ctx.lineTo(8, 20);
      ctx.lineTo(17, 20);
      ctx.lineTo(15, 33);
      ctx.lineTo(28, 14);
      ctx.lineTo(19, 14);
      ctx.closePath();
      ctx.stroke();
      break;
    case 'water':
      ctx.moveTo(18, 4);
      ctx.bezierCurveTo(18, 4, 7, 17, 7, 23);
      ctx.arc(18, 23, 11, Math.PI, 0, true);
      ctx.bezierCurveTo(29, 17, 18, 4, 18, 4);
      ctx.stroke();
      break;
    case 'luck':
      roundRect(ctx, 5, 5, 26, 26, 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(12, 12, 1.5, 0, 7);
      ctx.arc(18, 18, 1.5, 0, 7);
      ctx.arc(24, 24, 1.5, 0, 7);
      ctx.fill();
      break;
    case 'fund':
      ctx.arc(18, 18, 13, 0, 7);
      ctx.stroke();
      ctx.font = '700 16px Inter,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('₹', 18, 24);
      break;
    case 'toll':
      ctx.rect(3, 13, 30, 6);
      for (const x0 of [11, 18, 25]) {
        ctx.moveTo(x0, 13);
        ctx.lineTo(x0, 19);
      }
      ctx.moveTo(6, 19);
      ctx.lineTo(6, 31);
      ctx.moveTo(30, 19);
      ctx.lineTo(30, 31);
      ctx.stroke();
      break;
    case 'arrow':
      ctx.moveTo(5, 18);
      ctx.lineTo(31, 18);
      ctx.moveTo(22, 9);
      ctx.lineTo(31, 18);
      ctx.lineTo(22, 27);
      ctx.stroke();
      break;
    case 'pause':
      roundRect(ctx, 9, 7, 6, 22, 2);
      roundRect(ctx, 21, 7, 6, 22, 2);
      ctx.stroke();
      break;
    case 'cup':
      ctx.moveTo(6, 13);
      ctx.lineTo(26, 13);
      ctx.lineTo(26, 20);
      ctx.arc(18, 20, 8, 0, Math.PI / 2);
      ctx.lineTo(14, 28);
      ctx.arc(14, 20, 8, Math.PI / 2, Math.PI);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(26, 15);
      ctx.lineTo(29, 15);
      ctx.arc(29, 18.5, 3.5, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(26, 22);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, lineHeight: number): void {
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > width && line) {
      ctx.fillText(line, x, y);
      y += lineHeight;
      line = word;
    } else {
      line = test;
    }
  }
  ctx.fillText(line, x, y);
}

export function drawBoard(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 2048;
  const ctx = cv.getContext('2d');
  if (!ctx) return cv;
  ctx.scale(2.048, 2.048);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 1000, 1000);
  const SANS = 'Inter,system-ui,sans-serif';
  const HEAD = '"Space Grotesk",Inter,sans-serif';

  for (const space of SPACES) {
    const i = space.index;
    if (i % 10 === 0) continue;
    const [px, py, rot] = place(i);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.fillStyle = '#fff';
    ctx.fillRect(-40, -70, 80, 140);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.strokeRect(-39.5, -69.5, 79, 139);

    let name = space.name;
    let price = '';
    let barH = 4;
    let barCol = INK;
    let ik: IconKey | null = null;
    if (space.kind === 'city') {
      price = formatRupees(space.price);
      barH = 16;
      barCol = GROUPS[space.group].color;
    } else if (space.kind === 'luck' || space.kind === 'fund') {
      ik = space.kind;
    } else if (space.kind === 'metro') {
      ik = 'metro';
      price = formatRupees(space.price);
    } else if (space.kind === 'utility') {
      ik = space.name === 'Power' ? 'power' : 'water';
      price = formatRupees(space.price);
    } else if (space.kind === 'tax') {
      ik = 'toll';
      price = `Pay ${formatRupees(space.amount)}`;
    }

    let fs = 13;
    ctx.font = `600 ${fs}px ${SANS}`;
    const widest = () => Math.max(...name.split(' ').map((w) => ctx.measureText(w).width));
    while ((name.includes(' ') ? widest() : ctx.measureText(name).width) > 66 && fs > 8) {
      fs -= 0.5;
      ctx.font = `600 ${fs}px ${SANS}`;
    }
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (name.includes(' ') && ctx.measureText(name).width > 66) wrap(ctx, name, -33, -60, 66, fs + 2);
    else ctx.fillText(name, -33, -60);
    if (ik) icon(ctx, ik, -33, -26, 32, INK);
    ctx.font = `400 12px ${SANS}`;
    ctx.fillStyle = MUT;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(price, -33, 70 - barH - 9);
    ctx.fillStyle = barCol;
    ctx.fillRect(-40, 70 - barH, 80, barH);
    ctx.restore();
    name = '';
  }

  const corner = (x: number, y: number, bg: string, fg: string, title: string, sub: string, ik: IconKey) => {
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, 140, 140);
    icon(ctx, ik, x + 14, y + 14, 34, fg);
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 24px ${HEAD}`;
    ctx.fillText(title, x + 14, y + 92);
    ctx.font = `400 11px ${SANS}`;
    wrap(ctx, sub, x + 14, y + 110, 112, 14);
  };
  corner(860, 860, INK, '#fff', 'START', 'Collect ₹2,000 each time you pass', 'arrow');
  corner(0, 860, '#1B2A4A', '#fff', 'PAUSE', 'Just visiting, or held until you roll a double', 'pause');
  corner(0, 0, '#1FB5A6', INK, 'REST', 'Nothing to pay, nothing to collect', 'cup');
  corner(860, 0, '#D93A3F', '#fff', 'DETOUR', 'Go directly to PAUSE. Do not pass START.', 'arrow');

  ctx.fillStyle = BG;
  ctx.fillRect(140, 140, 720, 720);
  ctx.fillStyle = '#B9BFCA';
  for (let x = 24; x < 720; x += 32) {
    for (let y = 24; y < 720; y += 32) {
      ctx.beginPath();
      ctx.arc(140 + x, 140 + y, 1.6, 0, 7);
      ctx.fill();
    }
  }
  ctx.fillStyle = INK;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.font = `700 92px ${HEAD}`;
  ctx.fillText('DICE', 196, 196);
  ctx.fillText('AND DEEDS', 196, 283);
  ctx.font = `400 18px ${SANS}`;
  ctx.fillStyle = MUT;
  ctx.fillText('A city-trading board game', 196, 402);
  return cv;
}

export function deckTop(text: string, bg: string, fg: string, key: IconKey): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 416;
  const x = c.getContext('2d');
  if (!x) return c;
  x.fillStyle = bg;
  x.fillRect(0, 0, 640, 416);
  x.scale(2.4, 2.4);
  icon(x, key, 22, 16, 36, fg);
  x.fillStyle = fg;
  x.textBaseline = 'alphabetic';
  x.font = '700 24px "Space Grotesk",Inter,sans-serif';
  x.fillText(text, 22, 128);
  x.font = '400 12px Inter,sans-serif';
  x.fillText('Draw and follow', 22, 150);
  return c;
}
