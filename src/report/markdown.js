import { findInsights } from "../analysis/insights.js";
import { formatDuration, formatMilestone, formatNumber, formatPercent, STATUS_LABELS } from "./format.js";

const escapeCell = (value) => String(value).replace(/[\\|`*_<>[\]]/g, "\\$&").replace(/\s+/g, " ");
const table = (headers, rows) => [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map(escapeCell).join(" | ")} |`)].join("\n");

/** A shareable Markdown report of one simulation, with an optional offer comparison. */
export function markdownReport(result, { offers = null } = {}) {
  const { scenario, targetClock } = result;
  const clock = targetClock === "playtime" ? "time played" : "elapsed time";
  const items = [...result.businesses, ...(scenario.rebirth.enabled ? [result.firstRebirth] : [])];
  const sections = [
    `# ${escapeCell(scenario.name)}`,
    scenario.description ? escapeCell(scenario.description) : "",
    `${result.trials} simulated players over ${formatDuration(result.durationSeconds)}, seed ${result.seed}. Milestones use ${clock}. Percentiles count players who never got there as later than everyone who did.`,
    "## Findings",
    findInsights(result).map((f) => `- **${escapeCell(f.title)}** (${f.severity}). ${escapeCell(f.detail)}${f.suggestion ? ` ${escapeCell(f.suggestion)}` : ""}`).join("\n") || "No problems found.",
    "## Milestones",
    table(["Milestone", "Median", "P10", "P90", "Reached", "Target", "Status"], items.map((b) => [b.name, formatMilestone(b[targetClock].median), formatMilestone(b[targetClock].p10), formatMilestone(b[targetClock].p90), `${b.reached}/${result.trials}`, b.targetHours > 0 ? formatDuration(b.targetHours * 3600) : "—", STATUS_LABELS[b.status] ?? "—"])),
    "## Final state",
    table(["Measure", "P10", "Median", "P90"], [["Cash", result.final.cash], ["Lifetime revenue", result.final.earned], ["Net income per second", result.final.netPerSecond], ["Rebirths", result.final.rebirths]].map(([name, s]) => [name, formatNumber(s.p10), formatNumber(s.median), formatNumber(s.p90)])),
    "## Where the money went",
    table(["Item", "Average per player"], [["Revenue", result.ledger.revenue], ["Wages", -result.ledger.wages], ["Overhead and upkeep", -result.ledger.upkeep], ["Tax", -result.ledger.tax], ["Bills left unpaid", result.ledger.unpaid], ["Businesses", -result.ledger.businesses], ["Upgrades", -result.ledger.upgrades], ["Hiring", -result.ledger.employees], ["Machines", -result.ledger.machines], ["Cash skills", -result.ledger.skills], ["Given up in rebirths", -result.ledger.rebirths]].map(([name, value]) => [name, formatNumber(value)])),
  ];
  if (offers?.variants.length)
    sections.push("## Paid offers", table(["Offer", "Robux", "Compared on", "Without", "With", "Lifetime revenue"], offers.variants.map((v) => [v.name, v.priceRobux, v.headline?.name ?? "—", formatMilestone(v.headline?.before), formatMilestone(v.headline?.after), v.earnedRatio === null ? "—" : `${formatPercent(v.earnedRatio)} of baseline`])));
  sections.push("---", "Made with Roblox Economy Simulator. These are model estimates based on the scenario's assumptions. Check them against real playtest data.");
  return sections.filter(Boolean).join("\n\n") + "\n";
}

/** Percentile bands over time as CSV, for spreadsheets. */
export function seriesCsv(result) {
  const keys = Object.keys(result.series).filter((key) => key !== "time");
  const header = ["seconds", ...keys.flatMap((key) => ["p10", "median", "p90"].map((p) => `${key}_${p}`))];
  const rows = result.series.time.map((time, i) => [time, ...keys.flatMap((key) => ["p10", "median", "p90"].map((p) => result.series[key][p][i] ?? ""))]);
  return [header, ...rows].map((row) => row.join(",")).join("\n") + "\n";
}

/** Results as plain JSON, without the sampled series of internal use only. */
export const resultJson = (result) => JSON.stringify({ generator: "roblox-economy-simulator", ...result }, null, 2);
