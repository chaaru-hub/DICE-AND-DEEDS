import type { NoteValue } from '@dnd/shared';

/** Colours from the GAME MONEY design; `light` notes use white details. */
const NOTE_STYLE: Record<NoteValue, { bg: string; light: boolean }> = {
  1: { bg: '#E9ECF2', light: false },
  5: { bg: '#E83E8C', light: true },
  10: { bg: '#1FB5A6', light: false },
  20: { bg: '#FFC60A', light: false },
  50: { bg: '#7B5CFF', light: true },
  100: { bg: '#3A86FF', light: true },
  500: { bg: '#FF9F1C', light: false },
};

const INK = '#14161A';

function Corner({ x, y, value }: { x: number; y: number; value: number }) {
  const w = value >= 100 ? 34 : value >= 10 ? 26 : 20;
  return (
    <g>
      <rect x={x - w / 2} y={y - 10} width={w} height={20} rx={4} fill="#FFFFFF" fillOpacity={0.92} />
      <text x={x} y={y + 4.5} textAnchor="middle" fontSize={13} fontWeight={800} fill={INK} fontFamily="Inter, system-ui, sans-serif">
        {value}
      </text>
    </g>
  );
}

/** The little bar chart beside the seal, with a rule and a dashed rule under it. */
function Bars({ x, color }: { x: number; color: string }) {
  return (
    <g>
      <g fill={color}>
        <rect x={x} y={68} width={8} height={30} rx={1.5} />
        <rect x={x + 12} y={58} width={8} height={40} rx={1.5} />
        <rect x={x + 24} y={76} width={8} height={22} rx={1.5} />
      </g>
      <line x1={x} x2={x + 32} y1={104} y2={104} stroke={color} strokeWidth={1.5} />
      <line x1={x} x2={x + 32} y1={110} y2={110} stroke={color} strokeWidth={1.2} strokeDasharray="3 3" />
    </g>
  );
}

/** One banknote from the Dice and Deeds GAME MONEY set. */
export function MoneyNote({ value, className = 'w-40' }: { value: NoteValue; className?: string }) {
  const { bg, light } = NOTE_STYLE[value];
  const detail = light ? 'rgba(255,255,255,0.45)' : 'rgba(20,22,26,0.32)';
  const line = light ? 'rgba(255,255,255,0.7)' : 'rgba(20,22,26,0.55)';
  const footer = light ? 'rgba(255,255,255,0.85)' : 'rgba(20,22,26,0.8)';
  const big = value >= 500 ? 30 : value >= 100 ? 31 : 36;
  return (
    <svg viewBox="0 0 320 160" role="img" aria-label={`${value} note`} className={className}>
      <rect x={1} y={1} width={318} height={158} rx={12} fill={bg} stroke="rgba(20,22,26,0.25)" strokeWidth={1.5} />
      <rect x={13} y={13} width={294} height={134} rx={8} fill="none" stroke={line} strokeWidth={1.2} />
      <Corner x={38} y={40} value={value} />
      <Corner x={38} y={114} value={value} />
      <Corner x={282} y={40} value={value} />
      <Corner x={282} y={114} value={value} />
      <Bars x={72} color={detail} />
      <Bars x={214} color={detail} />
      {/* The centre seal */}
      <circle cx={160} cy={76} r={58} fill="none" stroke={line} strokeWidth={1} />
      <circle cx={160} cy={76} r={53} fill="#FFFFFF" fillOpacity={0.35} />
      <circle cx={160} cy={76} r={47} fill="#FFFFFF" />
      <g fontFamily="Inter, system-ui, sans-serif" fontWeight={800} fill={INK}>
        <text x={160} y={76 + big * 0.36} textAnchor="middle" fontSize={big}>
          <tspan fontSize={big * 0.85}>Đ</tspan> {value}
        </text>
      </g>
      <text
        x={160}
        y={142}
        textAnchor="middle"
        fontSize={8.5}
        fontWeight={700}
        letterSpacing={2.2}
        fill={footer}
        fontFamily="Inter, system-ui, sans-serif"
      >
        DICE AND DEEDS · GAME MONEY
      </text>
    </svg>
  );
}
