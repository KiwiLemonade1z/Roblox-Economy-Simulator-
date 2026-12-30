import { removeItem, renameId } from "../model/edit.js";
import { EXPRESSION_FUNCTIONS } from "../model/expression.js";
import { EFFECTS, FIELDS, LIMITS } from "../model/fields.js";
import { BONUS_FORMULAS, COST_FORMULAS, compileFormula } from "../model/formulas.js";
import { COLLECTIONS, createItem } from "../model/schema.js";
import { formatNumber, parseNumber } from "../report/format.js";
import { skillTree } from "./charts.js";
import { el } from "./dom.js";

export const SECTIONS = [
  { id: "setup", label: "Setup", paths: ["name", "description", "simulation"] },
  { id: "player", label: "Player", paths: ["player"] },
  { id: "businesses", label: "Businesses", list: "businesses" },
  { id: "rebirth", label: "Rebirths", paths: ["rebirth"] },
  { id: "upgrades", label: "Upgrades", list: "upgrades" },
  { id: "employees", label: "Staff", list: "employees" },
  { id: "equipment", label: "Machines", list: "equipment" },
  { id: "skills", label: "Skills", list: "skills", paths: ["skillPoints"] },
  { id: "expenses", label: "Costs", paths: ["expenses"] },
  { id: "offers", label: "Offers", list: "offers" },
];

const LIST_TEXT = {
  businesses: { add: "Add business", intro: "Each business earns money once bought. By default they unlock in order.", empty: "" },
  upgrades: { add: "Add upgrade", intro: "Levels that get more expensive and multiply something.", empty: "No upgrades yet." },
  employees: { add: "Add employee", intro: "Workers run machines or earn directly, and are paid every second.", empty: "No staff yet. Add some to model wages and stamina." },
  equipment: { add: "Add machine", intro: "Machines make units that a business sells. They need labour from staff unless you set it to 0.", empty: "No machines yet. Add some to model production limits." },
  skills: { add: "Add skill", intro: "A tree of one-time choices. Skills that lock each other out create branches.", empty: "No skills yet." },
  offers: { add: "Add offer", intro: "Gamepasses and boosts to compare in the Offers results. They do not change the main simulation unless the player owns them.", empty: "No offers yet." },
};

const summaryOf = {
  businesses: (b) => `${b.cost === 0 ? "Free" : formatNumber(b.cost)} · ${formatNumber(b.income)}/s${b.rebirths ? ` · ${b.rebirths} rebirths` : ""}`,
  upgrades: (u) => `×${u.multiplier} · from ${formatNumber(u.baseCost)} · ${u.maxLevel} levels`,
  employees: (e, s) => `${nameOf(s, "businesses", e.business)} · ${formatNumber(e.wagePerSecond)}/s wage · max ${e.maxCount}`,
  equipment: (m, s) => `${nameOf(s, "businesses", m.business)} · ${formatNumber(m.unitsPerSecond)} units/s · max ${m.maxCount}`,
  skills: (k) => `${formatNumber(k.cost)} ${k.currency === "cash" ? "cash" : k.cost === 1 ? "point" : "points"}`,
  offers: (o) => `${o.priceRobux} Robux · ${o.type === "boost" ? `${o.durationMinutes * o.quantity} min boost` : "gamepass"}`,
};
const nameOf = (scenario, collection, id) => scenario[collection].find((item) => item.id === id)?.name ?? "Nowhere";

let fieldCount = 0;

/**
 * The scenario form. `context` provides the scenario and two callbacks:
 * changed() after a value changes, and structure() when the form must be rebuilt.
 */
export function renderSection(sectionId, context) {
  const { scenario } = context;
  const section = SECTIONS.find((s) => s.id === sectionId);
  const body = el("div", { class: "editor-body" });
  switch (sectionId) {
    case "setup":
      body.append(
        group("Scenario", [
          textArea("Description", scenario.description, "description", (value) => { scenario.description = value; context.changed(); }),
        ]),
        group("Simulation", fields(FIELDS.simulation, scenario.simulation, "simulation", context)),
      );
      break;
    case "player":
      body.append(
        group("Player", fields(FIELDS.player, scenario.player, "player", context)),
        group("Play time", fields(FIELDS.activity, scenario.player.activity, "player.activity", context)),
      );
      if (scenario.offers.length) body.append(group("Already owns", [refsInput({ label: "Offers", collection: "offers" }, scenario.player, "ownedOffers", "player.ownedOffers", context)]));
      if (scenario.skills.length) body.append(group("Skill order", [priorityInput(scenario, context)]));
      break;
    case "rebirth":
      body.append(
        group("Rebirths", fields(FIELDS.rebirth, scenario.rebirth, "rebirth", context)),
        group("Price of the next rebirth", [formulaInput(COST_FORMULAS, scenario.rebirth, "cost", context)]),
        group("Income multiplier", [formulaInput(BONUS_FORMULAS, scenario.rebirth, "bonus", context)]),
        group("What a rebirth resets", fields(FIELDS.resets, scenario.rebirth.resets, "rebirth.resets", context)),
      );
      break;
    case "expenses":
      body.append(group("Costs", fields(FIELDS.expenses, scenario.expenses, "expenses", context)));
      break;
    default:
      if (sectionId === "skills") {
        if (scenario.skills.length) body.append(skillTree(scenario.skills));
        body.append(group("Skill points", fields(FIELDS.skillPoints, scenario.skillPoints, "skillPoints", context)));
      }
      body.append(itemList(section.list, context));
  }
  return body;
}

const group = (title, children) => el("fieldset", { class: "group" }, el("legend", { text: title }), el("div", { class: "fields" }, children));

function textArea(label, value, path, onChange) {
  const id = `field-${++fieldCount}`;
  return el("div", { class: "field wide", "data-path": path }, el("label", { for: id, text: label }), el("textarea", { id, rows: 3, maxLength: 2000, value, oninput: (event) => onChange(event.target.value) }));
}

/** Inputs for a set of fields, with less common ones behind "More options". */
function fields(definitions, target, path, context, { after = [] } = {}) {
  const basic = [];
  const advanced = [];
  for (const [key, field] of Object.entries(definitions)) {
    if (field.when && target[field.when[0]] !== field.when[1]) continue;
    (field.advanced ? advanced : basic).push(input(field, target, key, `${path}.${key}`, context, definitions));
  }
  advanced.push(...after);
  if (advanced.length) {
    const open = context.openAdvanced;
    basic.push(el("details", { class: "more wide", open: open.has(path), ontoggle: (event) => (event.target.open ? open.add(path) : open.delete(path)) }, el("summary", { text: "More options" }), el("div", { class: "fields" }, advanced)));
  }
  return basic;
}

function input(field, target, key, path, context, siblings = {}) {
  if (field.kind === "refs") return refsInput(field, target, key, path, context);
  const id = `field-${++fieldCount}`;
  const helpId = field.help ? `${id}-help` : null;
  const set = (value) => {
    target[key] = value;
    context.changed();
  };
  const common = { id, "aria-describedby": helpId };
  let control;
  let hint = null;
  if (field.kind === "boolean") {
    control = el("input", { ...common, type: "checkbox", checked: target[key], onchange: (event) => set(event.target.checked) });
    return el("div", { class: "field check", "data-path": path }, control, el("label", { for: id, text: field.label }), field.help ? el("p", { class: "help", id: helpId, text: field.help }) : null);
  }
  if (field.kind === "choice" || field.kind === "ref" || field.kind === "effect") {
    const options = field.kind === "choice" ? Object.entries(field.options) : field.kind === "effect" ? Object.entries(EFFECTS).filter(([, e]) => !field.multiplicativeOnly || e.operation === "multiply").map(([k, e]) => [k, e.label]) : [...(field.required && target[key] !== null ? [] : [["", field.required ? "Choose…" : "None"]]), ...context.scenario[field.collection].map((item) => [item.id, item.name])];
    const affectsForm = Object.values(siblings).some((other) => other.when?.[0] === key);
    control = el("select", { ...common, onchange: (event) => { set(event.target.value || null); if (affectsForm) context.structure(); } }, options.map(([value, label]) => el("option", { value, text: label, selected: value === (target[key] ?? "") })));
  } else if (field.kind === "text") {
    control = el("input", { ...common, type: "text", maxLength: 100, value: target[key], oninput: (event) => set(event.target.value) });
  } else {
    hint = el("span", { class: "hint" });
    const describe = () => { hint.textContent = Math.abs(target[key]) >= 10000 && Number.isFinite(target[key]) ? formatNumber(target[key]) : ""; };
    const show = () => (target[key] === null || Number.isNaN(target[key]) ? "" : String(target[key]));
    control = el("input", {
      ...common,
      type: "text",
      inputmode: "decimal",
      autocomplete: "off",
      spellcheck: "false",
      placeholder: field.optional ? "None" : null,
      value: show(),
      oninput: (event) => {
        const text = event.target.value;
        set(!text.trim() && field.optional ? null : parseNumber(text));
        describe();
      },
      onblur: (event) => { if (Number.isFinite(target[key])) event.target.value = show(); },
    });
    describe();
  }
  return el("div", { class: "field", "data-path": path }, el("div", { class: "label-row" }, el("label", { for: id, text: field.label }), hint), control, field.help ? el("p", { class: "help", id: helpId, text: field.help }) : null);
}

function refsInput(field, target, key, path, context, exclude = null) {
  const items = context.scenario[field.collection].filter((item) => item !== target && item !== exclude);
  const toggle = (id, on) => {
    target[key] = on ? [...target[key], id] : target[key].filter((value) => value !== id);
    context.changed();
    if (field.collection === "skills") context.structure();
  };
  return el(
    "div",
    { class: "field wide", "data-path": path, role: "group", "aria-label": field.label },
    el("span", { class: "label", text: field.label }),
    items.length ? el("div", { class: "chips" }, items.map((item) => el("label", { class: "chip" }, el("input", { type: "checkbox", checked: target[key].includes(item.id), onchange: (event) => toggle(item.id, event.target.checked) }), item.name))) : el("p", { class: "help", text: "Nothing to choose from yet." }),
    field.help ? el("p", { class: "help", text: field.help }) : null,
  );
}

function priorityInput(scenario, context) {
  const list = scenario.player.skillPriority;
  const free = scenario.skills.filter((s) => !list.includes(s.id));
  const change = (next) => {
    scenario.player.skillPriority = next;
    context.changed();
    context.structure();
  };
  return el(
    "div",
    { class: "field wide", "data-path": "player.skillPriority" },
    list.length ? el("ol", { class: "order" }, list.map((id, i) => el("li", {}, nameOf(scenario, "skills", id), el("button", { type: "button", class: "ghost small", "aria-label": `Remove ${nameOf(scenario, "skills", id)}`, text: "Remove", onclick: () => change(list.filter((_, k) => k !== i)) })))) : null,
    free.length ? el("select", { "aria-label": "Add a skill to buy first", onchange: (event) => change([...list, event.target.value]) }, el("option", { value: "", text: "Add a skill to buy first…" }), free.map((s) => el("option", { value: s.id, text: s.name }))) : null,
    el("p", { class: "help", text: "The player buys these first, in order, saving points when needed. Otherwise they pick the best income per point." }),
  );
}

const FORMULA_LABELS = { base: "First price", growth: "Growth", power: "Power", increment: "Increment", bonus: "Bonus", diminishing: "Diminishing", values: "Values, separated by commas", expression: "Formula" };
const FORMULA_DEFAULTS = { base: 1000, growth: 2.5, power: 2, increment: 500, bonus: 0.5, diminishing: 0.05 };

function formulaInput(family, rebirth, key, context) {
  const path = `rebirth.${key}`;
  const isCost = key === "cost";
  const preview = el("dl", { class: "preview" });
  const update = () => {
    preview.replaceChildren();
    try {
      const run = compileFormula(rebirth[key], family);
      for (const n of [0, 1, 5, 10, 25]) {
        const value = run(n);
        preview.append(el("div", {}, el("dt", { text: isCost ? `#${n + 1}` : `After ${n}` }), el("dd", { text: `${isCost ? "" : "×"}${formatNumber(value)}` })));
      }
    } catch {
      preview.append(el("p", { class: "help", text: "Fix the formula to see a preview." }));
    }
  };
  const formula = rebirth[key];
  const typeId = `field-${++fieldCount}`;
  const nodes = family[formula.type].fields.map((name) => {
    const id = `field-${++fieldCount}`;
    const text = name === "values" ? formula.values.join(", ") : String(formula[name]);
    return el(
      "div",
      { class: name === "values" || name === "expression" ? "field wide" : "field", "data-path": `${path}.${name}` },
      el("label", { for: id, text: FORMULA_LABELS[name] }),
      el("input", {
        id,
        type: "text",
        spellcheck: "false",
        autocomplete: "off",
        value: text,
        oninput: (event) => {
          const { value } = event.target;
          formula[name] = name === "expression" ? value : name === "values" ? value.split(/[;,]\s*|\s+/).filter(Boolean).map(parseNumber) : parseNumber(value);
          update();
          context.changed();
        },
      }),
      name === "expression" ? el("p", { class: "help", text: `n is the number of rebirths done. You can use + − * / % ^, brackets and ${EXPRESSION_FUNCTIONS.join(", ")}.` }) : null,
    );
  });
  update();
  const changeType = (type) => {
    const next = { type };
    for (const name of family[type].fields) next[name] = name === "values" ? (isCost ? [1000, 2500, 6000] : [1, 1.5, 2]) : name === "expression" ? (isCost ? "1000 * 2.5^n" : "1 + 0.5 * n") : formula[name] ?? FORMULA_DEFAULTS[name];
    rebirth[key] = next;
    context.changed();
    context.structure();
  };
  return el(
    "div",
    { class: "wide fields nested", "data-path": path },
    el("div", { class: "field wide" }, el("label", { for: typeId, text: "Formula type" }), el("select", { id: typeId, onchange: (event) => changeType(event.target.value) }, Object.entries(family).map(([type, f]) => el("option", { value: type, text: f.label, selected: type === formula.type }))), el("p", { class: "help", text: family[formula.type].description })),
    nodes,
    preview,
  );
}

function effectsInput(item, path, context) {
  const rows = item.effects.map((effect, i) => {
    const definition = EFFECTS[effect.type];
    return el(
      "div",
      { class: "effect", "data-path": `${path}.effects.${i}` },
      el("select", { "aria-label": "Effect", onchange: (event) => {
        const type = event.target.value;
        const wasAdded = definition.operation === "add";
        const isAdded = EFFECTS[type].operation === "add";
        item.effects[i] = { type, value: wasAdded === isAdded ? effect.value : isAdded ? 0.1 : 1.5, target: EFFECTS[type].targetable ? effect.target : null };
        context.changed();
        context.structure();
      } }, Object.entries(EFFECTS).map(([type, e]) => el("option", { value: type, text: e.label, selected: type === effect.type }))),
      el("span", { class: "operator", text: definition.operation === "add" ? "+" : "×" }),
      el("input", { type: "text", inputmode: "decimal", "aria-label": "Amount", value: String(effect.value), oninput: (event) => { effect.value = parseNumber(event.target.value); context.changed(); } }),
      definition.targetable ? el("select", { "aria-label": "Business", onchange: (event) => { effect.target = event.target.value || null; context.changed(); } }, el("option", { value: "", text: "Everywhere" }), context.scenario.businesses.map((b) => el("option", { value: b.id, text: b.name, selected: b.id === effect.target }))) : null,
      el("button", { type: "button", class: "ghost small", "aria-label": "Remove effect", text: "Remove", onclick: () => { item.effects.splice(i, 1); context.changed(); context.structure(); } }),
    );
  });
  return el(
    "div",
    { class: "field wide" },
    el("span", { class: "label", text: "Effects" }),
    rows,
    item.effects.length < 20 ? el("button", { type: "button", class: "ghost small", text: "Add effect", onclick: () => { item.effects.push({ type: "income", value: 1.5, target: null }); context.changed(); context.structure(); } }) : null,
    el("p", { class: "help", text: "× 1.5 is 50% more. Use a number below 1 to make prices or costs cheaper." }),
  );
}

function idInput(collection, item, context) {
  const id = `field-${++fieldCount}`;
  const error = el("p", { class: "error", role: "alert" });
  return el(
    "div",
    { class: "field" },
    el("label", { for: id, text: "Id" }),
    el("input", { id, type: "text", spellcheck: "false", value: item.id, onchange: (event) => {
      try {
        const old = item.id;
        renameId(context.scenario, collection, old, event.target.value);
        if (context.openItems.delete(`${collection}:${old}`)) context.openItems.add(`${collection}:${item.id}`);
        error.textContent = "";
        context.changed();
      } catch (problem) {
        error.textContent = problem.message;
      }
    } }),
    el("p", { class: "help", text: "The name used in exported files and Luau code." }),
    error,
  );
}

function itemList(collection, context) {
  const { scenario, openItems } = context;
  const items = scenario[collection];
  const definitions = FIELDS[COLLECTIONS[collection]];
  const text = LIST_TEXT[collection];
  const cards = items.map((item, i) => {
    const path = `${collection}.${i}`;
    const key = `${collection}:${item.id}`;
    const isStart = collection === "businesses" && i === 0;
    const facts = el("span", { class: "facts", text: summaryOf[collection](item, scenario) });
    const title = el("span", { class: "item-name", text: item.name || "Unnamed" });
    const local = { ...context, changed: () => {
      title.textContent = item.name || "Unnamed";
      facts.textContent = summaryOf[collection](item, scenario);
      context.changed();
    } };
    const move = (to) => {
      items.splice(to, 0, items.splice(i, 1)[0]);
      context.changed();
      context.structure();
    };
    // The starting business has no price or requirements to edit.
    const shown = isStart ? Object.fromEntries(Object.entries(definitions).filter(([k]) => !["cost", "rebirths", "targetHours", "minEarned", "requiresBusinesses", "requiresSkills"].includes(k))) : definitions;
    const details = el(
      "details",
      { class: "item", open: openItems.has(key), "data-item": path, ontoggle: (event) => { if (event.target === details) openItems[event.target.open ? "add" : "delete"](`${collection}:${item.id}`); } },
      el("summary", {}, title, facts),
      el("div", { class: "fields" }, isStart ? el("p", { class: "help wide", text: "Players start with this business, so it is free." }) : null, item.effects ? effectsInput(item, path, local) : null, fields(shown, item, path, local, { after: [idInput(collection, item, local)] })),
      el(
        "div",
        { class: "item-actions" },
        el("button", { type: "button", class: "ghost small", text: "Move up", disabled: i === 0 || (collection === "businesses" && i === 1), onclick: () => move(i - 1) }),
        el("button", { type: "button", class: "ghost small", text: "Move down", disabled: i === items.length - 1 || isStart, onclick: () => move(i + 1) }),
        el("button", { type: "button", class: "ghost small", text: "Duplicate", disabled: isStart || items.length >= LIMITS.listLength, onclick: () => {
          const copy = createItem(collection, items, { ...structuredClone(item), name: `${item.name} copy`.slice(0, 100) });
          items.splice(i + 1, 0, copy);
          openItems.add(`${collection}:${copy.id}`);
          context.changed();
          context.structure();
        } }),
        el("button", { type: "button", class: "ghost small danger", text: "Remove", disabled: isStart, onclick: () => context.replace((s) => removeItem(s, collection, item.id), `Removed ${item.name}.`) }),
      ),
    );
    return details;
  });
  const add = () => {
    const last = items.at(-1);
    const overrides = {
      businesses: () => ({ cost: Math.min(1e18, (last.cost || 200) * 5), income: Math.min(1e18, last.income * 5), rebirths: last.rebirths, requiresBusinesses: [last.id] }),
      employees: () => ({ business: scenario.businesses[0].id }),
      equipment: () => ({ business: scenario.businesses[0].id }),
    }[collection]?.() ?? {};
    const item = createItem(collection, items, overrides);
    items.push(item);
    openItems.add(`${collection}:${item.id}`);
    context.changed();
    context.structure({ focus: `${collection}.${items.length - 1}` });
  };
  return el(
    "div",
    { class: "items" },
    el("p", { class: "note", text: text.intro }),
    cards,
    !items.length && text.empty ? el("p", { class: "empty", text: text.empty }) : null,
    el("button", { type: "button", class: "secondary", text: text.add, disabled: items.length >= LIMITS.listLength, onclick: add }),
  );
}
