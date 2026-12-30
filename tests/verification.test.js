import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const hasPython = spawnSync("python3", ["--version"]).status === 0;

test("an independent Python model agrees on 40 random scenarios", { skip: !hasPython && "python3 is not installed" }, () => {
  const result = spawnSync("python3", ["verification/verify_model.py", "40"], { cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
