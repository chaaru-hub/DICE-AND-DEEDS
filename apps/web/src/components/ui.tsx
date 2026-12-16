import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
import { GROUPS, seatColor } from '@dnd/shared';

export const inputClass =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-soft/60 ' +
  'focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20';

type Variant = 'primary' | 'quiet' | 'dark' | 'ghost';

const variants: Record<Variant, string> = {
  primary: 'bg-cta text-white hover:bg-cta-strong disabled:bg-[#D6DAE1] disabled:text-ink-soft',
  quiet: 'border border-line bg-surface text-ink hover:border-ink/30',
  dark: 'bg-night text-white hover:bg-night-soft disabled:bg-[#D6DAE1] disabled:text-ink-soft disabled:opacity-100',
  ghost: 'text-ink-soft hover:text-ink',
};

export function Button({ variant = 'quiet', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

/** The four-dot brand mark and wordmark. */
export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className={`inline-flex items-center gap-2.5 ${light ? 'text-white' : 'text-ink'}`}>
      <span aria-hidden className="grid size-7 grid-cols-2 gap-[3px] rounded-lg bg-night p-[5px]">
        <span className="rounded-full bg-[#F2545B]" />
        <span className="rounded-full bg-[#FFC60A]" />
        <span className="rounded-full bg-[#1FB5A6]" />
        <span className="rounded-full bg-[#3A86FF]" />
      </span>
      <span className="font-display text-sm font-bold tracking-wide">DICE AND DEEDS</span>
    </Link>
  );
}

/** The eight colour-group colours as a thin stripe. */
export function ColorBar({ reverse = false, className = '' }: { reverse?: boolean; className?: string }) {
  const colors = Object.values(GROUPS).map((g) => (g.id === 8 ? '#FFFFFF' : g.color));
  const list = reverse ? ['#14161A', ...colors.slice(0, 7).reverse()] : colors;
  return (
    <div aria-hidden className={`flex h-1.5 overflow-hidden rounded-full ${className}`}>
      {list.map((c, i) => (
        <span key={i} className="flex-1" style={{ background: c }} />
      ))}
    </div>
  );
}

export function Avatar({ name, seat = 4, size = 32 }: { name: string; seat?: number; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: seatColor(seat), fontSize: size * 0.42 }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** A small rounded label, e.g. "LOBBY · 2 TO 8 PLAYERS". */
export function Pill({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-semibold tracking-wide text-ink-soft ${className}`}>
      {children}
    </span>
  );
}

/** Pick one of several values, as a row of buttons. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  render = (v) => String(v),
  dark = false,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  render?: (v: T) => string;
  dark?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o === value;
        const look = dark
          ? on
            ? 'border-white bg-white text-ink'
            : 'border-white/15 bg-white/5 text-white hover:border-white/40'
          : on
            ? 'border-ink bg-ink text-white'
            : 'border-line bg-surface text-ink hover:border-ink/30';
        return (
          <button key={String(o)} type="button" role="radio" aria-checked={on} onClick={() => onChange(o)} className={`h-9 min-w-9 rounded-lg border px-3 text-sm font-semibold ${look}`}>
            {render(o)}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-[#1FB5A6]' : 'bg-[#C9CED8]'}`}
    >
      <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  );
}

export function Notice({ title, children, tone = 'neutral' }: { title: string; children?: ReactNode; tone?: 'neutral' | 'danger' }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-xl border bg-surface px-5 py-4 ${tone === 'danger' ? 'border-danger/30' : 'border-line'}`}
    >
      <p className={`font-medium ${tone === 'danger' ? 'text-danger' : 'text-ink'}`}>{title}</p>
      {children && <div className="mt-1 text-sm text-ink-soft">{children}</div>}
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  return (
    <p role="status" className="py-16 text-center text-sm text-ink-soft">
      Loading {what}…
    </p>
  );
}
