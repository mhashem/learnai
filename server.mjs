// Serves the site and passes calls to OpenAI and Anthropic on. No packages needed: node server.mjs
// The key travels in each request's header. This server doesn't store it and doesn't log it.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.PORT ?? 4173);
const providers = {
  openai: { base: process.env.OPENAI_BASE ?? "https://api.openai.com/v1", calls: { "GET models": "models", "POST responses": "responses" }, headers: ["authorization"] },
  anthropic: { base: process.env.ANTHROPIC_BASE ?? "https://api.anthropic.com/v1", calls: { "GET models": "models?limit=100", "POST messages": "messages" }, headers: ["x-api-key", "anthropic-version"] },
};
const root = fileURLToPath(new URL("./dist/", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".json": "application/json" };
const send = (res, code, body, type = "application/json") => res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(body);

const server = createServer((req, res) => handle(req, res).catch(() => (res.headersSent ? res.destroy() : send(res, 400, "Bad request", "text/plain"))));
async function handle(req, res) {
  // Only this computer may use the server, and only this site may use the relay.
  const mine = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!mine.includes(req.headers.host)) return send(res, 403, '{"error":{"message":"Wrong host."}}');
  if (req.headers.origin && !mine.some((h) => req.headers.origin === `http://${h}`)) return send(res, 403, '{"error":{"message":"Wrong origin."}}');

  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/relay/health") return send(res, 200, JSON.stringify({ relay: Object.keys(providers) }));
  if (path.startsWith("/relay/")) {
    const [, , name, call] = path.split("/"), to = Object.hasOwn(providers, name) ? providers[name] : undefined;
    const target = path.split("/").length === 4 && to?.calls[`${req.method} ${call}`];
    if (!target) return send(res, 404, '{"error":{"message":"The relay does not know this call."}}');
    try {
      const chunks = []; let size = 0;
      for await (const c of req) { if ((size += c.length) > 5e6) return send(res, 413, '{"error":{"message":"The request is larger than 5 MB."}}'); chunks.push(c); }
      const stop = new AbortController(); res.on("close", () => stop.abort());
      const up = await fetch(`${to.base}/${target}`, {
        method: req.method, signal: stop.signal,
        headers: { ...Object.fromEntries(to.headers.map((h) => [h, req.headers[h] ?? ""])), ...(req.method === "POST" ? { "Content-Type": "application/json" } : {}) },
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      });
      return send(res, up.status, await up.text());
    } catch { return res.destroyed ? undefined : send(res, 502, '{"error":{"message":"No connection to the provider."}}'); }
  }
  const file = normalize(join(root, decodeURIComponent(path === "/" ? "/index.html" : path)));
  if (!file.startsWith(root)) return send(res, 403, "Forbidden", "text/plain");
  try { send(res, 200, await readFile(file), types[extname(file)] ?? "application/octet-stream"); } catch { send(res, 404, "Not found", "text/plain"); }
}
server.listen(port, "127.0.0.1", () => console.log(`Harness Lab is running: http://localhost:${port}`));
