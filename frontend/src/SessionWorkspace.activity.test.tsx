import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionWorkspace } from "./SessionWorkspace";
import type { CurrentUser } from "./AuthGate";

vi.mock("./App", () => ({ default: ({ panel, onConfigure }: { panel: React.ReactNode; onConfigure?: () => void }) =>
  <>{onConfigure ? <button onClick={onConfigure}>Configure</button> : null}{panel}</> }));
vi.mock("./components/ExtractLoader", () => ({ ExtractLoader: () => <p>Extract loader</p> }));
vi.mock("./components/ExtractDataViewer", () => ({ ExtractDataViewer: () => <p>Extract viewer</p> }));
vi.mock("./components/CategoryBandSettings", () => ({ CategoryBandSettings: () => <p>Category bands</p> }));
vi.mock("./components/ContentEditor", () => ({ ContentEditor: () => <p>Content editor</p> }));
let paths: string[] = [];
vi.mock("./api", () => ({ apiRequest: async (path: string) => {
  paths.push(path);
  if (path === "/sessions") return new Response("[]");
  if (path === "/teams") return new Response("[]");
  if (path === "/review-cycles") return new Response(JSON.stringify({ active_cycle_id: null, revision: 0, cycles: [] }));
  if (path.startsWith("/admin/activity")) return new Response(JSON.stringify([
    { actor: "Morgan Example", action: "invite", target: "u9", target_label: "Manager (u9abcdef)", created_at: "2026-11-03T10:00:00Z", detail: { role: "manager" } }]));
  throw new Error(`Unexpected path ${path}`);
} }));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  paths = [];
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const mount = (user: CurrentUser) => act(async () => root.render(<SessionWorkspace user={user} name="Account" onSignOut={() => {}} />));
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(label));

it("shows Activity in company-mode Configure for administrators", async () => {
  await mount({ id: "admin", role: "administrator", employee_id: null });
  await act(async () => button("Configure")!.click());
  expect(button("Data")).toBeTruthy();
  expect(paths.some((p) => p.startsWith("/admin/activity"))).toBe(false);
  await act(async () => button("Activity")!.click());
  expect(paths).toContain("/admin/activity?limit=500");
  expect(container.querySelector(".activity-row")!.textContent).toContain("Morgan Example");
  expect(container.textContent).not.toContain("Extract loader");
  await act(async () => button("Data")!.click());
  expect(container.textContent).toContain("Extract loader");
});

it("gives managers and HR partners no Configure page, so no Activity tab or request", async () => {
  for (const role of ["manager", "hr_partner"] as const) {
    await mount({ id: role, role, employee_id: "M" });
    expect(button("Configure")).toBeUndefined();
    expect(button("Activity")).toBeUndefined();
    await act(async () => root.render(<></>));
  }
  expect(paths.some((p) => p.startsWith("/admin/activity"))).toBe(false);
});
