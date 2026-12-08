import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComparisonView } from "./ComparisonView";
import { Ctx, type AppCtx } from "../context";
import { employee } from "../testing/employee";
import { OUTSIDE_ROOT_GROUP, type ComparisonGroups } from "../hierarchy";
import type { Employee } from "../types";

vi.mock("../api", () => ({ apiRequest: async () => new Response("{}") }));

// Fictional peer proxy teams: Manager A leads A1/A2 and Manager B leads B1/B2. H1 (under A) is hidden in
// the saved view, so the client has no H1 record, only H1's report H1z. Nobody's record is duplicated.
const person = (id: string, managerId: string, rating: number | null = 3, patch: Partial<Employee> = {}) =>
  employee(id, { employee_name: `Person ${id}`, short_name: `Person ${id}`, manager_employee_id: managerId, rating_overall_calibrated: rating, ...patch });
const rows = [
  person("A1", "MA", 4), person("A1x", "A1", 3), person("A1y", "A1x", 2),
  person("A2", "MA", 3),
  person("B1", "MB", 5), person("B1x", "B1", 4),
  person("B2", "MB", 3, { department: "People" }),
  person("H1z", "H1", 4),
];
const grouping: ComparisonGroups = {
  groups: [
    { head_id: "A1", name: "Person A1", hidden: false }, { head_id: "A2", name: "Person A2", hidden: false },
    { head_id: "B1", name: "Person B1", hidden: false }, { head_id: "B2", name: "Person B2", hidden: false },
    { head_id: "H1", name: "Hidden Head", hidden: true },
  ],
  members: { A1: "A1", A1x: "A1", A1y: "A1", A2: "A2", B1: "B1", B1x: "B1", B2: "B2", H1z: "H1" },
};

let host: HTMLDivElement; let root: Root;
beforeEach(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

function context(patch: Partial<AppCtx> = {}) {
  return { employees: rows, scoped: rows, group: "direct_report", hierarchyRoot: "MA", comparisonGroups: grouping, search: "", cell: null, setCell: vi.fn(), setGroup: vi.fn(),
    dropTarget: null, setDropTarget: vi.fn(), dragId: { current: null }, select: vi.fn(), showDefTip: vi.fn(), showPersonTip: vi.fn(), hideTip: vi.fn(), setRating: vi.fn(), ...patch } as unknown as AppCtx;
}
const render = (patch: Partial<AppCtx> = {}) => act(async () => root.render(<Ctx.Provider value={context(patch)}><ComparisonView /></Ctx.Provider>));
const columns = () => [...host.querySelectorAll('[data-testid="comparison-column"]')];
const heading = (column: Element) => column.querySelector("span")!.textContent;
const column = (name: string) => columns().find((c) => heading(c) === name)!;

it("has no Comparison-only manager selection and combines peer proxy managers' direct reports", async () => {
  await render();
  expect(host.querySelector('[aria-label="Hierarchy root"]')).toBeNull();
  expect(host.textContent).not.toContain("Choose a manager");
  expect(columns().map(heading)).toEqual(["Person A1", "Person A2", "Person B1", "Person B2", "Hidden Head"]);
  expect(host.textContent).not.toContain(OUTSIDE_ROOT_GROUP);
});

it("puts every descendant at any depth in their direct report's column, each pill once", async () => {
  await render();
  expect(column("Person A1").textContent).toContain("3 eligible rated");          // A1, A1x and A1y (two levels down)
  expect(column("Person B1").textContent).toContain("2 eligible rated");
  for (const e of rows) expect(host.querySelectorAll(`#emp-card-${e.employee_id}`)).toHaveLength(1);
  expect(host.querySelectorAll(".person-pill")).toHaveLength(rows.length);
});

it("keeps a hidden direct report's named column with only their descendants' pills and figures", async () => {
  await render();
  const hidden = column("Hidden Head");
  expect(hidden.textContent).toContain("Own record hidden in this view");
  expect(hidden.textContent).toContain("1 eligible rated · 0 excluded · avg 4.00");  // H1z only; H1's own values are absent
  expect(host.querySelector("#emp-card-H1")).toBeNull();
  expect(host.querySelector("#emp-card-H1z")).not.toBeNull();
});

it("lets existing filters decide which columns appear", async () => {
  const filtered = rows.filter((e) => e.department === "People");
  await render({ scoped: filtered });
  expect(columns().map(heading)).toEqual(["Person B2"]);
});

it("falls back to the client hierarchy only while server grouping is unavailable", async () => {
  await render({ comparisonGroups: null });
  expect(columns().map(heading)).toContain("Person A1");
  expect(columns().map(heading)).toContain(OUTSIDE_ROOT_GROUP);                     // the fallback cannot see team B
});
