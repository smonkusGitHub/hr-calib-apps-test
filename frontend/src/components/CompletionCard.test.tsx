import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { completionPct, completionSummary, REVIEW_EXCLUSION_FALLBACK } from "../selectors";
import { employee } from "../testing/employee";
import { CompletionCard } from "./CompletionCard";

// Fictional scoped population (all in the selected review year, view and filters):
const rows = [
  employee("V1", { calculated_self_rating: 3.4, rating_overall_current: 3, rating_overall_calibrated: 3 }),   // valid, not moderated
  employee("V2", { calculated_self_rating: 4.1, rating_overall_current: 3, rating_overall_calibrated: 4 }),   // moderated up
  employee("NS", { calculated_self_rating: null, rating_overall_current: 2, rating_overall_calibrated: 2 }),  // no self rating
  employee("MO", { calculated_self_rating: 3, rating_overall_current: null, rating_overall_calibrated: null }),  // missing overall
  employee("NH", { review_excluded: true, exclusion_reason: "New hire", calculated_self_rating: null, rating_overall_current: null, rating_overall_calibrated: null }),  // excluded AND missing
  employee("LO", { review_excluded: true, exclusion_reason: "LOA", calculated_self_rating: 3, rating_overall_current: 4, rating_overall_calibrated: 4 }),  // excluded with a rating
  employee("XX", { review_excluded: true, exclusion_reason: "", rating_overall_current: 3, rating_overall_calibrated: 3 }),  // excluded, no reason recorded
  employee("RM", { calculated_self_rating: 2, rating_overall_current: null, rating_overall_calibrated: 3 }),  // rated during moderation
  employee("CL", { calculated_self_rating: 2, rating_overall_current: 3, rating_overall_calibrated: null }),  // cleared to Missing data in moderation
];
const ids = (people: { employee_id: string }[]) => people.map((e) => e.employee_id);

it("counts completion against everyone in scope and reconciles included plus excluded to the total", () => {
  const s = completionSummary(rows);
  expect(s.total).toHaveLength(9);
  expect(ids(s.selfComplete)).toEqual(["V1", "V2", "MO", "LO", "RM", "CL"]);          // calculated weighted self rating
  expect(ids(s.officialComplete)).toEqual(["V1", "V2", "NS", "LO", "XX", "CL"]);      // original overall, moderated or not
  expect(ids(s.included)).toEqual(["V1", "V2", "NS", "RM"]);                          // same rule as the chart (calibrated rating)
  expect(s.included.length + s.excluded.length).toBe(s.total.length);
  expect(new Set(ids(s.excluded)).size).toBe(s.excluded.length);                      // nobody counted twice
});

it("keeps a valid unmoderated appraisal complete and in the distribution", () => {
  const s = completionSummary([rows[0]]);
  expect(ids(s.officialComplete)).toEqual(["V1"]);
  expect(ids(s.included)).toEqual(["V1"]);
  expect(s.excluded).toEqual([]);
});

it("gives review exclusion precedence over a missing rating, grouped by reason, and keeps missing as missing", () => {
  const s = completionSummary(rows);
  expect(s.excludedByReason.map((r) => [r.reason, ids(r.people)])).toEqual([
    [REVIEW_EXCLUSION_FALLBACK, ["XX"]], ["LOA", ["LO"]], ["New hire", ["NH"]],
  ]);
  expect(ids(s.excludedMissingRating)).toEqual(["MO", "CL"]);                          // NH is counted under New hire only
  expect(ids(s.reviewExcludedAlsoMissing)).toEqual(["NH"]);
  expect(ids(s.officialNotIncluded)).toEqual(["LO", "XX", "CL"]);
  expect(ids(s.includedWithoutOfficial)).toEqual(["RM"]);
  expect(completionPct(6, 9)).toBe(66.7);
  expect(completionPct(0, 0)).toBeNull();                                             // no denominator: no percentage
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("labels the denominator and figures, keeps name lists collapsed, and renders each person with the given employee row", async () => {
  const opened = vi.fn();
  const renderPerson = (e: { employee_id: string; employee_name: string }) => <button type="button" onClick={() => opened(e.employee_id)}>{e.employee_name} {e.employee_id}</button>;
  await act(async () => root.render(<CompletionCard rows={rows} reviewYear="2026" renderPerson={renderPerson} />));
  const card = host.querySelector('[aria-label="PDP completion status"]')!;
  expect(host.querySelector('[data-testid="completion-denominator"]')!.textContent).toContain("Of 9 employees in this view for 2026");
  expect(card.textContent).toContain("Self rating complete");
  expect(card.textContent).toContain("Calculated weighted self rating");
  expect(card.textContent).toContain("6 of 9 (66.7%)");
  expect(card.textContent).toContain("Official overall rating complete");
  expect(card.textContent).toContain("Review exclusion: New hire");
  expect(card.textContent).toContain("Each person is counted once: review exclusion first, then missing rating. 1 excluded from review also have no rating.");
  expect(card.textContent).toContain("In the distribution + excluded = 9 of 9.");
  expect(card.textContent).toContain("Rated during moderation");
  expect(host.querySelectorAll(".completion-names")).toHaveLength(0);                 // collapsed initially
  const toggle = [...host.querySelectorAll<HTMLButtonElement>(".completion-toggle")].find((b) => b.textContent?.includes("with a missing rating"))!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  await act(async () => toggle.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const names = host.querySelector('[aria-label="People with a missing rating"]')!;
  expect([...names.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Employee CL CL", "Employee MO MO"]);
  await act(async () => names.querySelector("button")!.click());
  expect(opened).toHaveBeenCalledWith("CL");
});
