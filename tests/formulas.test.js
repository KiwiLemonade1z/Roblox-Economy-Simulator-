import assert from "node:assert/strict";
import test from "node:test";
import { evaluateExpression, expressionToLuau, parseExpression } from "../src/model/expression.js";
import { BONUS_FORMULAS, COST_FORMULAS, averageStaminaEfficiency, compileFormula, keptCash, scalingCost, staminaOutput } from "../src/model/formulas.js";
import { near } from "./helpers.js";

const value = (source, n = 0) => evaluateExpression(parseExpression(source), n);

test("rebirth price formulas match hand calculations", () => {
  const price = (formula, n) => compileFormula(formula, COST_FORMULAS)(n);
  assert.equal(price({ type: "exponential", base: 1000, growth: 2 }, 3), 8000);
  assert.equal(price({ type: "polynomial", base: 10, power: 2 }, 4), 250);
  assert.equal(price({ type: "linear", base: 100, increment: 25 }, 4), 200);
  assert.deepEqual([0, 1, 9].map((n) => price({ type: "table", values: [5, 7] }, n)), [5, 7, 7]);
  assert.equal(price({ type: "expression", expression: "1000 * 2^n + 50" }, 2), 4050);
});

test("rebirth bonus formulas match hand calculations", () => {
  const bonus = (formula, n) => compileFormula(formula, BONUS_FORMULAS)(n);
  near(bonus({ type: "diminishing", bonus: 0.35, diminishing: 0.072 }, 2), 1.35 * (1 + 0.35 / 1.072));
  assert.equal(bonus({ type: "additive", bonus: 0.5 }, 3), 2.5);
  near(bonus({ type: "compound", bonus: 0.1 }, 2), 1.21);
  assert.equal(bonus({ type: "power", power: 2 }, 3), 16);
  for (const type of ["diminishing", "additive", "compound"]) assert.equal(bonus({ type, bonus: 0.4, diminishing: 0.1 }, 0), 1);
});

test("price scaling and kept cash", () => {
  assert.equal(scalingCost(10, 2, 3), 80);
  assert.equal(keptCash(1000, 1000, { keepFraction: 0.05, keepCap: 0.1 }, 0), 50);
  assert.equal(keptCash(100, 1000, { keepFraction: 0.05, keepCap: 0.1 }, 0), 10);
  assert.equal(keptCash(100, 1000, { keepFraction: 0.05, keepCap: 0.1 }, 20), 20);
});

test("expressions follow normal precedence", () => {
  assert.equal(value("2 + 3 * 4"), 14);
  assert.equal(value("(2 + 3) * 4"), 20);
  assert.equal(value("2 ^ 3 ^ 2"), 512);
  assert.equal(value("-2 ^ 2"), -4);
  assert.equal(value("2 ^ -1"), 0.5);
  assert.equal(value("10 - 4 - 3"), 3);
  assert.equal(value("-7 % 3"), 2);
  assert.equal(value("1.5e3 + .5"), 1500.5);
  assert.equal(value("max(1, n, 3) + floor(2.7) + sqrt(16)", 9), 15);
});

test("bad expressions are refused with a message", () => {
  for (const source of ["", "2 +", "(1", "1 2", "foo", "constructor(1)", "n.x", "alert(1)", "min()", "sqrt(1, 2)", "1;2", "__proto__", "(".repeat(60) + "1" + ")".repeat(60), "1+".repeat(200) + "1"])
    assert.throws(() => parseExpression(source), Error, source);
});

test("expressions convert to Luau", () => {
  assert.equal(expressionToLuau(parseExpression("100 * 2^n + max(n, 1)")), "((100 * (2 ^ n)) + math.max(n, 1))");
});

test("the exact shift integral agrees with numeric integration", () => {
  const shift = { workSeconds: 90, restSeconds: 35, tiredEfficiency: 0.3 };
  const efficiency = (t) => {
    const phase = t % 125;
    return phase < 90 ? 1 - (0.7 * phase) / 90 : 0;
  };
  for (const until of [10, 90, 100, 125, 333.3, 1000]) {
    const slices = 200000;
    let area = 0;
    for (let i = 0; i < slices; i++) area += (efficiency(((i + 0.5) * until) / slices) * until) / slices;
    near(staminaOutput(shift, until), area, 1e-5);
  }
  near(staminaOutput(shift, 12500) / 12500, averageStaminaEfficiency(shift));
  assert.equal(averageStaminaEfficiency({ workSeconds: 0, restSeconds: 50, tiredEfficiency: 0 }), 1);
});
