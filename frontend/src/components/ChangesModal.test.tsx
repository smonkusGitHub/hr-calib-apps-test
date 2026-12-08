import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Ctx, type AppCtx } from "../context";
import { employee } from "../testing/employee";
import { ChangesModal } from "./Modals";

// Fictional moderated employees: decimal raw scores with float tails, and one with no scores at all.
const rows = [
  employee("E1", { employee_name: "Zoë Fictional", rating_overall_current: 3, rating_overall_calibrated: 4, calculated_self_rating: 3.7333333333333334, calculated_rating: 3.8, official_rating_overall: 3.8, rationale: "Strong, \"stretch\" delivery" }),
  employee("E2", { employee_name: "Ola Example", rating_overall_current: null, rating_overall_calibrated: 2, calculated_self_rating: null, calculated_rating: null }),
  employee("E3", { employee_name: "Ari Sample", rating_overall_current: 2, rating_overall_calibrated: 3, calculated_self_rating: 4.5, calculated_rating: 2.0000000000000004 }),
];
let container: HTMLDivElement; let root: Root; let blobs: Blob[];
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  blobs = [];
  vi.stubGlobal("URL", { ...URL, createObjectURL: (b: Blob) => { blobs.push(b); return "blob:fictional"; }, revokeObjectURL: () => undefined });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** jsdom's Blob has no arrayBuffer(); FileReader reads the exact bytes a browser would download. */
function readBytes(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result as ArrayBuffer); r.onerror = reject; r.readAsArrayBuffer(blob); });
}

async function render() {
  const context = { changesOpen: true, setChangesOpen: vi.fn(), scoped: rows, search: "", select: vi.fn(), setDrawerOpen: vi.fn() } as unknown as AppCtx;
  await act(async () => root.render(<Ctx.Provider value={context}><ChangesModal /></Ctx.Provider>));
}

const headers = () => [...container.querySelectorAll("th")].map((th) => th.textContent!.replace(/[▲▼]/g, "").trim()).filter(Boolean);
const cellsOf = (name: string) => [...[...container.querySelectorAll("tr.changes-row")].find((tr) => tr.textContent!.includes(name))!.querySelectorAll("td")].map((td) => td.textContent);
const names = () => [...container.querySelectorAll("tr.changes-row")].map((tr) => tr.querySelector("td")!.textContent);

it("shows the raw Overall self rating, then Calculated leader rating, immediately before Original", async () => {
  await render();
  const h = headers();
  expect(h.indexOf("Calculated leader rating")).toBe(h.indexOf("Overall self rating") + 1);
  expect(h.indexOf("Original")).toBe(h.indexOf("Calculated leader rating") + 1);
  const zoe = cellsOf("Zoë Fictional");
  const self = cellsOf("Zoë Fictional").indexOf("3.73");
  expect(zoe.slice(self, self + 4)).toEqual(["3.73", "3.8", "3", "4"]);       // self, leader, Original, New
  expect(container.textContent).not.toMatch(/Performing|Advancing|Role modelling/);   // no description or category
  expect(cellsOf("Ari Sample").slice(self, self + 2)).toEqual(["4.5", "2"]);  // 4.5 is not rounded to 5; float tail removed
  expect(cellsOf("Ola Example").slice(self, self + 2)).toEqual(["—", "—"]);   // missing stays missing
});

it("sorts both score columns numerically with missing scores last in either direction", async () => {
  await render();
  const click = (label: string) => act(async () => [...container.querySelectorAll("th")].find((th) => th.textContent!.startsWith(label))!.click());
  await click("Calculated leader rating");
  expect(names()).toEqual(["Ari Sample", "Zoë Fictional", "Ola Example"]);
  await click("Calculated leader rating");
  expect(names()).toEqual(["Zoë Fictional", "Ari Sample", "Ola Example"]);
  await click("Overall self rating");
  expect(names()).toEqual(["Zoë Fictional", "Ari Sample", "Ola Example"]);
});

it("exports an Excel-safe UTF-8 CSV with numeric self and leader scores before Original and empty cells for missing scores", async () => {
  await render();
  await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Export CSV"))!.click());
  const bytes = new Uint8Array(await readBytes(blobs[0]));
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);              // BOM: Excel reads UTF-8, so no "â€”"
  const text = new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, "");
  const [header, ...lines] = text.trimEnd().split("\r\n");
  const columns = header.split(",").map((c) => c.replace(/"/g, ""));
  expect(columns.indexOf("Calculated leader rating")).toBe(columns.indexOf("Overall self rating") + 1);
  expect(columns.indexOf("Original rating")).toBe(columns.indexOf("Calculated leader rating") + 1);
  expect(text).toContain('"Zoë Fictional"');
  expect(text).toContain('"3.73","3.8","3","4"');
  expect(text).toContain('"4.5","2","2","3"');
  expect(text).not.toMatch(/3\.733|0000000|Performing|Advancing/);
  expect(text).toContain('"Strong, ""stretch"" delivery"');
  const missing = lines.find((l) => l.includes("Ola Example"))!;
  expect(missing).toContain('"","","—","2"');                                // empty scores; Original keeps its dash
  expect(text).not.toContain("â€”");
});
