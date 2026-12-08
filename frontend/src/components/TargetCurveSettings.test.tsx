import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TargetCurveSettings } from "./TargetCurveSettings";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../api", () => ({ apiRequest: request }));
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  request.mockReset(); request.mockResolvedValue(new Response("{}"));
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function change(index: number, value: string) {
  const input = container.querySelectorAll("input")[index];
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
it("saves the selected review only and blocks invalid totals", async () => {
  const saved = vi.fn(async () => {});
  await act(async () => root.render(<TargetCurveSettings cycle={{ id: "year26", name: "2026", previous_cycle_id: null, locked: false }} onSaved={saved} />));
  expect(container.querySelectorAll("input").length).toBe(5);
  await change(0, "2");
  expect(container.querySelector<HTMLButtonElement>("button.primary")!.disabled).toBe(true);
  expect(container.textContent).toContain("must equal 100%");
  await change(1, "8"); await change(2, "70");
  await act(async () => container.querySelector<HTMLButtonElement>("button.primary")!.click());
  expect(request).toHaveBeenCalledWith("/review-cycles/year26", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ target_distribution: [2, 8, 70, 15, 5] }) }));
  expect(saved).toHaveBeenCalledOnce(); expect(container.textContent).toContain("Target curve saved for 2026");
});

it("keeps a locked review read only", async () => {
  await act(async () => root.render(<TargetCurveSettings cycle={{ id: "year25", name: "2025", previous_cycle_id: null, locked: true, target_distribution: [2, 8, 70, 15, 5] }} onSaved={async () => {}} />));
  expect([...container.querySelectorAll("input")].every((input) => input.disabled)).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button.primary")!.disabled).toBe(true);
  expect(request).not.toHaveBeenCalled();
});
