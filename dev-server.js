// Runs the site locally the way Vercel does: files from public/, and api/chat.js.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { POST } from "./api/chat.js";

const root = path.join(import.meta.dirname, "public");
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png" };
const port = Number(process.env.PORT) || 3000;

async function answer(req) {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === "/api/chat") {
    if (req.method !== "POST") return new Response(null, { status: 405 });
    return POST(new Request(url, { method: "POST", headers: req.headers, body: Readable.toWeb(req), duplex: "half" }));
  }
  const file = path.join(root, path.normalize(url.pathname === "/" ? "/index.html" : url.pathname));
  try {
    return new Response(await readFile(file), { headers: { "Content-Type": types[path.extname(file)] ?? "" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

createServer(async (req, res) => {
  const response = await answer(req);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) await pipeline(Readable.fromWeb(response.body), res).catch(() => res.destroy());
  else res.end();
}).listen(port, "localhost", () => console.log(`.doT is running on http://localhost:${port}`));
