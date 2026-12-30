# Roblox Economy Simulator

Test your game's economy before players do. Describe your businesses, rebirths, staff, machines, skills and gamepasses, then simulate many players and see when they unlock things, where they get stuck and which prices to change.

It runs on your computer, in the browser or the terminal. It needs no Roblox account, installs no packages and sends nothing over the internet.

![The dashboard showing milestones for the restaurant example](docs/images/dashboard.jpg)

## Install

1. Install [Node.js](https://nodejs.org) 20 or newer.
2. Download this repository (**Code → Download ZIP**, then unzip it) or clone it:

   ```sh
   git clone https://github.com/KiwiLemonade1z/Roblox-Economy-Simulator-.git
   ```

3. Open a terminal in the project folder and run:

   ```sh
   npm start
   ```

4. Open the address it prints, normally http://127.0.0.1:3000. Press Ctrl+C in the terminal to stop.

There is no `npm install` step. If port 3000 is taken, choose another with `PORT=3001 npm start` (in PowerShell: `$env:PORT=3001; npm start`).

## Your first five minutes

1. The **Restaurant empire** example opens and runs by itself.
2. Read **What to look at** on the Overview tab. It lists problems, worst first, with a suggestion for each.
3. Open **Businesses** on the left, change a price, and watch the results update.
4. Choose **Rebirth simulator** from the example list. Its pacing is wrong on purpose.
5. Open the **Balance** tab and select **Find a better balance**. Review the changes, then apply them. You can undo.

When you are ready, replace the example's numbers with your own. Your work is saved in this browser. Use **Export** to keep a copy or share it.

You can type numbers the way players write them: `1500`, `1,500`, `1.5K`, `2.5e6` and `3Qa` all work.

## What it can model

| Area | What you can set |
| --- | --- |
| Businesses | Price, income, and unlock rules: rebirths, lifetime earnings, other businesses, skills |
| Rebirths | Price and income formulas (exponential, polynomial, linear, table or your own), what resets, cash kept |
| Staff | Hiring cost, wages, labour, direct income, tiredness and rest |
| Machines | Output, labour needed, upkeep, customer demand limits |
| Skills | Branching trees with points or cash, and choices that lock each other out |
| Running costs | Overhead, upkeep, tax, and what happens when bills cannot be paid |
| Play habits | Constant average, or login sessions with offline earnings and a cap |
| Offers | Gamepasses and timed boosts, compared on the same simulated players |

Every setting is listed in [docs/SCENARIOS.md](docs/SCENARIOS.md).

## Reading the results

- **Median** is the typical player: half are faster, half are slower.
- **P10 to P90** covers the middle 80% of players. A wide range means luck or play style matters a lot.
- **Reached** counts how many simulated players got there before the simulation ended. Players who never arrive count as slower than everyone who did.
- **Target** is the time you want. On target means within 15%, which you can change in Setup.
- **Time played** excludes time offline. **Elapsed time** includes it. Choose which one targets use in Setup.

| Tab | Use it to answer |
| --- | --- |
| Overview | What should I fix first? |
| Progress | When do players unlock things, and what were they waiting for? |
| Money | How do cash, income and costs change? Where does the money go? |
| Operations | Which businesses earn, and what limits production? |
| Offers | How much faster does each gamepass, boost or skill branch make players? |
| Balance | Which prices would hit my targets? |
| Timeline | What exactly did one player buy, and when? |
| Export | Save the scenario, a report, the full numbers or a Roblox module |

## Using it with Roblox

**Export → Roblox module** writes a ModuleScript with your prices, items and rebirth formulas, so the game and the simulator share the same numbers. It contains settings only. Your game still needs its own purchase and saving code, and purchases should always be checked on the server.

The generated Luau has been checked by automated text tests but has not been run inside Roblox Studio. Test it in your place before you rely on it.

## Command line

```sh
node src/cli.js examples/restaurant-empire.json
node src/cli.js balance examples/rebirth-simulator.json --out balanced.json
node src/cli.js offers examples/restaurant-empire.json
node src/cli.js branches examples/restaurant-empire.json
node src/cli.js report my-game.json --out report.md
node src/cli.js luau my-game.json --out Economy.luau
```

| Command | What it does |
| --- | --- |
| `simulate` | Print a summary. This is the default |
| `balance` | Find prices that meet the target times. `--out` saves the new scenario |
| `offers` | Compare gamepasses and boosts |
| `branches` | Compare the exclusive choices in the skill tree |
| `report` | Write a Markdown report |
| `csv` | Write cash and income over time |
| `luau` | Write a Roblox ModuleScript |
| `validate` | Check a file without running it |
| `convert` | Upgrade a version 1 file |

Add `--json` for full results, or `--trials`, `--seed`, `--hours` and `--step` to override a setting. Run `node src/cli.js --help` for the full list.

## Examples

| File | Shows |
| --- | --- |
| `restaurant-empire.json` | Every feature together: staff, machines, skills, sessions and offers. Meets all 5 targets |
| `rebirth-simulator.json` | A rebirth game that progresses far too fast. Try the balancer on it |
| `idle-factory.json` | Short check-ins, strong offline earnings and demand limits. Meets all 3 targets |
| `cash-crunch.json` | A business that cannot pay its wages. Broken on purpose, to show the warnings |
| `tycoon.json` | A version 1 file, kept to show that old files still open |

The numbers are invented for these examples. They do not come from a real game.

## Limitations

- **It is a model, not a prediction.** Simulated players follow fixed rules. Real players get distracted, make poor choices, quit and exploit. Compare the results with your own analytics or playtests before you ship a change.
- **Players spend sensibly, not perfectly.** They use a short payback rule, so a very clever player can be faster.
- **Offers are measured by speed, not sales.** The tool does not estimate how many people would buy a gamepass.
- **There is one currency.** Trading, gems, random drops, pets, quests and player-to-player effects are not modelled.
- **Purchases happen at the end of a step.** With a 10-second step, times can be up to about 10 seconds late per purchase. Lower the step for fast early games.
- **The balancer changes only rebirth requirements, business prices, business income and the rebirth price.** It improves timing, not fun, and sometimes cannot meet every target. It can also leave a later business cheaper than an earlier one, which it warns about.
- **Large numbers lose precision.** Above about 9 quadrillion, both Luau and JavaScript stop storing every whole number exactly.

[docs/MODEL.md](docs/MODEL.md) explains every rule, formula and assumption.

## How it is checked

- `npm test` runs the automated tests, including hand-worked sums, extreme values and random scenarios.
- The version 1 engine is kept as a test fixture. Given the same random numbers, version 1 scenarios must still give the same unlock times and cash.
- `npm run verify` needs Python 3. It plays random scenarios in a second, separately written model and compares every unlock, purchase count and cash total with the simulator.

## Project layout

```
index.html, style.css   The dashboard page
src/model/              Settings, validation, formulas and version 1 conversion
src/engine/             The simulation
src/analysis/           Findings, the balancer and comparisons
src/report/             Number formatting and exports
src/ui/                 The dashboard
src/cli.js, server.js   The command line and the local web server
examples/               Scenarios to open
tests/                  Automated tests
verification/           The separate Python model
docs/                   Model rules and the scenario format
```

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). This is an independent project. It is not affiliated with or endorsed by Roblox Corporation.
