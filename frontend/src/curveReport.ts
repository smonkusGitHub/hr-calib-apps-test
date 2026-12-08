import { SCALE } from "./constants";
import type { ReportBlock } from "./reportPdf";

/** One plotted curve as the chart shows it: its legend label, colour and five values. */
export interface CurveSeries { label: string; color: string; values: (number | null)[]; dashed?: boolean }

export interface CurveReportInput {
  percentage: boolean;
  stats: { label: string; value: string; note?: string }[];
  series: CurveSeries[];
  /** Target reference when the target overlay is on: label, five percentages and indicative counts. */
  target: { label: string; pct: number[]; counts: number[] } | null;
  breakdown: string | null;
  /** The chart drawn as an image (with its legend), or null when it cannot be drawn. */
  chart: { image: string; aspect: number } | null;
}

const value = (v: number | null, percentage: boolean) => v == null ? "—" : percentage ? `${Math.round(v * 10) / 10}%` : String(Math.round(v * 10) / 10);

/** The Curve exactly as configured on screen: measure, curves, breakdown, target and the plotted values. */
export function curveReportBlocks({ percentage, stats, series, target, breakdown, chart }: CurveReportInput): ReportBlock[] {
  const blocks: ReportBlock[] = [
    { kind: "heading", text: "Distribution curve" },
    { kind: "paragraph", text: `Measure: ${percentage ? "percentage of rated employees" : "head count"} at each point of the rating scale. Leader and Self curves group decimal scores into rating categories (.5 or more rounds up); saved scores are unchanged.${breakdown ? ` Breakdown: ${breakdown}.` : ""}` },
    { kind: "stats", items: stats.map((s) => ({ label: s.label, value: s.value })) },
  ];
  if (chart) blocks.push({ kind: "chart", image: chart.image, aspect: chart.aspect });
  blocks.push({ kind: "legend", items: series.map((s) => ({ label: s.dashed ? `${s.label} (dotted)` : s.label, color: s.color })) });
  blocks.push({
    kind: "table",
    columns: ["Curve", ...SCALE.map((s) => `${s.v} ${s.label}`)],
    widths: [3, 1.3, 1.3, 1.3, 1.3, 1.3],
    rows: series.map((s) => [s.label, ...SCALE.map((_, i) => value(s.values[i] ?? null, percentage))]),
    empty: "No curves are switched on.",
  });
  if (target) {
    blocks.push({ kind: "subheading", text: target.label },
      { kind: "table", columns: ["Reference", ...SCALE.map((s) => `${s.v} ${s.label}`)], widths: [3, 1.3, 1.3, 1.3, 1.3, 1.3],
        rows: [["Target share", ...target.pct.map((p) => `${p}%`)], ["Indicative people", ...target.counts.map(String)]] });
  }
  const notes = stats.filter((s) => s.note).map((s) => `${s.label}: ${s.note}`);
  if (notes.length) blocks.push({ kind: "subheading", text: "Notes" }, ...notes.map((text): ReportBlock => ({ kind: "paragraph", text })));
  return blocks;
}
