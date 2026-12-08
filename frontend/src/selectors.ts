import { FILTER_FIELDS, PRIORITY_FILTERS, SCALE } from "./constants";
import { directReportGroupLabel, inManagerTeam, managerChoices, OUTSIDE_ROOT_GROUP, parentIndex, type ParentIndex } from "./hierarchy";
import type { Dim, Employee, FilterRow, GroupField } from "./types";

export function prop(e: Employee): number | null {
  return e.rating_overall_calibrated;
}

export function orig(e: Employee): number | null {
  return e.rating_overall_current;
}

export function employeeFilterValue(e: Employee, field: string): string | null {
  if (field === "function") return e.function || null;
  if (field === "team") return e.team || null;
  if (field === "location") return e.location || null;
  if (field === "employment_category") return e.employment_category || null;
  if (field === "department") return e.department;
  if (field === "depth") return e.depth_label;
  if (field === "gender") return e.gender;
  if (field === "position_level") return e.position_level;
  if (field === "reports_to") return e.reports_to;
  if (field === "employment_status") return e.employment_status;
  if (field === "tenure") return e.tenure_band;
  if (field === "email") return e.email || e.workforce_details?.email || null;
  if (field in (e.profile_fields || {})) return e.profile_fields?.[field] || null;
  if (field === "review_excluded") return e.review_excluded ? "Excluded" : "Included";
  if (field === "olt") return e.olt ? OLT_LABEL : NOT_OLT_LABEL;
  // One leader-calculated filter: imports carry the same score in both fields.
  if (field === "calculated_rating") { const v = e.calculated_rating ?? e.official_rating_overall; return v == null ? null : String(v); }
  if (field in e) { const value = e[field as keyof Employee]; return value == null ? null : String(value); }
  return null;
}

export function matchFilter(e: Employee, f: FilterRow, index?: ParentIndex): boolean {
  if (!f.field) return true;
  if (f.field === "manager_descendants") {
    if (!f.values.length) return true;
    const hit = f.values.some((managerId) => inManagerTeam(e, managerId, index));
    return f.op === "not" ? !hit : hit;
  }
  const value = employeeFilterValue(e, f.field) || "";
  if (f.op === "blank") return !value;
  if (f.op === "present") return !!value;
  if (!f.values.length) return true;
  if (f.op === "contains") return value.toLocaleLowerCase().includes(f.values[0].toLocaleLowerCase());
  if (["gte", "lte", "between"].includes(f.op)) {
    if (!value) return false;
    const date = f.field.endsWith("_date");
    const parsed = date ? value : Number(value);
    const low = date ? f.values[0] : Number(f.values[0]);
    const high = date ? f.values[1] : Number(f.values[1]);
    return f.op === "gte" ? parsed >= low : f.op === "lte" ? parsed <= low : parsed >= low && parsed <= high;
  }
  const hit = f.values.includes(employeeFilterValue(e, f.field) || "");
  return f.op === "not" ? !hit : hit;
}

export function scoped(rows: Employee[], filters: FilterRow[]): Employee[] {
  const index = filters.some((f) => f.field === "manager_descendants") ? parentIndex(rows) : undefined;
  return rows.filter((e) => filters.every((f) => matchFilter(e, f, index)));
}

export function matchesSearch(e: Employee, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  const text = `${e.employee_name} ${e.employee_id} ${e.position_id || ""} ${e.position_title} ${e.department} ${e.reports_to}`.toLowerCase();
  return q.split(/\s+/).every(word => text.includes(word));
}

export function dimVal(e: Employee, dim: Dim): string {
  const additional: Partial<Record<Dim,string>> = {"Manager":"reports_to", "Function":"function", "Team":"team", "Location":"location", "Position level":"position_level", "Employment category":"employment_category", "Age band":"age_band"};
  if (additional[dim]) return employeeFilterValue(e,additional[dim]!) || "Not supplied";
  if (dim === "Department") return e.department;
  if (dim === "Gender") return e.gender || "Not supplied";
  if (dim === "Role type") return e.employment_status;
  if (dim === "Tenure") return e.tenure_band;
  return `Depth ${e.depth_label}`;
}

export function cats(dim: Dim, rows: Employee[]): string[] {
  return [...new Set(rows.map((e) => dimVal(e, dim)))].sort();
}

export const GROUP_OPTIONS: { value: GroupField; label: string }[] = [
  { value: "reports_to", label: "Group by manager" },
  { value: "direct_report", label: "Group by direct report and descendants" },
  { value: "department", label: "Group by department" },
  { value: "position_level", label: "Group by pay level" },
  { value: "gender", label: "Group by gender" },
  { value: "location", label: "Group by location" },
];

/** Names by employee ID for group labels: authorised employees plus their managers' names from the data. */
export function employeeNames(rows: Employee[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const e of rows) if (e.manager_employee_id) names.set(e.manager_employee_id, e.reports_to);
  for (const e of rows) names.set(e.employee_id, e.employee_name);
  return names;
}

/** The comparison column an employee belongs to. Direct-report groups use stable IDs under the root. */
export function groupValue(e: Employee, group: GroupField, root: string | null = null, names: Map<string, string> = new Map(), index?: ParentIndex): string {
  if (group === "direct_report") return directReportGroupLabel(e, root, names, index);
  if (group === "gender") return e.gender || "Not supplied";
  if (group === "location") return e.location || "Not supplied";
  return e[group];
}

export function groupCats(group: GroupField, rows: Employee[], root: string | null = null): string[] {
  const names = employeeNames(rows);
  const index = parentIndex(rows);
  const labels = [...new Set(rows.map((e) => groupValue(e, group, root, names, index)))].sort((a, b) => a.localeCompare(b));
  // Keep the catch-all columns last.
  return [...labels.filter((l) => l !== OUTSIDE_ROOT_GROUP && l !== "Not supplied"), ...labels.filter((l) => l === "Not supplied"), ...labels.filter((l) => l === OUTSIDE_ROOT_GROUP)];
}

/** Filter menu: the agreed priority order first, then every other filter alphabetically by label. */
export function orderFilterFields<T extends { key: string; label: string }>(fields: T[]): T[] {
  const rank = (key: string) => { const i = (PRIORITY_FILTERS as readonly string[]).indexOf(key); return i < 0 ? PRIORITY_FILTERS.length : i; };
  return [...fields].sort((a, b) => rank(a.key) - rank(b.key) || (rank(a.key) === PRIORITY_FILTERS.length ? a.label.localeCompare(b.label) : 0));
}

export function availableFilters(rows: Employee[]) {
  return orderFilterFields(FILTER_FIELDS.map((field) => ({ ...field, options: field.key === "manager_descendants" ? managerChoices(rows)
    : field.key === "olt" ? [{ v: OLT_LABEL, l: OLT_LABEL }, { v: NOT_OLT_LABEL, l: NOT_OLT_LABEL }] : [...new Set(rows
    .map((e) => employeeFilterValue(e, field.key)).filter((v): v is string => v !== null && v !== ""))]
    .sort().map((v) => ({ v, l: v })) })));
}

export const OLT_LABEL = "OLT";
export const NOT_OLT_LABEL = "Not OLT";

export function avgOf(set: Employee[]): number | null {
  const r = set.filter((e) => !e.review_excluded && prop(e) != null);
  if (!r.length) return null;
  return r.reduce((a, e) => a + (prop(e) as number), 0) / r.length;
}

export function pctDist(set: Employee[]): number[] {
  const r = set.filter((e) => !e.review_excluded && prop(e) != null);
  const n = r.length || 1;
  return SCALE.map((s) => Math.round((r.filter((e) => prop(e) === s.v).length * 1000) / n) / 10);
}

export function origDist(set: Employee[]): number[] {
  const r = set.filter((e) => !e.review_excluded && orig(e) != null);
  const n = r.length || 1;
  return SCALE.map((s) => Math.round((r.filter((e) => orig(e) === s.v).length * 1000) / n) / 10);
}

export function lyDist(set: Employee[]): number[] {
  set = set.filter(e => !e.review_excluded);
  const n = set.filter((e) => e.rating_overall_last_year != null).length || 1;
  return SCALE.map((s) => Math.round((set.filter((e) => priorRating(e) === s.v).length * 1000) / n) / 10);
}

export function filterChipLabel(f: FilterRow, rows?: Employee[]): string {
  const base = FILTER_FIELDS.find((x) => x.key === f.field);
  const spec = base && f.field === "manager_descendants" && rows ? { ...base, options: managerChoices(rows) } : base;
  const name = spec ? spec.short : f.field;
  const vals = f.values
    .map((v) => {
      const o = spec?.options.find((x) => x.v === v);
      return o ? o.l : v;
    })
    .join(", ");
  const operators = { any: ":", not: "is not", contains: "contains", blank: "is blank", present: "is not blank", gte: ">=", lte: "<=", between: "between" };
  return `${name} ${operators[f.op]} ${["blank", "present"].includes(f.op) ? "" : vals}`.trim();
}

export function scaleOf(rating: number | null) {
  return rating
    ? Number.isInteger(rating) && SCALE[rating - 1] ? SCALE[rating - 1]
      // Decimal scores keep their own value; colour and description come from their rating category.
      : SCALE[(ratingCategory(rating) ?? 0) - 1] ? { ...SCALE[ratingCategory(rating)! - 1], label: ratingDescription(rating)!, v: rating }
      : { color: "#536785", ink: "#ffffff", soft: "#EDF1F7", label: `Score ${formatScore(rating)}`, v: rating }
    : { color: "#7B868C", ink: "#ffffff", soft: "#F1F3F4", label: "Missing data", v: 0 };
}

/** Shared rating-category rule for decimal scores (prior-year ratings, weighted self ratings, chart bands):
 * half-up at .5 on the exact score, clamped to 1-5. 1 = below 1.5, 2 = 1.5 to below 2.5, 3 = 2.5 to below 3.5,
 * 4 = 3.5 to below 4.5, 5 = 4.5 and above (3.73 -> 4, 3.49 -> 3, 2.45 -> 2, 4.50 -> 5, 0.5 -> 1).
 * Mirrors backend/app/rating_rules.py. Raw scores are never changed; snapping to 9 decimal places absorbs
 * float error such as 3.4999999999999996. Whole numbers (the current official rating) are returned unchanged. */
export function ratingCategory(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const snapped = Math.round(Math.min(6, Math.max(0, value)) * 1e9) / 1e9;
  return Math.min(5, Math.max(1, Math.floor(snapped + 0.5)));
}

/** A score as recorded, without float tails: 3.8, 3.73, 4. */
export function formatScore(value: number): string {
  return String(Number(value.toFixed(4)));
}

/** A raw score to at most 2 decimal places, half up, without float tails or trailing zeros:
 * 3.7333333333333334 -> "3.73", 3.80 -> "3.8", 4.0 -> "4", 1.005 -> "1.01". Display only; never a category. */
export function formatScore2dp(value: number): string {
  return String(Math.round(Number((value * 100).toFixed(6))) / 100);
}

/** Score with its derived description, e.g. "3.5 – Advancing", "3.49 – Performing", "4 – Advancing". */
export function ratingDescription(value: number | null | undefined): string | null {
  const category = ratingCategory(value);
  if (value == null || category == null) return null;
  const label = SCALE[category - 1]?.label;
  return label ? `${formatScore(value)} – ${label}` : formatScore(value);
}

/** Prior-year rating category (server value when available); the raw score stays in rating_overall_last_year. */
export function priorRating(e: Pick<Employee, "rating_overall_last_year"> & { rating_last_year_category?: number | null }): number | null {
  return e.rating_last_year_category ?? ratingCategory(e.rating_overall_last_year);
}

/** Self rating used across the interface: the server's category when available, never the raw decimal. */
export function selfRating(e: Pick<Employee, "self_rating_rounded" | "calculated_self_rating" | "self_rating_overall">): number | null {
  return e.self_rating_rounded ?? ratingCategory(e.calculated_self_rating ?? e.self_rating_overall);
}

export function selfRatingLastYear(e: Pick<Employee, "self_rating_last_year_rounded" | "self_rating_last_year">): number | null {
  return e.self_rating_last_year_rounded ?? ratingCategory(e.self_rating_last_year);
}

/** Rating difference without float tails: whole ratings give whole numbers (e.g. 1, not 0.9999999). */
export function formatRatingDelta(d: number): string {
  return String(Number(d.toFixed(2)));
}

/** Goal weight as a percentage. The server already converts each goal's source weight using the
 * weight unit recorded at import (fraction 0.125 → 12.5, percent 12.5 → 12.5), so this only formats:
 * it never multiplies again and never guesses a unit from the number's size. */
export function formatWeightPercent(weight: number | null | undefined): string | null {
  return weight == null || !Number.isFinite(weight) ? null : `${Number(weight.toFixed(4))}%`;
}

/** Movement shown on pills: category(current-year rating) − category(prior-year rating), each final
 * rating categorised separately with the shared half-up rating rule, so the result is always a whole number
 * (prior 3.58 → 3, current 4.60 → 4: ↑1). ▲ when it rose, ▼ when it fell, a compact blue "=" badge when the rounded ratings
 * match ("No change" stays as its tooltip and accessible label). Missing ratings stay missing.
 * Raw scores are never changed. */
export function movementValue(ly: number | null | undefined, cy: number | null | undefined): number | null {
  const prior = ratingCategory(ly), current = ratingCategory(cy);
  return prior == null || current == null ? null : current - prior;
}

/** Visible symbol for "no change"; the words stay in the tooltip and accessible label. */
export const NO_CHANGE_SYMBOL = "=";
export const NO_CHANGE_LABEL = "No change";
export const NO_CHANGE_TOOLTIP = "No change: the rounded current-year rating equals the rounded prior-year rating.";

export type Movement = ReturnType<typeof trendParts>;

export function trendParts(ly: number | null, cy: number | null) {
  const d = movementValue(ly, cy);
  return {
    d,
    trend: d == null ? "–" : d > 0 ? `▲ ${formatRatingDelta(d)}` : d < 0 ? `▼ ${formatRatingDelta(Math.abs(d))}` : NO_CHANGE_SYMBOL,
    /** Short screen-reader label for the indicator ("No change", "Up 1", "Down 2"). */
    ariaLabel: d == null ? "No prior-year rating" : d > 0 ? `Up ${formatRatingDelta(d)}` : d < 0 ? `Down ${formatRatingDelta(Math.abs(d))}` : NO_CHANGE_LABEL,
    // Up: green. Down: orange. No change: blue badge.
    varColor: d == null ? "#7B868C" : d > 0 ? "#00817E" : d < 0 ? "#C47000" : "#0A5CC7",
    varBg: d == null ? "#F2F2F2" : d > 0 ? "#E3F7F6" : d < 0 ? "#FDF3E6" : "#E7F0FB",
    varLabel: d == null ? "new" : d > 0 ? `+${formatRatingDelta(d)}` : d < 0 ? formatRatingDelta(d) : NO_CHANGE_LABEL,
    tooltip: d == null ? "No prior-year rating to compare" : d === 0 ? NO_CHANGE_TOOLTIP
      : `${d > 0 ? "Up" : "Down"} ${formatRatingDelta(Math.abs(d))}: rounded current-year rating minus rounded prior-year rating.`,
  };
}


/** Chart-only rating bands using the shared rating category rule (half-up at .5); scores and employee records are never changed. */
export function scoreBandCounts(values: (number | null | undefined)[]): number[] {
  const rated = values.filter((v): v is number => v != null && Number.isFinite(v) && v >= 1 && v <= 5);
  const counts = [0,0,0,0,0];
  for (const score of rated) counts[Math.min(5, Math.max(1, ratingCategory(score)!)) - 1]++;
  return counts;
}
export function scoreBandDistribution(values: (number | null | undefined)[]): number[] {
  const counts = scoreBandCounts(values), total = counts.reduce((a,b) => a+b,0);
  return counts.map(count => total ? Math.round(count * 1000 / total) / 10 : 0);
}


/** Curve comparisons use population groupings, rather than every searchable employee field. */
export function availableCurveBreakdowns(rows: Employee[]) {
  const grouped = new Set(["department", "function", "team", "location", "position_level", "depth", "gender", "employment_category", "employment_status", "tenure", "age_band"]);
  return availableFilters(rows).filter(field => grouped.has(field.key) && field.options.length > 0)
    .map(field => ({...field, label: field.key === "tenure" ? "Tenure band" : field.key === "depth" ? "Reporting depth" : field.key === "employment_status" ? "Employment status" : field.label}));
}


/** Each employee belongs to one visible ancestor branch at the chosen organisation depth. */
export function managerBranchGroups(organisation: Employee[], population: Employee[], level: number) {
  const people = new Map(organisation.map(e => [e.employee_id,e]));
  const groups = new Map<string,{key:string;label:string;people:Employee[]}>();
  const counts = new Map<string,number>();
  organisation.filter(e => e.depth === level).forEach(e => counts.set(e.employee_name,(counts.get(e.employee_name)||0)+1));
  for (const employee of population) {
    const id = employee.ancestor_ids?.find(id => people.get(id)?.depth === level);
    const manager = id ? people.get(id) : undefined;
    if (!manager) continue;
    const key = manager.employee_id;
    if (!groups.has(key)) groups.set(key,{key,label:`${manager.employee_name}${(counts.get(manager.employee_name)||0)>1 ? ` (${manager.employee_id})` : ""}`,people:[]});
    groups.get(key)!.people.push(employee);
  }
  return [...groups.values()].sort((a,b) => a.label.localeCompare(b.label));
}

/** PDP completion and distribution eligibility for the Dashboard, over one scoped population. */
export interface CompletionSummary {
  /** Denominator: everyone in the scoped population, including missing ratings and review exclusions. */
  total: Employee[];
  /** Has a calculated weighted self rating. */
  selfComplete: Employee[];
  /** Has the reviewer's original overall rating (moderation not required). */
  officialComplete: Employee[];
  /** Counted in the rating distribution: not excluded from review, with an effective rating (prop). */
  included: Employee[];
  /** Excluded from the distribution, each person once: review exclusion first (by reason), then missing rating. */
  excludedByReason: { reason: string; people: Employee[] }[];
  excludedMissingRating: Employee[];
  excluded: Employee[];
  /** Review-excluded people who also have no effective rating (already counted under their exclusion). */
  reviewExcludedAlsoMissing: Employee[];
  /** Official overall rating present, but not in the distribution (review exclusion, or cleared in moderation). */
  officialNotIncluded: Employee[];
  /** In the distribution without an original overall rating (rated during moderation). */
  includedWithoutOfficial: Employee[];
}

export const REVIEW_EXCLUSION_FALLBACK = "Excluded from review";

export function completionSummary(rows: Employee[]): CompletionSummary {
  const included: Employee[] = [], excluded: Employee[] = [], missing: Employee[] = [], alsoMissing: Employee[] = [];
  const reasons = new Map<string, Employee[]>();
  for (const e of rows) {
    const effective = prop(e);
    if (e.review_excluded) {
      const reason = (e.exclusion_reason || "").trim() || REVIEW_EXCLUSION_FALLBACK;
      if (!reasons.has(reason)) reasons.set(reason, []);
      reasons.get(reason)!.push(e);
      excluded.push(e);
      if (effective == null) alsoMissing.push(e);
    } else if (effective == null) {
      missing.push(e); excluded.push(e);
    } else included.push(e);
  }
  const official = rows.filter((e) => orig(e) != null);
  const inDistribution = new Set(included);
  return {
    total: rows,
    selfComplete: rows.filter((e) => e.calculated_self_rating != null),
    officialComplete: official,
    included,
    excludedByReason: [...reasons].map(([reason, people]) => ({ reason, people })).sort((a, b) => b.people.length - a.people.length || a.reason.localeCompare(b.reason)),
    excludedMissingRating: missing,
    excluded,
    reviewExcludedAlsoMissing: alsoMissing,
    officialNotIncluded: official.filter((e) => !inDistribution.has(e)),
    includedWithoutOfficial: included.filter((e) => orig(e) == null),
  };
}

/** A count as a percentage of the denominator, one decimal place; null when there is nobody to count. */
export function completionPct(part: number, total: number): number | null {
  return total ? Math.round((part * 1000) / total) / 10 : null;
}
