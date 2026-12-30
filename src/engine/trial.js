import { keptCash, staminaOutput } from "../model/formulas.js";
import { businessPrice, computeModifiers, computeRates, hirePrice, machinePrice, upgradePrice } from "./economy.js";
import { randomGenerator, trialSeed } from "./random.js";

/** Time comparisons ignore differences smaller than this many seconds. */
const EPSILON = 1e-6;
const DAY = 86400;
const MAX_EVENTS = 3000;
/** Purchases with no direct income gain are made when they cost under 5% of cash. */
const UTILITY_BUDGET = 0.05;
const UTILITY_EFFECTS = new Set(["businessCost", "upgradeCost", "investmentCost", "rebirthCost", "offlineEfficiency", "offlineCapHours"]);

export const SAMPLES = 160;
export const SERIES = ["cash", "net", "revenue", "expenses", "rebirths", "businesses"];

/**
 * Simulate one player. Each step runs in this order:
 *   1. earn income and pay bills
 *   2. handle a cash shortage
 *   3. spend skill points
 *   4. unlock every affordable business
 *   5. rebirth if affordable, otherwise invest in upgrades, staff and machines
 */
export function runTrial(model, seed, { record = false } = {}) {
  const { scenario } = model;
  const { simulation, player, expenses, rebirth, skillPoints } = scenario;
  const { activity } = player;
  const end = simulation.durationHours * 3600;
  const random = randomGenerator(seed);
  const sessionRandom = randomGenerator(trialSeed(seed, 0x5e5510));

  const state = {
    playerFactor: player.playerVariation ? 1 + player.playerVariation * (2 * random() - 1) : 1,
    owned: model.businesses.map((_, i) => i === 0),
    upgrades: model.upgrades.map(() => 0),
    employees: model.employees.map(() => 0),
    machines: model.machines.map(() => 0),
    skills: model.skills.map(() => false),
    activeOffers: model.offers.map(() => false),
    rebirths: 0,
    striking: false,
  };
  let cash = player.startingCash;
  let earned = 0;
  let pointsEarned = skillPoints.starting;
  let pointsSpent = 0;
  let time = 0;
  let played = 0;

  const hiredAt = model.employees.map(() => 0);
  const milestones = model.businesses.map((_, i) => (i === 0 ? { elapsed: 0, playtime: 0 } : null));
  const rebirthTimes = [];
  const blocked = model.businesses.map(() => ({ cash: 0, rebirths: 0, skills: 0, earnings: 0 }));
  const limited = model.businesses.map(() => ({ labour: 0, machines: 0, demand: 0 }));
  const revenueByBusiness = new Float64Array(model.businesses.length);
  const ledger = { startingCash: cash, revenue: 0, tax: 0, wages: 0, upkeep: 0, unpaid: 0, businesses: 0, upgrades: 0, employees: 0, machines: 0, skills: 0, rebirths: 0 };
  const shortage = { seconds: 0, count: 0, layoffs: 0, firstAt: null };
  const events = [];
  let eventCount = 0;
  let lastEvent = { elapsed: 0, playtime: 0 };
  let longestGap = { seconds: 0, startPlaytime: 0, startElapsed: 0 };

  const samples = Object.fromEntries(SERIES.map((key) => [key, new Float64Array(SAMPLES + 1)]));
  let nextSample = 0;

  // ---- Derived values, recomputed only after the player's state changes ----
  let modifiers;
  let rates;
  let options = null;
  const refresh = () => {
    modifiers = computeModifiers(model, state);
    rates = computeRates(model, state, modifiers);
    options = null;
  };

  const offlineRate = (mods) => Math.min(1, activity.offlineEfficiency + mods.offlineEfficiency);
  /** How much of full active income and costs apply. */
  const revenueShare = (mods, active) => {
    if (activity.mode === "average") return activity.activeFraction + (1 - activity.activeFraction) * offlineRate(mods);
    return active ? 1 : offlineRate(mods);
  };
  const expenseShare = (active) => {
    if (activity.mode === "average") return activity.activeFraction + (1 - activity.activeFraction) * activity.offlineExpenseRate;
    return active ? 1 : activity.offlineExpenseRate;
  };
  /** Net cash per second while the player is around to make decisions. */
  const netPerSecond = (r, mods) => r.revenue * revenueShare(mods, true) * (1 - expenses.taxRate) - (r.wages + r.upkeep) * expenseShare(true);

  const note = (type, name, cost) => {
    const gap = played - lastEvent.playtime;
    if (gap > longestGap.seconds) longestGap = { seconds: gap, startPlaytime: lastEvent.playtime, startElapsed: lastEvent.elapsed };
    lastEvent = { elapsed: time, playtime: played };
    eventCount++;
    if (record && events.length < MAX_EVENTS) events.push({ time, playtime: played, type, name, cost, cashAfter: cash });
  };

  // ---- Purchases ----
  const skillState = (i) => {
    const skill = model.skills[i];
    if (state.skills[i]) return "owned";
    for (const other of skill.excludes) if (state.skills[other]) return "excluded";
    if (state.rebirths < skill.minRebirths) return "locked";
    const met = skill.requiresMode === "any" ? !skill.requires.length || skill.requires.some((r) => state.skills[r]) : skill.requires.every((r) => state.skills[r]);
    return met ? "available" : "locked";
  };
  const buySkill = (i) => {
    const skill = model.skills[i];
    if (skill.currency === "points") pointsSpent += skill.cost;
    else {
      cash -= skill.cost;
      ledger.skills += skill.cost;
    }
    state.skills[i] = true;
    note("skill", skill.name, skill.cost);
    refresh();
  };
  const gainFrom = (change, undo, sameModifiers) => {
    change();
    const mods = sameModifiers ? modifiers : computeModifiers(model, state);
    const gain = netPerSecond(computeRates(model, state, mods), mods) - netPerSecond(rates, modifiers);
    undo();
    return gain;
  };
  const skillGain = (i) => gainFrom(() => { state.skills[i] = true; }, () => { state.skills[i] = false; }, false);

  const spendSkillPoints = () => {
    if (!model.skills.length) return;
    for (;;) {
      const points = pointsEarned - pointsSpent;
      // Named priorities come first, then skills that unlock a business. Points
      // are saved up when the next one of these is still too expensive.
      const wanted = [...model.skillPriority, ...model.neededSkills].find((i) => skillState(i) === "available" && model.skills[i].currency === "points");
      if (wanted !== undefined) {
        if (model.skills[wanted].cost > points) return;
        buySkill(wanted);
        continue;
      }
      let best = -1;
      let bestValue = -Infinity;
      for (let i = 0; i < model.skills.length; i++) {
        const skill = model.skills[i];
        if (skill.currency !== "points" || skill.cost > points || skillState(i) !== "available") continue;
        if (blocksWantedSkill(i)) continue;
        const value = skillGain(i) / Math.max(skill.cost, 1e-9);
        if (value > bestValue) {
          best = i;
          bestValue = value;
        }
      }
      if (best < 0) return;
      buySkill(best);
    }
  };
  const blocksWantedSkill = (i) => {
    const { excludes } = model.skills[i];
    return excludes.size > 0 && [...model.skillPriority, ...model.neededSkills].some((other) => excludes.has(other) && !state.skills[other]);
  };

  /** Why a business cannot be bought yet, or null when only cash is needed. */
  const businessBlock = (business) => {
    if (state.rebirths < business.rebirths) return "rebirths";
    for (const i of business.requiresSkills) if (!state.skills[i]) return "skills";
    if (earned < business.minEarned) return "earnings";
    return null;
  };
  const isNext = (i) => !state.owned[i] && model.businesses[i].requiresBusinesses.every((r) => state.owned[r]);

  const buyBusinesses = () => {
    for (let changed = true; changed; ) {
      changed = false;
      for (let i = 0; i < model.businesses.length; i++) {
        const business = model.businesses[i];
        if (!isNext(i) || businessBlock(business)) continue;
        const price = businessPrice(model, modifiers, i);
        if (cash < price) continue;
        cash -= price;
        ledger.businesses += price;
        state.owned[i] = true;
        if (!milestones[i]) {
          milestones[i] = { elapsed: time, playtime: played };
          pointsEarned += skillPoints.perBusiness;
        }
        note("business", business.name, price);
        refresh();
        changed = true;
      }
    }
  };

  const rebirthPrice = () => {
    if (!rebirth.enabled || state.rebirths >= rebirth.maxRebirths) return Infinity;
    if (model.rebirthBusiness >= 0 && !state.owned[model.rebirthBusiness]) return Infinity;
    return model.rebirthPrice(state.rebirths) * modifiers.rebirthCost;
  };
  const doRebirth = (price) => {
    const kept = keptCash(cash, price, rebirth, player.startingCash);
    ledger.rebirths += cash - kept;
    cash = kept;
    state.rebirths++;
    pointsEarned += skillPoints.perRebirth;
    const { resets } = rebirth;
    if (resets.businesses) state.owned.fill(false, 1);
    if (resets.upgrades) state.upgrades.fill(0);
    if (resets.employees) state.employees.fill(0);
    if (resets.equipment) state.machines.fill(0);
    if (resets.skills) {
      state.skills.fill(false);
      pointsSpent = 0;
    }
    rebirthTimes.push({ elapsed: time, playtime: played });
    note("rebirth", `Rebirth ${state.rebirths}`, price);
    refresh();
  };

  /** Everything the player could invest in now, with its price and income gain. */
  const listInvestments = () => {
    const list = [];
    const { taxRate } = expenses;
    model.upgrades.forEach((upgrade, i) => {
      if (state.upgrades[i] >= upgrade.maxLevel || (upgrade.target >= 0 && !state.owned[upgrade.target])) return;
      const cost = upgradePrice(model, state, modifiers, i);
      const gain = upgrade.effect === "income" && upgrade.target < 0
        ? rates.revenue * revenueShare(modifiers, true) * (1 - taxRate) * (upgrade.multiplier - 1)
        : gainFrom(() => { state.upgrades[i]++; }, () => { state.upgrades[i]--; }, false);
      list.push({ cost, gain, utility: UTILITY_EFFECTS.has(upgrade.effect), type: "upgrade", index: i, name: upgrade.name });
    });
    model.employees.forEach((employee, i) => {
      if (!state.owned[employee.business] || state.employees[i] >= employee.maxCount) return;
      const gain = gainFrom(() => { state.employees[i]++; }, () => { state.employees[i]--; }, true);
      list.push({ cost: hirePrice(model, state, modifiers, i), gain, type: "employee", index: i, count: 1, name: employee.name });
    });
    model.machines.forEach((machine, i) => {
      if (!state.owned[machine.business] || state.machines[i] >= machine.maxCount) return;
      const cost = machinePrice(model, state, modifiers, i);
      const gain = gainFrom(() => { state.machines[i]++; }, () => { state.machines[i]--; }, true);
      list.push({ cost, gain, type: "machine", index: i, name: machine.name });
      const crew = crewFor(i);
      if (!crew) return;
      let crewCost = 0;
      for (let k = 0; k < crew.count; k++) crewCost += hirePrice(model, state, modifiers, crew.index, k);
      const crewGain = gainFrom(
        () => { state.machines[i]++; state.employees[crew.index] += crew.count; },
        () => { state.machines[i]--; state.employees[crew.index] -= crew.count; },
        true,
      );
      list.push({ cost: cost + crewCost, machineCost: cost, gain: crewGain, type: "machine", index: i, name: machine.name, crew });
    });
    model.skills.forEach((skill, i) => {
      if (skill.currency !== "cash" || skillState(i) !== "available" || blocksWantedSkill(i)) return;
      const utility = skill.leadsSomewhere || !skill.effects.length || skill.effects.some((e) => UTILITY_EFFECTS.has(e.type)) || model.neededSkills.includes(i) || model.skillPriority.includes(i);
      list.push({ cost: skill.cost, gain: skillGain(i), utility, type: "skill", index: i, name: skill.name });
    });
    return list;
  };
  /** Workers to hire alongside one more machine, so it does not stand idle. */
  const crewFor = (machineIndex) => {
    const machine = model.machines[machineIndex];
    if (!(machine.labourNeeded > 0)) return null;
    const business = model.businesses[machine.business];
    const efficiency = modifiers.labour[machine.business];
    let missing = machine.labourNeeded;
    for (const m of business.machines) missing += state.machines[m] * model.machines[m].labourNeeded;
    let best = null;
    for (const e of business.employees) {
      const employee = model.employees[e];
      const supply = employee.labour * employee.averageEfficiency * efficiency;
      missing -= state.employees[e] * supply;
      if (!(supply > 0) || state.employees[e] >= employee.maxCount) continue;
      const pricePerLabour = hirePrice(model, state, modifiers, e) / supply;
      if (!best || pricePerLabour < best.pricePerLabour) best = { index: e, supply, pricePerLabour, room: employee.maxCount - state.employees[e] };
    }
    if (!best || missing <= 1e-9) return null;
    return { index: best.index, count: Math.min(best.room, Math.ceil(missing / best.supply - 1e-9)) };
  };

  /** Seconds until the next business or rebirth at the current income. */
  const secondsToNextGoal = () => {
    const net = netPerSecond(rates, modifiers);
    const timeToSave = (price) => (cash >= price ? 0 : net > 0 ? (price - cash) / net : Infinity);
    let wait = timeToSave(rebirthPrice());
    for (let i = 0; i < model.businesses.length; i++) {
      if (!isNext(i)) continue;
      const block = businessBlock(model.businesses[i]);
      if (block && block !== "earnings") continue;
      let seconds = timeToSave(businessPrice(model, modifiers, i));
      if (block) {
        const revenue = rates.revenue * revenueShare(modifiers, true);
        seconds = Math.max(seconds, revenue > 0 ? (model.businesses[i].minEarned - earned) / revenue : Infinity);
      }
      wait = Math.min(wait, seconds);
    }
    return wait;
  };

  /** Buy the affordable option with the shortest payback. Returns false when nothing is worth buying. */
  const investOnce = () => {
    options ??= listInvestments();
    if (!options.length) return false;
    // Buying pays off exactly when payback is shorter than the wait for the goal:
    // (G - c + C) / (r + g) < (G - c) / r  <=>  C / g < (G - c) / r
    const horizon = player.strategy === "spender" ? Infinity : secondsToNextGoal();
    let best = null;
    let bestPayback = Infinity;
    let utility = null;
    for (const option of options) {
      if (option.cost > cash) continue;
      if (option.gain > 0) {
        const payback = option.cost / option.gain;
        if (payback < horizon && payback < bestPayback) {
          best = option;
          bestPayback = payback;
        }
      }
      if (option.utility && option.gain >= 0 && option.cost <= cash * UTILITY_BUDGET && (!utility || option.cost < utility.cost)) utility = option;
    }
    const choice = best ?? utility;
    if (!choice) return false;
    if (choice.type === "skill") {
      buySkill(choice.index);
      return true;
    }
    cash -= choice.cost;
    if (choice.type === "upgrade") {
      state.upgrades[choice.index]++;
      ledger.upgrades += choice.cost;
    } else if (choice.type === "employee") {
      hire(choice.index, 1);
      ledger.employees += choice.cost;
    } else {
      state.machines[choice.index]++;
      const machineCost = choice.machineCost ?? choice.cost;
      ledger.machines += machineCost;
      if (choice.crew) {
        hire(choice.crew.index, choice.crew.count);
        ledger.employees += choice.cost - machineCost;
      }
    }
    const crewName = choice.crew ? ` + ${choice.crew.count} ${model.employees[choice.crew.index].name}` : "";
    note(choice.type, choice.name + crewName, choice.cost);
    refresh();
    return true;
  };
  const hire = (index, count) => {
    if (!state.employees[index]) hiredAt[index] = time;
    state.employees[index] += count;
  };

  const layOffOne = () => {
    let chosen = -1;
    model.employees.forEach((employee, i) => {
      if (state.employees[i] && state.owned[employee.business] && employee.wagePerSecond > 0 && (chosen < 0 || employee.wagePerSecond > model.employees[chosen].wagePerSecond)) chosen = i;
    });
    if (chosen < 0) return;
    state.employees[chosen]--;
    shortage.layoffs++;
    note("layoff", model.employees[chosen].name, 0);
    refresh();
  };

  const setOffers = () => {
    let changed = false;
    model.offers.forEach((offer, i) => {
      const now = offer.clock === "elapsed" ? time : played;
      const active = now >= offer.start - EPSILON && now < offer.end - EPSILON;
      if (active !== state.activeOffers[i]) {
        state.activeOffers[i] = active;
        changed = true;
      }
    });
    if (changed) refresh();
  };

  const sampleTime = (i) => (end * i) / SAMPLES;
  const takeSample = (cashNow) => {
    const factor = revenueShare(modifiers, true);
    samples.cash[nextSample] = cashNow;
    samples.revenue[nextSample] = rates.revenue * factor;
    samples.expenses[nextSample] = rates.revenue * factor * expenses.taxRate + (rates.wages + rates.upkeep) * expenseShare(true);
    samples.net[nextSample] = samples.revenue[nextSample] - samples.expenses[nextSample];
    samples.rebirths[nextSample] = state.rebirths;
    samples.businesses[nextSample] = state.owned.reduce((count, owned) => count + owned, 0);
    nextSample++;
  };

  // ---- Sessions ----
  const sessions = activity.mode === "sessions";
  const period = sessions ? DAY / activity.sessionsPerDay : Infinity;
  const sessionLength = () => {
    const variation = activity.sessionVariation ? 1 + activity.sessionVariation * (2 * sessionRandom() - 1) : 1;
    return Math.min(period, activity.sessionMinutes * 60 * variation);
  };
  let sessionIndex = 0;
  let sessionEnd = sessions ? sessionLength() : Infinity;
  let offlineCapEnd = Infinity;
  let active = true;

  refresh();
  setOffers();
  takeSample(cash);

  while (time < end - EPSILON) {
    // Steps stop early at session, offline cap and boost boundaries, so none of
    // those are blurred by the step size.
    let next = active ? time + simulation.stepSeconds : Infinity;
    if (end < next) next = end;
    if (sessions) {
      const boundary = active ? sessionEnd : (sessionIndex + 1) * period;
      if (boundary < next) next = boundary;
      if (!active && offlineCapEnd > time + EPSILON && offlineCapEnd < next) next = offlineCapEnd;
    }
    const playRate = sessions ? (active ? 1 : 0) : activity.activeFraction;
    for (const offer of model.offers) {
      for (const edge of [offer.start, offer.end]) {
        if (offer.clock === "elapsed") {
          if (edge > time + EPSILON && edge < next) next = edge;
        } else if (playRate > 0 && edge > played + EPSILON) {
          const at = time + (edge - played) / playRate;
          if (at < next) next = at;
        }
      }
    }
    const dt = next - time;
    const noise = 1 + player.incomeNoise * (2 * random() - 1);

    // 1. Earn and pay.
    let current = rates;
    if (active && model.hasSynchronisedShifts) {
      const efficiencies = model.employees.map((employee, i) => {
        if (employee.staggered || !employee.workSeconds || !state.employees[i]) return employee.averageEfficiency;
        const from = time - hiredAt[i];
        return (staminaOutput(employee, from + dt) - staminaOutput(employee, from)) / dt;
      });
      current = computeRates(model, state, modifiers, efficiencies);
    }
    const earning = active || offlineCapEnd > time + EPSILON;
    const income = earning ? current.revenue * dt * revenueShare(modifiers, active) * noise : 0;
    const costShare = earning ? expenseShare(active) * dt : 0;
    const tax = income * expenses.taxRate;
    const wages = current.wages * costShare;
    const upkeep = current.upkeep * costShare;
    const before = cash;
    cash += income - tax - wages - upkeep;
    earned += income;
    ledger.revenue += income;
    ledger.tax += tax;
    ledger.wages += wages;
    ledger.upkeep += upkeep;
    if (current.revenue > 0) for (let i = 0; i < revenueByBusiness.length; i++) revenueByBusiness[i] += (income * current.byBusiness[i]) / current.revenue;
    for (let i = 0; i < model.businesses.length; i++) {
      if (!milestones[i] && isNext(i)) blocked[i][businessBlock(model.businesses[i]) ?? "cash"] += dt;
      if (active && current.limits[i]) limited[i][current.limits[i]] += dt;
    }

    // 2. Cash shortage. Cash is never negative; the unpaid part is recorded.
    const short = cash < 0;
    if (short) {
      ledger.unpaid -= cash;
      cash = 0;
      shortage.seconds += dt;
    }

    while (nextSample <= SAMPLES && sampleTime(nextSample) < next - EPSILON) {
      const progress = (sampleTime(nextSample) - time) / dt;
      takeSample(before + (cash - before) * progress);
    }
    const wasActive = active;
    time = next;
    played += dt * playRate;

    if (short) {
      if (!shortage.wasShort) {
        shortage.count++;
        shortage.firstAt ??= time;
      }
      if (expenses.onShortage === "layoff") layOffOne();
    }
    shortage.wasShort = short;
    const striking = short && expenses.onShortage === "strike";
    if (striking !== state.striking) {
      state.striking = striking;
      refresh();
    }

    // Move between playing and offline.
    if (sessions) {
      if (active && time >= sessionEnd - EPSILON && sessionEnd < (sessionIndex + 1) * period - EPSILON) {
        active = false;
        offlineCapEnd = sessionEnd + (activity.offlineCapHours + modifiers.offlineCapHours) * 3600;
      } else if (time >= (sessionIndex + 1) * period - EPSILON) {
        sessionIndex++;
        sessionEnd = sessionIndex * period + sessionLength();
        active = true;
      }
    }
    if (model.offers.length) setOffers();

    // 3-5. Decisions need the player to be online.
    if (wasActive || active) {
      spendSkillPoints();
      buyBusinesses();
      const price = rebirthPrice();
      if (cash >= price) doRebirth(price);
      else if (player.strategy !== "rush") {
        for (let i = 0; i < player.purchasesPerStep; i++) if (!investOnce()) break;
      }
    }

    if (!Number.isFinite(cash) || !Number.isFinite(rates.revenue)) throw new Error("Numbers grew past what a game can store. Lower the multipliers or shorten the simulation.");
    while (nextSample <= SAMPLES && sampleTime(nextSample) <= time + EPSILON) takeSample(cash);
  }
  while (nextSample <= SAMPLES) takeSample(cash);

  delete shortage.wasShort;
  return {
    cash,
    earned,
    played,
    rebirths: state.rebirths,
    owned: state.owned,
    upgrades: state.upgrades,
    employees: state.employees,
    machines: state.machines,
    skills: state.skills,
    milestones,
    rebirthTimes,
    blocked,
    limited,
    revenueByBusiness: Array.from(revenueByBusiness),
    ledger,
    shortage,
    events,
    eventCount,
    longestGap,
    lastEvent,
    samples,
  };
}
