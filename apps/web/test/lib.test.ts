import { describe, expect, it } from 'vitest';
import { toCsv } from '../src/lib/csv';
import { formatDuration, formatPercent } from '../src/lib/format';
import { filterRows, sortRows, type Column, type DateField } from '../src/lib/table';

describe('formatDuration', () => {
  it.each([
    [0, '00:00:00'],
    [59, '00:00:59'],
    [61, '00:01:01'],
    [3600, '01:00:00'],
    [2400.9, '00:40:00'],
    [111_909, '31:05:09'],
  ])('%s seconds is %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });

  it('is empty for missing values and never negative', () => {
    expect(formatDuration(null)).toBe('');
    expect(formatDuration(-5)).toBe('00:00:00');
  });

  it('formats win rate as a percentage', () => {
    expect(formatPercent(0.6667)).toBe('66.7%');
    expect(formatPercent(null)).toBe('');
  });
});

interface Row {
  name: string;
  seconds: number | null;
  at: string | null;
}
const columns: Column<Row>[] = [
  { key: 'name', header: 'Name', sortValue: (r) => r.name, text: (r) => r.name },
  { key: 'seconds', header: 'Play time', sortValue: (r) => r.seconds, text: (r) => formatDuration(r.seconds) },
];
const rows: Row[] = [
  { name: 'bob', seconds: 300, at: '2026-12-10T12:00:00' },
  { name: 'alice', seconds: null, at: null },
  { name: 'Carol', seconds: 50, at: '2026-12-14T23:59:00' },
];

describe('sortRows', () => {
  it('sorts text case-insensitively both ways', () => {
    expect(sortRows(rows, columns, { key: 'name', direction: 'asc' }).map((r) => r.name)).toEqual(['alice', 'bob', 'Carol']);
    expect(sortRows(rows, columns, { key: 'name', direction: 'desc' }).map((r) => r.name)).toEqual(['Carol', 'bob', 'alice']);
  });

  it('keeps empty values last in either direction', () => {
    expect(sortRows(rows, columns, { key: 'seconds', direction: 'asc' }).map((r) => r.name)).toEqual(['Carol', 'bob', 'alice']);
    expect(sortRows(rows, columns, { key: 'seconds', direction: 'desc' }).map((r) => r.name)).toEqual(['bob', 'Carol', 'alice']);
  });
});

describe('filterRows', () => {
  const dates: DateField<Row>[] = [{ label: 'At', get: (r) => r.at }];
  const search = (r: Row) => [r.name];

  it('matches usernames case-insensitively', () => {
    expect(filterRows(rows, { text: 'CAR', dateField: 0, from: '', to: '' }, search, dates).map((r) => r.name)).toEqual(['Carol']);
  });

  it('treats the date range as whole local days, inclusive', () => {
    const f = (from: string, to: string) => filterRows(rows, { text: '', dateField: 0, from, to }, search, dates).map((r) => r.name);
    expect(f('2026-12-14', '2026-12-14')).toEqual(['Carol']);
    expect(f('2026-12-11', '')).toEqual(['Carol']);
    expect(f('', '2026-12-10')).toEqual(['bob']);
    // Rows without the date drop out once a range is set.
    expect(f('2026-01-01', '2026-12-31')).not.toContain('alice');
  });
});

describe('toCsv', () => {
  it('writes a header, quotes awkward values and uses hh:mm:ss', () => {
    const csv = toCsv(columns, [
      { name: 'Smith, "J"', seconds: 3725, at: null },
      { name: 'plain', seconds: null, at: null },
    ]);
    expect(csv).toBe('Name,Play time\r\n"Smith, ""J""",01:02:05\r\nplain,\r\n');
  });

  it('defuses spreadsheet formulas in player-chosen text', () => {
    const csv = toCsv(columns, [{ name: '=HYPERLINK("x")', seconds: 1, at: null }, { name: '@cmd', seconds: 1, at: null }]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`'@cmd`);
  });
});
