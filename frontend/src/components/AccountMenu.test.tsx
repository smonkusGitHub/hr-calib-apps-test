import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountMenu } from "./AccountMenu";

let container: HTMLDivElement;
let root: Root;
const switchAccount = vi.fn();
beforeEach(async () => {
  switchAccount.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([
    { id: "one", name: "Operations manager", role: "manager", employee_count: 185, reporting_levels: 4 },
    { id: "two", name: "Experience manager", role: "manager", employee_count: 99, reporting_levels: 5 },
  ]))));
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<AccountMenu user={{ id: "one", role: "manager", employee_id: "M" }} name="Operations manager" onSignOut={() => {}} onSwitch={switchAccount} />));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it("shows fresh account scopes and closes before switching to another account", async () => {
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Account menu"]')!.click());
  expect(container.textContent).toContain("185 people · 4 levels");
  expect(container.textContent).toContain("99 people · 5 levels");
  expect(container.textContent).toContain("Employer sign-in is not connected");
  const options = [...container.querySelectorAll<HTMLButtonElement>(".account-option")];
  expect(options[0].disabled).toBe(true);
  await act(async () => options[1].click());
  expect(switchAccount).toHaveBeenCalledWith(expect.objectContaining({ id: "two" }));
  expect(container.querySelector(".account-flyout")).toBeNull();
});

it("supports Escape and returns keyboard focus to the account icon", async () => {
  const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Account menu"]')!;
  await act(async () => trigger.click());
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(container.querySelector(".account-flyout")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
