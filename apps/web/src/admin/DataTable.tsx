import { useId, useMemo, useState, type ReactNode } from 'react';
import { downloadCsv, toCsv } from '../lib/csv';
import { fileStamp } from '../lib/format';
import {
  emptyFilter,
  filterRows,
  sortRows,
  type Column,
  type DateField,
  type FilterState,
  type SortState,
} from '../lib/table';
import { Button, inputClass } from './ui';

export interface DataTableProps<T> {
  /** Used in the CSV file name and the table's accessible name. */
  name: string;
  /** Plural noun for the count, e.g. "rooms". */
  noun: string;
  rows: readonly T[];
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder: string;
  searchText: (row: T) => readonly (string | null)[];
  dateFields: readonly DateField<T>[];
  initialSort: SortState;
  emptyText: string;
  /** Extra controls placed in the toolbar (e.g. a status filter). */
  toolbar?: ReactNode;
}

export function DataTable<T>(props: DataTableProps<T>) {
  const { rows, columns, dateFields } = props;
  const [filter, setFilter] = useState<FilterState>(emptyFilter);
  const [sort, setSort] = useState<SortState>(props.initialSort);
  const ids = useId();

  const visible = useMemo(
    () => sortRows(filterRows(rows, filter, props.searchText, dateFields), columns, sort),
    // searchText is a stable module-level function in every caller
    [rows, filter, sort, columns, dateFields],
  );

  const set = (patch: Partial<FilterState>) => setFilter((f) => ({ ...f, ...patch }));
  const filtered = filter.text !== '' || filter.from !== '' || filter.to !== '';

  const toggleSort = (key: string) =>
    setSort((s) => (s.key === key ? { key, direction: s.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' }));

  const exportCsv = () => {
    downloadCsv(`dice-and-deeds-${props.name}-${fileStamp()}.csv`, toCsv(columns, visible));
  };

  return (
    <section aria-label={props.name}>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-q`} className="text-xs font-medium text-ink-soft">
            Search
          </label>
          <input
            id={`${ids}-q`}
            type="search"
            value={filter.text}
            onChange={(e) => set({ text: e.target.value })}
            placeholder={props.searchPlaceholder}
            className={`${inputClass} w-60`}
          />
        </div>

        {dateFields.length > 0 && (
          <fieldset className="flex items-end gap-2">
            <legend className="sr-only">Date range</legend>
            {dateFields.length > 1 ? (
              <div className="flex flex-col gap-1">
                <label htmlFor={`${ids}-field`} className="text-xs font-medium text-ink-soft">
                  Date
                </label>
                <select
                  id={`${ids}-field`}
                  value={filter.dateField}
                  onChange={(e) => set({ dateField: Number(e.target.value) })}
                  className={inputClass}
                >
                  {dateFields.map((f, i) => (
                    <option key={f.label} value={i}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-from`} className="text-xs font-medium text-ink-soft">
                {dateFields.length === 1 ? `${dateFields[0]?.label} from` : 'From'}
              </label>
              <input id={`${ids}-from`} type="date" value={filter.from} onChange={(e) => set({ from: e.target.value })} className={inputClass} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-to`} className="text-xs font-medium text-ink-soft">
                To
              </label>
              <input id={`${ids}-to`} type="date" value={filter.to} onChange={(e) => set({ to: e.target.value })} className={inputClass} />
            </div>
          </fieldset>
        )}

        {props.toolbar}

        {filtered && (
          <Button onClick={() => setFilter((f) => ({ ...emptyFilter, dateField: f.dateField }))}>Clear filters</Button>
        )}

        <div className="ml-auto flex items-center gap-3">
          <p className="num text-sm text-ink-soft" aria-live="polite">
            {visible.length === rows.length ? `${rows.length} ${props.noun}` : `${visible.length} of ${rows.length} ${props.noun}`}
          </p>
          <Button onClick={exportCsv} disabled={visible.length === 0}>
            <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M8 2v8m0 0 3-3m-3 3L5 7M3 12.5h10" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Export CSV
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{props.name}</caption>
          <thead className="sticky top-0 bg-surface">
            <tr className="border-b border-line">
              {columns.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={`px-4 py-2.5 font-medium whitespace-nowrap text-ink-soft ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={`inline-flex items-center gap-1 rounded hover:text-ink ${active ? 'text-ink' : ''}`}
                    >
                      {c.header}
                      <span aria-hidden className={`text-[10px] ${active ? 'opacity-100' : 'opacity-0'}`}>
                        {sort.direction === 'asc' || !active ? '▲' : '▼'}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={props.rowKey(row)} className="border-b border-line/70 last:border-0 hover:bg-paper/60">
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={`px-4 py-2.5 whitespace-nowrap ${c.align === 'right' ? 'num text-right' : ''}`}
                  >
                    {c.render ? c.render(row) : c.text(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-ink-soft">
            {rows.length === 0 ? props.emptyText : 'Nothing matches these filters. Clear them to see everything.'}
          </p>
        )}
      </div>
    </section>
  );
}
