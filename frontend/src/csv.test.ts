import { expect, it } from "vitest";
import { CSV_BOM, csvField, csvText } from "./csv";

it("starts with a UTF-8 byte-order mark so Excel never shows a missing rating as 'â€”'", () => {
  const text = csvText([["Employee", "Original rating"], ["Zoë Fictional", "—"]]);
  expect(text.startsWith(CSV_BOM)).toBe(true);
  const bytes = new TextEncoder().encode(text);
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  // The em dash and international names survive as real UTF-8, never pre-mangled text.
  expect(text).toContain('"—"');
  expect(text).toContain('"Zoë Fictional"');
  expect(text).not.toContain("â€”");
  expect(new TextDecoder("utf-8").decode(bytes)).toContain("—");
});

it("quotes every field, uses CRLF rows, and keeps commas, quotes and line breaks inside comments", () => {
  expect(csvText([["a", 'Said "hi", then left\nNext line']])).toBe(`${CSV_BOM}"a","Said ""hi"", then left\nNext line"\r\n`);
  expect(csvField(null)).toBe('""');
  expect(csvField(3.8)).toBe('"3.8"');
});

it("neutralises spreadsheet formulas in imported text", () => {
  for (const value of ["=HYPERLINK(1)", "+1", "-1+1", "@SUM(A1)", "\tcmd"]) expect(csvField(value).startsWith(`"'`)).toBe(true);
  expect(csvField("Normal comment")).toBe('"Normal comment"');
});
