#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { balance } from "./analysis/balance.js";
import { compareBranches, compareOffers } from "./analysis/compare.js";
import { findInsights } from "./analysis/insights.js";
import { simulate } from "./engine/simulate.js";
import { ScenarioError, loadScenario } from "./model/schema.js";
import { STATUS_LABELS, formatDuration, formatMilestone, formatNumber, formatPercent } from "./report/format.js";
import { luauModule } from "./report/luau.js";
import { markdownReport, resultJson, seriesCsv } from "./report/markdown.js";

const DEFAULT_SCENARIO = fileURLToPath(new URL("../examples/restaurant-empire.json", import.meta.url));

const HELP = `Roblox Economy Simulator

Usage: node src/cli.js [command] [scenario.json] [options]

Commands
  simulate   Run a scenario and print a summary (default)
  balance    Find prices that meet the scenario's target times
  offers     Compare gamepasses and boosts
  branches   Compare the exclusive choices in the skill tree
  report     Write a Markdown report
  csv        Write cash and income over time as CSV
  luau       Write a Roblox ModuleScript with the prices and formulas
  validate   Check a scenario without running it
  convert    Upgrade a version 1 scenario to the current format

Options
  --json           Print full results as JSON
  --out <file>     Write the output to a file. For balance, saves the new scenario
  --trials <n>     Override the number of simulated players
  --seed <n>       Override the random seed
  --hours <n>      Override the simulated duration
  --step <n>       Override the step size in seconds
  --help           Show this help

Without a scenario, the restaurant example is used.`;

function scenarioFrom(input, values) {
  const { scenario, warnings, migrated } = loadScenario(input);
  const overrides = { trials: values.trials, seed: values.seed, durationHours: values.hours, stepSeconds: values.step };
  for (const [key, value] of Object.entries(overrides)) if (value !== undefined) scenario.simulation[key] = Number(value);
  return { scenario, warnings, migrated };
}

function printSummary(result) {
  const { targetClock } = result;
  console.log(`${result.scenario.name}: ${result.trials} players, ${formatDuration(result.durationSeconds)}, seed ${result.seed}`);
  const items = [...result.businesses, ...(result.scenario.rebirth.enabled ? [result.firstRebirth] : [])];
  console.table(
    items.map((b) => ({
      milestone: b.name,
      [targetClock === "playtime" ? "median (played)" : "median"]: formatMilestone(b[targetClock].median),
      "P10 to P90": b[targetClock].p90 === 0 ? "" : b[targetClock].p10 === null ? "" : `${formatMilestone(b[targetClock].p10)} to ${formatMilestone(b[targetClock].p90)}`,
      reached: `${b.reached}/${result.trials}`,
      target: b.targetHours > 0 ? formatDuration(b.targetHours * 3600) : "",
      status: STATUS_LABELS[b.status] ?? "",
    })),
  );
  const { final } = result;
  console.log(`Median final cash ${formatNumber(final.cash.median)}, net income ${formatNumber(final.netPerSecond.median)}/s, rebirths ${final.rebirths.median}\n`);
  for (const f of findInsights(result)) console.log(`[${f.severity}] ${f.title}\n    ${f.detail}${f.suggestion ? `\n    ${f.suggestion}` : ""}`);
}

function printComparison(comparison) {
  if (!comparison.variants.length) return console.log("Nothing to compare in this scenario.");
  console.table(
    comparison.variants.map((v) => ({
      option: v.name,
      ...(v.priceRobux === undefined ? {} : { robux: v.priceRobux }),
      milestone: v.headline?.name ?? "",
      baseline: formatMilestone(v.headline?.before),
      "with it": formatMilestone(v.headline?.after),
      "lifetime revenue": v.earnedRatio === null ? "" : `${formatPercent(v.earnedRatio)} of baseline`,
    })),
  );
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { json: { type: "boolean" }, out: { type: "string" }, trials: { type: "string" }, seed: { type: "string" }, hours: { type: "string" }, step: { type: "string" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return console.log(HELP);
  const commands = ["simulate", "balance", "offers", "branches", "report", "csv", "luau", "validate", "convert"];
  // `node src/cli.js scenario.json`, the version 1 form, still works.
  const command = commands.includes(positionals[0]) ? positionals.shift() : "simulate";
  if (positionals.length > 1) throw new Error(`Unexpected argument "${positionals[1]}". Run with --help to see the options.`);
  const path = positionals[0] ?? DEFAULT_SCENARIO;
  let input;
  try {
    input = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(error.code === "ENOENT" ? `No file or command called "${path}". Run with --help to see the options.` : `Could not read ${path}: ${error.message}`);
  }
  const { scenario, warnings, migrated } = scenarioFrom(input, values);
  for (const w of warnings) console.error(`Warning: ${w.path}: ${w.message}`);
  const output = async (text) => {
    if (!values.out) return process.stdout.write(text);
    await writeFile(values.out, text);
    console.error(`Saved ${values.out}`);
  };
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

  switch (command) {
    case "simulate": {
      const result = simulate(scenario);
      if (values.json || values.out) return output(`${resultJson(result)}\n`);
      return printSummary(result);
    }
    case "balance": {
      const result = balance(scenario);
      if (values.out) await output(json(result.scenario));
      if (values.json) return process.stdout.write(json(result));
      console.log(result.improved ? `${result.met} of ${result.total} targets met.` : "No better settings were found, so nothing was changed.");
      console.table(result.goals.map((g) => ({ goal: g.name, target: formatDuration(g.targetHours * 3600), before: formatMilestone(g.before), after: formatMilestone(g.after), status: STATUS_LABELS[g.afterStatus] })));
      if (result.changes.length) console.table(result.changes.map(({ name, setting, before, after }) => ({ name, setting, before, after })));
      if (result.improved && !values.out) console.log("Add --out balanced.json to save the new scenario.");
      return;
    }
    case "offers":
    case "branches": {
      const comparison = (command === "offers" ? compareOffers : compareBranches)(scenario);
      return values.json || values.out ? output(json(comparison)) : printComparison(comparison);
    }
    case "report":
      return output(markdownReport(simulate(scenario), { offers: scenario.offers.length ? compareOffers(scenario) : null }));
    case "csv":
      return output(seriesCsv(simulate(scenario)));
    case "luau":
      return output(luauModule(scenario));
    case "validate":
      loadScenario(scenario);
      return console.log(`${scenario.name} is valid.${migrated ? " It uses the version 1 format, which is converted when opened." : ""}`);
    default:
      return output(json(scenario));
  }
}

main().catch((error) => {
  console.error(error instanceof ScenarioError ? `This scenario has problems:\n${error.message}` : error.message);
  process.exitCode = 1;
});
