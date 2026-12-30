import { evaluateExpression, parseExpression } from "./expression.js";

/**
 * Formula families for rebirths. `n` is the number of rebirths already done.
 * Cost formulas return the price of the next rebirth. Bonus formulas return the
 * total income multiplier after n rebirths.
 */
export const COST_FORMULAS = {
  exponential: {
    label: "Exponential",
    description: "base × growth^n",
    fields: ["base", "growth"],
    run: (f, n) => f.base * f.growth ** n,
  },
  polynomial: {
    label: "Polynomial",
    description: "base × (n + 1)^power",
    fields: ["base", "power"],
    run: (f, n) => f.base * (n + 1) ** f.power,
  },
  linear: {
    label: "Linear",
    description: "base + increment × n",
    fields: ["base", "increment"],
    run: (f, n) => f.base + f.increment * n,
  },
  table: {
    label: "Table",
    description: "One price per rebirth. The last value repeats.",
    fields: ["values"],
    run: (f, n) => f.values[Math.min(n, f.values.length - 1)],
  },
  expression: {
    label: "Custom formula",
    description: "Any formula of n, such as 1000 * 2.5^n",
    fields: ["expression"],
    run: null,
  },
};

export const BONUS_FORMULAS = {
  diminishing: {
    label: "Diminishing",
    description: "Each rebirth multiplies income by 1 + bonus ÷ (1 + diminishing × previous rebirths)",
    fields: ["bonus", "diminishing"],
    run: (f, n) => {
      let multiplier = 1;
      for (let i = 0; i < n; i++) multiplier *= 1 + f.bonus / (1 + f.diminishing * i);
      return multiplier;
    },
  },
  additive: {
    label: "Additive",
    description: "1 + bonus × n",
    fields: ["bonus"],
    run: (f, n) => 1 + f.bonus * n,
  },
  compound: {
    label: "Compound",
    description: "(1 + bonus)^n",
    fields: ["bonus"],
    run: (f, n) => (1 + f.bonus) ** n,
  },
  power: {
    label: "Power",
    description: "(n + 1)^power",
    fields: ["power"],
    run: (f, n) => (n + 1) ** f.power,
  },
  table: {
    label: "Table",
    description: "Total multiplier after 0, 1, 2… rebirths. The last value repeats.",
    fields: ["values"],
    run: (f, n) => f.values[Math.min(n, f.values.length - 1)],
  },
  expression: {
    label: "Custom formula",
    description: "Any formula of n, such as 1 + 0.5 * n^0.8",
    fields: ["expression"],
    run: null,
  },
};

/** Return a memoised function of n for a formula object. */
export function compileFormula(formula, family) {
  const definition = family[formula.type];
  if (!definition) throw new Error(`Unknown formula type "${formula.type}".`);
  let run;
  if (formula.type === "expression") {
    const tree = parseExpression(formula.expression);
    run = (n) => evaluateExpression(tree, n);
  } else {
    run = (n) => definition.run(formula, n);
  }
  const cache = [];
  return (n) => (cache[n] ??= run(n));
}

/** Price of the next copy or level of something that gets more expensive. */
export const scalingCost = (baseCost, growth, owned) => baseCost * growth ** owned;

/** Cash carried through a rebirth. */
export function keptCash(cash, price, rebirth, startingCash) {
  return Math.max(startingCash, Math.min(cash * rebirth.keepCap, price * rebirth.keepFraction));
}

/**
 * Employee efficiency. A shift is `workSeconds` of work, during which efficiency
 * falls in a straight line from 1 to `tiredEfficiency`, then `restSeconds` of
 * rest with no output.
 */
export function averageStaminaEfficiency({ workSeconds, restSeconds, tiredEfficiency }) {
  if (!workSeconds) return 1;
  return (workSeconds * (1 + tiredEfficiency)) / 2 / (workSeconds + restSeconds);
}

/** Exact integral of shift efficiency over the first `elapsed` seconds. */
export function staminaOutput({ workSeconds, restSeconds, tiredEfficiency }, elapsed) {
  if (!workSeconds) return elapsed;
  const cycle = workSeconds + restSeconds;
  const cycles = Math.floor(elapsed / cycle);
  const worked = Math.min(elapsed - cycles * cycle, workSeconds);
  const fullShift = (workSeconds * (1 + tiredEfficiency)) / 2;
  return cycles * fullShift + worked - ((1 - tiredEfficiency) * worked * worked) / (2 * workSeconds);
}
