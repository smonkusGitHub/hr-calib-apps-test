import { expect, it } from "vitest";
import { FILTER_FIELDS } from "./constants";
import { directReportColumns, directReportHead, inManagerTeam, isDescendantOf, managerChoices, OUTSIDE_ROOT_GROUP, parentIndex } from "./hierarchy";
import { availableFilters, filterChipLabel, groupCats, groupValue, employeeNames, scoped } from "./selectors";
import { employee } from "./testing/employee";
import type { Employee } from "./types";

// Fictional hierarchy. ROOT (the signed-in manager, whose own record is withheld) -> D1, D2;
// D1 -> L1 -> L2 (two levels below D1); D2 -> L3. OUTSIDE reports elsewhere.
// As the API sends it: ancestor_ids lists only authorised people, so ROOT never appears there.
const person = (id: string, name: string, manager: string | null, managerName: string, ancestors: string[], extra: Partial<Employee> = {}): Employee =>
  employee(id, { employee_name: name, manager_employee_id: manager, reports_to: managerName, ancestor_ids: ancestors, ...extra });
const rows = [
  person("D1", "Dana Direct", "ROOT", "Riley Root", [], { gender: "Female", location: "Melbourne" }),
  person("D2", "Drew Direct", "ROOT", "Riley Root", [], { gender: "Male", location: "Sydney" }),
  person("L1", "Lee Lower", "D1", "Dana Direct", ["D1"], { location: "Melbourne" }),
  person("L2", "Lou Lowest", "L1", "Lee Lower", ["L1", "D1"]),
  person("L3", "Lane Lower", "D2", "Drew Direct", ["D2"]),
  person("OUT", "Olly Outside", "ELSEWHERE", "Ezra Else", []),
];
const index = parentIndex(rows);

it("includes everyone below a manager at every level, using stable IDs, without the manager unless authorised", () => {
  expect(rows.filter((e) => isDescendantOf(e, "D1")).map((e) => e.employee_id)).toEqual(["L1", "L2"]);
  expect(rows.filter((e) => inManagerTeam(e, "D1")).map((e) => e.employee_id)).toEqual(["D1", "L1", "L2"]);
  // The root's own record is withheld from the data, so it can only ever narrow, never add.
  // The withheld root is reached by walking authorised manager links, never from the API's ancestry.
  expect(rows.filter((e) => inManagerTeam(e, "ROOT", index)).map((e) => e.employee_id)).toEqual(["D1", "D2", "L1", "L2", "L3"]);
  expect(rows.filter((e) => inManagerTeam(e, "NOT-AUTHORISED", index))).toEqual([]);
});

it("offers 'Manager plus descendants' choices only from managers above authorised employees", () => {
  expect(managerChoices(rows)).toEqual([
    { v: "D1", l: "Dana Direct" }, { v: "D2", l: "Drew Direct" }, { v: "ELSEWHERE", l: "Ezra Else" },
    { v: "L1", l: "Lee Lower" }, { v: "ROOT", l: "Riley Root" },
  ]);
  const filter = availableFilters(rows).find((f) => f.key === "manager_descendants")!;
  expect(filter.label).toBe("Manager plus descendants");
  expect(filter.options.map((o) => o.v)).toContain("D1");
  const selected = scoped(rows, [{ id: "f", field: "manager_descendants", op: "any", values: ["D1"] }]);
  expect(selected.map((e) => e.employee_id)).toEqual(["D1", "L1", "L2"]);
  expect(scoped(rows, [{ id: "f", field: "manager_descendants", op: "not", values: ["D1"] }]).map((e) => e.employee_id)).toEqual(["D2", "L3", "OUT"]);
  expect(filterChipLabel({ id: "f", field: "manager_descendants", op: "any", values: ["D1"] }, rows)).toBe("Team of : Dana Direct");
});

it("groups each direct report of the root with all their descendants", () => {
  expect(rows.map((e) => directReportHead(e, "ROOT", index))).toEqual(["D1", "D2", "D1", "D1", "D2", null]);
  const names = employeeNames(rows);
  expect(rows.map((e) => groupValue(e, "direct_report", "ROOT", names, index))).toEqual(["Dana Direct", "Drew Direct", "Dana Direct", "Dana Direct", "Drew Direct", OUTSIDE_ROOT_GROUP]);
  expect(groupCats("direct_report", rows, "ROOT")).toEqual(["Dana Direct", "Drew Direct", OUTSIDE_ROOT_GROUP]);
  // A proxied manager deeper in the tree becomes the root: D1's direct report L1 heads L1 and L2.
  expect(rows.filter((e) => isDescendantOf(e, "D1", index)).map((e) => groupValue(e, "direct_report", "D1", names, index))).toEqual(["Lee Lower", "Lee Lower"]);
  // No root (an administrator without an employee mapping who has not chosen one): nothing is guessed.
  expect(groupValue(rows[0], "direct_report", null, names, index)).toBe(OUTSIDE_ROOT_GROUP);
});

it("adds Gender and Location groupings with a clear 'Not supplied' column", () => {
  expect(groupCats("gender", rows)).toEqual(["Female", "Male", "Not supplied"]);
  expect(groupCats("location", rows)).toEqual(["Melbourne", "Sydney", "Not supplied"]);
});

it("orders the filter menu as agreed, then alphabetically, without Dotted line manager or duplicate fields", () => {
  const keys = availableFilters(rows).map((f) => f.key);
  expect(keys.slice(0, 8)).toEqual(["depth", "function", "department", "position_level", "manager_descendants", "reports_to", "location", "rating_overall_current"]);
  const labels = availableFilters(rows).map((f) => f.label);
  expect(labels.slice(0, 8)).toEqual(["Depth from CEO", "Function", "Department", "Position level", "Manager plus descendants", "Manager", "Location", "Overall reviewer rating"]);
  const rest = labels.slice(8);
  expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b)));
  expect(keys).not.toContain("dotted_line_to");
  expect(keys).not.toContain("official_rating_overall");      // same value as the leader-calculated filter
  expect(new Set(labels).size).toBe(labels.length);
  expect(new Set(keys).size).toBe(FILTER_FIELDS.length);
});

it("builds direct-report columns from server grouping, keeping hidden heads and never duplicating anyone", () => {
  // Server grouping as GET /comparison-groups returns it: D1 is hidden in the saved view, so the rows
  // the client holds do not include D1, yet L1 and L2 still belong in D1's column.
  const visible = rows.filter((e) => e.employee_id !== "D1");
  const grouping = {
    groups: [{ head_id: "D1", name: "Dana Direct", hidden: true }, { head_id: "D2", name: "Drew Direct", hidden: false }],
    members: { L1: "D1", L2: "D1", D2: "D2", L3: "D2" },
  };
  const columns = directReportColumns(visible, grouping);
  expect(columns.map((c) => [c.label, c.hidden, c.people.map((e) => e.employee_id)])).toEqual([
    ["Dana Direct", true, ["L1", "L2"]], ["Drew Direct", false, ["D2", "L3"]], [OUTSIDE_ROOT_GROUP, false, ["OUT"]],
  ]);
  const ids = columns.flatMap((c) => c.people.map((e) => e.employee_id));
  expect(new Set(ids).size).toBe(ids.length);
  // Filters narrow the rows; columns left with nobody disappear.
  expect(directReportColumns(visible.filter((e) => e.employee_id === "L3"), grouping).map((c) => c.label)).toEqual(["Drew Direct"]);
});

// Saved view "Luke's team view" (fictional): LUKE -> H1, H2, H3, each with Self hidden; their reports stay.
// As the API sends it: hidden heads' own records are absent, but the real manager IDs remain and
// ancestor_ids continues through the hidden heads to the view's root.
const savedView = [
  person("G1", "Gale One", "H1", "Hana One", ["H1", "LUKE"]),
  person("GG1", "Gus One", "G1", "Gale One", ["G1", "H1", "LUKE"]),
  person("G2", "Gale Two", "H2", "Hana Two", ["H2", "LUKE"]),
  person("G3", "Gale Three", "H3", "Hana Three", ["H3", "LUKE"]),
];
const savedIndex = parentIndex(savedView);

it("keeps descendants under a manager proxy when every direct-report manager has Self hidden", () => {
  // The proxy perspective in App narrows rows with isDescendantOf(row, root, parentIndex(rows)).
  expect(savedView.filter((e) => isDescendantOf(e, "LUKE", savedIndex)).map((e) => e.employee_id)).toEqual(["G1", "GG1", "G2", "G3"]);
  expect(savedView.filter((e) => isDescendantOf(e, "H1", savedIndex)).map((e) => e.employee_id)).toEqual(["G1", "GG1"]);
  expect(directReportHead(savedView[1], "LUKE", savedIndex)).toBe("H1");
});

it("keeps descendants under a 'Manager plus descendants' filter when the managers' own records are hidden", () => {
  const filter = (values: string[], op = "any") => scoped(savedView, [{ id: "f", field: "manager_descendants", op, values }]).map((e) => e.employee_id);
  expect(filter(["LUKE"])).toEqual(["G1", "GG1", "G2", "G3"]);
  expect(filter(["H1"])).toEqual(["G1", "GG1"]);
  expect(filter(["H1"], "not")).toEqual(["G2", "G3"]);
  // Hidden heads remain choosable by their real names, without adding their own records.
  expect(managerChoices(savedView).map((c) => c.l)).toEqual(expect.arrayContaining(["Hana One", "Hana Two", "Hana Three"]));
  expect(savedView.some((e) => ["H1", "H2", "H3", "LUKE"].includes(e.employee_id))).toBe(false);
});

it("drops nobody it should keep and adds nobody: a severed chain (the former API shape) is what emptied the view", () => {
  const severed = savedView.map((e) => ({ ...e, manager_employee_id: e.employee_id === "GG1" ? "G1" : null, ancestor_ids: e.employee_id === "GG1" ? ["G1"] : [] }));
  expect(severed.filter((e) => isDescendantOf(e, "LUKE", parentIndex(severed)))).toEqual([]);
});
