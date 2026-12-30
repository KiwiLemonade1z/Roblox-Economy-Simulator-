# How the simulation works

This page describes every rule in the model. `verification/verify_model.py` is a second implementation of it, written separately from the simulator.

## Time

A simulation covers `durationHours`. Time moves in steps of `stepSeconds`. A step ends early when a play session starts or ends, when the offline earnings cap is reached, or when a boost starts or ends, so the step size never blurs those moments.

Each step runs in this order:

1. Earn income and pay bills.
2. Handle a cash shortage.
3. Spend skill points.
4. Buy every business that is unlocked and affordable.
5. Rebirth if it is affordable. Otherwise buy up to `purchasesPerStep` upgrades, staff, machines or cash skills.

Steps 3 to 5 need the player to be online, either during the step or at the end of it.

## Income

For each business the player owns:

```
staffing = min(1, labour supplied ÷ labour needed)
made     = automatic machine output + staffed machine output × staffing
sold     = min(made, demand)
revenue  = (income + direct staff income + sold × unit price) × multipliers
```

- The multipliers are business income, all income, the rebirth multiplier, the player's income multiplier and the player's own variation factor.
- Labour supplied is workers × labour each × stamina efficiency × worker efficiency effects.
- Machines with `labourNeeded: 0` are automatic. The others share the labour available.
- A business earns nothing and costs nothing until it is bought.

## Running costs

```
wages  = sum of wages × wage effects
upkeep = (overhead + business upkeep + machine upkeep) × expense effects
tax    = revenue × taxRate
```

Wages are paid to every worker, including those who are resting.

Cash never goes below zero. The unpaid part of a bill is recorded and never collected later. `onShortage` decides what else happens:

- **forgive**: nothing.
- **strike**: worker efficiency is multiplied by `strikeEfficiency` until a full step of bills is paid.
- **layoff**: one worker leaves after each unpaid step, starting with the highest wage. Hiring costs are not refunded.

## Stamina

A shift is `workSeconds` of work followed by `restSeconds` of rest. Efficiency falls in a straight line from 1 to `tiredEfficiency` during the work, and is 0 during the rest. The average is:

```
workSeconds × (1 + tiredEfficiency) ÷ 2 ÷ (workSeconds + restSeconds)
```

Staggered shifts use this average all the time. Without staggering, everyone in that job works and rests together from the moment the first one was hired, and the exact output of each step is used. Time offline, staff decisions and the income charts always use the average.

## Active and offline play

**Constant average** blends active and offline play into every moment:

```
income share  = active + (1 − active) × offline earnings rate
expense share = active + (1 − active) × offline expense rate
```

The offline cap does not apply, because there are no separate offline periods.

**Play sessions** are evenly spaced. The first one starts at time 0. While offline, players earn the offline rate and pay the offline expense rate until the offline cap, then both stop. Players buy nothing while offline, so many unlocks happen just after a login.

The offline earnings rate can be raised by skills and offers, but never above 100%.

## Buying businesses

A business can be bought when the player has its price, its required rebirths, its required lifetime earnings, its required businesses and its required skills. A business with no `requiresBusinesses` setting needs the one listed above it. The first business is free and always owned.

Lifetime earnings count all revenue before costs and tax.

## Rebirths

`n` is the number of rebirths already done.

| Price formula | Price of the next rebirth |
| --- | --- |
| Exponential | base × growth^n |
| Polynomial | base × (n + 1)^power |
| Linear | base + increment × n |
| Table | One price per rebirth. The last one repeats |
| Custom | Your own formula of `n` |

| Bonus formula | Total income multiplier |
| --- | --- |
| Diminishing | Product of 1 + bonus ÷ (1 + diminishing × i), for i from 0 to n − 1 |
| Additive | 1 + bonus × n |
| Compound | (1 + bonus)^n |
| Power | (n + 1)^power |
| Table | One multiplier per count, starting at 0. The last one repeats |
| Custom | Your own formula of `n` |

Custom formulas can use `+ - * / % ^`, brackets, and `min max floor ceil abs sqrt exp ln log10`. They are read by a small parser and are never run as code. `^` works as it does in Luau, so `-2^2` is −4.

A rebirth uses all of the player's cash, not just the price. The player keeps:

```
max(starting cash, min(cash × keepCap, price × keepFraction))
```

`resets` chooses what else is lost. The first business always stays. If skills reset, the points spent on them come back. Points for buying a business are given only the first time.

## How players decide

**Upgrades, staff and machines.** The player looks at each option they can afford and works out the extra net income it gives while online. Payback is price ÷ extra income. They buy the option with the shortest payback, but only if payback is shorter than the wait for the next business or rebirth. That is exactly when buying first gets them to the goal sooner:

```
C ÷ g < (G − c) ÷ r
```

`C` is the option's price, `g` its extra income, `G` the goal's price, `c` the player's cash and `r` their current net income.

- **Balanced** follows this rule.
- **Goal rush** never invests.
- **Spender** ignores the wait and always takes the shortest payback.

A machine can be bought together with the workers it needs, so it does not stand idle. Things with no direct income, such as discounts, offline bonuses and skills that lead to other skills, are bought when they cost at most 5% of the player's cash.

**Skill points.** Skills in `skillPriority` come first, then skills that a business needs. The player saves up for these. After that they choose the most extra income per point. A player never takes a skill that locks out one they still need.

This is a rule of thumb, not perfect play. It looks one purchase ahead.

## Randomness

- **Player variation** gives each player one income factor for the whole simulation, spread evenly on both sides of 1.
- **Step noise** changes income a little in each step. It averages out, so shorter steps make it matter less.
- **Session variation** changes the length of each session.

The same seed always gives the same players. The generator is Mulberry32. Each player's seed is a hash of the main seed and their number, so runs with seeds 42 and 43 do not share players.

## Statistics

Percentiles use linear interpolation. Players who never reach a milestone count as later than everyone who did. If a percentile falls among them, it is shown as not reached instead of using only the players who made it.

The 95% range of the median comes from order statistics. It shows how much the median might move with different random players. It does not measure how close the model is to your real game.

## Findings

These thresholds are rules of thumb chosen for this project. They are not Roblox guidance.

| Finding | Appears when |
| --- | --- |
| Arrives too early or late | The median is outside the target tolerance. High if more than 2× or less than half the target |
| Rarely reached | A business with no target is reached by fewer than half of players |
| Sets the pace | One cause is over 60% of a wait that is over 10% of the simulation |
| Progress slows sharply | A wait is over 30 minutes and more than 5× the wait before it, when that was over 1 minute |
| Without buying anything | The longest quiet stretch is over 30 minutes of play. High if over 2 hours |
| Run out of things to do | Nothing is bought in the last 30 minutes of play or more, and that is over 10% of all play |
| Cannot pay their bills | Any player runs short. High if the typical player is short over 5% of the time |
| Running costs take most of the income | Wages, upkeep and tax are over 70% of revenue |
| Losing money | Median net income at the end is negative |
| Held back by staff or demand | That limit applies for over half of a business's production time |
| Never bought | No simulated player buys the item |
| Rebirths less than a minute apart | At least 3 of the first 20 rebirths |
| Cash passes 9 quadrillion | Median final cash is above 2^53 |

## Automatic balancing

The balancer handles targets from earliest to latest, twice. For each one it tries, in this order:

1. Changing the rebirths required, if the business has a rebirth requirement.
2. Changing the business price.
3. Changing the income of the business before it, by up to 10×.

For the first rebirth it scales the rebirth price. Prices and income are found by repeatedly halving a range, and prices can change by up to 1000×. Each attempt simulates up to 15 players. The final check uses the scenario's own players, who are different from the ones used in the search.

It keeps the original scenario if the result is not closer to the targets. It never changes upgrades, staff, machines, skills or offers.

## Comparing offers and branches

Every comparison uses the same players and random numbers, so differences come from the offer. The headline is the last business that a typical player reaches both with and without it.

"You receive" is 70% of the price, assuming Roblox keeps 30%. Check the current rate for your item type. A boost's price is multiplied by its quantity, and its copies run one after another.

A branch comparison makes every player follow one side of a choice, including the skills that lead to it.

## Limits

- 10 million steps per run, 1000 players, 1000 rebirths and 100 entries in each list.
- A run stops with an error if numbers become too large to store.
