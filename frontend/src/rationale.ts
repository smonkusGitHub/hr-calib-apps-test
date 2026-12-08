export const RATIONALE_TEMPLATES = [
  { reason: "Rating standard applied too generously", text: "Adjusted downward following calibration. The evidence supports [rating] when assessed against the agreed standards for the employee's role and level." },
  { reason: "Rating standard applied too strictly", text: "Adjusted upward following calibration. The evidence demonstrates performance consistent with [rating] against the agreed standards for the employee's role and level." },
  { reason: "Inconsistent treatment across comparable roles", text: "Adjusted to apply a consistent standard across comparable roles and levels. The group identified that [specific contribution or outcome] had been assessed differently despite comparable evidence." },
  { reason: "Contribution overlooked or overstated", text: "Adjusted after the group clarified the employee's individual contribution to [outcome]. The initial assessment [understated or overstated] that contribution." },
  { reason: "Too much emphasis on one event or period", text: "Adjusted after reviewing the full assessment period. The initial rating placed disproportionate emphasis on [event or period] compared with the overall evidence." },
  { reason: "Results and behaviours assessed unevenly", text: "Adjusted after reviewing both delivery outcomes and demonstrated behaviours against the agreed criteria. The initial assessment placed disproportionate emphasis on [area]." },
  { reason: "No rating provided", text: "No rating was provided in the extract. Following review of the available evidence, the calibration team assigned [rating]." },
  { reason: "Other", text: "" },
];

export function rationaleAutoText(reason: string, rating: number | null): string {
  const text = RATIONALE_TEMPLATES.find(t => t.reason === reason)?.text || "";
  return rating == null ? text : text.replaceAll("[rating]", `rating ${rating}`);
}
export function isRationaleAutoText(text: string): boolean {
  return RATIONALE_TEMPLATES.some(t => t.text === text || [1,2,3,4,5].some(rating => rationaleAutoText(t.reason, rating) === text));
}
