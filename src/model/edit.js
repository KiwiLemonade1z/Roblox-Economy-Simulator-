import { FIELDS } from "./fields.js";
import { COLLECTIONS } from "./schema.js";

/**
 * Pass every id that points at `collection` through `change`. Returning null
 * removes the reference. This keeps a scenario valid when items are renamed or
 * deleted.
 */
function updateReferences(scenario, collection, change) {
  const visit = (fields, item) => {
    for (const [key, field] of Object.entries(fields)) {
      if (field.collection !== collection) continue;
      if (field.kind === "ref" && item[key] !== null) item[key] = change(item[key]);
      if (field.kind === "refs") item[key] = item[key].map(change).filter((id) => id !== null);
    }
  };
  visit(FIELDS.rebirth, scenario.rebirth);
  for (const [name, fieldSet] of Object.entries(COLLECTIONS)) {
    for (const item of scenario[name]) {
      visit(FIELDS[fieldSet], item);
      if (collection === "businesses" && item.effects)
        item.effects = item.effects.map((effect) => (effect.target === null ? effect : { ...effect, target: change(effect.target) })).filter((effect, i) => effect.target !== null || item.effects[i].target === null);
    }
  }
  if (collection === "offers") scenario.player.ownedOffers = scenario.player.ownedOffers.map(change).filter((id) => id !== null);
  if (collection === "skills") scenario.player.skillPriority = scenario.player.skillPriority.map(change).filter((id) => id !== null);
}

/** Give an item a new id and update everything that refers to it. */
export function renameId(scenario, collection, from, to) {
  const id = to.trim();
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(id)) throw new Error("Use letters, numbers, - and _ only.");
  if (id === from) return;
  if (scenario[collection].some((item) => item.id === id)) throw new Error(`"${id}" is already used.`);
  scenario[collection].find((item) => item.id === from).id = id;
  updateReferences(scenario, collection, (value) => (value === from ? id : value));
}

/**
 * Delete an item. Staff and machines of a deleted business go with it, and
 * businesses that followed it now follow whatever it followed.
 */
export function removeItem(scenario, collection, id) {
  const item = scenario[collection].find((candidate) => candidate.id === id);
  scenario[collection] = scenario[collection].filter((candidate) => candidate !== item);
  if (collection === "businesses") {
    for (const list of ["employees", "equipment"]) scenario[list] = scenario[list].filter((entry) => entry.business !== id);
    scenario.upgrades = scenario.upgrades.filter((upgrade) => upgrade.target !== id);
    for (const business of scenario.businesses)
      if (business.requiresBusinesses.includes(id)) business.requiresBusinesses = [...new Set(business.requiresBusinesses.flatMap((value) => (value === id ? item.requiresBusinesses : [value])))];
  }
  updateReferences(scenario, collection, (value) => (value === id ? null : value));
}
