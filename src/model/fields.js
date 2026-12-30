/**
 * Field definitions shared by validation, defaults and the dashboard forms.
 *
 * kind: number | integer | text | boolean | choice | refs (list of ids) | ref (one id or null)
 * `optional` numbers may be null. `advanced` fields are tucked away in the UI.
 */
const number = (label, min, max, fallback, help, extra = {}) => ({ kind: "number", label, min, max, default: fallback, help, ...extra });
const integer = (label, min, max, fallback, help, extra = {}) => ({ kind: "integer", label, min, max, default: fallback, help, ...extra });
const text = (label, fallback = "", extra = {}) => ({ kind: "text", label, default: fallback, ...extra });
const choice = (label, options, fallback, help, extra = {}) => ({ kind: "choice", label, options, default: fallback, help, ...extra });
const boolean = (label, fallback, help, extra = {}) => ({ kind: "boolean", label, default: fallback, help, ...extra });
const ref = (label, collection, help, extra = {}) => ({ kind: "ref", label, collection, default: null, help, ...extra });
const refs = (label, collection, help, extra = {}) => ({ kind: "refs", label, collection, default: [], help, ...extra });

const MONEY = 1e18;

export const LIMITS = { listLength: 100, trialSteps: 10_000_000, rebirths: 1000 };

export const FIELDS = {
  simulation: {
    durationHours: number("Duration (hours)", 0.01, 10000, 24, "How much time to simulate. In session mode this includes time offline."),
    trials: integer("Simulated players", 1, 1000, 50, "More players give steadier percentiles and take longer."),
    stepSeconds: integer("Step (seconds)", 1, 3600, 10, "How often the player can act. Smaller is more precise and slower."),
    seed: integer("Random seed", 0, 4294967295, 42, "The same seed always gives the same results."),
    targetClock: choice("Targets measured in", { elapsed: "Elapsed time", playtime: "Time played" }, "elapsed", "Elapsed time includes time offline. Time played does not."),
    targetTolerance: number("Target tolerance", 0.01, 1, 0.15, "0.15 means within 15% of the target counts as on target.", { advanced: true }),
  },
  player: {
    startingCash: number("Starting cash", 0, MONEY, 0, "Also the least cash a player has after a rebirth."),
    paidMultiplier: number("Income multiplier", 1, 1000, 1, "A flat multiplier on all income, such as an event bonus."),
    strategy: choice("Play style", { balanced: "Balanced", rush: "Goal rush", spender: "Spender" }, "balanced", "Balanced invests when it speeds up the next goal. Goal rush never invests. Spender buys the fastest payback it can afford."),
    purchasesPerStep: integer("Purchases per step", 1, 50, 1, "The most upgrades, hires, machines or cash skills bought in one step."),
    playerVariation: number("Player variation", 0, 1, 0, "0.15 gives each player an income factor between 0.85 and 1.15."),
    incomeNoise: number("Step noise", 0, 1, 0, "Random income change in each step. It averages out over many steps.", { advanced: true }),
  },
  activity: {
    mode: choice("Activity model", { average: "Constant average", sessions: "Play sessions" }, "average", "Sessions simulate logging in and out. Average blends active and offline income."),
    activeFraction: number("Active fraction", 0, 1, 1, "Share of time spent playing. Used by the average model.", { when: ["mode", "average"] }),
    sessionsPerDay: number("Sessions per day", 0.1, 48, 2, "Sessions are evenly spaced. 0.5 means every other day.", { when: ["mode", "sessions"] }),
    sessionMinutes: number("Session length (minutes)", 1, 14400, 45, "Average time played in each session.", { when: ["mode", "sessions"] }),
    sessionVariation: number("Session variation", 0, 1, 0, "0.3 makes sessions 30% shorter or longer at random.", { when: ["mode", "sessions"] }),
    offlineEfficiency: number("Offline earnings rate", 0, 1, 0.4, "0.4 means offline players earn 40% of active income."),
    offlineCapHours: number("Offline earnings cap (hours)", 0, 10000, 8, "Offline income stops after this long.", { when: ["mode", "sessions"] }),
    offlineExpenseRate: number("Offline expense rate", 0, 1, 0.4, "Share of wages, overhead and upkeep charged while offline."),
  },
  expenses: {
    overheadPerSecond: number("Overhead per second", 0, MONEY, 0, "A fixed bill, such as rent."),
    taxRate: number("Tax on revenue", 0, 1, 0, "0.1 removes 10% of all revenue."),
    onShortage: choice("When bills cannot be paid", { forgive: "Forgive the bill", strike: "Workers slow down", layoff: "Lay off one worker" }, "forgive", "Cash never goes below zero. This decides what else happens."),
    strikeEfficiency: number("Efficiency while unpaid", 0, 1, 0.5, "Worker efficiency until a full step of bills is paid.", { when: ["onShortage", "strike"] }),
  },
  rebirth: {
    enabled: boolean("Rebirths enabled", true, "Turn off for games without rebirths or prestige."),
    maxRebirths: integer("Maximum rebirths", 0, LIMITS.rebirths, LIMITS.rebirths, "Players stop rebirthing at this count."),
    requiredBusiness: ref("Requires business", "businesses", "The player must own this business to rebirth."),
    keepFraction: number("Price kept", 0, 1, 0, "Cash kept after a rebirth, as a share of the rebirth price."),
    keepCap: number("Cash kept cap", 0, 1, 0, "Cash kept can never exceed this share of cash held."),
    targetHours: number("First rebirth target (hours)", 0, 10000, null, "Used by target checks and the balancer.", { optional: true }),
  },
  resets: {
    businesses: boolean("Businesses", false, "The first business is always kept."),
    upgrades: boolean("Upgrades", false),
    employees: boolean("Employees", false),
    equipment: boolean("Equipment", false),
    skills: boolean("Skills", false, "Skill points already earned are refunded."),
  },
  skillPoints: {
    starting: integer("Starting points", 0, 10000, 0, "Skill points at the start."),
    perRebirth: number("Points per rebirth", 0, 1000, 1, "Skill points for each rebirth."),
    perBusiness: number("Points per business", 0, 1000, 0, "Skill points the first time each business is bought."),
  },
  business: {
    name: text("Name", "New business"),
    cost: number("Price", 0, MONEY, 0),
    rebirths: integer("Rebirths required", 0, LIMITS.rebirths, 0),
    income: number("Income per second", 0, MONEY, 0, "Passive income. Machines and staff add to it."),
    targetHours: number("Target (hours)", 0, 10000, null, "When a typical player should unlock this.", { optional: true }),
    unitPrice: number("Price per unit sold", 0, MONEY, 0, "Cash for each unit its machines make.", { advanced: true }),
    demandPerSecond: number("Demand (units per second)", 0, MONEY, null, "The most units it can sell. Empty means no limit.", { optional: true, advanced: true }),
    upkeepPerSecond: number("Upkeep per second", 0, MONEY, 0, "Running cost once owned.", { advanced: true }),
    minEarned: number("Lifetime earnings required", 0, MONEY, 0, "Total revenue the player must have earned.", { advanced: true }),
    requiresBusinesses: refs("Requires businesses", "businesses", "Defaults to the business above.", { advanced: true }),
    requiresSkills: refs("Requires skills", "skills", "The player must own these skills.", { advanced: true }),
  },
  upgrade: {
    name: text("Name", "New upgrade"),
    baseCost: number("First price", 0, MONEY, 1000),
    costGrowth: number("Price growth", 1, 100, 2, "Each level costs this many times more."),
    multiplier: number("Multiplier per level", 0.01, 10, 1.1, "Levels multiply together."),
    maxLevel: integer("Max level", 0, 100, 5),
    effect: { kind: "effect", label: "Improves", default: "income", multiplicativeOnly: true, advanced: true },
    target: ref("Only for business", "businesses", "Empty applies to every business.", { advanced: true }),
  },
  employee: {
    name: text("Name", "New employee"),
    business: ref("Works at", "businesses", null, { required: true }),
    hireCost: number("Hiring cost", 0, MONEY, 100),
    costGrowth: number("Cost growth", 1, 100, 1.15, "Each hire costs this many times more."),
    maxCount: integer("Max hired", 0, 1000, 5),
    wagePerSecond: number("Wage per second", 0, MONEY, 1),
    labour: number("Labour supplied", 0, MONEY, 1, "Labour units used to run machines."),
    incomePerSecond: number("Direct income per second", 0, MONEY, 0, "Income made without a machine."),
    workSeconds: number("Work before tired (seconds)", 0, 1e7, 0, "0 turns stamina off.", { advanced: true }),
    restSeconds: number("Rest needed (seconds)", 0, 1e7, 0, "No work is done while resting. Wages are still paid.", { advanced: true }),
    tiredEfficiency: number("Efficiency when tired", 0, 1, 0.5, "Efficiency falls steadily from 1 to this during a shift.", { advanced: true }),
    staggered: boolean("Staggered shifts", true, "On uses the average efficiency. Off makes everyone work and rest together.", { advanced: true }),
  },
  machine: {
    name: text("Name", "New machine"),
    business: ref("Installed at", "businesses", null, { required: true }),
    cost: number("Price", 0, MONEY, 100),
    costGrowth: number("Price growth", 1, 100, 1.15, "Each machine costs this many times more."),
    maxCount: integer("Max owned", 0, 1000, 5),
    unitsPerSecond: number("Units per second", 0, MONEY, 1, "Output of one fully staffed machine."),
    labourNeeded: number("Labour needed", 0, MONEY, 1, "0 means it runs by itself."),
    upkeepPerSecond: number("Upkeep per second", 0, MONEY, 0),
  },
  skill: {
    name: text("Name", "New skill"),
    cost: number("Cost", 0, MONEY, 1),
    currency: choice("Paid with", { points: "Skill points", cash: "Cash" }, "points"),
    minRebirths: integer("Rebirths required", 0, LIMITS.rebirths, 0, null, { advanced: true }),
    requires: refs("Requires", "skills", "Skills that must be owned first."),
    requiresMode: choice("Needs", { all: "All of them", any: "Any one of them" }, "all", null, { advanced: true }),
    excludes: refs("Locks out", "skills", "Choosing this skill blocks these, and the reverse."),
  },
  offer: {
    name: text("Name", "New offer"),
    type: choice("Type", { gamepass: "Gamepass", boost: "Timed boost" }, "gamepass", "A gamepass lasts forever. A boost ends."),
    priceRobux: number("Price (Robux)", 0, 1e9, 99),
    quantity: integer("Quantity", 1, 1000, 1, "Boosts bought at once. They run back to back.", { when: ["type", "boost"] }),
    durationMinutes: number("Duration (minutes)", 0.1, 1e6, 30, "How long one boost lasts.", { when: ["type", "boost"] }),
    startHours: number("Bought at (hours)", 0, 10000, 0),
    clock: choice("Timer runs", { playtime: "Only while playing", elapsed: "All the time" }, "playtime", null, { advanced: true }),
  },
};

/** Things a skill, upgrade or offer can change. */
export const EFFECTS = {
  income: { label: "All income", operation: "multiply" },
  businessIncome: { label: "Business income", operation: "multiply", targetable: true },
  production: { label: "Machine speed", operation: "multiply", targetable: true },
  labour: { label: "Worker efficiency", operation: "multiply", targetable: true },
  demand: { label: "Customer demand", operation: "multiply", targetable: true },
  wages: { label: "Wages", operation: "multiply" },
  expenses: { label: "Overhead and upkeep", operation: "multiply" },
  businessCost: { label: "Business prices", operation: "multiply" },
  upgradeCost: { label: "Upgrade prices", operation: "multiply" },
  investmentCost: { label: "Hiring and machine prices", operation: "multiply" },
  rebirthCost: { label: "Rebirth price", operation: "multiply" },
  offlineEfficiency: { label: "Offline earnings rate", operation: "add" },
  offlineCapHours: { label: "Offline cap (hours)", operation: "add" },
};
