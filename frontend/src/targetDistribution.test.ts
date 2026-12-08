import { expect, it } from "vitest";
import { targetCounts } from "./targetDistribution";

it("scales year weights to whole people without changing the rated total", () => {
  expect(targetCounts([2, 8, 70, 15, 5], 600)).toEqual([12, 48, 420, 90, 30]);
  expect(targetCounts([2, 8, 70, 15, 5], 541)).toEqual([11, 43, 379, 81, 27]);
  expect(targetCounts([2, 8, 70, 15, 5], 0)).toEqual([0, 0, 0, 0, 0]);
  expect(targetCounts([25, 75], 2)).toEqual([1, 1]);
});
