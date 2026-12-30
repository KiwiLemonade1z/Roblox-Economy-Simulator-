# Changelog

This project follows [semantic versioning](https://semver.org).

## 2.0.0 - Unreleased

A rebuild of the simulator, dashboard and tests. Version 1 scenarios still open. Given the same random numbers, each simulated player still plays out exactly as in version 1.

### Added

- Unlock rules for businesses: lifetime earnings, other businesses and skills, as well as rebirths.
- Six kinds of rebirth bonus and five kinds of rebirth price, including custom formulas.
- Staff with wages, labour, tiredness and rest.
- Machines with output, labour needs, upkeep and customer demand limits.
- Branching skill trees bought with points or cash.
- Overhead, upkeep, tax and three ways to handle a cash shortage.
- Play sessions with offline earnings and a cap.
- Comparison of gamepasses, boosts and skill branches on the same simulated players.
- Automatic balancing towards target times.
- Findings that explain problems and suggest what to change.
- A new dashboard with interactive charts, table views, undo, saved work, light and dark themes, and a phone layout.
- Exports: Markdown report, CSV, full results and a Roblox ModuleScript.
- Command line commands: `balance`, `offers`, `branches`, `report`, `csv`, `luau`, `validate` and `convert`.
- Four new example scenarios.
- An independent Python model that checks the engine.
- Documentation of every model rule and every setting.

### Changed

- **Percentiles include players who never arrive.** They count as slower than everyone who did. Version 1 left them out, which made hard milestones look faster than they were.
- **Neighbouring seeds no longer share players.** Version 1 gave player `i` the seed `seed + i`, so seeds 42 and 43 were almost the same run. The same seed now picks different random players, so medians can differ slightly from version 1.
- **The JSON printed by `--json` has a new shape.** Update any script that reads it.
- Scenario files have a new format with `schemaVersion: 2`. Version 1 files are converted when opened, or with the `convert` command.

## 1.0.0

- First release: businesses, rebirths, upgrades, a paid multiplier, seeded trials, a browser page and a command line.
