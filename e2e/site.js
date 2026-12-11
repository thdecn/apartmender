import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

export async function serveSite({ port = 0, basePath = "", directory = "docs", cacheControl = "no-store" } = {}) {
  const root = resolve(directory);
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
    ".json": "application/json", ".png": "image/png" };
  const server = createServer(async (request, response) => {
    const requested = new URL(request.url, "http://127.0.0.1").pathname;
    if (basePath && !requested.startsWith(`${basePath}/`)) { response.writeHead(404).end(); return; }
    const pathname = requested.slice(basePath.length);
    const path = resolve(root, `.${pathname}`, pathname.endsWith("/") ? "index.html" : "");
    if (!path.startsWith(`${root}${sep}`)) { response.writeHead(403).end(); return; }
    try {
      const bytes = await readFile(path);
      response.writeHead(200, { "Content-Type": types[extname(path)] ?? "application/octet-stream",
        "Cache-Control": cacheControl }).end(bytes);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((done, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", done);
  });
  return { origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => {
      server.close(done);
      // A closed page's browser context may still own partial HTTP requests.
      server.closeAllConnections();
    }) };
}
