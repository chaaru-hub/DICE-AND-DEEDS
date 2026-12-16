import { GROUPS, METRO_RENT, formatRupees, spaceAt, type PropertyState } from '@dnd/shared';

interface Props {
  index: number;
  property: PropertyState | undefined;
  ownerName: string | null;
  onClose: () => void;
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between border-b border-line py-1.5 text-sm ${strong ? 'font-semibold' : ''}`}>
      <span>{label}</span>
      <span className="num">{value}</span>
    </div>
  );
}

/** A title deed, styled after the Dice and Deeds deed cards. */
export function DeedCard({ index, property, ownerName, onClose }: Props) {
  const space = spaceAt(index);
  const rs = formatRupees;
  let headBg = '#DDE1E8';
  let headInk = '#14161A';
  let label = '';
  if (space.kind === 'city') {
    headBg = GROUPS[space.group].color;
    headInk = GROUPS[space.group].ink;
    label = `Title deed · ${GROUPS[space.group].name}`;
  } else if (space.kind === 'metro') label = 'Title deed · Metro line';
  else if (space.kind === 'utility') label = 'Title deed · Utility';

  const status = property
    ? property.owner
      ? `Owned by ${ownerName ?? 'a player'}${property.mortgaged ? ' (mortgaged)' : ''}${property.houses === 5 ? ', with a hotel' : property.houses > 0 ? `, ${property.houses} house${property.houses > 1 ? 's' : ''}` : ''}`
      : 'For sale'
    : null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="deed-title" className="fixed inset-0 z-30 flex items-center justify-center bg-ink/40 p-4" onClick={onClose}>
      <div className="w-72 overflow-hidden rounded-2xl bg-surface shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-4 pb-3" style={{ background: headBg, color: headInk }}>
          {label && <p className="text-[11px] font-semibold opacity-80">{label}</p>}
          <h2 id="deed-title" className="text-2xl font-semibold">{space.name}</h2>
        </div>
        <div className="px-5 py-3">
          {space.kind === 'city' && (
            <>
              <Row label="Price" value={rs(space.price)} strong />
              <Row label="Rent" value={rs(space.rent[0])} />
              {[1, 2, 3, 4].map((h) => (
                <Row key={h} label={`With ${h} house${h > 1 ? 's' : ''}`} value={rs(space.rent[h] ?? 0)} />
              ))}
              <Row label="With hotel" value={rs(space.rent[5])} />
              <p className="mt-2 text-xs text-ink-soft">
                Rent doubles if one player owns the whole {GROUPS[space.group].name.toLowerCase()} group with no buildings. House {rs(space.houseCost)}, hotel {rs(space.hotelCost)} plus 4 houses.
              </p>
              <Row label="Mortgage value" value={rs(space.mortgage)} />
            </>
          )}
          {space.kind === 'metro' && (
            <>
              <Row label="Price" value={rs(space.price)} strong />
              {[1, 2, 3, 4].map((n) => (
                <Row key={n} label={n === 1 ? 'Rent' : `If you own ${n} lines`} value={rs(METRO_RENT[n] ?? 0)} />
              ))}
              <Row label="Mortgage value" value={rs(space.mortgage)} />
            </>
          )}
          {space.kind === 'utility' && (
            <>
              <Row label="Price" value={rs(space.price)} strong />
              <Row label="Own one utility" value="4 × dice roll" />
              <Row label="Own both" value="10 × dice roll" />
              <Row label="Mortgage value" value={rs(space.mortgage)} />
            </>
          )}
          {space.kind === 'tax' && <p className="py-2 text-sm">Pay {rs(space.amount)} to the bank when you land here.</p>}
          {(space.kind === 'luck' || space.kind === 'fund') && <p className="py-2 text-sm">Draw a {space.name} card and do what it says.</p>}
          {space.kind === 'start' && <p className="py-2 text-sm">Collect ₹2,000 each time you pass.</p>}
          {space.kind === 'pause' && <p className="py-2 text-sm">Just visiting, or held until you roll doubles, pay ₹500 or use a pass.</p>}
          {space.kind === 'rest' && <p className="py-2 text-sm">Nothing to pay, nothing to collect.</p>}
          {space.kind === 'detour' && <p className="py-2 text-sm">Go directly to PAUSE. Do not pass START.</p>}
          {status && <p className="mt-3 rounded-md bg-paper px-3 py-2 text-sm font-medium">{status}</p>}
          <button type="button" onClick={onClose} className="mt-3 h-9 w-full rounded-md border border-line text-sm font-medium hover:bg-paper">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
