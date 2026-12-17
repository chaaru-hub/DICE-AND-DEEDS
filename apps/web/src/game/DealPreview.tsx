import { useState } from 'react';
import { TOTAL_CASH_OPTIONS, cashPerPlayer } from '@dnd/shared';
import { Button } from '../components/ui';
import { MoneyDeal } from './MoneyDeal';

const NAMES = ['mira', 'tobias', 'priya', 'kofi', 'lena', 'arjun', 'sana', 'theo'];

/**
 * Development only (/dev/deal): replay the opening money deal without
 * starting a game. ?players=2..8 and ?total=60000 pick the table.
 */
export function DealPreview() {
  const params = new URLSearchParams(location.search);
  const count = Math.min(8, Math.max(2, Number(params.get('players')) || 4));
  const total = TOTAL_CASH_OPTIONS.find((t) => t === Number(params.get('total'))) ?? 60_000;
  const players = Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: NAMES[i] ?? `Player ${i + 1}`,
    seat: i,
  }));
  const [run, setRun] = useState(1);
  const [open, setOpen] = useState(true);
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper">
      <Button
        onClick={() => {
          setRun((r) => r + 1);
          setOpen(true);
        }}
      >
        Deal again
      </Button>
      {open && (
        <MoneyDeal key={run} players={players} share={cashPerPlayer(total, count)} totalCash={total} me="p0" onDone={() => setOpen(false)} />
      )}
    </div>
  );
}
