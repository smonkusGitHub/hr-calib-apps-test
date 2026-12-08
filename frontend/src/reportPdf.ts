import { jsPDF } from "jspdf";

/**
 * Multi-page A4 report builder shared by the Curve and Dashboard PDFs.
 *
 * Everything is drawn from data the browser already holds for the signed-in person's authorised,
 * filtered view: no extra records are fetched. Text blocks wrap, tables split across pages with their
 * header repeated, and charts (pre-rendered images) are scaled to the page width and moved to a new page
 * rather than clipped. Every page carries the report context and a confidential footer.
 */

export interface ReportContext {
  title: string;
  /** Review year shown in the report, e.g. "2026". */
  reviewYear?: string | null;
  /** Saved view or proxy perspective, e.g. "Finance calibration" or "Casey Fiction's team". */
  view?: string | null;
  /** Active filter chips, e.g. ["OLT : OLT", "Department : Finance"]. */
  filters: string[];
  included: number;
  excluded: number;
  generated?: Date;
  fileSlug: string;
}

export type ReportBlock =
  | { kind: "heading"; text: string }
  | { kind: "subheading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "stats"; items: { label: string; value: string }[] }
  | { kind: "chart"; image: string; aspect: number; caption?: string }
  | { kind: "legend"; items: { label: string; color: string }[] }
  | { kind: "table"; columns: string[]; rows: string[][]; widths?: number[]; empty?: string }
  | { kind: "pageBreak" };

const MARGIN = 40;
const FOOTER = 40;
const INK: [number, number, number] = [58, 64, 70];
const MUTED: [number, number, number] = [123, 134, 140];
const NAVY: [number, number, number] = [9, 13, 70];

export function formatReportDate(date: Date): string {
  return date.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
}

export function contextLines(ctx: ReportContext): string[] {
  const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
  return [
    `Review year: ${ctx.reviewYear || "Not recorded"}`,
    `View: ${ctx.view || "All my authorised teams"}`,
    `Filters: ${ctx.filters.length ? ctx.filters.join("  ·  ") : "None"}`,
    `Population: ${people(ctx.included)} included${ctx.excluded ? `, ${people(ctx.excluded)} excluded from review` : ""}`,
  ];
}

export function reportFilename(ctx: ReportContext, date = ctx.generated || new Date()): string {
  const slug = ctx.fileSlug.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `CPA-calibration-${slug}-${date.toISOString().slice(0, 10)}.pdf`;
}

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = Number.parseInt(full, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : MUTED;
}

export function createReportPdf(ctx: ReportContext, blocks: ReportBlock[], options: { compress?: boolean } = {}) {
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: options.compress ?? true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - MARGIN * 2;
  const bottom = pageH - FOOTER - 12;
  const generated = ctx.generated || new Date();
  let y = MARGIN;

  const font = (style: "normal" | "bold" | "italic", size: number, color: [number, number, number] = INK) => {
    doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(color[0], color[1], color[2]);
  };
  const wrap = (text: string, w: number): string[] => doc.splitTextToSize(text, w);

  function continuation() {
    font("bold", 8, MUTED);
    doc.text(`${ctx.title} (continued)`, MARGIN, MARGIN);
    return MARGIN + 16;
  }
  function newPage() { doc.addPage(); y = continuation(); }
  function ensure(height: number) { if (y + height > bottom) newPage(); }

  // First-page header: brand band, title and the report context.
  doc.setFillColor(...NAVY);
  doc.roundedRect(MARGIN, y, width, 62, 10, 10, "F");
  font("bold", 9, [255, 221, 0]);
  doc.text("CPA AUSTRALIA  ·  CONFIDENTIAL", MARGIN + 16, y + 22);
  font("bold", 17, [255, 255, 255]);
  doc.text(ctx.title, MARGIN + 16, y + 44);
  y += 76;
  font("normal", 9, INK);
  for (const line of contextLines(ctx)) {
    const lines = wrap(line, width);
    ensure(lines.length * 12);
    doc.text(lines, MARGIN, y + 9);
    y += lines.length * 12;
  }
  font("normal", 8, MUTED);
  doc.text(`Generated ${formatReportDate(generated)} from the authorised, filtered view. Restricted to people with access to these employees.`, MARGIN, y + 9);
  y += 22;

  for (const block of blocks) {
    if (block.kind === "pageBreak") { newPage(); continue; }
    if (block.kind === "heading" || block.kind === "subheading") {
      const size = block.kind === "heading" ? 14 : 11;
      ensure(size + 40);                                    // keep a heading with the start of its content
      y += block.kind === "heading" ? 8 : 4;
      font("bold", size, NAVY);
      const lines = wrap(block.text, width);
      doc.text(lines, MARGIN, y + size);
      y += lines.length * (size + 4) + 6;
      continue;
    }
    if (block.kind === "paragraph") {
      font("normal", 9, INK);
      for (const line of wrap(block.text, width)) { ensure(12); doc.text(line, MARGIN, y + 9); y += 12; }
      y += 6;
      continue;
    }
    if (block.kind === "stats") {
      const perRow = Math.min(4, block.items.length) || 1;
      const gap = 8, w = (width - gap * (perRow - 1)) / perRow;
      for (let i = 0; i < block.items.length; i += perRow) {
        ensure(46);
        block.items.slice(i, i + perRow).forEach((item, j) => {
          const x = MARGIN + j * (w + gap);
          doc.setFillColor(244, 246, 248); doc.roundedRect(x, y, w, 40, 6, 6, "F");
          font("normal", 7.5, MUTED); doc.text(wrap(item.label, w - 12)[0], x + 6, y + 13);
          font("bold", 13, NAVY); doc.text(wrap(item.value, w - 12)[0], x + 6, y + 31);
        });
        y += 48;
      }
      y += 4;
      continue;
    }
    if (block.kind === "chart") {
      const h = Math.min(width / block.aspect, bottom - MARGIN - 40);
      const w = h * block.aspect;
      ensure(h + (block.caption ? 16 : 4));
      doc.addImage(block.image, "PNG", MARGIN + (width - w) / 2, y, w, h, undefined, "FAST");
      y += h + 4;
      if (block.caption) { font("italic", 8, MUTED); doc.text(wrap(block.caption, width)[0], MARGIN, y + 8); y += 12; }
      y += 6;
      continue;
    }
    if (block.kind === "legend") {
      font("normal", 8.5, INK);
      let x = MARGIN;
      ensure(14);
      for (const item of block.items) {
        const w = doc.getTextWidth(item.label) + 22;
        if (x + w > MARGIN + width) { x = MARGIN; y += 14; ensure(14); }
        doc.setFillColor(...hexRgb(item.color)); doc.roundedRect(x, y + 1, 9, 9, 2, 2, "F");
        doc.text(item.label, x + 13, y + 9);
        x += w;
      }
      y += 20;
      continue;
    }
    if (block.kind === "table") {
      const total = (block.widths || block.columns.map(() => 1)).reduce((a, b) => a + b, 0);
      const widths = (block.widths || block.columns.map(() => 1)).map((w) => (w / total) * width);
      const pad = 4;
      const header = () => {
        font("bold", 8, NAVY);
        const lines = block.columns.map((c, i) => wrap(c, widths[i] - pad * 2));
        const h = Math.max(...lines.map((l) => l.length)) * 10 + pad * 2;
        doc.setFillColor(237, 240, 244); doc.rect(MARGIN, y, width, h, "F");
        let x = MARGIN;
        lines.forEach((l, i) => { doc.text(l, x + pad, y + pad + 8); x += widths[i]; });
        y += h;
      };
      ensure(40);
      header();
      if (!block.rows.length) {
        font("italic", 8.5, MUTED); doc.text(block.empty || "No people in this group.", MARGIN + pad, y + 13); y += 22;
        continue;
      }
      block.rows.forEach((row, r) => {
        font("normal", 8.5, INK);
        const lines = row.map((cell, i) => wrap(cell ?? "", widths[i] - pad * 2));
        const h = Math.max(1, ...lines.map((l) => l.length)) * 10.5 + pad * 2;
        if (y + h > bottom) { newPage(); header(); font("normal", 8.5, INK); }
        if (r % 2) { doc.setFillColor(250, 251, 252); doc.rect(MARGIN, y, width, h, "F"); }
        let x = MARGIN;
        lines.forEach((l, i) => { doc.text(l, x + pad, y + pad + 8); x += widths[i]; });
        y += h;
      });
      y += 10;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(233, 236, 239); doc.setLineWidth(0.6);
    doc.line(MARGIN, pageH - FOOTER + 8, pageW - MARGIN, pageH - FOOTER + 8);
    font("normal", 7.5, MUTED);
    const scope = `${ctx.reviewYear || "Review year not recorded"} · ${ctx.view || "All my authorised teams"}${ctx.filters.length ? ` · ${ctx.filters.length} filter${ctx.filters.length === 1 ? "" : "s"}` : ""}`;
    doc.text(`Confidential · CPA Australia performance calibration · ${scope} · ${formatReportDate(generated)}`, MARGIN, pageH - FOOTER + 20, { maxWidth: width - 50 });
    doc.text(`${i} / ${pages}`, pageW - MARGIN, pageH - FOOTER + 20, { align: "right" });
  }
  return { doc, filename: reportFilename(ctx, generated), pages };
}

export function downloadReportPdf(ctx: ReportContext, blocks: ReportBlock[]): { ok: boolean; reason?: string } {
  try {
    const built = createReportPdf(ctx, blocks);
    built.doc.save(built.filename);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "The PDF could not be created." };
  }
}
