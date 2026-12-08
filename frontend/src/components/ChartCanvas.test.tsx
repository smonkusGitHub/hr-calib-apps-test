import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChartConfiguration } from "chart.js";
import { ChartCanvas } from "./ChartCanvas";

const state = vi.hoisted(() => ({ charts: [] as any[] }));
vi.mock("chart.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("chart.js")>();
  class Chart {
    static register() {}
    static defaults = { font: {}, plugins: { tooltip: {} } };
    data: any; options: any; config: any;
    resize = vi.fn(); update = vi.fn(); destroy = vi.fn();
    constructor(_canvas: unknown, config: any) {
      this.config = config; this.data = config.data; this.options = config.options;
      // Simulate Chart.js modifying nested option objects.
      config.options.scales.y.grid.color = "mutated by chart";
      state.charts.push(this);
    }
  }
  return { ...actual, Chart };
});
let container: HTMLDivElement, root: Root, resize: () => void;
let width = 700, height = 300;
const callback = (v: unknown) => `${v}%`;
const config = (values = [10, 60, 30]): ChartConfiguration => ({ type: "line",
  data: { labels: ["1", "2", "3"], datasets: [{ label: "Calibrated", data: values }] },
  options: { scales: { y: { grid: { color: "original" }, ticks: { callback } } } },
});
beforeEach(() => {
  state.charts = []; width = 700; height = 300;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
  vi.stubGlobal("ResizeObserver", class { constructor(fn: () => void) { resize = fn; } observe() {} disconnect() {} });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps the first filtered chart visible and redraws updated data and callbacks without shared mutation", async () => {
  const initial = config();
  await act(async () => root.render(<ChartCanvas config={initial} />));
  const chart = state.charts[0];
  expect((initial.options!.scales!.y as any).grid.color).toBe("original");
  const filtered = config([0, 20, 80]);
  await act(async () => root.render(<ChartCanvas config={filtered} />));
  expect(state.charts).toHaveLength(1);
  expect(chart.destroy).not.toHaveBeenCalled();
  expect(chart.data.datasets[0].data).toEqual([0, 20, 80]);
  expect(chart.options.scales.y.ticks.callback).toBe(callback);
  expect(chart.options.responsive).toBe(false);
  expect(chart.resize).toHaveBeenLastCalledWith(700, 300);
  expect(chart.update).toHaveBeenLastCalledWith("none");
});

it("recovers after a collapsed host and redraws when the filter ribbon changes available height", async () => {
  await act(async () => root.render(<ChartCanvas config={config()} />));
  const chart = state.charts[0];
  height = 0; resize(); await new Promise(resolve => requestAnimationFrame(resolve));
  expect(chart.destroy).not.toHaveBeenCalled();
  height = 240; resize(); await new Promise(resolve => requestAnimationFrame(resolve));
  expect(chart.resize).toHaveBeenLastCalledWith(700, 240);
  expect(chart.update).toHaveBeenLastCalledWith("none");
  await act(async () => root.render(<ChartCanvas config={null} />));
  expect(chart.destroy).toHaveBeenCalledOnce();
});
