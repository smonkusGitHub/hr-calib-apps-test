import {themeChartColor} from "../theme";
import { ChoiceMenu } from "./ChoiceMenu";
import {apiRequest} from "../api";
import {BENCHMARK_DIMENSIONS,benchmarkDistribution,type Benchmarks,type BenchmarkDimension} from "../curveBenchmarks";
import { useEffect, useId, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import { CAT_COLORS, DEFAULT_TARGET, SCALE, TARGETS } from "../constants";
import { useApp } from "../context";
import { availableCurveBreakdowns, avgOf, employeeFilterValue, lyDist, orig, priorRating, origDist, pctDist, prop, scoreBandDistribution, scoreBandCounts, selfRating, selfRatingLastYear } from "../selectors";
import { ChartCanvas, renderChartImage } from "./ChartCanvas";
import { curveReportBlocks } from "../curveReport";
import { downloadReportPdf } from "../reportPdf";
import { targetCounts } from "../targetDistribution";

function readPref(key: string, fallback = true) {
  try {
    const v = sessionStorage.getItem(key);
    return v == null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}
function writePref(key: string, val: boolean) {
  try { sessionStorage.setItem(key, val ? "1" : "0"); } catch { /* ignore */ }
}

export function CurveView() {
  const explanationId = useId();
  const [benchmarkDimension,setBenchmarkDimension]=useState<BenchmarkDimension|''>('');
  const benchmarkOpen=!!benchmarkDimension;
  const [benchmarks,setBenchmarks]=useState<Benchmarks|null>(null),[benchmarkOn,setBenchmarkOn]=useState<string[]>([]),[benchmarkError,setBenchmarkError]=useState(''),[benchmarkReload,setBenchmarkReload]=useState(0);

  const [percentage, setPercentage] = useState(() => readPref("cpaCalibration.curvePercentage", true));
  const changeMeasure = (value:boolean) => {setPercentage(value);writePref("cpaCalibration.curvePercentage",value);};
  const {
    sessionId,cycleId,employees: allEmployees, scoped: allScoped, ov, setOv, targetDistribution, targetCycleName,
    curveBreakField, setCurveBreakField, curveBreakOn, setCurveBreakOn, reportScope,
  } = useApp();
  const [pdfError, setPdfError] = useState("");
  useEffect(()=>{if(!benchmarkOpen)return;let alive=true;const controller=new AbortController();setBenchmarks(null);setBenchmarkError('');
    const query=new URLSearchParams({dimension:benchmarkDimension});if(cycleId)query.set('cycle_id',cycleId);if(sessionId)query.set('session_id',sessionId);
    apiRequest(`/curve/benchmarks?${query}`,{signal:controller.signal}).then(r=>r.json()).then((data:Benchmarks)=>{if(alive){setBenchmarks(data);setBenchmarkOn(old=>old.filter(label=>data.groups.some(group=>group.label===label)))}}).catch(e=>{if(alive)setBenchmarkError(e.message)});
    return()=>{alive=false;controller.abort()};
  },[benchmarkOpen,benchmarkDimension,cycleId,sessionId,benchmarkReload]);
  const employees = allEmployees.filter(e => !e.review_excluded);
  const scoped = allScoped.filter(e => !e.review_excluded);
  const BREAK_FIELDS = availableCurveBreakdowns(employees);
  const tgt = targetDistribution || TARGETS[DEFAULT_TARGET];
  const dist = pctDist(scoped);
  const above = Math.round((dist[3] + dist[4]) * 10) / 10;
  const tgtAbove = tgt[3] + tgt[4];
  const rated = scoped.filter((e) => prop(e) != null);
  const expected = targetCounts(tgt, rated.length);
  const decimalScores = scoped.filter(e => [prop(e), orig(e), e.rating_overall_last_year].some(v => v != null && !Number.isInteger(v))).length;
  const avg = avgOf(scoped);
  const history = scoped.filter((e) => e.rating_overall_last_year != null);
  const lyAvg = history.length ? history.reduce((a, e) => a + (e.rating_overall_last_year as number), 0) / history.length : null;
  let changes = 0;
  scoped.forEach((e) => { if (prop(e) !== orig(e)) changes += 1; });
  const stats = [
    { label: "Rated in scope", value: `${rated.length} of ${scoped.length}`, color: themeChartColor("#090D46"), note: `${Math.round((rated.length * 100) / (scoped.length || 1))}% of the filtered population has a rating.` },
    { label: "Advancing or role modelling", value: `${above}%`, color: above > tgtAbove ? "#F59419" : "#00BAB5", note: `Target is ${tgtAbove}%. ${above > tgtAbove ? "Above reference; review the supporting evidence." : "Within target range."}` },
    { label: "Average selected cycle", value: avg == null ? "—" : avg.toFixed(2), color: themeChartColor("#0A5CC7"), note: lyAvg == null ? "Comparison history is unavailable." : `Comparison average ${lyAvg.toFixed(2)} (${history.length} people with history).` },
    { label: "Performing at the midpoint", value: `${dist[2]}%`, color: "#712B90", note: `Target is ${tgt[2]}% at a rating of 3.` },
    { label: "Moderated ratings", value: String(changes), color: changes === 0 ? themeChartColor("#090D46") : "#F59419", note: changes === 0 ? "No ratings have been changed from the original." : `${changes} rating${changes === 1 ? "" : "s"} changed from the original submission.` },
  ];

  const selectedBreak = BREAK_FIELDS.find((f) => f.key === curveBreakField);
  const breakSpec = selectedBreak || BREAK_FIELDS.find(f => f.key === "department") || BREAK_FIELDS[0];
  const activeBreakOn = selectedBreak ? curveBreakOn : {};
  const breakOptions = breakSpec?.options || [];

  const labels = SCALE.map((s) => `${s.v}  ${s.label}`);
  const datasets: ChartConfiguration["data"]["datasets"] = [];
  // Every curve carries both measures so point tooltips can show count and percentage together,
  // consistent with the benchmark curves; the Percentage/Count toggle only chooses which one is plotted.
  type Pair = { counts: number[]; pcts: number[] };
  const solid = (label: string, pair: Pair, color: string, extra: Record<string, unknown> = {}) => {
    datasets.push({
      label, data: percentage ? pair.pcts : pair.counts, pair, borderColor: color, backgroundColor: "transparent", borderWidth: 2.2, tension: 0.4, fill: false,
      pointRadius: 3, pointBackgroundColor: color, pointBorderColor: "#fff", pointBorderWidth: 1.6, ...extra,
    } as ChartConfiguration["data"]["datasets"][number]);
  };
  const distribution = (set:typeof employees, kind:"current"|"overall"|"history" = "current"): Pair => {
    const eligibleSet = set.filter((e) => !e.review_excluded);
    return {
      pcts: kind === "history" ? lyDist(set) : kind === "overall" ? origDist(set) : pctDist(set),
      counts: SCALE.map(s => eligibleSet.filter(e => (kind === "history" ? priorRating(e) : kind === "overall" ? orig(e) : prop(e)) === s.v).length),
    };
  };
  const weightedDistribution = (values: (number | null | undefined)[]): Pair => ({ counts: scoreBandCounts(values), pcts: scoreBandDistribution(values) });
  const dottedLy = (label: string, set: typeof employees, color: string) => {
    if (!ov.ly || !set.some((e) => e.rating_overall_last_year != null)) return;
    solid(`${label} · Last year`, distribution(set,"history"), color, { borderWidth: 2, borderDash: [2, 4], borderCapStyle: "round", pointRadius: 0 });
  };
  // Curves follow session Filters (`scoped`), same population as the stats header.
  const pop = scoped;
  const filtered = pop.length !== employees.length;
  const totalLabel = filtered ? "in filter" : "total";
  if (ov.calibrated) {
    solid(`Calibrated ${totalLabel} · This year`, distribution(pop), themeChartColor("#0A5CC7"), { backgroundColor: "rgba(10,92,199,.14)", borderWidth: 2.6, fill: "origin", pointRadius: 4 });
  }
  if (ov.org) solid(`Overall ${totalLabel} · This year`, distribution(pop,"overall"), themeChartColor("#7B868C"), { borderWidth: 1.8, pointRadius: 2.5 });
  if (ov.ly && (ov.calibrated || ov.org)) {
    const both = ov.calibrated && ov.org;
    dottedLy(both ? totalLabel : ov.calibrated ? `Calibrated ${totalLabel}` : `Overall ${totalLabel}`, pop, ov.calibrated && !ov.org ? themeChartColor("#0A5CC7") : themeChartColor("#7B868C"));
  }
  const weightedCurve = (label:string, current:(number|null|undefined)[], previous:(number|null|undefined)[], color:string) => {
    solid(`${label} · This year`, weightedDistribution(current), color);
    if (ov.ly && previous.some(v => v != null && Number.isFinite(v) && v >= 1 && v <= 5)) {
      solid(`${label} · Last year`, weightedDistribution(previous), color, {borderDash:[2,4],borderCapStyle:"round",pointRadius:0,borderWidth:2});
    }
  };
  if (ov.leader) weightedCurve("Leader curve", pop.map(e => e.calculated_rating ?? e.official_rating_overall), pop.map(e => e.leader_rating_last_year), "#00817E");
  if (ov.self) weightedCurve("Self curve", pop.map(selfRating), pop.map(selfRatingLastYear), "#D58421");
  if (ov.target) {
    solid(targetDistribution && targetCycleName ? `Target curve · ${targetCycleName}` : "Target curve · default", { counts: expected, pcts: tgt }, "#712B90", { borderDash: [7, 5], borderWidth: 2, pointRadius: 0 });
  }
  breakOptions.forEach((opt, i) => {
    if (!activeBreakOn[opt.v]) return;
    const col = CAT_COLORS[i % CAT_COLORS.length];
    const set = pop.filter((e) => employeeFilterValue(e, breakSpec.key) === opt.v);
    solid(opt.l, distribution(set), col);
    dottedLy(opt.l, set, col);
  });
  if(benchmarkOpen && benchmarks?.dimension===benchmarkDimension)benchmarks.groups.forEach((group,index)=>{
    if(benchmarkOn.includes(group.label))solid(`Benchmark: ${group.label} (${group.rated_count} rated)`,{counts:benchmarkDistribution(group,false),pcts:benchmarkDistribution(group,true)},['#D56C29','#217895','#A24B81','#587B3C','#7563AD'][index%5],{borderWidth:2.5,fill:false});
  });
  /** The Curve as configured on screen, for the authorised, filtered population; nothing extra is fetched. */
  function downloadPdf() {
    const series = datasets.map((d) => ({ label: d.label || "", color: typeof d.borderColor === "string" ? themeChartColor(d.borderColor) : "#7B868C",
      values: (d.data as (number | null)[]).map((v) => (typeof v === "number" ? v : null)), dashed: Array.isArray((d as { borderDash?: number[] }).borderDash) }));
    let chart: { image: string; aspect: number } | null = null;
    try { chart = { image: renderChartImage(config, 1400, 700), aspect: 2 }; } catch { chart = null; }   // tables still carry every value
    const on = breakOptions.filter((o) => activeBreakOn[o.v]).map((o) => o.l);
    const result = downloadReportPdf({
      title: "Distribution curve", reviewYear: reportScope?.reviewYear ?? null, view: reportScope?.view ?? null, filters: reportScope?.filters ?? [],
      included: scoped.length, excluded: allScoped.length - scoped.length, fileSlug: "curve",
    }, curveReportBlocks({
      percentage, stats, series, chart, breakdown: selectedBreak && on.length ? `${selectedBreak.label}: ${on.join(", ")}` : null,
      target: ov.target ? { label: targetDistribution ? `${targetCycleName || "Review"} target` : "Default target", pct: tgt, counts: expected } : null,
    }));
    setPdfError(result.ok ? "" : `The PDF could not be created: ${result.reason}`);
  }
  const config: ChartConfiguration = {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
      plugins: { tooltip: {displayColors:false, callbacks:{label:context => curvePointLabel(context.dataset.label || "", (context.dataset as { pair?: Pair }).pair, context.dataIndex, context.parsed.y ?? 0, percentage)}}, legend: { position: "top", align: "end", labels: { usePointStyle: true, pointStyle: "line", pointStyleWidth:32, boxWidth:32, padding:16,
        generateLabels: chart => chart.data.datasets.map((dataset,index) => ({
          text:dataset.label || "", datasetIndex:index, hidden:!chart.isDatasetVisible(index),
          strokeStyle:typeof dataset.borderColor === "string" ? dataset.borderColor : themeChartColor("#7B868C"),
          fillStyle:"transparent", lineWidth:2.2, lineCap:"round" as const,
          lineDash:(dataset as {borderDash?:number[]}).borderDash || [], pointStyle:"line" as const,
        }))
      } } },
      scales: {
        x: { grid: { display: false }, border: { display: false } },
        y: { beginAtZero: true, suggestedMax: percentage ? 60 : undefined, grid: { color: themeChartColor("#EDEFF1") }, border: { display: false }, ticks: { precision: percentage ? 1 : 0, callback: (v) => percentage ? `${v}%` : Number(v).toLocaleString("en-AU") } },
      },
    },
  };

  const toggleOv = (key: keyof typeof ov, persist?: string) => {
    const next = { ...ov, [key]: !ov[key] };
    if (persist) writePref(persist, next[key] as boolean);
    setOv(next);
  };

  const toggleBreak = (value: string) => {
    if (breakSpec && curveBreakField !== breakSpec.key) setCurveBreakField(breakSpec.key);
    setCurveBreakOn({ ...activeBreakOn, [value]: !activeBreakOn[value] });
  };

  const changeBreakField = (nextField: string) => {
    if (nextField === curveBreakField) return;
    setCurveBreakField(nextField);
    setCurveBreakOn({});
  };

  const pill = (on: boolean, label: string, color: string, onClick: () => void) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      aria-pressed={on}
      style={{
        width: "100%", border: "1.4px solid", cursor: "pointer", borderRadius: 999,
        padding: "7px 12px 7px 9px", fontSize: 11.5, fontWeight: 650,
        display: "inline-flex", alignItems: "center", gap: 7,
        background: on ? "var(--theme-surface-muted)" : "var(--theme-surface)", color: on ? "var(--theme-primary)" : "var(--theme-muted-text)",
        borderColor: on ? color : "var(--theme-border)",
      }}
    >
      <span style={{ width: 9, height: 9, borderRadius: 999, background: color, flex: "0 0 auto" }} />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
    </button>
  );

  return (
    <>
      <header className="card" style={{ flex: "0 0 auto", padding: "13px 16px", display: "flex", gap: 9, flexWrap: "wrap" }}>
        {stats.map((cs) => (
          <div key={cs.label} className="metric" style={{ flex: "1 1 160px", minWidth: 150 }}>
            <span className="muted" style={{ fontSize: 10.5, fontWeight: 650 }}>{cs.label}</span>
            <span style={{ fontSize: 19, fontWeight: 750, color: cs.color }}>{cs.value}</span>
            <span className="muted" style={{ fontSize: 10.5, fontWeight: 550, lineHeight: 1.4 }}>{cs.note}</span>
          </div>
        ))}
      </header>
      <div className="panel" style={{ flex: 1, minHeight: 0 }}>
        {pdfError ? <p role="alert" className="form-notice error">{pdfError}</p> : null}
        <div className="curve-chart-header">
          <div className="curve-chart-title">
            <h2>Distribution curve</h2>
            <button type="button" className="chip" aria-label="Download Curve PDF" onClick={downloadPdf}>Download PDF</button>
            <span className="curve-info">
              <button type="button" aria-label="About the distribution curve" aria-describedby={explanationId}>
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.4"/><path d="M10 9v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><circle cx="10" cy="6" r="1" fill="currentColor"/></svg>
              </button>
              <span className="curve-info-note" role="tooltip" id={explanationId}>Share of rated employees at each point of the scale. Overall is the submitted rating; calibrated includes moderation. Leader uses the calculated manager score; Self uses the weighted employee score, excluding Development. These two curves group decimal scores into rating categories: .5 or more rounds up, below .5 rounds down (3.49 is 3, 3.73 is 4, 4.5 is 5); saved scores stay unchanged. Missing scores are excluded separately from each curve.{decimalScores > 0 ? ` ${decimalScores} people have decimal scores. These values are retained in details, comparisons and averages; they are not rounded into the five whole-number curve points.` : ""}</span>
            </span>
          </div>
          <nav className="seg-nav curve-display-toggle" aria-label="Curve measure">
            <button type="button" className={`seg-btn${percentage ? " on" : ""}`} aria-pressed={percentage} onClick={() => changeMeasure(true)}>Percentage</button>
            <button type="button" className={`seg-btn${!percentage ? " on" : ""}`} aria-pressed={!percentage} onClick={() => changeMeasure(false)}>Count</button>
          </nav>
          {ov.target ? <div className="curve-target-reference" aria-label="Target distribution">
            <span>{targetDistribution ? `${targetCycleName || "Review"} target` : "Default target"}<small>{rated.length} rated {rated.length === 1 ? "employee" : "employees"} · indicative counts</small></span>
            {SCALE.map((point, i) => <div key={point.v}><i style={{ background: point.color, color: point.ink }}>{point.v}</i><strong>{tgt[i]}%</strong><small>{expected[i]} people</small></div>)}
          </div> : null}
        </div>
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 14 }}>
          <div style={{ flex: 1, minWidth: 0, background: "var(--theme-surface-muted)", borderRadius: 22, padding: 14, position: "relative" }}>
            <ChartCanvas config={config} />
          </div>
          <div style={{ flex: "0 0 216px", background: "var(--theme-surface-muted)", borderRadius: 22, padding: 13, display: "flex", flexDirection: "column", gap: 7, overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 8, borderBottom: "1px solid var(--theme-border)" }}>
              <span style={{ flex: 1, display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 11.5, fontWeight: 700 }}>Last year</span>
                <span className="muted" style={{ fontSize: 9.5 }}>Dotted line on each selected measure</span>
              </span>
              <button
                type="button"
                aria-label="Toggle last year overlay"
                onClick={() => toggleOv("ly", "cpaCalibration.showLastYearOnCurve")}
                style={{
                  width: 36, height: 20, border: 0, borderRadius: 999, cursor: "pointer", display: "flex",
                  alignItems: "center", padding: 2, justifyContent: ov.ly ? "flex-end" : "flex-start",
                  background: ov.ly ? "var(--theme-accent)" : "var(--theme-border)",
                }}
              >
                <span style={{ width: 16, height: 16, borderRadius: 999, background: "var(--theme-surface)", boxShadow: "0 1px 2px rgba(9,13,70,.25)" }} />
              </button>
            </div>
            <span style={{ fontSize: 10.5, fontWeight: 750, paddingTop: 6 }}>{filtered ? "Filtered population" : "Organisational Total"}</span>
            {pill(!!ov.calibrated, filtered ? "Calibrated in filter" : "Calibrated total", themeChartColor("#0A5CC7"), () => toggleOv("calibrated", "cpaCalibration.showCalibratedCurve"))}
            {pill(!!ov.org, filtered ? "Overall in filter" : "Overall total", themeChartColor("#7B868C"), () => toggleOv("org", "cpaCalibration.showOriginalCurve"))}
            <span style={{ fontSize: 10.5, fontWeight: 750, paddingTop: 9 }}>Comparisons</span>
            {pill(!!ov.target, "Target curve", "#712B90", () => toggleOv("target"))}
            {pill(!!ov.leader, "Leader curve", "#00817E", () => toggleOv("leader", "cpaCalibration.showLeaderCurve"))}
            {pill(!!ov.self, "Self curve", "#D58421", () => toggleOv("self", "cpaCalibration.showSelfCurve"))}

            <details className="curve-group">
              <summary>Your team</summary>
              <div className="curve-group-body">
              <ChoiceMenu label="Your team category" value={breakSpec?.key || ""} options={BREAK_FIELDS.map(f => ({value:f.key,label:f.label}))} onChange={changeBreakField} placeholder="No grouped categories" disabled={!BREAK_FIELDS.length} searchable />
            {breakOptions.map((opt, i) =>
              pill(!!activeBreakOn[opt.v], opt.l, CAT_COLORS[i % CAT_COLORS.length], () => toggleBreak(opt.v)),
            )}

            </div></details>

            <details className="curve-group" aria-label="Organisation benchmarks">
              <summary>Organisation</summary>
              <div className="curve-group-body">
              <ChoiceMenu label="Organisation benchmark category" value={benchmarkDimension} onChange={value=>{setBenchmarkDimension(value as BenchmarkDimension|'');setBenchmarkOn([])}} options={[{value:'',label:'No benchmark'},...BENCHMARK_DIMENSIONS]} searchable/>
              {benchmarkOpen?<>
                <p>Whole organisation groups. Independent of your team filters. At least 5 rated employees per group.</p>
                {benchmarkError?<p role="alert">{benchmarkError}<button className="ghost" onClick={()=>setBenchmarkReload(v=>v+1)}>Retry</button></p>:!benchmarks?<p role="status">Loading benchmarks...</p>:!benchmarks.groups.length?<p>No groups meet the minimum of 5 rated employees.</p>:benchmarks.groups.map((group,index)=>pill(benchmarkOn.includes(group.label),group.label,['#D56C29','#217895','#A24B81','#587B3C','#7563AD'][index%5],()=>setBenchmarkOn(old=>old.includes(group.label)?old.filter(label=>label!==group.label):[...old,group.label])))}
                <button className="ghost" onClick={()=>setBenchmarkReload(v=>v+1)}>Refresh benchmarks</button>
              </>:null}
              </div>
            </details>

            <span className="muted" style={{ fontSize: 10, fontWeight: 550, lineHeight: 1.45, padding: "9px 2px 0" }}>
              Overall is the submitted rating. Calibrated includes every moderation. Curves follow the session Filters above. Your team uses only employees you can view. Organisation adds whole-group benchmarks without individual data. Last year adds matching dotted lines for selected curves where historical scores are available.
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

export { readPref };

/** Point tooltip: count and percentage together ("Calibrated total · This year: 12 people (24.5%)"). */
export function curvePointLabel(label: string, pair: { counts: number[]; pcts: number[] } | undefined, index: number, plotted: number, percentage: boolean): string {
  const count = pair ? pair.counts[index] : percentage ? null : plotted;
  const pct = pair ? pair.pcts[index] : percentage ? plotted : null;
  const countText = count == null ? null : `${Number(count.toFixed(1)).toLocaleString("en-AU")} ${count === 1 ? "person" : "people"}`;
  const pctText = pct == null ? null : `${pct.toLocaleString("en-AU", { maximumFractionDigits: 1 })}%`;
  return `${label}: ${countText && pctText ? `${countText} (${pctText})` : countText || pctText}`;
}
