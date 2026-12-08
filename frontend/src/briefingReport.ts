import { commentText } from "./richText";
import { jsPDF } from "jspdf";
import { SCALE } from "./constants";
import { formatScore, ratingCategory, ratingDescription } from "./selectors";

export interface BriefingPerson {
  id: string;
  name: string;
  title: string;
  department: string;
  manager: string;
  level: string;
  ly: number | null;
  orig: number | null;
  ty: number | null;
  /** Overall self rating: the complete weighted self average (raw), shown only when requested. */
  self?: number | null;
  overview: string;
  rationale: string;
  reviewCycle?: string | null;
  comparisonCycle?: string | null;
}

export interface BriefingRow {
  id: string;
  name: string;
  title: string;
  department: string;
  manager: string;
  level: string;
  ly: number | null;
  ty: number | null;
  orig: number | null;
  calibrated: number | null;
  changed: boolean;
  changedRating: number | null;
  self?: number | null;
  overview: string;
  overviewMissing: boolean;
  rationale: string;
  rationaleMissing: boolean;
  reviewCycle?: string | null;
  comparisonCycle?: string | null;
}

export interface BriefingMeta {
  includeOverview?: boolean;
  /** Adds each person's overall self rating ("3.73 – Performing") before the rating path. */
  includeSelfRating?: boolean;
  title?: string;
  date?: Date;
  filters?: string[];
  fileSlug?: string;
}

export type BriefingSort = "name" | "title" | "department" | "manager" | "level" | "ty" | "ly" | "changed";

/** Colour and label for a score's category (shared half-up rating rule); decimals keep their own value in text. */
export function scaleOf(v: number | null) {
  const category = ratingCategory(v);
  if (v == null || category == null || category < 1 || category > 5) return { v: null as number | null, label: "No rating", color: "#7B868C", ink: "#ffffff", soft: "#F1F3F5" };
  return SCALE[category - 1];
}

/** "3.8 – Advancing", "3.49 – Performing", "4 – Advancing": the recorded score with its derived description. */
export function ratingText(v: number | null): string {
  if (v == null) return "—";
  return ratingDescription(v) ?? formatScore(v);
}

/** Quiet rating path for briefing cards — one final step is emphasized. */
export type RatingStep = {
  label: string;
  value: number | null;
  final?: boolean;
  /** Shown beside the rating path rather than as a step in it (no arrow after it). */
  aside?: boolean;
};

export function ratingSteps(row: BriefingRow, includeSelfRating = false): RatingStep[] {
  const comparison = row.reviewCycle ? row.comparisonCycle || "Comparison unavailable" : "Last year";
  const self: RatingStep[] = includeSelfRating ? [{ label: "Overall self rating", value: row.self ?? null, aside: true }] : [];
  if (row.changed) {
    return [
      ...self,
      { label: comparison, value: row.ly },
      { label: "Submitted", value: row.ty },
      { label: "Calibrated", value: row.changedRating, final: true },
    ];
  }
  return [
    ...self,
    { label: comparison, value: row.ly },
    { label: row.reviewCycle || "This year", value: row.ty, final: true },
  ];
}

/** Separator drawn before step i: a bar after an aside (self rating), otherwise the path arrow. */
function separatorBefore(steps: RatingStep[], i: number): string {
  return steps[i - 1]?.aside ? "|" : "→";
}

function formatDate(d: Date): string {
  try {
    return d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function hexRgb(hex: string): [number, number, number] {
  const n = String(hex || "").replace("#", "");
  return [
    parseInt(n.slice(0, 2), 16) || 0,
    parseInt(n.slice(2, 4), 16) || 0,
    parseInt(n.slice(4, 6), 16) || 0,
  ];
}

function compareKey(row: BriefingRow, key: BriefingSort): string | number {
  if (key === "ly") return row.ly == null ? -1 : row.ly;
  if (key === "ty") return row.ty == null ? -1 : row.ty;
  if (key === "changed") return row.changed ? (row.changedRating == null ? 0 : row.changedRating) : -1;
  const v = row[key];
  return String(v == null ? "" : v).toLowerCase();
}

export function buildRows(people: BriefingPerson[], opts?: { changedOnly?: boolean; sort?: BriefingSort }): BriefingRow[] {
  const o = opts || {};
  const rows = (people || []).map((p) => {
    const changed = p.ty !== p.orig;
    const overview = commentText(p.overview);
    const rationale = (p.rationale || "").trim();
    return {
      id: p.id,
      name: p.name,
      title: p.title,
      department: p.department,
      manager: p.manager,
      level: p.level,
      ly: p.ly,
      ty: p.orig,
      orig: p.orig,
      calibrated: p.ty,
      changed,
      changedRating: changed ? p.ty : null,
      self: p.self ?? null,
      overview: overview || "No overall summary was submitted.",
      overviewMissing: !overview,
      rationale: changed ? (rationale || "No rationale recorded for this change.") : "",
      rationaleMissing: changed && !rationale,
      reviewCycle: p.reviewCycle,
      comparisonCycle: p.comparisonCycle,
    };
  }).filter((row) => (o.changedOnly ? row.changed : true));

  const sortKey = o.sort || "name";
  rows.sort((a, b) => {
    const av = compareKey(a, sortKey);
    const bv = compareKey(b, sortKey);
    if (av < bv) return -1;
    if (av > bv) return 1;
    return String(a.name).localeCompare(String(b.name));
  });
  return rows;
}

export function scopeSentence(meta: BriefingMeta | undefined, count: number): string {
  const bits = (meta && meta.filters) || [];
  const who = count === 1 ? "1 person" : `${count} people`;
  if (!bits.length) return `All people in your current access · ${who}`;
  return `${bits.join("  ·  ")}  ·  ${who}`;
}

export function filename(meta?: BriefingMeta, date = new Date()): string {
  const iso = date.toISOString().slice(0, 10);
  const slug = ((meta && meta.fileSlug) || "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `CPA-calibration-briefing${slug ? `-${slug}` : ""}-${iso}.pdf`;
}

function escapeHtml(s: unknown): string {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stepHtml(step: RatingStep): string {
  const s = scaleOf(step.value);
  const text = step.value == null ? "No rating" : ratingText(step.value);
  if (step.final) {
    const soft = s.soft || "#F1F3F5";
    const edge = step.value == null ? "#7B868C" : s.color;
    return (
      `<div class="rt-step is-final">` +
      `<span class="rt-label">${escapeHtml(step.label)}</span>` +
      `<span class="rt-final" style="background:${soft};border-color:${edge};color:#090D46">${escapeHtml(text)}</span>` +
      `</div>`
    );
  }
  return (
    `<div class="rt-step">` +
    `<span class="rt-label">${escapeHtml(step.label)}</span>` +
    `<span class="rt-val">${escapeHtml(text)}</span>` +
    `</div>`
  );
}

function trailHtml(row: BriefingRow, includeSelfRating = false): string {
  const steps = ratingSteps(row, includeSelfRating);
  return (
    `<div class="rating-trail" aria-label="Rating path">` +
    steps.map((step, i) => (i ? `<span class="rt-arrow" aria-hidden="true">${separatorBefore(steps, i)}</span>` : "") + stepHtml(step)).join("") +
    `</div>`
  );
}

export function renderHTML(meta: BriefingMeta | undefined, rows: BriefingRow[]): string {
  const m = meta || {};
  const date = formatDate(m.date || new Date());
  const title = m.title || "Performance calibration briefing";
  const changedN = rows.filter((r) => r.changed).length;
  const people = rows.map((r) => {
    const changedBlock = r.changed
      ? `<div class="field"><div class="k">Change rationale</div><div class="v${r.rationaleMissing ? " muted" : ""}">${escapeHtml(r.rationale)}</div></div>`
      : "";
    return (
      `<article class="person"><header class="ph"><div class="who">` +
      `<h2>${escapeHtml(r.name)}</h2><p class="title">${escapeHtml(r.title)}</p>` +
      `<p class="meta">${escapeHtml(r.department)} · ${escapeHtml(r.level)} · Reports to ${escapeHtml(r.manager)}</p>` +
      `</div>${trailHtml(r, m.includeSelfRating)}</header>` +
      (m.includeOverview === false ? "" : `<div class="field"><div class="k">Selected PDP details</div><div class="v${r.overviewMissing ? " muted" : ""}">${escapeHtml(r.overview)}</div></div>`) + `${changedBlock}</article>`
    );
  }).join("");
  const empty = rows.length ? "" : '<div class="empty">No people match the current briefing filters.</div>';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="">
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@500;600;700;800&amp;display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font-family:Figtree,Avenir,Arial,sans-serif;color:#090D46;background:#F1F3F5;-webkit-font-smoothing:antialiased}
.toolbar{position:sticky;top:0;z-index:4;display:flex;align-items:center;gap:10px;padding:12px 18px;background:#ffffff;border-bottom:1px solid #E9ECEF}
.toolbar b{font-size:13px;font-weight:750}.toolbar span{font-size:12px;font-weight:550;color:#7B868C}
.toolbar button{margin-left:auto;border:0;cursor:pointer;background:#090D46;color:#ffffff;border-radius:999px;padding:9px 16px;font-size:12.5px;font-weight:700;font-family:inherit}
.page{max-width:880px;margin:0 auto;padding:22px 18px 48px}
.hero{background:#090D46;color:#ffffff;border-radius:28px;padding:22px 24px;display:flex;flex-direction:column;gap:8px;margin-bottom:14px}
.mark{width:28px;height:28px;border-radius:10px;background:#FFDD00;color:#090D46;display:grid;place-items:center;font-size:10px;font-weight:800}
.hero h1{margin:0;font-size:22px;font-weight:750}.hero .sub{margin:0;font-size:12.5px;font-weight:550;color:#C9CDDE}
.band{background:#ffffff;border-radius:20px;padding:12px 16px;margin-bottom:14px;display:flex;flex-wrap:wrap;gap:8px 18px}
.band .sl{font-size:10px;font-weight:700;color:#7B868C;letter-spacing:.04em;text-transform:uppercase}
.band .sv{font-size:13px;font-weight:750}
.person{background:#ffffff;border-radius:22px;padding:18px 18px 16px;margin:0 0 12px;break-inside:avoid;page-break-inside:avoid}
.ph{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}
.who h2{margin:0;font-size:16.5px;font-weight:750}.title{margin:2px 0 0;font-size:12.5px;font-weight:650;color:#3A4046}
.meta{margin:2px 0 0;font-size:11.5px;font-weight:550;color:#7B868C}
.rating-trail{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;justify-content:flex-end;max-width:420px}
.rt-step{display:flex;flex-direction:column;gap:3px;min-width:0}
.rt-label{font-size:9.5px;font-weight:750;color:#7B868C;letter-spacing:.04em;text-transform:uppercase}
.rt-val{font-size:12.5px;font-weight:650;color:#3A4046;white-space:nowrap}
.rt-arrow{color:#B0B6BE;font-size:14px;font-weight:600;padding-top:14px}
.rt-final{display:inline-flex;align-items:center;border-radius:10px;padding:5px 10px;font-size:12.5px;font-weight:750;border-left:3px solid;white-space:nowrap}
.field{padding-top:10px;border-top:1px solid #F2F2F2;margin-top:10px}
.k{font-size:10px;font-weight:750;color:#7B868C;letter-spacing:.04em;text-transform:uppercase;margin-bottom:4px}
.v{font-size:13px;font-weight:500;line-height:1.55;color:#3A4046;white-space:pre-wrap}.v.muted{color:#9AA3AA}
.empty{background:#ffffff;border:1.4px dashed #D5DAE0;border-radius:18px;padding:28px;text-align:center;color:#9AA3AA;font-weight:600}
.foot{margin-top:8px;font-size:10.5px;font-weight:550;color:#7B868C;text-align:center}
@media print{body{background:#ffffff}.toolbar{display:none !important}.page{max-width:none;padding:0}@page{size:A4;margin:14mm 12mm 16mm}}
</style></head><body>
<div class="toolbar"><b>${escapeHtml(title)}</b><span>${escapeHtml(date)} · ${rows.length} people · ${changedN} rating change${changedN === 1 ? "" : "s"}</span>
<button id="print-btn" type="button">Print / Save as PDF</button></div>
<div class="page">
<div class="hero"><div class="brand" style="display:flex;align-items:center;gap:10px"><span class="mark">CPA</span>
<div><h1>${escapeHtml(title)}</h1><p class="sub">Leadership review pack. ${escapeHtml(scopeSentence(m, rows.length))}.</p></div></div></div>
<div class="band">
<div class="stat"><span class="sl">Date</span><span class="sv">${escapeHtml(date)}</span></div>
<div class="stat"><span class="sl">People</span><span class="sv">${rows.length}</span></div>
<div class="stat"><span class="sl">Rating changes</span><span class="sv">${changedN}</span></div>
<div class="stat"><span class="sl">Scope</span><span class="sv">${escapeHtml((m.filters && m.filters.length) ? m.filters.join(" · ") : "All people in view")}</span></div>
</div>${people}${empty}
<p class="foot">Confidential — for calibration meeting use only. Do not forward outside the leadership group.</p>
</div></body></html>`;
}

export function openPrint(meta: BriefingMeta | undefined, rows: BriefingRow[]): { ok: boolean; reason?: string } {
  const html = renderHTML(meta, rows);
  const w = window.open("", "_blank");
  if (!w) return { ok: false, reason: "popup" };
  // The page's CSP forbids inline handlers and scripts, so the Print button is wired from here
  // (the new window is same-origin) instead of an inline onclick in the generated HTML.
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.document.getElementById("print-btn")?.addEventListener("click", () => w.print());
  try { w.focus(); } catch { /* ignore */ }
  return { ok: true };
}

export function createPdfDocument(meta: BriefingMeta | undefined, rows: BriefingRow[]) {
  const m = meta || {};
  const date = formatDate(m.date || new Date());
  const title = m.title || "Performance calibration briefing";
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const left = 40;
  const right = pageW - 40;
  const width = right - left;
  const changedN = rows.filter((r) => r.changed).length;

  function wrapAt(text: string, font: "normal" | "bold" | "italic", size: number, w: number) {
    doc.setFont("helvetica", font);
    doc.setFontSize(size);
    return doc.splitTextToSize(String(text == null ? "" : text), w);
  }

  function drawRatingTrail(r: BriefingRow, x: number, py: number, maxW: number) {
    const steps = ratingSteps(r, m.includeSelfRating);
    let cx = x;
    const rowH = 28;
    steps.forEach((step, i) => {
      if (i) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(11);
        doc.setTextColor(176, 182, 190);
        if (cx + 14 > x + maxW) {
          cx = x;
          py += rowH;
        }
        doc.text(separatorBefore(steps, i), cx, py + 16);
        cx += 14;
      }
      const s = scaleOf(step.value);
      const text = step.value == null ? "No rating" : ratingText(step.value);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      doc.setTextColor(123, 134, 140);
      const labelW = doc.getTextWidth(step.label.toUpperCase());
      doc.setFont("helvetica", step.final ? "bold" : "normal");
      doc.setFontSize(9.5);
      const valW = doc.getTextWidth(text);
      const boxW = step.final ? Math.max(labelW, valW) + 16 : Math.max(labelW, valW);
      if (cx + boxW > x + maxW && i) {
        cx = x;
        py += rowH;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      doc.setTextColor(123, 134, 140);
      doc.text(step.label.toUpperCase(), cx + (step.final ? 8 : 0), py);
      if (step.final) {
        const soft = step.value == null ? [241, 243, 245] : hexRgb(s.soft || "#F1F3F5");
        const edge = step.value == null ? [123, 134, 140] : hexRgb(s.color);
        doc.setFillColor(soft[0], soft[1], soft[2]);
        doc.roundedRect(cx, py + 4, boxW, 16, 4, 4, "F");
        doc.setFillColor(edge[0], edge[1], edge[2]);
        doc.rect(cx, py + 4, 2.5, 16, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(9, 13, 70);
        doc.text(text, cx + 8, py + 15);
        cx += boxW + 8;
      } else {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(58, 64, 70);
        doc.text(text, cx, py + 15);
        cx += boxW + 8;
      }
    });
    return py + rowH;
  }

  function cardLayout(r: BriefingRow) {
    const inner = width - 28;
    const nameLines = wrapAt(r.name, "bold", 12.5, inner);
    const titleLines = wrapAt(r.title, "normal", 9.5, inner);
    const metaLines = wrapAt(`${r.department}  ·  ${r.level}  ·  Reports to ${r.manager}`, "normal", 8.5, inner);
    const overview = m.includeOverview === false ? [] : wrapAt(r.overview, r.overviewMissing ? "italic" : "normal", 9.5, inner);
    const rationale = r.changed ? wrapAt(r.rationale, r.rationaleMissing ? "italic" : "normal", 9.5, inner) : [];
    let h = 14;
    h += nameLines.length * 15;
    h += 2 + titleLines.length * 12;
    h += 2 + metaLines.length * 11;
    h += 34 + 8;
    if(m.includeOverview !== false) h += 10 + overview.length * 12;
    if (r.changed) h += 8 + 12 + rationale.length * 12;
    h += 16;
    return { h, nameLines, titleLines, metaLines, overview, rationale };
  }

  function drawHero(y: number) {
    doc.setFillColor(9, 13, 70);
    doc.roundedRect(left, y, width, 78, 10, 10, "F");
    doc.setFillColor(255, 221, 0);
    doc.roundedRect(left + 16, y + 16, 22, 22, 6, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(9, 13, 70);
    doc.text("CPA", left + 27, y + 30, { align: "center" });
    doc.setFontSize(9);
    doc.setTextColor(255, 221, 0);
    doc.text("CPA AUSTRALIA  ·  CONFIDENTIAL", left + 48, y + 26);
    doc.setFontSize(16);
    doc.setTextColor(255, 255, 255);
    doc.text(title, left + 48, y + 46);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(201, 205, 222);
    const sub = doc.splitTextToSize(`Leadership review pack. ${scopeSentence(m, rows.length)}.`, width - 64);
    doc.text(sub.slice(0, 2), left + 48, y + 62);
    return y + 90;
  }

  function drawBand(y: number) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(233, 236, 239);
    doc.setLineWidth(0.8);
    doc.roundedRect(left, y, width, 38, 8, 8, "FD");
    const stats: [string, string][] = [
      ["DATE", date],
      ["PEOPLE", String(rows.length)],
      ["RATING CHANGES", String(changedN)],
      ["SCOPE", (m.filters && m.filters.length) ? m.filters.join(" · ") : "All people in view"],
    ];
    let x = left + 14;
    stats.forEach((st, i) => {
      const colW = i === 3 ? width - 280 : 88;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(123, 134, 140);
      doc.text(st[0], x, y + 14);
      doc.setFontSize(9);
      doc.setTextColor(9, 13, 70);
      const val = doc.splitTextToSize(st[1], colW - 8);
      doc.text(val[0], x, y + 28);
      x += i === 3 ? colW : 88;
    });
    return y + 50;
  }

  function drawContinued(y: number) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(9, 13, 70);
    doc.text("CPA Australia  ·  Calibration briefing (continued)", left, y + 8);
    doc.setDrawColor(233, 236, 239);
    doc.setLineWidth(0.6);
    doc.line(left, y + 14, right, y + 14);
    return y + 26;
  }

  function drawCard(r: BriefingRow, y: number) {
    const layout = cardLayout(r);
    const h = layout.h;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(233, 236, 239);
    doc.setLineWidth(0.8);
    doc.roundedRect(left, y, width, h, 9, 9, "FD");
    let ty = y + 18;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.setTextColor(9, 13, 70);
    doc.text(layout.nameLines, left + 14, ty);
    ty += layout.nameLines.length * 15;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(58, 64, 70);
    doc.text(layout.titleLines, left + 14, ty);
    ty += layout.titleLines.length * 12;
    doc.setFontSize(8.5);
    doc.setTextColor(123, 134, 140);
    doc.text(layout.metaLines, left + 14, ty);
    ty += layout.metaLines.length * 11 + 6;
    ty = drawRatingTrail(r, left + 14, ty, width - 28);
    if(m.includeOverview !== false){
    doc.setDrawColor(242, 242, 242);
    doc.line(left + 14, ty, right - 14, ty);
    ty += 14;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(123, 134, 140);
    doc.text("SELECTED PDP DETAILS", left + 14, ty);
    ty += 12;
    doc.setFont("helvetica", r.overviewMissing ? "italic" : "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(r.overviewMissing ? 154 : 58, r.overviewMissing ? 163 : 64, r.overviewMissing ? 170 : 70);
    doc.text(layout.overview, left + 14, ty);
    ty += layout.overview.length * 12;
    }
    if (r.changed) {
      ty += 8;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(123, 134, 140);
      doc.text("CHANGE RATIONALE", left + 14, ty);
      ty += 12;
      doc.setFont("helvetica", r.rationaleMissing ? "italic" : "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(r.rationaleMissing ? 154 : 58, r.rationaleMissing ? 163 : 64, r.rationaleMissing ? 170 : 70);
      doc.text(layout.rationale, left + 14, ty);
    }
    return y + h + 10;
  }

  let y = 36;
  y = drawHero(y);
  y = drawBand(y);
  if (!rows.length) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(154, 163, 170);
    doc.text("No people match the current briefing filters.", left, y + 24);
  }
  rows.forEach((r) => {
    const h = cardLayout(r).h;
    if (y + h > pageH - 48) {
      doc.addPage();
      y = drawContinued(36);
    }
    y = drawCard(r, y);
  });
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setDrawColor(233, 236, 239);
    doc.setLineWidth(0.6);
    doc.line(40, pageH - 32, pageW - 40, pageH - 32);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(123, 134, 140);
    doc.text(`Confidential  ·  CPA Australia performance calibration  ·  ${date}`, 40, pageH - 20);
    doc.text(`${i} / ${total}`, pageW - 40, pageH - 20, { align: "right" });
  }
  return { doc, filename: filename(m), pages: total };
}

export function downloadPdf(meta: BriefingMeta | undefined, rows: BriefingRow[]): { ok: boolean; reason?: string } {
  try {
    const built = createPdfDocument(meta, rows);
    built.doc.save(built.filename);
    return { ok: true };
  } catch {
    return openPrint(meta, rows);
  }
}
