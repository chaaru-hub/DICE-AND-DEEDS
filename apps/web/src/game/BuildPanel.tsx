import { useState } from 'react';
import { GROUPS, OWNABLE_INDEXES, buildCheck, formatRupees, spaceAt, type CitySpace, type GameAction, type GameView } from '@dnd/shared';
import { Button } from '../components/ui';

const rs = formatRupees;

function House({ filled, color }: { filled: boolean; color: string }) {
  return (
    <svg viewBox="0 0 28 24" className="h-6 w-7" aria-hidden>
      <path d="M2 11 L14 2 L26 11 V22 H2 Z" fill={filled ? color : '#E6E9EF'} stroke={filled ? 'rgba(20,22,26,0.35)' : '#D3D8E0'} strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

function Hotel({ filled, color }: { filled: boolean; color: string }) {
  return (
    <svg viewBox="0 0 36 30" className="h-8 w-9" aria-hidden>
      <path d="M2 12 L18 2 L34 12 V28 H2 Z" fill={filled ? color : '#E6E9EF'} stroke={filled ? 'rgba(20,22,26,0.35)' : '#D3D8E0'} strokeWidth="1.2" strokeLinejoin="round" />
      {filled && <rect x="14" y="18" width="8" height="10" rx="1" fill="rgba(255,255,255,0.75)" />}
    </svg>
  );
}

const buildingsText = (houses: number) => (houses === 5 ? 'Hotel' : houses === 0 ? 'No buildings' : `${houses} house${houses > 1 ? 's' : ''}`);

/**
 * Building in the play space: 1. pick one of your cities, see what stands on
 * it and whether you can build, 2. build a house or the hotel.
 */
export function BuildPanel({ game, me, busy, act }: { game: GameView; me: string; busy: boolean; act: (a: GameAction) => Promise<void> }) {
  const cities = OWNABLE_INDEXES.map((i) => spaceAt(i)).filter((s): s is CitySpace => s.kind === 'city' && game.properties[s.index]?.owner === me);
  // Start on a city you can build on, if there is one.
  const firstReady = cities.find((c) => buildCheck(game, me, c.index).ok) ?? cities[0];
  const [picked, setPicked] = useState<number | null>(null);
  const chosen = cities.find((c) => c.index === picked) ?? firstReady;
  const sample = cities[0];

  return (
    <section aria-labelledby="build-h" className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="build-h" className="text-[11px] font-semibold tracking-wider text-ink-soft">
          BUILD
        </h2>
        <p className="num text-xs text-ink-soft">
          House {rs(sample?.houseCost ?? 200)} · Hotel {rs(sample?.hotelCost ?? 500)}
        </p>
      </div>

      {!chosen ? (
        <p className="mt-2 text-sm text-ink-soft">Buy every city in a colour group, then build houses and a hotel on them here.</p>
      ) : (
        (() => {
          const st = game.properties[chosen.index];
          const houses = st?.houses ?? 0;
          const color = GROUPS[chosen.group].color;
          const check = buildCheck(game, me, chosen.index);
          const status = check.ok
            ? `Ready: you can build ${check.kind === 'hotel' ? 'the hotel' : 'a house'}.`
            : st?.mortgaged
              ? 'Mortgaged: unmortgage it before building.'
              : check.reason;
          const canHouse = check.ok && check.kind === 'house';
          const canHotel = check.ok && check.kind === 'hotel';
          return (
            <>
              <p className="mt-3 text-sm">1. Pick a city</p>
              <div role="radiogroup" aria-label="City to build on" className="mt-2 flex flex-wrap gap-2">
                {cities.map((c) => {
                  const on = c.index === chosen.index;
                  return (
                    <button
                      key={c.index}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setPicked(c.index)}
                      className={`flex h-9 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors ${on ? 'border-ink bg-ink text-white' : 'border-line bg-surface hover:border-ink/40'}`}
                    >
                      <span aria-hidden className="size-3 rounded-[3px]" style={{ background: GROUPS[c.group].color }} />
                      {c.name}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 overflow-hidden rounded-xl border border-line">
                <div aria-hidden className="h-1.5" style={{ background: color }} />
                <div className="px-3 py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-display text-lg font-bold">{chosen.name}</p>
                    <p className="text-sm text-ink-soft">{st?.mortgaged ? 'Mortgaged' : buildingsText(houses)}</p>
                  </div>
                  <div className="mt-1 flex items-end gap-1.5" role="img" aria-label={`${chosen.name}: ${buildingsText(houses)}`}>
                    {[1, 2, 3, 4].map((n) => (
                      <House key={n} filled={houses === 5 || houses >= n} color={color} />
                    ))}
                    <span className="ml-2">
                      <Hotel filled={houses === 5} color={color} />
                    </span>
                  </div>
                  <p aria-live="polite" className={`mt-2 text-xs ${check.ok ? 'text-cta' : 'text-ink-soft'}`}>
                    {status}
                  </p>
                </div>
              </div>

              <p className="mt-3 text-sm">2. Build</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button
                  variant={canHouse ? 'primary' : 'quiet'}
                  className="h-11"
                  disabled={busy || !canHouse}
                  onClick={() => void act({ type: 'build', space: chosen.index })}
                >
                  House {rs(chosen.houseCost)}
                </Button>
                <Button
                  variant={canHotel ? 'primary' : 'quiet'}
                  className="h-11"
                  disabled={busy || !canHotel}
                  onClick={() => void act({ type: 'build', space: chosen.index })}
                >
                  Hotel {rs(chosen.hotelCost)}
                </Button>
              </div>
            </>
          );
        })()
      )}
    </section>
  );
}
