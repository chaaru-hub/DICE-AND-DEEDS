import type { Column } from './table';

/**
 * Usernames are typed by players. A cell starting with = + - @ (or a tab /
 * carriage return) would run as a formula in Excel or Sheets, so it is
 * prefixed with an apostrophe.
 */
function neutralise(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function quote(value: string): string {
  const safe = neutralise(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv<T>(columns: readonly Column<T>[], rows: readonly T[]): string {
  const header = columns.map((c) => quote(c.header)).join(',');
  const body = rows.map((row) => columns.map((c) => quote(c.text(row))).join(','));
  return [header, ...body].join('\r\n') + '\r\n';
}

/** Starts a browser download. The BOM makes Excel read UTF-8 names correctly. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
