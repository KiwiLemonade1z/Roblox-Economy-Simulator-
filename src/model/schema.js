import { BONUS_FORMULAS, COST_FORMULAS, compileFormula } from "./formulas.js";
import { EFFECTS, FIELDS, LIMITS } from "./fields.js";

export const SCHEMA_VERSION = 2;

/** Lists of named things in a scenario, and the field definition each uses. */
export const COLLECTIONS = {
  businesses: "business",
  upgrades: "upgrade",
  employees: "employee",
  equipment: "machine",
  skills: "skill",
  offers: "offer",
};

const SECTIONS = {
  simulation: ["simulation"],
  player: ["player"],
  activity: ["player", "activity"],
  expenses: ["expenses"],
  rebirth: ["rebirth"],
  resets: ["rebirth", "resets"],
  skillPoints: ["skillPoints"],
};

const EXTRA_KEYS = {
  player: ["activity", "ownedOffers", "skillPriority"],
  rebirth: ["cost", "bonus", "resets"],
  business: ["id"], upgrade: ["id"], employee: ["id"], machine: ["id"],
  skill: ["id", "effects"], offer: ["id", "effects"],
};

const TOP_LEVEL = ["schemaVersion", "name", "description", "simulation", "player", "expenses", "rebirth", "skillPoints", ...Object.keys(COLLECTIONS)];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export class ScenarioError extends Error {
  constructor(issues) {
    super(issues.map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message)).join("\n"));
    this.name = "ScenarioError";
    this.issues = issues;
  }
}

export function slugify(name) {
  const slug = String(name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return slug || "item";
}

export function uniqueId(name, taken) {
  const base = slugify(name);
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

/** A v1 scenario has no schemaVersion and keeps every setting at the top level. */
export function isVersion1(scenario) {
  return isObject(scenario) && scenario.schemaVersion === undefined && "durationHours" in scenario && "businesses" in scenario;
}

/** Convert a v1 scenario. The result plays out identically for the same trial seed. */
export function migrateVersion1(old) {
  const taken = { businesses: new Set(), upgrades: new Set() };
  const withId = (collection, item) => {
    const id = uniqueId(item?.name, taken[collection]);
    taken[collection].add(id);
    return id;
  };
  const list = (value) => (Array.isArray(value) ? value : []);
  const label = (item) => (typeof item?.name === "string" ? item.name.slice(0, 100) : item?.name);
  const r = isObject(old.rebirth) ? old.rebirth : {};
  return {
    schemaVersion: SCHEMA_VERSION,
    name: typeof old.name === "string" && old.name.trim() ? old.name.slice(0, 100) : "Imported scenario",
    description: "",
    simulation: { durationHours: old.durationHours, trials: old.trials, stepSeconds: old.stepSeconds, seed: old.seed, targetClock: "elapsed" },
    player: {
      startingCash: old.startingCash,
      paidMultiplier: old.paidMultiplier,
      strategy: "balanced",
      purchasesPerStep: 1,
      playerVariation: old.playerVariation ?? 0,
      incomeNoise: old.variability ?? 0,
      activity: { mode: "average", activeFraction: old.activeFraction, offlineEfficiency: old.offlineEfficiency },
    },
    rebirth: {
      cost: { type: "exponential", base: r.baseCost, growth: r.costGrowth },
      bonus: { type: "diminishing", bonus: r.bonus, diminishing: r.diminishing },
      keepFraction: r.keepFraction,
      keepCap: r.keepCap,
    },
    businesses: list(old.businesses).map((b) => ({ id: withId("businesses", b), name: label(b), cost: b?.cost, rebirths: b?.rebirths, income: b?.income, targetHours: b?.targetHours ?? null })),
    upgrades: list(old.upgrades).map((u) => ({ id: withId("upgrades", u), name: label(u), baseCost: u?.baseCost, costGrowth: u?.costGrowth, multiplier: u?.multiplier, maxLevel: u?.maxLevel })),
  };
}

function withDefaults(fields, source) {
  const result = {};
  for (const [key, field] of Object.entries(fields)) {
    const value = source?.[key];
    result[key] = value === undefined ? structuredClone(field.default) : structuredClone(value);
  }
  return result;
}

/** A new list entry with default values and an id not used in `items`. */
export function createItem(collection, items, overrides = {}) {
  const fields = FIELDS[COLLECTIONS[collection]];
  const item = { ...withDefaults(fields, overrides) };
  const id = uniqueId(item.name, new Set(items.map((existing) => existing.id)));
  if (collection === "skills" || collection === "offers") item.effects = structuredClone(overrides.effects ?? [{ type: "income", value: 1.5, target: null }]);
  return { id, ...item };
}

/** Fill in every missing setting. Never throws on odd input: validation reports it. */
export function normaliseScenario(input) {
  const source = isVersion1(input) ? migrateVersion1(input) : isObject(input) ? input : {};
  const scenario = {
    schemaVersion: source.schemaVersion ?? SCHEMA_VERSION,
    name: source.name ?? "Untitled scenario",
    description: source.description ?? "",
    simulation: withDefaults(FIELDS.simulation, source.simulation),
    player: {
      ...withDefaults(FIELDS.player, source.player),
      activity: withDefaults(FIELDS.activity, source.player?.activity),
      ownedOffers: structuredClone(source.player?.ownedOffers ?? []),
      skillPriority: structuredClone(source.player?.skillPriority ?? []),
    },
    expenses: withDefaults(FIELDS.expenses, source.expenses),
    rebirth: {
      ...withDefaults(FIELDS.rebirth, source.rebirth),
      cost: structuredClone(source.rebirth?.cost ?? { type: "exponential", base: 1000, growth: 2.5 }),
      bonus: structuredClone(source.rebirth?.bonus ?? { type: "additive", bonus: 0.5 }),
      resets: withDefaults(FIELDS.resets, source.rebirth?.resets),
    },
    skillPoints: withDefaults(FIELDS.skillPoints, source.skillPoints),
  };
  for (const [collection, fieldSet] of Object.entries(COLLECTIONS)) {
    const items = source[collection] ?? [];
    if (!Array.isArray(items)) {
      scenario[collection] = items;
      continue;
    }
    const taken = new Set(items.map((item) => item?.id).filter((id) => typeof id === "string"));
    scenario[collection] = items.map((item) => {
      if (!isObject(item)) return item;
      let id = item.id;
      if (id === undefined) {
        id = uniqueId(item.name ?? fieldSet, taken);
        taken.add(id);
      }
      const complete = { id, ...withDefaults(FIELDS[fieldSet], item) };
      if (collection === "skills" || collection === "offers")
        complete.effects = Array.isArray(item.effects) ? item.effects.map((effect) => (isObject(effect) ? { type: effect.type, value: effect.value, target: effect.target ?? null } : effect)) : item.effects ?? [];
      return complete;
    });
  }
  // By default a business follows the one listed before it.
  if (Array.isArray(scenario.businesses)) {
    scenario.businesses.forEach((business, i) => {
      if (isObject(business) && source.businesses[i].requiresBusinesses === undefined)
        business.requiresBusinesses = i ? [scenario.businesses[i - 1]?.id] : [];
    });
  }
  return scenario;
}

const article = (min, max) => {
  if (max >= 1e18) return min > 0 ? `at least ${min}` : "0 or more";
  return `between ${min} and ${max}`;
};

function checkField(value, field, path, scenario, issues) {
  const fail = (message) => issues.push({ path, message });
  switch (field.kind) {
    case "number":
    case "integer": {
      if (value === null && field.optional) return;
      const ok = typeof value === "number" && Number.isFinite(value) && value >= field.min && value <= field.max && (field.kind === "number" || Number.isInteger(value));
      if (!ok) fail(`${field.label} must be ${field.kind === "integer" ? "a whole number " : ""}${article(field.min, field.max)}.`);
      return;
    }
    case "text":
      if (typeof value !== "string" || !value.trim()) fail(`${field.label} is required.`);
      else if (value.length > 100) fail(`${field.label} must be 100 characters or fewer.`);
      return;
    case "boolean":
      if (typeof value !== "boolean") fail(`${field.label} must be true or false.`);
      return;
    case "choice":
      if (!Object.hasOwn(field.options, value)) fail(`${field.label} must be one of: ${Object.keys(field.options).join(", ")}.`);
      return;
    case "effect":
      if (!Object.hasOwn(EFFECTS, value) || (field.multiplicativeOnly && EFFECTS[value].operation !== "multiply")) fail(`Unknown effect "${value}".`);
      return;
    case "ref":
      if (value === null) {
        if (field.required) fail(`${field.label}: choose one.`);
      } else if (!hasId(scenario, field.collection, value)) fail(`${field.label}: "${value}" does not exist.`);
      return;
    case "refs":
      if (!Array.isArray(value)) fail(`${field.label} must be a list of ids.`);
      else {
        for (const id of value) if (!hasId(scenario, field.collection, id)) fail(`${field.label}: "${id}" does not exist.`);
      }
      return;
    default:
      throw new Error(`Unhandled field kind ${field.kind}`);
  }
}

const hasId = (scenario, collection, id) => Array.isArray(scenario[collection]) && scenario[collection].some((item) => item?.id === id);

function checkFormula(formula, family, path, issues, { maxRebirths, isCost }) {
  if (!isObject(formula) || !Object.hasOwn(family, formula.type)) {
    issues.push({ path, message: `Formula type must be one of: ${Object.keys(family).join(", ")}.` });
    return;
  }
  const before = issues.length;
  const minimum = { base: 1e-6, growth: 1, power: 0, bonus: 0, diminishing: 0, increment: 0 };
  const maximum = { base: 1e18, growth: 100, power: 100, bonus: 100, diminishing: 100, increment: 1e18 };
  for (const key of family[formula.type].fields) {
    const value = formula[key];
    if (key === "expression") continue;
    if (key === "values") {
      const ok = Array.isArray(value) && value.length > 0 && value.length <= LIMITS.rebirths + 1 && value.every((v) => typeof v === "number" && Number.isFinite(v));
      if (!ok) issues.push({ path: `${path}.values`, message: "Table must be a list of 1 or more numbers." });
    } else if (typeof value !== "number" || !Number.isFinite(value) || value < minimum[key] || value > maximum[key]) {
      issues.push({ path: `${path}.${key}`, message: `${key} must be ${article(minimum[key], maximum[key])}.` });
    }
  }
  if (issues.length > before) return;
  const field = family[formula.type].fields[0];
  try {
    const run = compileFormula(formula, family);
    for (let n = 0; n <= Math.min(maxRebirths, 1000); n++) {
      const value = run(n);
      // Infinity is allowed: it simply means the price can never be reached.
      if (Number.isNaN(value) || value < 0 || (isCost && value <= 0) || (!isCost && value === Infinity && n <= 20)) {
        issues.push({ path: `${path}.${field}`, message: `Formula gives ${value} at rebirth ${n}. It must be ${isCost ? "above zero" : "zero or more"}.` });
        return;
      }
    }
  } catch (error) {
    issues.push({ path: `${path}.${field}`, message: error.message });
  }
}

function findCycle(items, edges) {
  const state = new Map();
  const visit = (id) => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return id;
    state.set(id, 1);
    for (const next of edges.get(id) ?? []) {
      const found = visit(next);
      if (found) return found;
    }
    state.set(id, 2);
    return null;
  };
  for (const item of items) {
    const found = visit(item.id);
    if (found) return found;
  }
  return null;
}

/** Steps the engine will take for one player, used to refuse runaway workloads. */
export function estimateSteps(scenario) {
  const { durationHours, stepSeconds, trials } = scenario.simulation;
  const { activity } = scenario.player;
  let steps = Math.ceil((durationHours * 3600) / stepSeconds);
  if (activity.mode === "sessions") {
    const sessions = Math.ceil((durationHours / 24) * activity.sessionsPerDay) + 1;
    const longest = activity.sessionMinutes * 60 * (1 + activity.sessionVariation);
    steps = Math.min(steps, sessions * Math.ceil(longest / stepSeconds)) + sessions * 3;
  }
  return steps * trials;
}

/** Check a normalised scenario. Returns { errors, warnings }, each a list of { path, message }. */
export function validateScenario(scenario) {
  const errors = [];
  const warnings = [];
  if (scenario.schemaVersion !== SCHEMA_VERSION) {
    errors.push({ path: "schemaVersion", message: `This app reads schema version ${SCHEMA_VERSION}, but the file says ${scenario.schemaVersion}.` });
    return { errors, warnings };
  }
  if (typeof scenario.name !== "string" || !scenario.name.trim() || scenario.name.length > 100) errors.push({ path: "name", message: "Scenario name must be 1 to 100 characters." });
  if (typeof scenario.description !== "string" || scenario.description.length > 2000) errors.push({ path: "description", message: "Description must be text of 2,000 characters or fewer." });

  for (const [section, keys] of Object.entries(SECTIONS)) {
    const target = keys.reduce((value, key) => value[key], scenario);
    for (const [key, field] of Object.entries(FIELDS[section])) checkField(target[key], field, [...keys, key].join("."), scenario, errors);
  }
  for (const [collection, fieldSet] of Object.entries(COLLECTIONS)) {
    const items = scenario[collection];
    if (!Array.isArray(items)) {
      errors.push({ path: collection, message: "This must be a list." });
      continue;
    }
    if (items.length > LIMITS.listLength) errors.push({ path: collection, message: `Use ${LIMITS.listLength} entries or fewer.` });
    const ids = new Set();
    items.forEach((item, i) => {
      const path = `${collection}.${i}`;
      if (!isObject(item)) {
        errors.push({ path, message: "Each entry must be an object." });
        return;
      }
      if (typeof item.id !== "string" || !item.id) errors.push({ path: `${path}.id`, message: "Each entry needs a text id." });
      else if (ids.has(item.id)) errors.push({ path: `${path}.id`, message: `The id "${item.id}" is used twice.` });
      ids.add(item.id);
      for (const [key, field] of Object.entries(FIELDS[fieldSet])) checkField(item[key], field, `${path}.${key}`, scenario, errors);
      if (fieldSet === "skill" || fieldSet === "offer") checkEffects(item.effects, `${path}.effects`, scenario, errors);
    });
  }
  for (const [key, collection] of [["ownedOffers", "offers"], ["skillPriority", "skills"]])
    checkField(scenario.player[key], { kind: "refs", label: key, collection }, `player.${key}`, scenario, errors);

  const maxRebirths = Number.isInteger(scenario.rebirth.maxRebirths) ? scenario.rebirth.maxRebirths : 0;
  checkFormula(scenario.rebirth.cost, COST_FORMULAS, "rebirth.cost", errors, { maxRebirths, isCost: true });
  checkFormula(scenario.rebirth.bonus, BONUS_FORMULAS, "rebirth.bonus", errors, { maxRebirths, isCost: false });
  if (errors.length) return { errors, warnings };

  const { businesses, skills } = scenario;
  const first = businesses[0];
  if (!first) errors.push({ path: "businesses", message: "Add at least one business." });
  else if (first.cost !== 0 || first.rebirths !== 0 || first.minEarned !== 0 || first.requiresBusinesses.length || first.requiresSkills.length)
    errors.push({ path: "businesses.0.cost", message: "The first business must be free and have no requirements, because players start with it." });
  if (first && !(first.income > 0) && scenario.player.startingCash === 0 && !scenario.employees.some((e) => e.hireCost === 0) && !scenario.equipment.some((m) => m.cost === 0))
    warnings.push({ path: "businesses.0.income", message: "Players start with no cash and no income, so they can never progress." });

  const businessCycle = findCycle(businesses, new Map(businesses.map((b) => [b.id, b.requiresBusinesses])));
  if (businessCycle) errors.push({ path: "businesses", message: `Business requirements loop back to "${businessCycle}".` });
  const skillCycle = findCycle(skills, new Map(skills.map((s) => [s.id, s.requires])));
  if (skillCycle) errors.push({ path: "skills", message: `Skill requirements loop back to "${skillCycle}".` });

  businesses.forEach((b, i) => {
    if (b.rebirths > 0 && (!scenario.rebirth.enabled || b.rebirths > maxRebirths))
      warnings.push({ path: `businesses.${i}.rebirths`, message: `${b.name} needs ${b.rebirths} rebirths, which players can never reach.` });
    const previous = businesses[i - 1];
    if (previous && b.cost < previous.cost) warnings.push({ path: `businesses.${i}.cost`, message: `${b.name} is cheaper than ${previous.name}, which is listed before it.` });
    if (b.targetHours !== null && b.targetHours > scenario.simulation.durationHours && scenario.simulation.targetClock === "elapsed")
      warnings.push({ path: `businesses.${i}.targetHours`, message: `${b.name} has a target after the simulation ends. Increase the duration to check it.` });
    if (!b.unitPrice && scenario.equipment.some((m) => m.business === b.id))
      warnings.push({ path: `businesses.${i}.unitPrice`, message: `${b.name} has machines but its units sell for nothing.` });
  });
  skills.forEach((s, i) => {
    if (s.requiresMode === "all" && s.requires.some((id) => conflicts(skills, s.id, id))) warnings.push({ path: `skills.${i}.excludes`, message: `${s.name} locks out a skill that it also requires.` });
  });
  if (estimateSteps(scenario) > LIMITS.trialSteps)
    errors.push({ path: "simulation.stepSeconds", message: "This run needs more than 10 million steps. Use a larger step, a shorter duration or fewer players." });
  return { errors, warnings };
}

const conflicts = (skills, a, b) => {
  const find = (id) => skills.find((s) => s.id === id);
  return find(a).excludes.includes(b) || find(b).excludes.includes(a);
};

function checkEffects(effects, path, scenario, errors) {
  if (!Array.isArray(effects) || effects.length > 20) {
    errors.push({ path, message: "Effects must be a list of 20 or fewer." });
    return;
  }
  effects.forEach((effect, i) => {
    const definition = isObject(effect) && Object.hasOwn(EFFECTS, effect.type) ? EFFECTS[effect.type] : null;
    if (!definition) {
      errors.push({ path: `${path}.${i}.type`, message: `Effect must be one of: ${Object.keys(EFFECTS).join(", ")}.` });
      return;
    }
    const max = definition.operation === "multiply" ? 1000 : 10000;
    if (typeof effect.value !== "number" || !(effect.value >= 0 && effect.value <= max)) errors.push({ path: `${path}.${i}.value`, message: `Effect value must be between 0 and ${max}.` });
    if (effect.target !== null && (!definition.targetable || !hasId(scenario, "businesses", effect.target)))
      errors.push({ path: `${path}.${i}.target`, message: definition.targetable ? `Business "${effect.target}" does not exist.` : `${definition.label} cannot target one business.` });
  });
}

/** Settings that this version does not recognise, which are usually typos. */
export function unknownSettings(input) {
  if (!isObject(input) || isVersion1(input)) return [];
  const found = [];
  const check = (value, known, path) => {
    if (!isObject(value)) return;
    for (const key of Object.keys(value)) if (!known.includes(key)) found.push({ path: path ? `${path}.${key}` : key, message: `"${key}" is not a known setting and is ignored.` });
  };
  check(input, TOP_LEVEL, "");
  for (const [section, keys] of Object.entries(SECTIONS))
    check(keys.reduce((value, key) => value?.[key], input), [...Object.keys(FIELDS[section]), ...(EXTRA_KEYS[section] ?? [])], keys.join("."));
  for (const [collection, fieldSet] of Object.entries(COLLECTIONS))
    if (Array.isArray(input[collection])) input[collection].forEach((item, i) => check(item, [...Object.keys(FIELDS[fieldSet]), ...EXTRA_KEYS[fieldSet]], `${collection}.${i}`));
  return found;
}

/** Turn any supported input into a complete, valid scenario or throw a ScenarioError. */
export function loadScenario(input) {
  if (!isObject(input)) throw new ScenarioError([{ path: "", message: "A scenario must be a JSON object." }]);
  const scenario = normaliseScenario(input);
  const { errors, warnings } = validateScenario(scenario);
  if (errors.length) throw new ScenarioError(errors);
  return { scenario, warnings: [...unknownSettings(input), ...warnings], migrated: isVersion1(input) };
}
