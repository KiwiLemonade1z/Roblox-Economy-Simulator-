import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
/** Only the files the dashboard needs. Everything else in the folder is private. */
const PUBLIC = /^(?:index\.html|style\.css|favicon\.svg|examples\/[\w-]+\.json|src\/(?:[\w-]+\/)?[\w-]+\.js)$/;

const server = createServer(async (request, response) => {
  const finish = (status, body, headers = {}) => response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...headers }).end(request.method === "HEAD" ? undefined : body);
  if (request.method !== "GET" && request.method !== "HEAD") return finish(405, "Method not allowed", { Allow: "GET, HEAD" });
  const file = request.url.split("?")[0].slice(1) || "index.html";
  if (!PUBLIC.test(file)) return finish(404, "Not found");
  try {
    const body = await readFile(fileURLToPath(new URL(file, root)));
    finish(200, body, {
      "Content-Type": `${TYPES[extname(file)]}; charset=utf-8`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'",
      "Cache-Control": "no-store",
    });
  } catch (error) {
    finish(error.code === "ENOENT" ? 404 : 500, error.code === "ENOENT" ? "Not found" : "Could not read the file");
  }
});

server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE" ? "That port is already in use. Choose another with the PORT environment variable, such as PORT=3001 npm start." : error.message);
  process.exitCode = 1;
});
const port = Number(process.env.PORT ?? 3000);
server.listen(port, "127.0.0.1", () => console.log(`Economy Simulator: http://127.0.0.1:${server.address().port}`));
