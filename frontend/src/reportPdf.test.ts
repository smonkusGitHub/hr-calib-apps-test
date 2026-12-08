import { describe, expect, it } from "vitest";
import { contextLines, createReportPdf, reportFilename, type ReportBlock, type ReportContext } from "./reportPdf";

// 1×1 white PNG: stands in for a chart image rendered off screen.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";

const ctx: ReportContext = {
  title: "Calibration dashboard", reviewYear: "2026", view: "Finance calibration · Casey Fiction's team",
  filters: ["OLT : OLT", "Department : Finance"], included: 41, excluded: 2, generated: new Date("2026-11-26T00:00:00Z"), fileSlug: "dashboard",
};

/** Uncompressed PDF text, with jsPDF's escaped parentheses restored, for content checks. */
function text(blocks: ReportBlock[], context = ctx) {
  const built = createReportPdf(context, blocks, { compress: false });
  return { ...built, raw: built.doc.output().replace(/\\([()\\])/g, "$1") };
}

describe("report PDF", () => {
  it("prints the review year, view, filters and population, and a confidential footer on every page", () => {
    expect(contextLines(ctx)).toEqual([
      "Review year: 2026", "View: Finance calibration · Casey Fiction's team",
      "Filters: OLT : OLT  ·  Department : Finance", "Population: 41 people included, 2 people excluded from review",
    ]);
    expect(contextLines({ ...ctx, view: null, filters: [], excluded: 0, included: 1 })).toEqual([
      "Review year: 2026", "View: All my authorised teams", "Filters: None", "Population: 1 person included",
    ]);
    const rows = Array.from({ length: 120 }, (_, i) => [`Person ${i}`, "Analyst", "L3"]);
    const { raw, pages } = text([{ kind: "table", columns: ["Employee", "Position", "Level"], rows }]);
    expect(pages).toBeGreaterThan(2);
    expect(raw).toContain("Review year: 2026");
    expect(raw).toContain("Filters: OLT : OLT");
    expect(raw.match(/Confidential · CPA Australia performance calibration/g)).toHaveLength(pages);
    expect(raw).toContain(`${pages} / ${pages}`);
    expect(reportFilename(ctx)).toBe("CPA-calibration-dashboard-2026-11-26.pdf");
  });

  it("splits long tables across pages, repeating the header, and never drops a row", () => {
    const rows = Array.from({ length: 150 }, (_, i) => [`Fictional person ${String(i).padStart(3, "0")}`, "Analyst"]);
    const { raw, pages } = text([{ kind: "table", columns: ["Employee", "Position"], rows }]);
    for (const [name] of rows) expect(raw).toContain(name);
    expect(raw.match(/\(Employee\) Tj/g)!.length).toBe(pages);                    // header on every page of the table
  });

  it("wraps long cells and paragraphs instead of clipping them", () => {
    const long = "This rationale is deliberately long so that it must wrap across several lines inside a narrow table cell without losing any words at all";
    const { raw } = text([{ kind: "paragraph", text: long.repeat(3) }, { kind: "table", columns: ["Name", "Rationale"], widths: [1, 1], rows: [["Fictional", long]] }]);
    for (const word of ["deliberately", "narrow", "losing", "words"]) expect(raw).toContain(word);
    expect(raw).not.toContain(long);                                              // the cell was split into lines
  });

  it("places charts and legends, and starts sections on new pages when asked", () => {
    const blocks: ReportBlock[] = [
      { kind: "heading", text: "Overview" }, { kind: "chart", image: PNG, aspect: 2, caption: "Rating distribution" },
      { kind: "legend", items: [{ label: "1 Underperforming", color: "#7B868C" }, { label: "5 Role modelling", color: "#712B90" }] },
      { kind: "pageBreak" }, { kind: "heading", text: "Movement" }, { kind: "pageBreak" }, { kind: "heading", text: "Performers" },
    ];
    const { raw, pages } = text(blocks);
    expect(pages).toBe(3);
    expect(raw).toMatch(/\/Subtype \/Image/);
    for (const label of ["Overview", "Movement", "Performers", "Rating distribution", "5 Role modelling"]) expect(raw).toContain(label);
    expect(raw).toContain("Calibration dashboard (continued)");
  });

  it("shows an explicit empty message for a table with no rows", () => {
    expect(text([{ kind: "table", columns: ["Employee"], rows: [], empty: "No low performers in this view." }]).raw).toContain("No low performers in this view.");
  });
});
