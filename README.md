# Roblox Economy Simulator

A local progression workbench for balancing Roblox-style tycoon and simulator games. Configure business unlocks, rebirths, upgrades, activity and income boosts, then simulate players and inspect milestone timing.

## Quick start

Install Node.js 20 or newer. No third-party packages or Roblox account are needed.

```sh
npm start
```

Open the address printed in the terminal, normally http://127.0.0.1:3000. Stop the server with Ctrl+C. If port 3000 is occupied, set the `PORT` environment variable before starting.

1. Edit the scenario name and simulation settings.
2. Expand Businesses to set prices, rebirth requirements, income per second, and optional target hours.
3. Expand Rebirth rules and Upgrades to adjust progression.
4. Select Run simulation. Review median unlock times, the 10th–90th percentile range, and the percentage of trials that reached each business.
5. Optionally expand Compare paid boost and enable a second run with a different income multiplier.
6. Export JSON to keep a scenario or import a previous export. Changes stay in the current page until exported.

## Command line

```sh
npm test
npm run simulate
node src/cli.js examples/tycoon.json
node src/cli.js examples/tycoon.json --json
```

The JSON output includes summary statistics and a sampled cash trace for the first trial. The example is illustrative and contains no private game data.

## Model and assumptions

- Time advances in fixed steps. Income is earned first, then the automated player buys eligible businesses in order, attempts one rebirth, or considers one upgrade.
- Businesses and upgrades persist across rebirths. A business needs both its price and required rebirth count. The first business is free and available at the start.
- Income is the sum of owned businesses' income per second, multiplied by upgrade, rebirth, paid, player-variation and activity factors.
- Activity is modeled as a constant average: active fraction + (1 − active fraction) × offline efficiency. Offline income and purchases are approximated using this average. There are no explicit offline sessions.
- The rebirth price is base cost × cost growth raised to the current rebirth count. Each rebirth multiplies income by 1 + bonus / (1 + diminishing × previous rebirth count).
- Rebirth cash is max(starting cash, min(current cash × keep cap, rebirth price × keep fraction)).
- Upgrade prices grow exponentially with level. The automated player selects an affordable upgrade with the shortest simple payback if that payback is shorter than the estimated wait for the next available business or rebirth. This heuristic does not guarantee optimal play.
- Player variation is a seeded uniform income factor sampled once per trial. Tick variation is a separate seeded uniform factor applied each step. Both are symmetric around 1. A fixed seed reproduces the same results.
- Percentiles use linear interpolation. Unlock time percentiles include only successful trials, so always check the reached count. A target status compares the median of successful trials with the target.
- The chart uses a logarithmic cash scale and samples the first trial. Small steps improve timing precision at the cost of runtime. A purchase can be delayed until the end of a step.

This is a planning model, not a Roblox runtime emulator. It does not model individual skill-tree prerequisites, employee hiring and stamina, equipment throughput limits, gamepass purchase behavior, real session schedules, taxes or operating expenses. Represent a simple upgrade with a global multiplier, or extend the engine for these mechanics. Validate predictions against actual playtest data before making release decisions.

## Project layout

- `index.html`, `style.css` and `src/app.js` provide the browser interface.
- `src/engine.js` contains validation and the deterministic simulation.
- `src/defaults.js` contains the example scenario.
- `src/worker.js` runs simulations without blocking the interface.
- `src/server.js` serves local files on the loopback address.
- `src/cli.js` provides command-line output.
- `tests/` contains automated model tests.
- `examples/` contains an importable scenario.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report bugs using GitHub Issues and include a minimal example scenario and the seed. Contributions are welcome.

## License

MIT. See [LICENSE](LICENSE).
