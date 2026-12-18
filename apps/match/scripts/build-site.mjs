// Builds the folder a static host (Vercel) serves: a copy of public/ whose config.js
// points the screens at the match server named by the MATCH_SERVER_URL setting.
//   MATCH_SERVER_URL=https://squirrel-hoardem.your-name.workers.dev npm run build:site
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { siteConfig } from './site-config.mjs';

const from = fileURLToPath(new URL('../public/', import.meta.url));
const to = fileURLToPath(new URL('../site/', import.meta.url));

let config;
try {
  config = siteConfig(process.env.MATCH_SERVER_URL, true);
} catch (error) {
  console.error(`Build stopped: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
writeFileSync(to + 'config.js', config);
console.log(`Site built in apps/match/site, playing on ${process.env.MATCH_SERVER_URL.trim()}`);
