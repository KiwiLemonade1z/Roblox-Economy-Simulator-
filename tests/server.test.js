import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

test("local server serves the app and rejects unknown paths", async () => {
  const child = spawn(process.execPath, ["src/server.js"], {
    env: { ...process.env, PORT: "0" }, stdio: ["ignore","pipe","pipe"]
  });
  try {
    const [chunk] = await once(child.stdout, "data");
    const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
    assert.ok(match);
    const base = match[0];
    const page = await fetch(base);
    assert.equal(page.status,200);
    assert.match(await page.text(), /Economy Simulator/);
    const module = await fetch(base + "/src/worker.js");
    assert.equal(module.status,200);
    assert.match(module.headers.get("content-type"), /javascript/);
    assert.equal((await fetch(base + "/package.json")).status,404);
  } finally { child.kill(); }
});
