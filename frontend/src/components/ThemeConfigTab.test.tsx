import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ThemeConfigTabButton, ThemeConfigTabContent } from "./ThemeConfigTab";
import { DEFAULT_THEME, applyTheme } from "../theme";

const api = vi.hoisted(() => vi.fn());
vi.mock("../api", () => ({ apiRequest: api }));

function setup() {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div"); document.body.append(host);
  return { host, root: createRoot(host) };
}

it("shows the Theme & colours tab to administrators and saves through the API", async () => {
  api.mockImplementation(async (_path: string, options?: RequestInit) => new Response(JSON.stringify(options?.method === "PUT" ? { ...JSON.parse(String(options.body)), revision: 1 } : { revision: 0, colors: DEFAULT_THEME })));
  applyTheme(DEFAULT_THEME);
  const { host, root } = setup();
  const onSelect = vi.fn();
  try {
    await act(async () => root.render(<><ThemeConfigTabButton role="administrator" selected={false} onSelect={onSelect} /><ThemeConfigTabContent role="administrator" /></>));
    const tab = [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith("Theme & colours"))!;
    expect(tab).toBeTruthy();
    await act(async () => tab.click());
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith("/settings/theme");
    const input = host.querySelector<HTMLInputElement>('[aria-label="Highlight background"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "#e9f1ff"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Save theme")!.click());
    const put = api.mock.calls.find((c) => c[1]?.method === "PUT")!;
    expect(put[0]).toBe("/settings/theme");
    expect(JSON.parse(String(put[1].body))).toMatchObject({ revision: 0, colors: { changeBackground: "#e9f1ff" } });
    expect(host.textContent).toContain("Theme saved for everyone.");
  } finally { await act(async () => root.unmount()); host.remove(); applyTheme(DEFAULT_THEME); localStorage.clear(); }
});

it("renders nothing for non-administrators", async () => {
  api.mockClear();
  const { host, root } = setup();
  try {
    await act(async () => root.render(<><ThemeConfigTabButton role="manager" selected={false} onSelect={() => {}} /><ThemeConfigTabContent role="hr_partner" /></>));
    expect(host.innerHTML).toBe("");
    expect(api).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
