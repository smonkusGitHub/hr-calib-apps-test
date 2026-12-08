import { expect, it } from "vitest";
import { formatScore2dp, lyDist, trendParts, scoreBandDistribution, availableCurveBreakdowns, ratingCategory, ratingDescription, priorRating, selfRating, selfRatingLastYear, formatRatingDelta, formatWeightPercent, movementValue, NO_CHANGE_TOOLTIP } from "./selectors";
import type { Employee } from "./types";

it("does not invent a movement or dilute a distribution for employees without history", () => {
  expect(trendParts(null, 4).d).toBeNull();
  expect(trendParts(3, 4).d).toBe(1);   // round(current) − round(prior)
  const rows = [{ rating_overall_last_year: 4 }, { rating_overall_last_year: null }] as Employee[];
  expect(lyDist(rows)).toEqual([0, 0, 0, 100, 0]);
});
import { scaleOf } from "./selectors";
it("keeps decimal scores as recorded, described and coloured by their rating category", () => {
  const score = scaleOf(3.49);
  expect(score.v).toBe(3.49);
  expect(score.label).toBe("3.49 – Performing");
  expect(score.color).toBe(scaleOf(3).color);
  expect(scaleOf(3.5)).toMatchObject({ v: 3.5, label: "3.5 – Advancing", color: scaleOf(4).color });
  expect(scaleOf(3.8)).toMatchObject({ v: 3.8, label: "3.8 – Advancing", color: scaleOf(4).color });
  expect(scaleOf(4).label).toBe("Advancing");
  expect(JSON.stringify([scaleOf(3.5), scaleOf(3.8), scaleOf(2.1)])).not.toMatch(/source score/i);
});

it("describes scores with the shared category rule (half-up at .5, clamped to 1-5)", () => {
  // Agreed bands: 1 < 1.5; 2 = 1.5-2.4; 3 = 2.5-3.4; 4 = 3.5-4.4; 5 >= 4.5. The exact value is compared.
  expect([1.49, 1.5, 2.4, 2.5, 3.4, 3.5, 4.4, 4.5, 3.73, 3.49, 2.45, 3.4999999, 0, 0.5, 1, 5, 4.99].map(ratingCategory))
    .toEqual([1, 2, 2, 3, 3, 4, 4, 5, 4, 3, 2, 3, 1, 1, 1, 5, 5]);
  expect(4.1 - 0.6).toBe(3.4999999999999996);
  expect(ratingCategory(4.1 - 0.6)).toBe(4);                       // float noise never drops 3.5 to 3
  expect(ratingCategory(1.1 * 3 + 0.2)).toBe(4);                   // 3.5000000000000004
  expect(ratingDescription(3.8)).toBe("3.8 – Advancing");
  expect(ratingDescription(3.73)).toBe("3.73 – Advancing");
  expect(ratingDescription(3.49)).toBe("3.49 – Performing");
  expect(ratingDescription(4.5)).toBe("4.5 – Role modelling");
  expect(ratingDescription(2.1)).toBe("2.1 – Varying");
  expect(ratingDescription(4)).toBe("4 – Advancing");
  expect(ratingDescription(null)).toBeNull();
  // Prior-year category: the server's value wins; otherwise the same rule applies to the raw score.
  expect(priorRating({ rating_overall_last_year: 3.49 })).toBe(3);
  expect(priorRating({ rating_overall_last_year: 3.5 })).toBe(4);
  expect(priorRating({ rating_overall_last_year: 3.73, rating_last_year_category: 3 })).toBe(3);
  expect(lyDist([{ rating_overall_last_year: 3.5 }, { rating_overall_last_year: 3.49 }] as Employee[])).toEqual([0, 0, 50, 50, 0]);
});


it("groups weighted decimals only for chart display and excludes missing or invalid scores", () => {
  const scores = [1.49, 1.5, 3.49, 3.5, 4.5, null, undefined, NaN, 0, 6];
  expect(scoreBandDistribution(scores)).toEqual([20,20,20,20,20]);   // 1.49->1, 1.5->2, 3.49->3, 3.5->4, 4.5->5
  expect(scores[2]).toBe(3.49);
  expect(scoreBandDistribution([4.4, 4.45])).toEqual([0,0,0,100,0]);  // below 4.5 stays 4
  expect(scoreBandDistribution([null, undefined])).toEqual([0,0,0,0,0]);
});


it("offers only grouped curve dimensions, excluding identities, dates and numeric rating fields", () => {
  const rows = [{employee_id:"A",employee_name:"Person A",department:"Finance",position_level:"D",tenure_band:"2–5 years",start_date:"2020-01-01",calculated_rating:3.5,age:35,profile_fields:{first_name:"Person",last_name:"A"}}] as Employee[];
  const fields = availableCurveBreakdowns(rows);
  expect(fields.map(f => f.key)).toEqual(expect.arrayContaining(["department","position_level","tenure"]));
  expect(fields.map(f => f.key)).not.toEqual(expect.arrayContaining(["employee_id","first_name","last_name","start_date","age","calculated_rating"]));
  expect(fields.every(f => ["department","function","team","location","position_level","depth","gender","employment_category","employment_status","tenure","age_band"].includes(f.key))).toBe(true);
  expect(fields.find(f => f.key === "tenure")?.label).toBe("Tenure band");
});


it("groups the dashboard by each employee's reporting manager", async () => {
  const {cats,dimVal}=await import('./selectors');
  const rows=[{reports_to:'Leader A'},{reports_to:'Leader A'},{reports_to:'Leader B'}] as Employee[];
  expect(cats('Manager',rows)).toEqual(['Leader A','Leader B']);
  expect(dimVal(rows[0],'Manager')).toBe('Leader A');
});


it("rolls descendants into one manager branch, uses unfiltered ancestry and excludes people above or outside that level", async () => {
  const {managerBranchGroups}=await import('./selectors');
  const rows=[
    {employee_id:'CEO',employee_name:'Head',depth:0,ancestor_ids:[]},
    {employee_id:'A',employee_name:'Leader',depth:1,ancestor_ids:['CEO']},
    {employee_id:'B',employee_name:'Leader',depth:1,ancestor_ids:['CEO']},
    {employee_id:'C',employee_name:'Mid manager',depth:2,ancestor_ids:['A','CEO']},
    {employee_id:'D',employee_name:'Deep employee',depth:3,ancestor_ids:['C','A','CEO']},
    {employee_id:'E',employee_name:'Other employee',depth:2,ancestor_ids:['B','CEO']},
    {employee_id:'F',employee_name:'Unmatched',depth:2,ancestor_ids:[]},
  ] as Employee[];
  const groups=managerBranchGroups(rows,rows,1);
  expect(groups.find(g=>g.key==='A')!.people.map(e=>e.employee_id)).toEqual(['C','D']);
  expect(groups.find(g=>g.key==='A')!.label).toBe('Leader (A)');
  expect(groups.find(g=>g.key==='B')!.people.map(e=>e.employee_id)).toEqual(['E']);
  expect(groups.flatMap(g=>g.people).map(e=>e.employee_id)).toEqual(['C','D','E']);
  expect(new Set(groups.flatMap(g=>g.people.map(e=>e.employee_id))).size).toBe(3);
  expect(managerBranchGroups(rows,[rows[4]],1)[0].key).toBe('A');
  expect(managerBranchGroups(rows,[rows[4]],2)[0].key).toBe('C');
});

it("categorises weighted self ratings half-up at .5, preferring the server's exact category", () => {
  expect([3.49, 3.5, 3.79, 3.8, 2.5, 4.5, 3.4999999999999996].map(ratingCategory)).toEqual([3, 4, 4, 4, 3, 5, 4]);
  expect(ratingCategory(null)).toBeNull();
  // Server-rounded value wins; the raw average is only a fallback for older payloads.
  expect(selfRating({ self_rating_rounded: 3, calculated_self_rating: 3.49, self_rating_overall: 3.49 })).toBe(3);
  expect(selfRating({ calculated_self_rating: 3.5, self_rating_overall: null })).toBe(4);
  expect(selfRating({ calculated_self_rating: 3.49, self_rating_overall: null })).toBe(3);
  expect(selfRating({ calculated_self_rating: 3.8, self_rating_overall: null })).toBe(4);
  expect(selfRating({ calculated_self_rating: null, self_rating_overall: null })).toBeNull();
  expect(selfRatingLastYear({ self_rating_last_year_rounded: 4, self_rating_last_year: 3.8 })).toBe(4);
  expect(selfRatingLastYear({ self_rating_last_year: 3.49 })).toBe(3);
});

it("movement = category(current) − category(prior), each final rating categorised half-up at .5, as whole numbers", () => {
  // The testers' worked examples.
  expect(trendParts(4, 5)).toMatchObject({ d: 1, trend: "▲ 1", varLabel: "+1" });
  expect(trendParts(3, 2)).toMatchObject({ d: -1, trend: "▼ 1", varLabel: "-1" });
  expect(trendParts(3.58, 4.6)).toMatchObject({ d: 1, trend: "▲ 1" });            // 4 − 3
  // Same rounded rating: a compact blue "=" badge; "No change" stays as the tooltip and accessible label.
  expect(trendParts(3.2, 2.8)).toMatchObject({ d: 0, trend: "=", ariaLabel: "No change", varLabel: "No change", varColor: "#0A5CC7", varBg: "#E7F0FB", tooltip: NO_CHANGE_TOOLTIP });
  expect(trendParts(4, 5).ariaLabel).toBe("Up 1");
  expect(trendParts(3, 1).ariaLabel).toBe("Down 2");
  expect(NO_CHANGE_TOOLTIP).toContain("No change");
  // Each rating is categorised separately before subtracting (half-up at .5).
  expect(movementValue(3.49, 3.5)).toBe(1);      // 4 − 3
  expect(movementValue(2.5, 2.49)).toBe(-1);     // 2 − 3
  expect(movementValue(3.5, 3.73)).toBe(0);      // 4 − 4
  // Always whole numbers: no decimals or float tails.
  for (const [ly, cy] of [[3.3, 4], [4.1, 4], [1.25, 4.75], [3.58, 4.6]]) expect(Number.isInteger(trendParts(ly, cy).d)).toBe(true);
  // Missing ratings stay missing.
  expect(movementValue(null, 3)).toBeNull();
  expect(movementValue(3, null)).toBeNull();
  expect(trendParts(null, 4)).toMatchObject({ d: null, trend: "–", varLabel: "new" });
  expect(formatRatingDelta(1.0000000000000002)).toBe("1");
});

it("formats goal weights already converted by the server using the recorded unit, without multiplying again", () => {
  // The server stores fraction 0.125 as 12.5 and fraction 0.25 as 25; percent 12.5 stays 12.5.
  expect(formatWeightPercent(12.5)).toBe("12.5%");
  expect(formatWeightPercent(25)).toBe("25%");
  expect(formatWeightPercent(0)).toBe("0%");
  // Float tails from the conversion are not shown.
  expect(formatWeightPercent(0.1 * 3 * 100)).toBe("30%");
  expect(formatWeightPercent(12.500000000001)).toBe("12.5%");
  // A value is shown as stored: no guessing that a small number was meant as a fraction.
  expect(formatWeightPercent(0.5)).toBe("0.5%");
  expect(formatWeightPercent(null)).toBeNull();
  expect(formatWeightPercent(undefined)).toBeNull();
});

it("formats raw scores to at most 2 decimal places without float tails, never as a category", () => {
  expect([3.7333333333333334, 3.8, 3.80, 4, 4.5, 2.0000000000000004, 1.005, 3.499, 0].map(formatScore2dp))
    .toEqual(["3.73", "3.8", "3.8", "4", "4.5", "2", "1.01", "3.5", "0"]);
});

it("offers All / OLT / Not OLT through the standard OLT filter field, which only narrows the authorised rows", async () => {
  const { employee } = await import("./testing/employee");
  const { scoped: scopeRows, availableFilters, filterChipLabel } = await import("./selectors");
  const rows = [employee("O1", { olt: true }), employee("N1", { olt: false }), employee("N2")];     // N2: older payload without the field
  expect(availableFilters(rows).find((f) => f.key === "olt")!.options).toEqual([{ v: "OLT", l: "OLT" }, { v: "Not OLT", l: "Not OLT" }]);
  expect(availableFilters([employee("N3")]).find((f) => f.key === "olt")!.options.map((o) => o.v)).toEqual(["OLT", "Not OLT"]);   // both offered even when nobody is OLT
  const kept = [{ id: "d", field: "department", op: "any" as const, values: ["Finance"] }];
  const oltRow = (op: "any" | "not", values: string[]) => ({ id: "o", field: "olt", op, values });
  // All: no OLT filter row (or both values), so everyone authorised remains.
  expect(scopeRows(rows, []).map((e) => e.employee_id)).toEqual(["O1", "N1", "N2"]);
  expect(scopeRows(rows, [oltRow("any", ["OLT", "Not OLT"])]).map((e) => e.employee_id)).toEqual(["O1", "N1", "N2"]);
  // OLT and Not OLT, including the "is not" condition, and combined with other filters (AND).
  expect(scopeRows(rows, [oltRow("any", ["OLT"])]).map((e) => e.employee_id)).toEqual(["O1"]);
  expect(scopeRows(rows, [oltRow("any", ["Not OLT"])]).map((e) => e.employee_id)).toEqual(["N1", "N2"]);
  expect(scopeRows(rows, [oltRow("not", ["OLT"])]).map((e) => e.employee_id)).toEqual(["N1", "N2"]);
  const finance = rows.map((e) => ({ ...e, department: e.employee_id === "N2" ? "People" : "Finance" }));
  expect(scopeRows(finance, [...kept, oltRow("any", ["Not OLT"])]).map((e) => e.employee_id)).toEqual(["N1"]);
  // The standard active-filter chip names the value.
  expect(filterChipLabel(oltRow("any", ["OLT"]), rows)).toContain("OLT");
  expect(filterChipLabel(oltRow("any", ["Not OLT"]), rows)).toContain("Not OLT");
});
