/**
 * CSV for Excel: UTF-8 with a byte-order mark, so Excel does not read UTF-8 as Windows-1252
 * (which turned "—" into "â€”" and broke accented names and comments), CRLF line endings, every
 * field quoted, and spreadsheet formula prefixes neutralised so imported text can never run as a formula.
 */
export const CSV_BOM = "﻿";

export function csvField(value: unknown): string {
  const text = value == null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function csvText(rows: unknown[][]): string {
  return CSV_BOM + rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

export function downloadCsv(fileName: string, rows: unknown[][]): void {
  const url = URL.createObjectURL(new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = fileName; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
