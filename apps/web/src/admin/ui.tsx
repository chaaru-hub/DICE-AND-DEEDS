import type { ButtonHTMLAttributes, ReactNode } from 'react';

export const inputClass =
  'h-9 rounded-md border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-soft/70 ' +
  'focus:border-felt focus:outline-none focus:ring-2 focus:ring-felt/20';

export function Button({
  variant = 'quiet',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'quiet' }) {
  const look =
    variant === 'primary'
      ? 'bg-felt text-white hover:bg-felt-strong'
      : 'border border-line bg-surface text-ink hover:border-ink-soft/40 hover:bg-paper';
  return (
    <button
      type="button"
      className={`inline-flex h-9 items-center gap-2 rounded-md px-3.5 text-sm font-medium transition-colors disabled:opacity-50 ${look} ${className}`}
      {...props}
    />
  );
}

const statusLook: Record<string, string> = {
  waiting: 'border border-line text-ink-soft',
  playing: 'bg-felt-soft text-felt-strong',
  finished: 'bg-ink/[0.06] text-ink',
  abandoned: 'text-ink-soft/80 line-through decoration-ink-soft/40',
};

export function StatusChip({ status }: { status: string | null }) {
  if (!status) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${statusLook[status] ?? ''}`}>
      {status === 'playing' && <span aria-hidden className="size-1.5 rounded-full bg-felt" />}
      {status}
    </span>
  );
}

/** The winner, drawn like the corner of a property deed. */
export function WinnerDeed({ name }: { name: string | null }) {
  if (!name) return <span className="text-ink-soft/60">None</span>;
  return (
    <span className="inline-flex items-center rounded-r-md border-l-[3px] border-deed-edge bg-deed-soft py-0.5 pr-2.5 pl-2 text-xs font-semibold text-deed">
      {name}
    </span>
  );
}

export function Notice({ title, children, tone = 'neutral' }: { title: string; children?: ReactNode; tone?: 'neutral' | 'danger' }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-lg border bg-surface px-5 py-4 ${tone === 'danger' ? 'border-danger/30' : 'border-line'}`}
    >
      <p className={`font-medium ${tone === 'danger' ? 'text-danger' : 'text-ink'}`}>{title}</p>
      {children && <div className="mt-1 text-sm text-ink-soft">{children}</div>}
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  return (
    <p role="status" className="py-10 text-center text-sm text-ink-soft">
      Loading {what}…
    </p>
  );
}
