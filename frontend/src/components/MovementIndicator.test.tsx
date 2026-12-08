import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { trendParts, NO_CHANGE_TOOLTIP } from "../selectors";
import { MovementIndicator } from "./MovementIndicator";

let container: HTMLDivElement; let root: Root;
beforeEach(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
const render = async (ly: number | null, cy: number | null) => { await act(async () => root.render(<MovementIndicator movement={trendParts(ly, cy)} />)); return container.firstElementChild as HTMLElement; };

it("shows a compact blue = badge for no change, keeping 'No change' as the tooltip and accessible label", async () => {
  const badge = await render(3.2, 2.8);
  expect(badge.textContent).toBe("=");
  expect(badge.textContent).not.toContain("No change");
  expect(badge.className).toBe("movement-no-change");
  expect(badge.getAttribute("aria-label")).toBe("No change");
  expect(badge.getAttribute("role")).toBe("img");
  expect(badge.title).toBe(NO_CHANGE_TOOLTIP);
  expect(badge.title.startsWith("No change")).toBe(true);
  expect(badge.style.color).toBe("rgb(10, 92, 199)");
  expect(badge.style.background).toContain("rgb(231, 240, 251)");
});

it("keeps the up and down movement indicators unchanged", async () => {
  const up = await render(3, 5);
  expect(up.textContent).toBe("▲ 2"); expect(up.getAttribute("aria-label")).toBe("Up 2");
  expect(up.className).toBe(""); expect(up.style.color).toBe("rgb(0, 129, 126)");
  const down = await render(4, 3);
  expect(down.textContent).toBe("▼ 1"); expect(down.getAttribute("aria-label")).toBe("Down 1");
  expect(down.style.color).toBe("rgb(196, 112, 0)");
  const missing = await render(null, 4);
  expect(missing.textContent).toBe("–"); expect(missing.getAttribute("aria-label")).toBe("No prior-year rating");
});
