import { useEffect, useRef, useState } from 'react';
import { NOTE_VALUES, formatRupees, notesFor, type NoteValue } from '@dnd/shared';
import { MoneyNote } from './MoneyNote';

/** How many notes of each value make up an amount (0 for unused values). */
function countsFor(amount: number): Record<NoteValue, number> {
  const counts: Record<NoteValue, number> = { 500: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 1: 0 };
  for (const b of notesFor(amount)) counts[b.value] = b.count;
  return counts;
}

/** The amount it was on the previous render, and whether it went up or down. */
function useChange(amount: number): 'up' | 'down' | null {
  const last = useRef(amount);
  const [change, setChange] = useState<'up' | 'down' | null>(null);
  useEffect(() => {
    if (amount === last.current) return;
    setChange(amount > last.current ? 'up' : 'down');
    last.current = amount;
    const t = setTimeout(() => setChange(null), 900);
    return () => clearTimeout(t);
  }, [amount]);
  return change;
}

/**
 * A small pile of notes beside a player: it grows and shrinks with their
 * cash, and the biggest note they hold sits on top.
 */
export function NoteStack({ cash }: { cash: number }) {
  const change = useChange(cash);
  if (cash <= 0) return <span aria-hidden className="inline-block w-8" />;
  const top = NOTE_VALUES.find((v) => cash >= v) ?? 1;
  // One layer for every ₹2,500, between 1 and 10 layers.
  const layers = Math.min(10, Math.max(1, Math.ceil(cash / 2500)));
  const height = 16 + (layers - 1) * 2;
  return (
    <span
      aria-hidden
      title={formatRupees(cash)}
      className={`relative inline-block w-8 shrink-0 transition-transform duration-300 ${change === 'up' ? 'scale-110' : change === 'down' ? 'scale-90' : ''}`}
      style={{ height }}
    >
      {Array.from({ length: layers }, (_, i) => (
        <span key={i} className="absolute left-0 w-8 drop-shadow-sm" style={{ bottom: i * 2, transform: `rotate(${(i % 3) - 1}deg)` }}>
          <MoneyNote value={i === layers - 1 ? top : (NOTE_VALUES[(layers - 1 - i) % NOTE_VALUES.length] ?? top)} className="block w-full" />
        </span>
      ))}
    </span>
  );
}

/** One kind of note in the wallet, with how many there are. */
function WalletNote({ value, count }: { value: NoteValue; count: number }) {
  const change = useChange(count);
  const has = count > 0;
  return (
    <li className="flex flex-col items-center">
      <span className={`relative block w-full transition-all duration-300 ${has ? 'opacity-100' : 'opacity-20 grayscale'} ${change === 'up' ? '-translate-y-1' : ''}`}>
        {count > 1 && (
          <span aria-hidden className="absolute inset-0 translate-x-1 -translate-y-1 opacity-60">
            <MoneyNote value={value} className="block w-full" />
          </span>
        )}
        {count > 2 && (
          <span aria-hidden className="absolute inset-0 translate-x-0.5 -translate-y-0.5 opacity-80">
            <MoneyNote value={value} className="block w-full" />
          </span>
        )}
        <span className="relative block">
          <MoneyNote value={value} className="block w-full" />
        </span>
      </span>
      <span className={`mt-1 text-[11px] font-semibold tabular-nums ${change === 'up' ? 'text-cta' : change === 'down' ? 'text-danger' : has ? 'text-ink' : 'text-ink-soft'}`}>
        × {count}
      </span>
    </li>
  );
}

/** Your cash, laid out as banknotes. */
export function Wallet({ cash }: { cash: number }) {
  const counts = countsFor(cash);
  const change = useChange(cash);
  return (
    <section aria-labelledby="wallet-h" className="mt-3 rounded-2xl border border-line bg-surface px-4 py-3">
      <div className="flex items-baseline justify-between">
        <h2 id="wallet-h" className="text-[11px] font-semibold tracking-wider text-ink-soft">
          YOUR WALLET
        </h2>
        <p
          aria-live="polite"
          className={`num font-display text-lg font-bold tabular-nums transition-colors ${change === 'up' ? 'text-cta' : change === 'down' ? 'text-danger' : ''}`}
        >
          {formatRupees(cash)}
        </p>
      </div>
      <ul aria-label="Your notes" className="mt-2 grid grid-cols-4 gap-x-3 gap-y-2 sm:grid-cols-7">
        {NOTE_VALUES.map((v) => (
          <WalletNote key={v} value={v} count={counts[v]} />
        ))}
      </ul>
    </section>
  );
}
