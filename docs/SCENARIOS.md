# Scenario files

A scenario is a JSON file. The dashboard writes these for you, so you only need this page to edit files by hand or create them from a script.

Every setting is optional unless marked as required. Missing settings use the default. Check a file with:

```sh
node src/cli.js validate my-game.json
```

## A small example

```json
{
  "schemaVersion": 2,
  "name": "My game",
  "simulation": { "durationHours": 10, "trials": 50 },
  "player": { "startingCash": 0, "playerVariation": 0.15 },
  "rebirth": {
    "cost": { "type": "exponential", "base": 2000, "growth": 2.5 },
    "bonus": { "type": "additive", "bonus": 0.5 },
    "targetHours": 0.25
  },
  "businesses": [
    { "id": "stand", "name": "Lemonade stand", "income": 2 },
    { "id": "cafe", "name": "Cafe", "cost": 5000, "rebirths": 2, "income": 20, "targetHours": 1 }
  ],
  "upgrades": [
    { "id": "signs", "name": "Better signs", "baseCost": 100, "costGrowth": 2, "multiplier": 1.2, "maxLevel": 10 }
  ]
}
```

Every item in a list can have an `id`, which other items use to refer to it. Use letters, numbers, `-` and `_`. If you leave it out, one is made from the name.

## Simulation

`simulation`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `durationHours` | Duration (hours). How much time to simulate. In session mode this includes time offline. | 0.01 to 10000 | `24` |
| `trials` | Simulated players. More players give steadier percentiles and take longer. | Whole number, 1 to 1000 | `50` |
| `stepSeconds` | Step (seconds). How often the player can act. Smaller is more precise and slower. | Whole number, 1 to 3600 | `10` |
| `seed` | Random seed. The same seed always gives the same results. | Whole number, 0 to 4294967295 | `42` |
| `targetClock` | Targets measured in. Elapsed time includes time offline. Time played does not. | `elapsed`, `playtime` | `"elapsed"` |
| `targetTolerance` | Target tolerance. 0.15 means within 15% of the target counts as on target. | 0.01 to 1 | `0.15` |

## Player

`player`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `startingCash` | Starting cash. Also the least cash a player has after a rebirth. | 0 or more | `0` |
| `paidMultiplier` | Income multiplier. A flat multiplier on all income, such as an event bonus. | 1 to 1000 | `1` |
| `strategy` | Play style. Balanced invests when it speeds up the next goal. Goal rush never invests. Spender buys the fastest payback it can afford. | `balanced`, `rush`, `spender` | `"balanced"` |
| `purchasesPerStep` | Purchases per step. The most upgrades, hires, machines or cash skills bought in one step. | Whole number, 1 to 50 | `1` |
| `playerVariation` | Player variation. 0.15 gives each player an income factor between 0.85 and 1.15. | 0 to 1 | `0` |
| `incomeNoise` | Step noise. Random income change in each step. It averages out over many steps. | 0 to 1 | `0` |

`player` also holds two lists. `ownedOffers` has the ids of offers this player already owns. `skillPriority` has the ids of skills to buy first, in order.

## Activity

`player.activity`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `mode` | Activity model. Sessions simulate logging in and out. Average blends active and offline income. | `average`, `sessions` | `"average"` |
| `activeFraction` | Active fraction. Share of time spent playing. Used by the average model. | 0 to 1 | `1` |
| `sessionsPerDay` | Sessions per day. Sessions are evenly spaced. 0.5 means every other day. | 0.1 to 48 | `2` |
| `sessionMinutes` | Session length (minutes). Average time played in each session. | 1 to 14400 | `45` |
| `sessionVariation` | Session variation. 0.3 makes sessions 30% shorter or longer at random. | 0 to 1 | `0` |
| `offlineEfficiency` | Offline earnings rate. 0.4 means offline players earn 40% of active income. | 0 to 1 | `0.4` |
| `offlineCapHours` | Offline earnings cap (hours). Offline income stops after this long. | 0 to 10000 | `8` |
| `offlineExpenseRate` | Offline expense rate. Share of wages, overhead and upkeep charged while offline. | 0 to 1 | `0.4` |

## Businesses

`businesses`. The first one is where players start. It must be free and have no requirements

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `name` | Name. | Text, up to 100 characters | `"New business"` |
| `cost` | Price. | 0 or more | `0` |
| `rebirths` | Rebirths required. | Whole number, 0 to 1000 | `0` |
| `income` | Income per second. Passive income. Machines and staff add to it. | 0 or more | `0` |
| `targetHours` | Target (hours). When a typical player should unlock this. | 0 to 10000, or `null` | `null` |
| `unitPrice` | Price per unit sold. Cash for each unit its machines make. | 0 or more | `0` |
| `demandPerSecond` | Demand (units per second). The most units it can sell. Empty means no limit. | 0 or more, or `null` | `null` |
| `upkeepPerSecond` | Upkeep per second. Running cost once owned. | 0 or more | `0` |
| `minEarned` | Lifetime earnings required. Total revenue the player must have earned. | 0 or more | `0` |
| `requiresBusinesses` | Requires businesses. Defaults to the business above. | List of businesses ids | The business above |
| `requiresSkills` | Requires skills. The player must own these skills. | List of skills ids | `[]` |

## Rebirths

`rebirth`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `enabled` | Rebirths enabled. Turn off for games without rebirths or prestige. | `true` or `false` | `true` |
| `maxRebirths` | Maximum rebirths. Players stop rebirthing at this count. | Whole number, 0 to 1000 | `1000` |
| `requiredBusiness` | Requires business. The player must own this business to rebirth. | One of the businesses ids, or `null` | `null` |
| `keepFraction` | Price kept. Cash kept after a rebirth, as a share of the rebirth price. | 0 to 1 | `0` |
| `keepCap` | Cash kept cap. Cash kept can never exceed this share of cash held. | 0 to 1 | `0` |
| `targetHours` | First rebirth target (hours). Used by target checks and the balancer. | 0 to 10000, or `null` | `null` |

### Rebirth price

`rebirth.cost` is one of these. `n` is the number of rebirths already done.

| `type` | Settings | Result |
| --- | --- | --- |
| `exponential` | `base`, `growth` | base × growth^n |
| `polynomial` | `base`, `power` | base × (n + 1)^power |
| `linear` | `base`, `increment` | base + increment × n |
| `table` | `values` | One price per rebirth. The last value repeats. |
| `expression` | `expression` | Any formula of n, such as 1000 * 2.5^n |

### Rebirth bonus

`rebirth.bonus` is one of these. It gives the total income multiplier after `n` rebirths.

| `type` | Settings | Result |
| --- | --- | --- |
| `diminishing` | `bonus`, `diminishing` | Each rebirth multiplies income by 1 + bonus ÷ (1 + diminishing × previous rebirths) |
| `additive` | `bonus` | 1 + bonus × n |
| `compound` | `bonus` | (1 + bonus)^n |
| `power` | `power` | (n + 1)^power |
| `table` | `values` | Total multiplier after 0, 1, 2… rebirths. The last value repeats. |
| `expression` | `expression` | Any formula of n, such as 1 + 0.5 * n^0.8 |

Custom formulas can use `+ - * / % ^`, brackets, and `min max floor ceil abs sqrt exp ln log10`.

### What a rebirth resets

`rebirth.resets`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `businesses` | Businesses. The first business is always kept. | `true` or `false` | `false` |
| `upgrades` | Upgrades. | `true` or `false` | `false` |
| `employees` | Employees. | `true` or `false` | `false` |
| `equipment` | Equipment. | `true` or `false` | `false` |
| `skills` | Skills. Skill points already earned are refunded. | `true` or `false` | `false` |

## Upgrades

`upgrades`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `name` | Name. | Text, up to 100 characters | `"New upgrade"` |
| `baseCost` | First price. | 0 or more | `1000` |
| `costGrowth` | Price growth. Each level costs this many times more. | 1 to 100 | `2` |
| `multiplier` | Multiplier per level. Levels multiply together. | 0.01 to 10 | `1.1` |
| `maxLevel` | Max level. | Whole number, 0 to 100 | `5` |
| `effect` | Improves. | A multiplying effect | `"income"` |
| `target` | Only for business. Empty applies to every business. | One of the businesses ids, or `null` | `null` |

## Staff

`employees`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `name` | Name. | Text, up to 100 characters | `"New employee"` |
| `business` | Works at. | One of the businesses ids | Required |
| `hireCost` | Hiring cost. | 0 or more | `100` |
| `costGrowth` | Cost growth. Each hire costs this many times more. | 1 to 100 | `1.15` |
| `maxCount` | Max hired. | Whole number, 0 to 1000 | `5` |
| `wagePerSecond` | Wage per second. | 0 or more | `1` |
| `labour` | Labour supplied. Labour units used to run machines. | 0 or more | `1` |
| `incomePerSecond` | Direct income per second. Income made without a machine. | 0 or more | `0` |
| `workSeconds` | Work before tired (seconds). 0 turns stamina off. | 0 to 10000000 | `0` |
| `restSeconds` | Rest needed (seconds). No work is done while resting. Wages are still paid. | 0 to 10000000 | `0` |
| `tiredEfficiency` | Efficiency when tired. Efficiency falls steadily from 1 to this during a shift. | 0 to 1 | `0.5` |
| `staggered` | Staggered shifts. On uses the average efficiency. Off makes everyone work and rest together. | `true` or `false` | `true` |

## Machines

`equipment`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `name` | Name. | Text, up to 100 characters | `"New machine"` |
| `business` | Installed at. | One of the businesses ids | Required |
| `cost` | Price. | 0 or more | `100` |
| `costGrowth` | Price growth. Each machine costs this many times more. | 1 to 100 | `1.15` |
| `maxCount` | Max owned. | Whole number, 0 to 1000 | `5` |
| `unitsPerSecond` | Units per second. Output of one fully staffed machine. | 0 or more | `1` |
| `labourNeeded` | Labour needed. 0 means it runs by itself. | 0 or more | `1` |
| `upkeepPerSecond` | Upkeep per second. | 0 or more | `0` |

## Skills

`skills`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `name` | Name. | Text, up to 100 characters | `"New skill"` |
| `cost` | Cost. | 0 or more | `1` |
| `currency` | Paid with. | `points`, `cash` | `"points"` |
| `minRebirths` | Rebirths required. | Whole number, 0 to 1000 | `0` |
| `requires` | Requires. Skills that must be owned first. | List of skills ids | `[]` |
| `requiresMode` | Needs. | `all`, `any` | `"all"` |
| `excludes` | Locks out. Choosing this skill blocks these, and the reverse. | List of skills ids | `[]` |

Skills also have `effects`, described below.

## Skill points

`skillPoints`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `starting` | Starting points. Skill points at the start. | Whole number, 0 to 10000 | `0` |
| `perRebirth` | Points per rebirth. Skill points for each rebirth. | 0 to 1000 | `1` |
| `perBusiness` | Points per business. Skill points the first time each business is bought. | 0 to 1000 | `0` |

## Running costs

`expenses`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `overheadPerSecond` | Overhead per second. A fixed bill, such as rent. | 0 or more | `0` |
| `taxRate` | Tax on revenue. 0.1 removes 10% of all revenue. | 0 to 1 | `0` |
| `onShortage` | When bills cannot be paid. Cash never goes below zero. This decides what else happens. | `forgive`, `strike`, `layoff` | `"forgive"` |
| `strikeEfficiency` | Efficiency while unpaid. Worker efficiency until a full step of bills is paid. | 0 to 1 | `0.5` |

## Offers

`offers`. Gamepasses and boosts to compare. They change the simulation only when listed in `player.ownedOffers`

| Setting | Meaning | Allowed | Default |
| --- | --- | --- | --- |
| `name` | Name. | Text, up to 100 characters | `"New offer"` |
| `type` | Type. A gamepass lasts forever. A boost ends. | `gamepass`, `boost` | `"gamepass"` |
| `priceRobux` | Price (Robux). | 0 to 1000000000 | `99` |
| `quantity` | Quantity. Boosts bought at once. They run back to back. | Whole number, 1 to 1000 | `1` |
| `durationMinutes` | Duration (minutes). How long one boost lasts. | 0.1 to 1000000 | `30` |
| `startHours` | Bought at (hours). | 0 to 10000 | `0` |
| `clock` | Timer runs. | `playtime`, `elapsed` | `"playtime"` |

Offers also have `effects`.

## Effects

Skills and offers have a list of effects:

```json
"effects": [
  { "type": "income", "value": 2 },
  { "type": "production", "value": 1.5, "target": "cafe" }
]
```

An upgrade has a single `effect` name instead, and uses its `multiplier` as the value. It can use only the effects that multiply.

| `type` | Changes | How | Can have a `target` business |
| --- | --- | --- | --- |
| `income` | All income | Multiplies by the value | No |
| `businessIncome` | Business income | Multiplies by the value | Yes |
| `production` | Machine speed | Multiplies by the value | Yes |
| `labour` | Worker efficiency | Multiplies by the value | Yes |
| `demand` | Customer demand | Multiplies by the value | Yes |
| `wages` | Wages | Multiplies by the value | No |
| `expenses` | Overhead and upkeep | Multiplies by the value | No |
| `businessCost` | Business prices | Multiplies by the value | No |
| `upgradeCost` | Upgrade prices | Multiplies by the value | No |
| `investmentCost` | Hiring and machine prices | Multiplies by the value | No |
| `rebirthCost` | Rebirth price | Multiplies by the value | No |
| `offlineEfficiency` | Offline earnings rate | Adds the value | No |
| `offlineCapHours` | Offline cap (hours) | Adds the value | No |

To make prices or costs lower, use a value below 1. For example, `0.8` is 20% off.

## Version 1 files

Files from version 1 have no `schemaVersion`. They open directly in the dashboard and the command line. To save one in the new format:

```sh
node src/cli.js convert old.json --out new.json
```
