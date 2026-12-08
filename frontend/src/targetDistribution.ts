/** Largest remainders keep indicative whole-person targets equal to the rated population. */
export function targetCounts(weights: number[], population: number): number[] {
  const exact = weights.map((weight) => population * weight / 100);
  const counts = exact.map(Math.floor);
  const order = exact.map((value, index) => ({ index, remainder: value - counts[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  const remaining = population - counts.reduce((sum, count) => sum + count, 0);
  for (let index = 0; index < remaining; index++) counts[order[index].index]++;
  return counts;
}
