import { SCALE } from "./constants";
import { classifyMovement, MOVEMENT_DEFS, MOVEMENT_LABELS, MOVEMENT_ORDER, summarizeMovement } from "./movement";
import type { ReportBlock } from "./reportPdf";
import { orig, priorRating, prop } from "./selectors";
import type { Employee } from "./types";

/** One Overview bar: a group (department, direct report, …) and its rated people. */
export interface DashboardBar { label: string; people: Employee[] }

export interface DashboardReportInput {
  /** Every person in the authorised, filtered view, including those excluded from review. */
  all: Employee[];
  /** The Overview grouping label, e.g. "Department" or "Direct report and descendants". */
  grouping: string;
  bars: DashboardBar[];
  /** The Overview chart drawn as an image (with its legend), or null when it cannot be drawn. */
  chart: { image: string; aspect: number } | null;
}

const rating = (v: number | null | undefined) => v == null ? "—" : String(v);
const pct = (n: number, d: number) => d ? `${Math.round((n * 1000) / d) / 10}%` : "0%";
const byName = (a: Employee, b: Employee) => a.employee_name.localeCompare(b.employee_name) || a.employee_id.localeCompare(b.employee_id);
const personRow = (e: Employee) => [e.employee_name, e.position_title, e.position_level, rating(priorRating(e)), rating(orig(e)), rating(prop(e))];
const PEOPLE_COLUMNS = ["Employee", "Position", "Level", "Prior category", "Original", "Current"];
const PEOPLE_WIDTHS = [3, 3.2, 1, 1.2, 1, 1];

/**
 * The complete Dashboard as report blocks: Overview, Movement and Performers, whichever tab is on screen.
 * Uses the same rules as the screen: people excluded from review are left out of every figure except the
 * Movement "no rating" group, ratings use the current calibrated value, and prior-year categories use the
 * shared half-up rating rule.
 */
export function dashboardReportBlocks({ all, grouping, bars, chart }: DashboardReportInput): ReportBlock[] {
  const eligible = all.filter((e) => !e.review_excluded);
  const rated = eligible.filter((e) => prop(e) != null);
  const changes = eligible.filter((e) => prop(e) !== orig(e));
  const ups = changes.filter((e) => prop(e) != null && orig(e) != null && (prop(e) as number) > (orig(e) as number)).length;
  const downs = changes.filter((e) => prop(e) != null && orig(e) != null && (prop(e) as number) < (orig(e) as number)).length;
  const average = rated.length ? (rated.reduce((a, e) => a + (prop(e) as number), 0) / rated.length).toFixed(2) : "—";
  const blocks: ReportBlock[] = [
    { kind: "heading", text: "Overview" },
    { kind: "stats", items: [
      { label: "Eligible in scope", value: String(eligible.length) },
      { label: "Rated", value: `${rated.length} (${pct(rated.length, eligible.length)})` },
      { label: "Average rating", value: average },
      { label: "Excluded from review", value: String(all.length - eligible.length) },
      { label: "Advancing or role modelling", value: pct(rated.filter((e) => (prop(e) as number) >= 4).length, rated.length) },
      { label: "Varying or underperforming", value: pct(rated.filter((e) => (prop(e) as number) <= 2).length, rated.length) },
      { label: "Moderation changes", value: `${changes.length} (${ups} up, ${downs} down)` },
      { label: "Changes with a rationale", value: String(changes.filter((e) => (e.rationale || "").trim()).length) },
    ] },
    { kind: "subheading", text: `Rating distribution by ${grouping.toLowerCase()}` },
  ];
  if (chart) blocks.push({ kind: "chart", image: chart.image, aspect: chart.aspect });
  blocks.push({ kind: "legend", items: SCALE.map((s) => ({ label: `${s.v} ${s.label}`, color: s.color })) });
  blocks.push({
    kind: "table",
    columns: [grouping, "Rated", ...SCALE.map((s) => `${s.v} ${s.label}`)],
    widths: [3, 1, 1.3, 1.3, 1.3, 1.3, 1.3],
    rows: bars.map((bar) => {
      const people = bar.people.filter((e) => prop(e) != null);
      return [bar.label, String(people.length), ...SCALE.map((s) => {
        const n = people.filter((e) => prop(e) === s.v).length;
        return `${n} (${pct(n, people.length)})`;
      })];
    }),
    empty: "No rated people in this view.",
  });

  const movement = summarizeMovement(all.map((e) => ({ ly: priorRating(e), cy: prop(e), excluded: e.review_excluded })));
  blocks.push({ kind: "pageBreak" }, { kind: "heading", text: "Movement" },
    { kind: "paragraph", text: "Movement is the current rating category minus the prior-year category. Prior-year scores use the shared rating rule: .5 or more rounds up." },
    { kind: "table", columns: ["Category", "People", "Share", "Definition"], widths: [2.2, 0.8, 0.8, 5],
      rows: [...MOVEMENT_ORDER.map((key) => [MOVEMENT_LABELS[key], String(movement.counts[key]), `${movement.pct[key]}%`, MOVEMENT_DEFS[key]]),
        // Outside the rated denominator, as on screen.
        [MOVEMENT_LABELS.noRating, String(movement.noRating), "—", MOVEMENT_DEFS.noRating]] });
  for (const key of MOVEMENT_ORDER) {
    const people = eligible.filter((e) => classifyMovement(priorRating(e), prop(e)) === key).sort(byName);
    if (!people.length) continue;
    blocks.push({ kind: "subheading", text: `${MOVEMENT_LABELS[key]} (${people.length})` },
      { kind: "table", columns: PEOPLE_COLUMNS, widths: PEOPLE_WIDTHS, rows: people.map(personRow) });
  }
  const noRating = all.filter((e) => e.review_excluded || prop(e) == null).sort(byName);
  if (noRating.length) {
    blocks.push({ kind: "subheading", text: `${MOVEMENT_LABELS.noRating} (${noRating.length})` },
      { kind: "table", columns: [...PEOPLE_COLUMNS, "Excluded"], widths: [...PEOPLE_WIDTHS, 1.4],
        rows: noRating.map((e) => [...personRow(e), e.review_excluded ? (e.exclusion_reason || "Excluded") : ""]) });
  }

  blocks.push({ kind: "pageBreak" }, { kind: "heading", text: "Performers" });
  for (const [title, bands] of [["High performers", [5, 4]], ["Low performers", [1, 2]]] as const) {
    const counts = bands.map((v) => `${v} ${SCALE[v - 1].label}: ${eligible.filter((e) => prop(e) === v).length}`).join("  ·  ");
    const band = (e: Employee) => (bands as readonly number[]).indexOf(prop(e) ?? -1);
    const people = eligible.filter((e) => band(e) >= 0).sort((a, b) => band(a) - band(b) || byName(a, b));
    blocks.push({ kind: "subheading", text: `${title} (${people.length})` }, { kind: "paragraph", text: counts },
      { kind: "table", columns: PEOPLE_COLUMNS, widths: PEOPLE_WIDTHS, rows: people.map(personRow), empty: `No ${title.toLowerCase()} in this view.` });
  }
  return blocks;
}
