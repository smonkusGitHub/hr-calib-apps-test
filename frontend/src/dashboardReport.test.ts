import { expect, it } from "vitest";
import { dashboardReportBlocks } from "./dashboardReport";
import { curveReportBlocks } from "./curveReport";
import { MOVEMENT_LABELS } from "./movement";
import type { ReportBlock } from "./reportPdf";
import { employee } from "./testing/employee";

// Fictional people: prior-year scores exercise the half-up rule (3.5 -> 4, 3.49 -> 3).
const people = [
  employee("A", { employee_name: "Ari Sample", rating_overall_current: 4, rating_overall_calibrated: 5, rating_overall_last_year: 3.49, rationale: "Fictional stretch" }),
  employee("B", { employee_name: "Bo Example", rating_overall_current: 4, rating_overall_calibrated: 4, rating_overall_last_year: 3.5 }),
  employee("C", { employee_name: "Cy Fiction", rating_overall_current: 2, rating_overall_calibrated: 1, rating_overall_last_year: 2 }),
  employee("D", { employee_name: "Di Excluded", rating_overall_current: 5, rating_overall_calibrated: 5, review_excluded: true, exclusion_reason: "New in role" }),
  employee("E", { employee_name: "Ed Unrated", rating_overall_current: null, rating_overall_calibrated: null }),
];
const tables = (blocks: ReportBlock[]) => blocks.filter((b): b is Extract<ReportBlock, { kind: "table" }> => b.kind === "table");
const headings = (blocks: ReportBlock[]) => blocks.filter((b) => b.kind === "heading" || b.kind === "subheading").map((b) => (b as { text: string }).text);

it("always contains Overview, Movement and Performers, each starting on its own page", () => {
  const blocks = dashboardReportBlocks({ all: people, grouping: "Department", bars: [{ label: "Finance", people: people.filter((e) => !e.review_excluded) }], chart: null });
  expect(headings(blocks).filter((h) => ["Overview", "Movement", "Performers"].includes(h))).toEqual(["Overview", "Movement", "Performers"]);
  expect(blocks.filter((b) => b.kind === "pageBreak")).toHaveLength(2);
  expect(blocks.some((b) => b.kind === "chart")).toBe(false);                       // no chart image: tables still carry the values
});

it("keeps people excluded from review out of every figure except the no-rating group", () => {
  const blocks = dashboardReportBlocks({ all: people, grouping: "Department", bars: [{ label: "Finance", people: people.filter((e) => !e.review_excluded) }], chart: null });
  const stats = Object.fromEntries((blocks.find((b) => b.kind === "stats") as Extract<ReportBlock, { kind: "stats" }>).items.map((i) => [i.label, i.value]));
  expect(stats).toMatchObject({ "Eligible in scope": "4", "Rated": "3 (75%)", "Excluded from review": "1", "Moderation changes": "2 (1 up, 1 down)", "Changes with a rationale": "1" });
  const distribution = tables(blocks)[0];
  expect(distribution.rows).toEqual([["Finance", "3", "1 (33.3%)", "0 (0%)", "0 (0%)", "1 (33.3%)", "1 (33.3%)"]]);
  const performers = tables(blocks).slice(-2);
  expect(performers[0].rows.map((r) => r[0])).toEqual(["Ari Sample", "Bo Example"]);   // 5 before 4; Di (excluded) never listed
  expect(performers[1].rows.map((r) => r[0])).toEqual(["Cy Fiction"]);
  const noRating = tables(blocks).find((t) => t.columns.includes("Excluded"))!;
  expect(noRating.rows.map((r) => [r[0], r.at(-1)])).toEqual([["Di Excluded", "New in role"], ["Ed Unrated", ""]]);
});

it("groups movement with prior-year categories from the half-up rule", () => {
  const blocks = dashboardReportBlocks({ all: people, grouping: "Department", bars: [], chart: null });
  const summary = tables(blocks).find((t) => t.columns[0] === "Category")!;
  const counts = Object.fromEntries(summary.rows.map((r) => [r[0], r[1]]));
  expect(counts[MOVEMENT_LABELS.noRating]).toBe("2");                                  // Di (excluded) and Ed (unrated)
  // Ari: prior 3.49 -> 3, now 5 (a lift); Bo: prior 3.5 -> 4, now 4 (sustained).
  const priorOf = (name: string) => tables(blocks).flatMap((t) => t.rows).find((r) => r[0] === name)![3];
  expect(priorOf("Ari Sample")).toBe("3");
  expect(priorOf("Bo Example")).toBe("4");
});

it("prints the curve values, target reference and notes exactly as configured", () => {
  const blocks = curveReportBlocks({
    percentage: true, breakdown: "Department: Finance", chart: { image: "data:image/png;base64,x", aspect: 2 },
    stats: [{ label: "Rated in scope", value: "3 of 4", note: "75% of the filtered population has a rating." }],
    series: [{ label: "Calibrated · This year", color: "#090D46", values: [0, 33.33, 0, 33.33, 33.33] },
      { label: "Leader curve · Last year", color: "#00BAB5", values: [0, 50, 50, 0, 0], dashed: true }],
    target: { label: "2026 target", pct: [5, 15, 60, 15, 5], counts: [0, 0, 2, 1, 0] },
  });
  expect(blocks.some((b) => b.kind === "chart")).toBe(true);
  expect((blocks.find((b) => b.kind === "legend") as Extract<ReportBlock, { kind: "legend" }>).items.map((i) => i.label)).toEqual(["Calibrated · This year", "Leader curve · Last year (dotted)"]);
  const [values, target] = tables(blocks);
  expect(values.rows[0]).toEqual(["Calibrated · This year", "0%", "33.3%", "0%", "33.3%", "33.3%"]);
  expect(target.rows).toEqual([["Target share", "5%", "15%", "60%", "15%", "5%"], ["Indicative people", "0", "0", "2", "1", "0"]]);
  expect(blocks.some((b) => b.kind === "paragraph" && b.text.includes("Breakdown: Department: Finance"))).toBe(true);
  const counts = tables(curveReportBlocks({ percentage: false, breakdown: null, chart: null, stats: [], series: [{ label: "Overall", color: "#000", values: [1, 2, null, 0, 3] }], target: null }));
  expect(counts).toHaveLength(1);
  expect(counts[0].rows[0]).toEqual(["Overall", "1", "2", "—", "0", "3"]);
});
