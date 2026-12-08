import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ActivityList, cellText } from "./ActivityList";
import type { ActivityEntry } from "./ActivityDetails";

// Fictional logged changes.
const entries: ActivityEntry[] = [
  { actor: "Avery Sample", action: "calibration_changed", target: "E1", target_label: "Drew Example", created_at: "2026-11-20T01:00:00Z",
    detail: { employee: "Drew Example", review_year: "2026", role_at_time: "manager", previous_rating: 3, new_rating: 5, reason: "Additional evidence",
      rationale: "Fictional stretch delivery across two quarters", previous_rationale: "Not recorded" } },
  { actor: "Avery Sample", action: "calibration_reversed", target: "E2", target_label: "Eden Sample", created_at: "2026-11-21T01:00:00Z",
    detail: { employee: "Eden Sample", review_year: "2025", role_at_time: "hr_partner", previous_rating: 4, new_rating: 2, reason: "", rationale: "Undo" } },
  { actor: "Pilot administrator", action: "theme_saved", target: "theme", target_label: "Theme & colours", created_at: "2026-11-22T01:00:00Z", detail: {} },
];

let host: HTMLDivElement; let root: Root;
beforeEach(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; localStorage.clear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); });

const render = () => act(async () => root.render(<ActivityList entries={entries} onSelect={vi.fn()} />));
const headers = () => [...host.querySelectorAll("th .activity-sort")].map((b) => b.childNodes[0].textContent);
const tick = (label: string) => act(async () => {
  const box = [...host.querySelectorAll<HTMLLabelElement>(".activity-columns label")].find((l) => l.textContent === label)!.querySelector("input")!;
  box.click();
});
const column = (label: string) => { const i = headers().indexOf(label); return [...host.querySelectorAll("tbody tr")].map((tr) => tr.querySelectorAll("td")[i].textContent); };

it("shows the four standard columns until more detail is chosen", async () => {
  await render();
  expect(headers()).toEqual(["Time", "Account", "Action", "Employee / area"]);
  expect(host.querySelector(".activity-columns summary")!.textContent).toBe("Columns");
  expect([...host.querySelectorAll(".activity-columns label")].map((l) => l.textContent)).toEqual([
    "Review year", "Previous rating", "New rating", "Rating change", "Calibration reason", "Rationale", "Previous rationale", "Role at the time", "Exclusion reason"]);
});

it("adds rationale, rating values and change, reason, year and role columns, with blanks where an entry has none", async () => {
  await render();
  for (const label of ["Rationale", "Previous rating", "New rating", "Rating change", "Calibration reason", "Review year", "Role at the time"]) await tick(label);
  expect(headers()).toEqual(["Time", "Account", "Action", "Employee / area", "Review year", "Previous rating", "New rating", "Rating change", "Calibration reason", "Rationale", "Role at the time"]);
  expect(host.querySelector(".activity-columns summary")!.textContent).toBe("Columns (+7)");
  // Newest first by default: theme change, reversal, rating change.
  expect(column("Rationale")).toEqual(["—", "Undo", "Fictional stretch delivery across two quarters"]);
  expect(column("Rating change")).toEqual(["—", "−2", "+2"]);
  expect(column("Previous rating")).toEqual(["—", "4", "3"]);
  expect(column("Calibration reason")).toEqual(["—", "—", "Additional evidence"]);
  expect(column("Role at the time")).toEqual(["—", "HR partner", "Manager"]);
  expect(column("Review year")).toEqual(["—", "2025", "2026"]);
});

it("remembers the chosen columns for this browser and removes them when unticked", async () => {
  await render();
  await tick("Rationale");
  await act(async () => root.unmount());
  root = createRoot(host);
  await render();
  expect(headers()).toContain("Rationale");
  await tick("Rationale");
  expect(headers()).not.toContain("Rationale");
  expect(JSON.parse(localStorage.getItem("cpaCalibration.activityColumns")!)).toEqual([]);
});

it("sorts and filters on an added column", async () => {
  await render();
  await tick("New rating");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".activity-sort")].find((b) => b.getAttribute("aria-label") === "Sort by New rating")!.click());
  expect(column("New rating")).toEqual(["—", "2", "5"]);
});

it("formats rating changes, missing ratings and unrecorded values", () => {
  const entry = (detail: Record<string, unknown>): ActivityEntry => ({ actor: "A", action: "calibration_changed", target: "E", created_at: "2026-11-20T00:00:00Z", detail });
  expect(cellText(entry({ previous_rating: null, new_rating: 4 }), "rating_change")).toBe("Rating added");
  expect(cellText(entry({ previous_rating: 4, new_rating: null }), "rating_change")).toBe("Rating removed");
  expect(cellText(entry({ previous_rating: 4, new_rating: 4 }), "rating_change")).toBe("No change");
  expect(cellText(entry({ previous_rating: null }), "previous_rating")).toBe("No rating");
  expect(cellText(entry({ previous_rationale: "Not recorded" }), "previous_rationale")).toBe("");
  expect(cellText(entry({ exclusion_reason: "Parental leave" }), "exclusion_reason")).toBe("Parental leave");
});
