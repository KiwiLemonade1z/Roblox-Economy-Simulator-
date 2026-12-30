import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = (...args) => spawnSync(process.execPath, ["src/cli.js", ...args], { cwd: root, encoding: "utf8" });

test("the version 1 command form still works", () => {
  const plain = run("examples/tycoon.json", "--trials", "2");
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /Example tycoon: 2 players/);
  assert.equal(JSON.parse(run("examples/tycoon.json", "--json", "--trials", "2").stdout).trials, 2);
});

test("every command runs", () => {
  const folder = mkdtempSync(join(tmpdir(), "economy-"));
  try {
    for (const command of ["offers", "branches", "report", "csv", "luau", "validate", "convert"]) {
      const result = run(command, "examples/idle-factory.json", "--trials", "2");
      assert.equal(result.status, 0, `${command}: ${result.stderr}`);
      assert.ok(result.stdout.length > 10, command);
    }
    const file = join(folder, "balanced.json");
    assert.equal(run("balance", "examples/tycoon.json", "--trials", "5", "--out", file).status, 0);
    assert.equal(run("validate", file).status, 0);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).schemaVersion, 2);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("mistakes give a message and a failing exit code", () => {
  for (const [args, message] of [[["missing.json"], /No file or command/], [["package.json"], /has problems/], [["README.md"], /Could not read/], [["simulate", "examples/tycoon.json", "--trials", "0"], /between 1 and 1000/], [["--nope"], /nope/]]) {
    const result = run(...args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, message);
    assert.ok(!result.stderr.includes("    at "), "no stack trace");
  }
});
