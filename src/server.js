import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const root = new URL("../", import.meta.url);
const allowed = new Set(["index.html","style.css","src/app.js","src/defaults.js","src/engine.js","src/worker.js"]);
const types = {html:"text/html; charset=utf-8",css:"text/css; charset=utf-8",js:"text/javascript; charset=utf-8"};
const port = Number(process.env.PORT ?? 3000);
const server = createServer(async (req,res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const file = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!["GET","HEAD"].includes(req.method) || !allowed.has(file)) { res.writeHead(404).end("Not found"); return; }
  try {
    const data = await readFile(fileURLToPath(new URL(file, root)));
    res.writeHead(200, {"Content-Type":types[file.split(".").at(-1)],"X-Content-Type-Options":"nosniff","Cache-Control":"no-store"});
    res.end(req.method === "HEAD" ? undefined : data);
  } catch { res.writeHead(500).end("Unable to read file"); }
});
server.listen(port, "127.0.0.1", () => console.log("Economy Simulator: http://127.0.0.1:" + server.address().port));
