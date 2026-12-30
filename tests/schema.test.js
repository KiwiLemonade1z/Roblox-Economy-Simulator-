import assert from "node:assert/strict";
import test from "node:test";
import { simulate } from "../src/engine/simulate.js";
import { ScenarioError, createItem, loadScenario, normaliseScenario, unknownSettings } from "../src/model/schema.js";
import { EXAMPLES, basic, randomScenario, readExample } from "./helpers.js";

const issuesOf = (scenario) => {
  try {
    loadScenario(scenario);
    return [];
  } catch (error) {
    assert.ok(error instanceof ScenarioError, error.stack);
    return error.issues.map((issue) => issue.path);
  }
};
const edited = (edit) => {
  const scenario = normaliseScenario(basic());
  edit(scenario);
  return issuesOf(scenario);
};

test("every example is valid, free of typos and survives a round trip", () => {
  for (const name of EXAMPLES) {
    const input = readExample(name);
    assert.deepEqual(unknownSettings(input), [], name);
    const { scenario, warnings } = loadScenario(input);
    assert.deepEqual(warnings, [], name);
    assert.deepEqual(loadScenario(JSON.parse(JSON.stringify(scenario))).scenario, scenario, name);
  }
});

test("problems are reported at the setting that caused them", () => {
  assert.deepEqual(edited((s) => { s.simulation.stepSeconds = 0; }), ["simulation.stepSeconds"]);
  assert.deepEqual(edited((s) => { s.simulation.trials = 2.5; }), ["simulation.trials"]);
  assert.deepEqual(edited((s) => { s.player.paidMultiplier = NaN; }), ["player.paidMultiplier"]);
  assert.deepEqual(edited((s) => { s.player.activity.mode = "toString"; }), ["player.activity.mode"]);
  assert.deepEqual(edited((s) => { s.businesses[0].income = "10"; }), ["businesses.0.income"]);
  assert.deepEqual(edited((s) => { s.businesses[0].targetHours = -2; }), ["businesses.0.targetHours"]);
  assert.deepEqual(edited((s) => { s.businesses[0].cost = 5; }), ["businesses.0.cost"]);
  assert.deepEqual(edited((s) => { s.businesses = []; }), ["businesses"]);
  assert.deepEqual(edited((s) => { s.businesses.push(structuredClone(s.businesses[0])); }), ["businesses.1.id"]);
  assert.deepEqual(edited((s) => { s.rebirth.cost = { type: "expression", expression: "2 *" }; }), ["rebirth.cost.expression"]);
  assert.deepEqual(edited((s) => { s.rebirth.cost = { type: "expression", expression: "100 - 10 * n" }; }), ["rebirth.cost.expression"]);
  assert.deepEqual(edited((s) => { s.rebirth.cost = { type: "constructor" }; }), ["rebirth.cost"]);
  assert.deepEqual(edited((s) => { s.rebirth.bonus = { type: "table", values: [] }; }), ["rebirth.bonus.values"]);
  assert.deepEqual(edited((s) => { s.employees = [createItem("employees", [], { business: "nowhere" })]; }), ["employees.0.business"]);
  assert.deepEqual(edited((s) => { s.employees = [createItem("employees", [])]; }), ["employees.0.business"]);
  assert.deepEqual(edited((s) => { s.skills = [createItem("skills", [], { effects: [{ type: "income", value: 2, target: "shop" }] })]; }), ["skills.0.effects.0.target"]);
  assert.deepEqual(edited((s) => { s.offers = [createItem("offers", [], { effects: [{ type: "flying", value: 2 }] })]; }), ["offers.0.effects.0.type"]);
  assert.deepEqual(edited((s) => { Object.assign(s.simulation, { trials: 1000, durationHours: 1000, stepSeconds: 1 }); }), ["simulation.stepSeconds"]);
});

test("requirement loops are refused", () => {
  assert.deepEqual(edited((s) => {
    s.businesses.push(createItem("businesses", s.businesses, { name: "A", requiresBusinesses: ["b"] }), createItem("businesses", s.businesses, { name: "B", requiresBusinesses: ["a"] }));
  }), ["businesses"]);
  assert.deepEqual(edited((s) => {
    s.skills = [{ ...createItem("skills", [], { name: "A", requires: ["b"] }) }, { ...createItem("skills", [], { name: "B", requires: ["a"] }) }];
  }), ["skills"]);
});

test("odd input gives a readable error instead of a crash", () => {
  for (const input of [null, [], "text", 5, {}, { businesses: 5 }, { businesses: [null] }, { businesses: [{}], skills: [3] }, { durationHours: 1, businesses: null }, { schemaVersion: 99 }, { player: 4, rebirth: "x", businesses: [{ id: 5 }] }, { businesses: [{ cost: 0 }], skills: [{ effects: [null] }] }])
    assert.throws(() => simulate(input), ScenarioError, JSON.stringify(input));
  const polluted = JSON.parse('{"__proto__":{"polluted":1},"businesses":[{"name":"A","cost":0,"income":1,"__proto__":{"polluted":1}}]}');
  loadScenario(polluted);
  assert.equal({}.polluted, undefined);
});

test("misspelled settings and impossible goals give warnings", () => {
  const scenario = basic({ player: { startngCash: 5 } });
  scenario.businesses.push({ id: "far", name: "Far", cost: 1, income: 1, rebirths: 5 });
  assert.deepEqual(loadScenario(scenario).warnings.map((w) => w.path), ["player.startngCash", "businesses.1.rebirths"]);
});

test("new items get unique ids and random scenarios are valid", () => {
  const first = createItem("upgrades", []);
  assert.notEqual(createItem("upgrades", [first]).id, first.id);
  for (let seed = 1; seed <= 100; seed++) loadScenario(randomScenario(seed));
});
