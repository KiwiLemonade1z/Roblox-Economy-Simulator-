import { EFFECTS } from "../model/fields.js";
import { BONUS_FORMULAS, COST_FORMULAS, averageStaminaEfficiency, compileFormula, scalingCost } from "../model/formulas.js";

/**
 * Turn a validated scenario into index-based lookups. A model never changes
 * while players are simulated, so every trial can share it.
 */
export function compileModel(scenario) {
  const indexById = (items) => new Map(items.map((item, i) => [item.id, i]));
  const businessIndex = indexById(scenario.businesses);
  const skillIndex = indexById(scenario.skills);
  const effects = (list) => list.map((e) => ({ type: e.type, value: e.value, target: e.target === null ? -1 : businessIndex.get(e.target) }));

  const skills = scenario.skills.map((skill) => ({
    ...skill,
    requires: skill.requires.map((id) => skillIndex.get(id)),
    excludes: new Set(skill.excludes.map((id) => skillIndex.get(id))),
    effects: effects(skill.effects),
    leadsSomewhere: false,
  }));
  skills.forEach((skill, i) => {
    for (const other of skill.excludes) skills[other].excludes.add(i);
    for (const parent of skill.requires) skills[parent].leadsSomewhere = true;
  });

  const businesses = scenario.businesses.map((business) => ({
    ...business,
    demand: business.demandPerSecond ?? Infinity,
    requiresBusinesses: business.requiresBusinesses.map((id) => businessIndex.get(id)),
    requiresSkills: business.requiresSkills.map((id) => skillIndex.get(id)),
    employees: [],
    machines: [],
  }));
  const employees = scenario.employees.map((employee, i) => {
    const business = businessIndex.get(employee.business);
    businesses[business].employees.push(i);
    return { ...employee, business, averageEfficiency: averageStaminaEfficiency(employee) };
  });
  const machines = scenario.equipment.map((machine, i) => {
    const business = businessIndex.get(machine.business);
    businesses[business].machines.push(i);
    return { ...machine, business };
  });
  const upgrades = scenario.upgrades.map((upgrade) => ({ ...upgrade, target: upgrade.target === null ? -1 : businessIndex.get(upgrade.target) }));

  // Skills that some business needs, including everything on the way to them.
  const neededSkills = [];
  const addNeeded = (i) => {
    if (neededSkills.includes(i)) return;
    const { requires, requiresMode } = skills[i];
    (requiresMode === "any" ? requires.slice(0, 1) : requires).forEach(addNeeded);
    neededSkills.push(i);
  };
  businesses.forEach((business) => business.requiresSkills.forEach(addNeeded));

  const offers = scenario.offers
    .filter((offer) => scenario.player.ownedOffers.includes(offer.id))
    .map((offer) => {
      const start = offer.startHours * 3600;
      const length = offer.type === "boost" ? offer.durationMinutes * 60 * offer.quantity : Infinity;
      return { clock: offer.clock, start, end: start + length, effects: effects(offer.effects) };
    });

  const { rebirth } = scenario;
  return {
    scenario,
    businesses,
    employees,
    machines,
    upgrades,
    skills,
    offers,
    neededSkills,
    skillPriority: scenario.player.skillPriority.map((id) => skillIndex.get(id)),
    rebirthBusiness: rebirth.requiredBusiness === null ? -1 : businessIndex.get(rebirth.requiredBusiness),
    rebirthPrice: compileFormula(rebirth.cost, COST_FORMULAS),
    rebirthMultiplier: compileFormula(rebirth.bonus, BONUS_FORMULAS),
    hasSynchronisedShifts: employees.some((e) => !e.staggered && e.workSeconds > 0 && e.maxCount > 0),
  };
}

const PER_BUSINESS = Object.entries(EFFECTS).filter(([, e]) => e.targetable).map(([type]) => type);

/** Combine everything the player owns into one set of modifiers. */
export function computeModifiers(model, state) {
  const count = model.businesses.length;
  const modifiers = { income: 1, wages: 1, expenses: 1, businessCost: 1, upgradeCost: 1, investmentCost: 1, rebirthCost: 1, offlineEfficiency: 0, offlineCapHours: 0 };
  for (const type of PER_BUSINESS) modifiers[type] = new Float64Array(count).fill(1);
  const apply = (type, value, target) => {
    if (EFFECTS[type].operation === "add") modifiers[type] += value;
    else if (!EFFECTS[type].targetable) modifiers[type] *= value;
    else if (target >= 0) modifiers[type][target] *= value;
    else for (let i = 0; i < count; i++) modifiers[type][i] *= value;
  };
  model.upgrades.forEach((upgrade, i) => {
    if (!state.upgrades[i]) return;
    const value = upgrade.multiplier ** state.upgrades[i];
    // An upgrade aimed at one business narrows "all income" to that business.
    if (upgrade.target >= 0 && upgrade.effect === "income") apply("businessIncome", value, upgrade.target);
    else apply(upgrade.effect, value, upgrade.target);
  });
  model.skills.forEach((skill, i) => {
    if (state.skills[i]) for (const effect of skill.effects) apply(effect.type, effect.value, effect.target);
  });
  model.offers.forEach((offer, i) => {
    if (state.activeOffers[i]) for (const effect of offer.effects) apply(effect.type, effect.value, effect.target);
  });
  return modifiers;
}

/**
 * Income and costs per second while fully active, before random noise.
 *
 * For each owned business:
 *   staffing = min(1, labour supplied ÷ labour needed)
 *   units    = min(demand, automatic machines + staffed machines × staffing)
 *   revenue  = (income + direct staff income + units × price) × multipliers
 *
 * `efficiencies` overrides average stamina when shifts are synchronised.
 */
export function computeRates(model, state, modifiers, efficiencies = null) {
  const { expenses, player } = model.scenario;
  const global = model.rebirthMultiplier(state.rebirths) * player.paidMultiplier * state.playerFactor * modifiers.income;
  const morale = state.striking ? expenses.strikeEfficiency : 1;
  const count = model.businesses.length;
  const byBusiness = new Float64Array(count);
  const limits = new Array(count).fill(null);
  let revenue = 0;
  let wages = 0;
  let upkeep = expenses.overheadPerSecond;

  for (let i = 0; i < count; i++) {
    if (!state.owned[i]) continue;
    const business = model.businesses[i];
    let base = business.income;
    let labour = 0;
    upkeep += business.upkeepPerSecond;
    for (const e of business.employees) {
      const hired = state.employees[e];
      if (!hired) continue;
      const employee = model.employees[e];
      const working = hired * (efficiencies ? efficiencies[e] : employee.averageEfficiency) * morale * modifiers.labour[i];
      base += working * employee.incomePerSecond;
      labour += working * employee.labour;
      wages += hired * employee.wagePerSecond;
    }
    let automatic = 0;
    let staffed = 0;
    let needed = 0;
    for (const m of business.machines) {
      const installed = state.machines[m];
      if (!installed) continue;
      const machine = model.machines[m];
      const output = installed * machine.unitsPerSecond * modifiers.production[i];
      if (machine.labourNeeded > 0) {
        staffed += output;
        needed += installed * machine.labourNeeded;
      } else automatic += output;
      upkeep += installed * machine.upkeepPerSecond;
    }
    if (automatic || staffed) {
      const staffing = needed > 0 ? Math.min(1, labour / needed) : 1;
      const made = automatic + staffed * staffing;
      const demand = business.demand * modifiers.demand[i];
      const sold = Math.min(made, demand);
      base += sold * business.unitPrice;
      limits[i] = made > demand * (1 + 1e-9) ? "demand" : staffing < 1 - 1e-9 ? "labour" : "machines";
    }
    byBusiness[i] = base * modifiers.businessIncome[i] * global;
    revenue += byBusiness[i];
  }
  wages *= modifiers.wages;
  upkeep *= modifiers.expenses;
  return { revenue, byBusiness, wages, upkeep, limits };
}

/** Prices for the next copy of each thing, with discounts applied. */
export const businessPrice = (model, modifiers, i) => model.businesses[i].cost * modifiers.businessCost;
export const upgradePrice = (model, state, modifiers, i) => scalingCost(model.upgrades[i].baseCost, model.upgrades[i].costGrowth, state.upgrades[i]) * modifiers.upgradeCost;
export const hirePrice = (model, state, modifiers, i, extra = 0) => scalingCost(model.employees[i].hireCost, model.employees[i].costGrowth, state.employees[i] + extra) * modifiers.investmentCost;
export const machinePrice = (model, state, modifiers, i) => scalingCost(model.machines[i].cost, model.machines[i].costGrowth, state.machines[i]) * modifiers.investmentCost;
