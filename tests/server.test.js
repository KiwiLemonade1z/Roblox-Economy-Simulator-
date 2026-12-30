import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("the local server serves the dashboard and nothing else", async () => {
  const child = spawn(process.execPath, ["src/server.js"], { cwd: fileURLToPath(new URL("../", import.meta.url)), env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const [chunk] = await once(child.stdout, "data");
    const base = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Economy Simulator/);
    for (const [path, type] of [["/src/worker.js", /javascript/], ["/src/model/schema.js", /javascript/], ["/examples/tycoon.json", /json/], ["/style.css", /css/], ["/?example=tycoon", /html/]]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-type"), type);
    }
    // fetch() tidies "..", so these are sent as raw paths.
    const { port } = new URL(base);
    const status = (path, method = "GET") => new Promise((resolve, reject) => request({ port, host: "127.0.0.1", path, method }, (r) => { r.resume(); resolve(r.statusCode); }).on("error", reject).end());
    for (const path of ["/package.json", "/.git/config", "/src/../package.json", "/examples/../package.json", "/src/%2e%2e/package.json", "/..%2f..%2fetc/passwd", "//etc/passwd", "/tests/helpers.js", "/src/missing.js"])
      assert.equal(await status(path), 404, path);
    assert.equal(await status("/", "POST"), 405);
    assert.equal(await status("/", "HEAD"), 200);
  } finally {
    child.kill();
  }
});
