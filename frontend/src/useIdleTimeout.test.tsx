import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IdleGuard } from "./IdleGuard";

let container: HTMLDivElement;
let root: Root;
let onTimeout: ReturnType<typeof vi.fn>;

async function advance(ms: number) {
  await act(async () => { vi.advanceTimersByTime(ms); });
}
const dialog = () => container.querySelector("[role=alertdialog]");

beforeEach(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  onTimeout = vi.fn();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<IdleGuard minutes={5} onTimeout={onTimeout} />));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });

it("shows a countdown 60 seconds before the limit and times out once", async () => {
  await advance(4 * 60_000 - 2_000);
  expect(dialog()).toBeNull();
  await advance(3_000);
  expect(dialog()?.textContent).toMatch(/signed out in \d+ seconds/);
  await advance(60_000);
  expect(onTimeout).toHaveBeenCalledTimes(1);
  await advance(60_000);
  expect(onTimeout).toHaveBeenCalledTimes(1);
});

it.each([
  ["pointer", () => new Event("pointerdown")],
  ["keyboard", () => new KeyboardEvent("keydown", { key: "a" })],
  ["touch", () => new Event("touchstart")],
])("%s input resets the idle clock before the warning", async (_name, make) => {
  await advance(3 * 60_000);
  await act(async () => { window.dispatchEvent(make()); });
  await advance(3 * 60_000);
  expect(dialog()).toBeNull();
  expect(onTimeout).not.toHaveBeenCalled();
});

it("ignores stray input once the warning shows; only Stay signed in resets", async () => {
  await advance(4 * 60_000 + 10_000);
  expect(dialog()).toBeTruthy();
  await act(async () => { window.dispatchEvent(new Event("pointerdown")); });
  expect(dialog()).toBeTruthy();
  await act(async () => {
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Stay signed in")!.click();
  });
  expect(dialog()).toBeNull();
  // 3 of 5 minutes since Stay: the clock restarted (4 would land exactly on the 60 s warning).
  await advance(3 * 60_000);
  expect(dialog()).toBeNull();
  expect(onTimeout).not.toHaveBeenCalled();
});

it("treats a tab that wakes after the limit as expired instead of active", async () => {
  // Simulate a sleeping laptop: the clock jumps but no interval tick ran.
  vi.setSystemTime(Date.now() + 10 * 60_000);
  await act(async () => {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(onTimeout).toHaveBeenCalledTimes(1);
});
