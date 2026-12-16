import type { ReactNode } from 'react';

export type SortValue = string | number | boolean | null;

export interface Column<T> {
  key: string;
  header: string;
  /** Value used for sorting. */
  sortValue: (row: T) => SortValue;
  /** Text written to CSV (and shown, unless `render` is given). */
  text: (row: T) => string;
  render?: (row: T) => ReactNode;
  align?: 'left' | 'right';
}

export interface DateField<T> {
  label: string;
  get: (row: T) => string | null;
}

export type SortDirection = 'asc' | 'desc';
export interface SortState {
  key: string;
  direction: SortDirection;
}

export interface FilterState {
  text: string;
  dateField: number;
  /** yyyy-mm-dd from <input type="date">, inclusive, local time. */
  from: string;
  to: string;
}

export const emptyFilter: FilterState = { text: '', dateField: 0, from: '', to: '' };

function compare(a: SortValue, b: SortValue): number {
  // Empty values always sort last, whatever the direction.
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

export function sortRows<T>(rows: readonly T[], columns: readonly Column<T>[], sort: SortState | null): T[] {
  const column = sort ? columns.find((c) => c.key === sort.key) : undefined;
  if (!sort || !column) return [...rows];
  const factor = sort.direction === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((x, y) => {
      const a = column.sortValue(x.row);
      const b = column.sortValue(y.row);
      if (a === null || b === null) return compare(a, b) || x.index - y.index;
      return compare(a, b) * factor || x.index - y.index;
    })
    .map((x) => x.row);
}

function dayStart(value: string): number | null {
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d).getTime();
}

export function filterRows<T>(
  rows: readonly T[],
  filter: FilterState,
  searchText: (row: T) => readonly (string | null)[],
  dateFields: readonly DateField<T>[],
): T[] {
  const needle = filter.text.trim().toLowerCase();
  const from = filter.from ? dayStart(filter.from) : null;
  const toStart = filter.to ? dayStart(filter.to) : null;
  const to = toStart === null ? null : toStart + 24 * 60 * 60 * 1000; // end of that day
  const field = dateFields[filter.dateField];

  return rows.filter((row) => {
    if (needle && !searchText(row).some((v) => v?.toLowerCase().includes(needle))) return false;
    if ((from !== null || to !== null) && field) {
      const iso = field.get(row);
      if (!iso) return false;
      const t = new Date(iso).getTime();
      if (from !== null && t < from) return false;
      if (to !== null && t >= to) return false;
    }
    return true;
  });
}
