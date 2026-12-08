import { describe, expect, it } from "vitest";
import {
  buildRows,
  createPdfDocument,
  filename,
  ratingSteps,
  ratingText,
  renderHTML,
  scopeSentence,
  type BriefingPerson,
} from "./briefingReport";

const people: BriefingPerson[] = [
  {
    id: "1", name: "Amelia Wilson", title: "Analyst", department: "Finance", manager: "Sarah Jenkins",
    level: "Level 3", ly: 3, orig: 3, ty: 4, overview: "Strong year.", rationale: "Promoted for stretch delivery.",
  },
  {
    id: "2", name: "Benjamin Walker", title: "Lead", department: "IT", manager: "David Chen",
    level: "Level 4", ly: 4, orig: 4, ty: 4, overview: "", rationale: "",
  },
];

describe("buildRows", () => {
  it("marks a calibrated change and keeps unchanged people", () => {
    const rows = buildRows(people);
    expect(rows).toHaveLength(2);
    expect(rows[0].name).toBe("Amelia Wilson");
    expect(rows[0].changed).toBe(true);
    expect(rows[0].changedRating).toBe(4);
    expect(rows[0].ty).toBe(3);
    expect(rows[1].changed).toBe(false);
    expect(rows[1].overview).toBe("No overall summary was submitted.");
  });

  it("can keep rating changes only", () => {
    expect(buildRows(people, { changedOnly: true })).toHaveLength(1);
  });
});

describe("ratingSteps", () => {
  it("labels a non-consecutive comparison cycle accurately", () => {
    const row = buildRows([{ ...people[1], reviewCycle: "2026", comparisonCycle: "2024" }])[0];
    expect(ratingSteps(row).map((s) => s.label)).toEqual(["2024", "2026"]);
  });
  it("shows last year → this year when unchanged", () => {
    const row = buildRows(people)[1];
    expect(ratingSteps(row).map((s) => s.label)).toEqual(["Last year", "This year"]);
    expect(ratingSteps(row).at(-1)?.final).toBe(true);
  });

  it("shows last year → submitted → calibrated when changed", () => {
    const row = buildRows(people)[0];
    expect(ratingSteps(row).map((s) => [s.label, s.value])).toEqual([
      ["Last year", 3],
      ["Submitted", 3],
      ["Calibrated", 4],
    ]);
  });
});

describe("briefing helpers", () => {
  it("formats rating text and scope", () => {
    expect(ratingText(5)).toContain("Role modelling");
    expect(scopeSentence({ filters: [] }, 2)).toContain("2 people");
    expect(filename({ fileSlug: "Finance: IT" }, new Date("2026-09-19T00:00:00Z"))).toBe(
      "CPA-calibration-briefing-Finance-IT-2026-09-19.pdf",
    );
  });

  it("builds a multi-page PDF without throwing", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...people[0], id: String(i), name: `Person ${i}` }));
    const built = createPdfDocument({ title: "Performance calibration briefing" }, buildRows(many));
    expect(built.pages).toBeGreaterThanOrEqual(1);
    expect(built.filename).toMatch(/CPA-calibration-briefing/);
  });

  it("renders HTML trail without solid rating pills", () => {
    const html = renderHTML({ title: "Performance calibration briefing" }, buildRows(people));
    expect(html).toContain("rating-trail");
    expect(html).toContain("Calibrated");
    expect(html).not.toMatch(/class="pill"/);
  });
});

describe("rating descriptions and the overall self rating", () => {
  const decimals: BriefingPerson[] = [{ ...people[0], id: "3", name: "Casey Decimal", ly: 3.73, orig: 3, ty: 3, self: 3.8 }];

  it("shows the recorded score with its rating-category description, never 'source score'", () => {
    expect(ratingText(3.8)).toBe("3.8 – Advancing");
    expect(ratingText(3.73)).toBe("3.73 – Advancing");
    expect(ratingText(3.49)).toBe("3.49 – Performing");
    expect(ratingText(4.5)).toBe("4.5 – Role modelling");
    expect(ratingText(2.1)).toBe("2.1 – Varying");
    expect(ratingText(4)).toBe("4 – Advancing");
    expect(ratingText(5)).toBe("5 – Role modelling");
    expect(ratingText(null)).toBe("—");
    const html = renderHTML({}, buildRows(decimals));
    expect(html).toContain("3.73 – Advancing");
    expect(html.toLowerCase()).not.toContain("source score");
  });

  it("adds the overall self rating only when it is selected", () => {
    const rows = buildRows(decimals);
    expect(ratingSteps(rows[0]).map((s) => s.label)).not.toContain("Overall self rating");
    expect(ratingSteps(rows[0], true)[0]).toEqual({ label: "Overall self rating", value: 3.8, aside: true });
    expect(renderHTML({}, rows)).not.toContain("Overall self rating");
    const html = renderHTML({ includeSelfRating: true }, rows);
    expect(html).toContain("Overall self rating");
    expect(html).toContain("3.8 – Advancing");
    // The self rating sits beside the rating path, not as a step in it.
    expect(html).toMatch(/Overall self rating.*?<span class="rt-arrow" aria-hidden="true">\|<\/span>/s);
    expect(() => createPdfDocument({ includeSelfRating: true }, rows)).not.toThrow();
    expect(renderHTML({ includeSelfRating: true }, buildRows([{ ...decimals[0], self: null }]))).toContain("Overall self rating");
  });
});
