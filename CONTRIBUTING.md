# Contributing

Thanks for helping. You need Node.js 20 or newer. Python 3 is needed only for the model check. There is nothing to install.

## Before you open a pull request

```sh
npm test
npm run verify
npm start
```

Check the dashboard in a browser if you changed it, including a narrow window and both themes.

## Changing the model

The rules live in three places that must agree:

1. `src/engine/`, the simulator.
2. `verification/verify_model.py`, the separate Python model. Write the rule again from the description. Do not translate the JavaScript, or both will share the same mistake.
3. `docs/MODEL.md`, the description.

Add a small test with a sum you can work out by hand. Version 1 scenarios must keep playing out the same way for the same random numbers (`tests/version1.test.js`).

## Adding a setting

Add it to `src/model/fields.js`. Validation, defaults and the dashboard form all read from there. Then describe it in `docs/SCENARIOS.md`. A test fails if you forget.

## Style

- No runtime dependencies and no build step.
- Plain language in the interface. Say what a setting does, not how it is coded.
- Keep each pull request to one topic and say how you checked it.

## Reporting a bug

Include your Node version, the exported scenario and what you expected. The seed is saved in the scenario, so others can repeat your exact run. Remove private game data before sharing a file.
