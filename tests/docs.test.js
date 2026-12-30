import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { simulate } from "../src/engine/simulate.js";
import { EFFECTS, FIELDS } from "../src/model/fields.js";
import { BONUS_FORMULAS, COST_FORMULAS } from "../src/model/formulas.js";
import { loadScenario } from "../src/model/schema.js";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

test("every setting, effect and formula is documented", () => {
  const text = read("docs/SCENARIOS.md");
  for (const [set, fields] of Object.entries(FIELDS)) for (const key of Object.keys(fields)) assert.ok(text.includes(`| \`${key}\` |`), `${set}.${key} is missing from docs/SCENARIOS.md`);
  for (const key of [...Object.keys(EFFECTS), ...Object.keys(COST_FORMULAS), ...Object.keys(BONUS_FORMULAS)]) assert.ok(text.includes(`| \`${key}\` |`), `${key} is missing from docs/SCENARIOS.md`);
});

test("the example in the scenario guide runs", () => {
  const example = JSON.parse(read("docs/SCENARIOS.md").match(/```json\n(\{[\s\S]*?\n\})\n```/)[1]);
  const { warnings } = loadScenario(example);
  assert.deepEqual(warnings, []);
  assert.ok(simulate(example).businesses[1].reached > 0);
});

test("links between documents point at real files", () => {
  for (const file of ["README.md", "CONTRIBUTING.md", "CHANGELOG.md", "docs/MODEL.md", "docs/SCENARIOS.md"])
    for (const [, target] of read(file).matchAll(/\]\((?!https?:)([^)#]+)\)/g)) assert.ok(existsSync(new URL(`../${file.includes("/") ? "docs/" : ""}${target}`, import.meta.url)), `${file} links to ${target}`);
});
