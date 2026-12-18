// A local stand-in for the static host: serves apps/match/site and applies the rewrites
// in vercel.json, so the screens and the match server sit on different addresses.
//   MATCH_SERVER_URL=http://127.0.0.1:8787 npm run build:site && npm run site
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../site/', import.meta.url));
const vercel = JSON.parse(await readFile(new URL('../../../vercel.json', import.meta.url), 'utf8'));
const rewrites = (vercel.rewrites ?? []).map(({ source, destination }) => ({
  pattern: new RegExp('^' + source.replace(/:[A-Za-z]+/g, '[^/]+') + '$'),
  destination,
}));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const port = Number(process.env.PORT ?? 3000);

createServer(async (request, response) => {
  let path = new URL(request.url ?? '/', 'http://site').pathname;
  path = rewrites.find((rewrite) => rewrite.pattern.test(path))?.destination ?? path;
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(root, path));
  if (request.method !== 'GET' || !file.startsWith(root)) {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Site at http://127.0.0.1:${port}`));
