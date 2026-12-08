import { expect, it } from "vitest";
import { csvFileText } from "./csvFiles";

it("keeps a source BOM and Unicode narrative intact through JSON upload", async () => {
  const bytes = new Uint8Array([239, 187, 191, ...new TextEncoder().encode('First Name,Comment\r\nAmy,"Café – review"\r\n')]);
  const text = await csvFileText({ arrayBuffer: async () => bytes.buffer });
  const transported = JSON.parse(JSON.stringify({ csv: text })).csv;
  expect(Array.from(new TextEncoder().encode(transported))).toEqual(Array.from(bytes));
});

it("rejects malformed UTF-8 instead of replacing source characters", async () => {
  await expect(csvFileText({ arrayBuffer: async () => new Uint8Array([255]).buffer })).rejects.toThrow("CSV files must use UTF-8 encoding");
});
