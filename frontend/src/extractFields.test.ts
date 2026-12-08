import { expect, it } from "vitest";
import { goalEvidenceText, sourceDateLabel } from "./extractFields";

it("preserves source evidence and distinguishes missing ratings in reports", () => {
  const evidence = goalEvidenceText({ section: "My Development Goals", objective_name: "Learn a skill", metric: "Complete accreditation", category: "Development", weight: 0,
    rating: null, rating_status: "unrated", self_rating: null, self_rating_status: "too_new_to_rate", comments: "Leader evidence\nAdditional contribution", self_comment: "Employee evidence" });
  expect(evidence).toContain("Development: Learn a skill");
  expect(evidence).toContain("Official: Unrated; Self: Too new to rate; Weight: 0%");
  expect(evidence).toContain("Measure: Complete accreditation");
  expect(evidence).toContain("Category: Development");
  expect(evidence).toContain("Leader evidence\nAdditional contribution");
  expect(evidence).toContain("Employee evidence");
  expect(evidence).not.toContain("25%");
});

it("formats source dates without inventing dates when missing", () => {
  expect(sourceDateLabel("2020-02-01")).toBe("1 Feb 2020");
  expect(sourceDateLabel(null)).toBe("Not supplied");
});

