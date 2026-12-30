import assert from "node:assert/strict";
import test from "node:test";
import { simulate } from "../src/engine/simulate.js";
import { formatDuration, formatNumber } from "../src/report/format.js";
import { luauModule } from "../src/report/luau.js";
import { markdownReport, resultJson, seriesCsv } from "../src/report/markdown.js";
import { basic, readExample } from "./helpers.js";

test("numbers and durations are short and readable", () => {
  assert.deepEqual([0, 5, 12.345, 999, 1000, 1234, 999999, 1e6, 2.5e15, -4200, 1e40].map(formatNumber), ["0", "5", "12.35", "999", "1K", "1.23K", "1M", "1M", "2.5Qa", "−4.2K", "1.00e+40"]);
  assert.deepEqual([0, 45, 60, 90, 3600, 5400, 864000].map(formatDuration), ["0s", "45s", "1 min", "1.5 min", "1 h", "1.5 h", "10 days"]);
  assert.equal(formatNumber(null), "—");
});

test("reports escape names and include every section", () => {
  const scenario = basic({ name: "A | B <script>" });
  scenario.businesses[0].name = "Shop | *bold*";
  const text = markdownReport(simulate(scenario));
  assert.ok(text.includes("# A \\| B \\<script\\>"));
  assert.ok(text.includes("| Shop \\| \\*bold\\* |"));
  for (const heading of ["Findings", "Milestones", "Final state", "Where the money went"]) assert.ok(text.includes(`## ${heading}`));
});

test("the time series exports as a regular CSV", () => {
  const rows = seriesCsv(simulate(basic())).trim().split("\n").map((line) => line.split(","));
  assert.equal(rows.length, 162);
  assert.ok(rows.every((row) => row.length === rows[0].length));
  assert.deepEqual(rows.at(-1).slice(0, 4), ["100", "1000", "1000", "1000"]);
});

test("results export as JSON that can be read back", () => {
  const parsed = JSON.parse(resultJson(simulate(basic())));
  assert.equal(parsed.final.cash.median, 1000);
  assert.deepEqual(simulate(parsed.scenario).final, parsed.final);
});

test("the Luau module holds the scenario's numbers and escapes text", () => {
  const scenario = readExample("rebirth-simulator");
  scenario.name = "Line one\nerror('x')";
  scenario.businesses[0].name = 'Say "hi" \\ ok';
  const source = luauModule(scenario);
  assert.ok(source.startsWith("--!strict\n-- Economy settings for Line one error('x')\n"));
  assert.ok(source.includes('name = "Say \\"hi\\" \\\\ ok"'));
  assert.ok(source.includes("return ((5000 * (1.9 ^ n)) + (2500 * (n ^ 2)))"));
  assert.ok(!source.includes("undefined") && !source.includes("NaN") && !source.includes("[object"));
});
