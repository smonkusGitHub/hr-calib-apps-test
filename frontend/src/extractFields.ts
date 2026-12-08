import type { Objective } from "./types";
import { commentText } from "./richText";
import { formatWeightPercent } from "./selectors";

/** Display source evidence faithfully, including its distinct missing states. */
export function goalSectionLabel(section?: string): string {
  const labels: Record<string, string> = { "Mid-Year Assessment": "Mid-year", "My Development Goals": "Development", "My Performance Goals": "Performance", "My Team Goal": "Team", "My Values Goal": "Values", "My Leadership Goal": "Leadership" };
  return labels[section || ""] || section || "Goal";
}

export function ratingStatusLabel(status?: string | null): string {
  if (status === "too_new_to_rate") return "Too new to rate";
  if (status === "unrated") return "Unrated";
  return "Not supplied";
}

export function sourceRatingLabel(value: number | null | undefined, status?: string | null): string {
  return value == null ? ratingStatusLabel(status) : String(value);
}

export function sourceDateLabel(value?: string | null): string {
  if (!value) return "Not supplied";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "Not supplied" : date.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function goalEvidenceText(goal: Objective): string {
  return [
    `${goalSectionLabel(goal.section)}: ${commentText(goal.objective_name)}`,
    `Official: ${sourceRatingLabel(goal.rating, goal.rating_status)}; Self: ${sourceRatingLabel(goal.self_rating, goal.self_rating_status)}; Weight: ${formatWeightPercent(goal.weight) ?? "Not supplied"}`,
    goal.category ? `Category: ${commentText(goal.category)}` : "",
    goal.metric ? `Measure: ${commentText(goal.metric)}` : "",
    `${goal.comment_label || "Leader evidence"}: ${commentText(goal.comments) || "Not supplied"}`,
    `Employee evidence: ${commentText(goal.self_comment) || "Not supplied"}`,
  ].filter(Boolean).join("\n");
}

