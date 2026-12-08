import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompanyActivity, CompanyActivityTab } from "./CompanyActivity";

let entries: Record<string, unknown>[] = [];
let failure = "";
let paths: string[] = [];
vi.mock("../api", () => ({ apiRequest: async (path: string) => {
  paths.push(path);
  if (failure) throw new Error(failure);
  return new Response(JSON.stringify(entries));
} }));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  entries = []; failure = ""; paths = [];
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const render = () => act(async () => root.render(<CompanyActivity />));
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!;

it("loads the newest activity from the administrator endpoint and lists who did what", async () => {
  entries = [
    { actor: "Administrator (a1b2c3d4)", actor_id: "u1", action: "import_run_commit", target: "run-1", target_label: "Workforce and PDP data", created_at: "2026-11-03T11:00:00Z", detail: { source: "Workforce and PDP", status: "Committed", review_year: "2025, 2026" } },
    { actor: "Morgan Example", actor_id: "u2", action: "calibration_changed", target: "A", target_label: "Alex Example", created_at: "2026-11-03T10:00:00Z", detail: { previous_rating: 5, new_rating: 3 } },
  ];
  await render();
  expect(paths).toEqual(["/admin/activity?limit=500"]);
  const rows = container.querySelectorAll(".activity-row");
  expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toContain("Administrator (a1b2c3d4)");
  expect(rows[0].textContent).toContain("Extract uploaded");
  expect(rows[1].textContent).toContain("Morgan Example");
  expect(rows[1].textContent).toContain("Rating changed");
  expect(rows[1].textContent).toContain("Alex Example");
  expect(container.textContent).toContain("2 of 2 activities");
});

it("opens details from a row and closes them with Escape", async () => {
  entries = [{ actor: "Morgan Example", action: "calibration_changed", target: "A", target_label: "Alex Example", created_at: "2026-11-03T10:00:00Z", detail: { employee: "Alex Example", previous_rating: 5, new_rating: 3, rationale: "Reviewed against role expectations" } }];
  await render();
  const row = container.querySelector<HTMLElement>(".activity-row")!;
  await act(async () => row.click());
  const dialog = container.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Morgan Example changed Alex Example");
  expect(dialog.textContent).toContain("from 5 to 3");
  expect(dialog.textContent).toContain("Reviewed against role expectations");
  await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("refreshes on demand and shows an empty state", async () => {
  await render();
  expect(container.textContent).toContain("No changes recorded yet.");
  entries = [{ actor: "Morgan Example", action: "invite", target: "u9", target_label: "Manager (u9abcdef)", created_at: "2026-11-03T10:00:00Z", detail: { role: "manager" } }];
  await act(async () => button("Refresh").click());
  expect(paths).toHaveLength(2);
  expect(container.querySelectorAll(".activity-row")).toHaveLength(1);
  expect(container.textContent).toContain("Account invited");
});

it("reports a failed load without listing any entries", async () => {
  failure = "Administrator access required";
  await render();
  expect(container.querySelector('[role="alert"]')!.textContent).toBe("Administrator access required");
  expect(container.querySelectorAll(".activity-row")).toHaveLength(0);
});

it("renders the Configure tab button as a toggle", async () => {
  const onSelect = vi.fn();
  await act(async () => root.render(<CompanyActivityTab selected onSelect={onSelect} />));
  const tab = container.querySelector("button")!;
  expect(tab.textContent).toContain("Activity");
  expect(tab.getAttribute("aria-pressed")).toBe("true");
  await act(async () => tab.click());
  expect(onSelect).toHaveBeenCalledOnce();
});

it("names calibration lock, unlock and account removal entries in Activity", async () => {
  const { activityTitle } = await import("./ActivityDetails");
  expect(["calibration_lock", "calibration_unlock", "remove_account", "default_access"].map(activityTitle))
    .toEqual(["Calibration locked", "Calibration unlocked", "Account record removed", "Default manager access account created"]);
});
