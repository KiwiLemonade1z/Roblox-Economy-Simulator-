import assert from "node:assert/strict";
import test from "node:test";
import { removeItem, renameId } from "../src/model/edit.js";
import { COLLECTIONS, loadScenario } from "../src/model/schema.js";
import { parseNumber } from "../src/report/format.js";
import { EXAMPLES, randomScenario, readExample } from "./helpers.js";

const inputs = [...EXAMPLES.map(readExample), ...Array.from({ length: 60 }, (_, i) => randomScenario(i + 1))];

test("renaming any item keeps the scenario valid and equivalent", () => {
  for (const input of inputs) {
    const { scenario } = loadScenario(input);
    const before = JSON.stringify(scenario);
    for (const collection of Object.keys(COLLECTIONS)) for (const item of scenario[collection]) renameId(scenario, collection, item.id, `renamed-${item.id}`);
    loadScenario(scenario);
    for (const collection of Object.keys(COLLECTIONS)) for (const item of scenario[collection]) renameId(scenario, collection, item.id, item.id.slice(8));
    assert.equal(JSON.stringify(scenario), before);
  }
});

test("removing any item except the first business leaves a valid scenario", () => {
  for (const input of inputs) {
    const { scenario } = loadScenario(input);
    for (const collection of Object.keys(COLLECTIONS)) {
      for (const item of scenario[collection].slice(collection === "businesses" ? 1 : 0)) {
        const copy = structuredClone(scenario);
        removeItem(copy, collection, item.id);
        loadScenario(copy);
      }
    }
  }
});

test("removing a business joins up the chain around it", () => {
  const { scenario } = loadScenario(readExample("tycoon"));
  removeItem(scenario, "businesses", "factory");
  assert.deepEqual(scenario.businesses.find((b) => b.id === "distribution").requiresBusinesses, ["studio"]);
});

test("bad and repeated ids are refused", () => {
  const { scenario } = loadScenario(readExample("tycoon"));
  assert.throws(() => renameId(scenario, "businesses", "studio", "factory"), /already used/);
  assert.throws(() => renameId(scenario, "businesses", "studio", "a b"), /letters/);
});

test("numbers can be typed with suffixes", () => {
  assert.deepEqual(["1500", "1,500", " 1.5k ", "2.3M", "2.5e6", "3qa", ".5", "-4", "0.1M"].map(parseNumber), [1500, 1500, 1500, 2300000, 2500000, 3e15, 0.5, -4, 100000]);
  for (const text of ["", "abc", "1.2.3", "5 apples", "--3", "1 000"]) assert.ok(Number.isNaN(parseNumber(text)), text);
});
