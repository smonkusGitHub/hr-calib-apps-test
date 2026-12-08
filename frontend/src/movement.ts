export type Movement =
  | "breakthrough"
  | "emerging"
  | "fallingStar"
  | "liftedToPerforming"
  | "performing"
  | "sustainedHigh"
  | "naturalRegression"
  | "sustainedUnderperformer"
  | "declined";

export const MOVEMENT_FLAT_BAND = 5;

/** Display order for Movement chart, legend chips, and About guidance. */
export const MOVEMENT_ORDER: Movement[] = [
  "sustainedHigh",
  "emerging",
  "breakthrough",
  "naturalRegression",
  "performing",
  "liftedToPerforming",
  "fallingStar",
  "declined",
  "sustainedUnderperformer",
];

export const MOVEMENT_LABELS: Record<Movement | "noRating", string> = {
  noRating: "No Rating",
  sustainedHigh: "Sustained high performer",
  emerging: "Emerging performer",
  breakthrough: "Breakthrough performer",
  naturalRegression: "Natural regression",
  performing: "Consistently performing",
  liftedToPerforming: "Lifted to performing",
  fallingStar: "Falling Star",
  declined: "Underperforming",
  sustainedUnderperformer: "Sustained underperformer",
};

export const MOVEMENT_COLORS: Record<Movement | "noRating", string> = {
  noRating: "#74859B",
  sustainedHigh: "#712B90",
  emerging: "#00817E",
  breakthrough: "#4D9A62",
  naturalRegression: "#4C7FD6",
  performing: "#7B868C",
  liftedToPerforming: "#00BAB5",
  fallingStar: "#B84F66",
  declined: "#C47000",
  sustainedUnderperformer: "#F59419",
};

export const MOVEMENT_DEFS: Record<Movement | "noRating", string> = {
  noRating: "People excluded from this review, including new hires, leave of absence or other reasons, and people without a current rating. They are counted separately from rated movement categories.",
  sustainedHigh:
    "People who maintained or increased a high rating: 4→4, 4→5 or 5→5. Sustaining this level deserves recognition. A drop from 5→4 remains Natural regression.",
  emerging:
    "People who moved from performing (3) last year to advancing (4) or role modelling (5) this year; also people rated 4 or 5 this year with no prior rating. Without history, this reflects their current performance rather than a confirmed improvement.",
  breakthrough:
    "People who moved from a rating of 1 or 2 last year straight to advancing (4) or role modelling (5) this year: a significant lift from below expectations to high performance.",
  naturalRegression:
    "People whose rating dropped but remained at performing (3) or above. A step down from 5→4 or 4→3 is natural regression, not underperforming.",
  performing:
    "People rated performing this year who maintained that rating, or have no prior rating. Without history, this reflects the current rating rather than confirmed consistency across years.",
  liftedToPerforming:
    "People who moved from a rating of 1 or 2 last year to performing (3) this year — a meaningful lift into the expected band, tracked separately from broader emerging movement.",
  fallingStar:
    "People whose overall rating fell from advancing or role modelling (4 or 5) last year to 2 or below this year. Review the change and supporting evidence as a distinct fall from high performance.",
  declined:
    "People whose rating dropped below performing, plus people rated 1 or 2 this year with no prior rating. Falling Stars and sustained underperformers are tracked separately. Without history, a decline is not assumed.",
  sustainedUnderperformer:
    "People rated below performing (1 or 2) in both this year and last year — including moves between 1 and 2. Sustained attention and support are needed.",
};

export function isNaturalRegression(ly: number | null, cy: number | null): boolean {
  return cy != null && ly != null && ly > cy && cy >= 3;
}

export function isEmergingPerformer(ly: number | null, cy: number | null): boolean {
  return cy != null && ly != null && ly >= 3 && ly < 4 && cy >= 4;
}

export function isSustainedHighPerformer(ly: number | null, cy: number | null): boolean {
  return cy != null && ly != null && ly >= 4 && cy >= ly;
}

export function isLiftedToPerforming(ly: number | null, cy: number | null): boolean {
  return cy != null && ly != null && ly >= 1 && ly <= 2 && cy === 3;
}

export function isSustainedUnderperformer(ly: number | null, cy: number | null): boolean {
  return cy != null && ly != null && ly < 3 && cy < 3;
}

export function classifyMovement(ly: number | null, cy: number | null): Movement | null {
  if (cy == null) return null;
  if (ly == null) return cy >= 4 ? "emerging" : cy >= 3 ? "performing" : "declined";
  if (ly >= 4 && cy <= 2) return "fallingStar";
  if (isLiftedToPerforming(ly, cy)) return "liftedToPerforming";
  if (ly < 3 && cy >= 4) return "breakthrough";
  if (isSustainedUnderperformer(ly, cy)) return "sustainedUnderperformer";
  if (isEmergingPerformer(ly, cy)) return "emerging";
  if (isSustainedHighPerformer(ly, cy)) return "sustainedHigh";
  if (cy >= ly) return "performing";
  if (isNaturalRegression(ly, cy)) return "naturalRegression";
  return "declined";
}

export function summarizeMovement(pairs: { ly: number | null; cy: number | null; excluded?: boolean }[]) {
  const counts = {breakthrough:0,emerging:0,liftedToPerforming:0,performing:0,sustainedHigh:0,naturalRegression:0,sustainedUnderperformer:0,fallingStar:0,declined:0};
  let rated=0, compared=0, upward=0, downward=0, noRating=0;
  for (const p of pairs) {
    if (p.excluded || p.cy == null) {noRating++;continue;}
    const category=classifyMovement(p.ly,p.cy)!;
    rated++; counts[category]++;
    if (p.ly != null) {
      compared++;
      if (category === "emerging" || category === "breakthrough" || category === "liftedToPerforming" || (category === "sustainedHigh" && p.cy > p.ly)) upward++;
      if (category === "declined" || category === "fallingStar") downward++;
    }
  }
  const pct = (n:number) => rated ? Math.round(n*1000/rated)/10 : 0;
  const balance = compared ? (upward-downward)*100/compared : 0;
  const verdict: "Improved"|"Flat"|"Declined"|"No data" = !compared ? "No data" : balance >= MOVEMENT_FLAT_BAND ? "Improved" : balance <= -MOVEMENT_FLAT_BAND ? "Declined" : "Flat";
  return {rated,compared,noRating,total:pairs.length,counts,pct:Object.fromEntries(Object.entries(counts).map(([key,value])=>[key,pct(value)])) as Record<Movement,number>,verdict};
}
