# Vercel Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve the screens from Vercel at squirrelhoardem.com while matches stay on the Cloudflare Worker.

**Architecture:** The client reads the match server's address from a generated `config.js`. The Worker checks each request's `Origin` against an allow-list and adds cross-origin headers to room creation. `vercel.json` builds and serves `apps/match/public`.

**Tech Stack:** TypeScript, Vitest, Wrangler, esbuild, Node 22, playwright-core.

**Spec:** `docs/superpowers/specs/2026-12-17-vercel-site-design.md`

## Global Constraints

- `ALLOWED_ORIGINS` is exactly `https://squirrelhoardem.com,https://www.squirrelhoardem.com`.
- Always allowed: no `Origin` header, the server's own origin, and hostnames `localhost`, `127.0.0.1`, `[::1]` on any port.
- Refused origins get status 403 and no `Access-Control-Allow-Origin` header.
- `MATCH_SERVER_URL` must be `https://host` with no path, or `http://` only for the local hostnames above. Stored without a trailing slash.
- `room.ts` and `codes.ts` stay free of `Date.now` and `Math.random`.

## Review Focus

- An origin that only starts with an allowed one (`https://squirrelhoardem.com.evil.example`) is refused. Test in Task 1.
- The literal origin `null` (sandboxed pages, local files) is refused. Test in Task 1.
- `http://squirrelhoardem.com` (wrong scheme) is refused. Test in Task 1.
- A Vercel build with `MATCH_SERVER_URL` unset fails with a message naming the setting. Test in Task 3.
- A local run with nothing set still plays a match. Closing check.

---

### Task 1: The origin rule

**Files:** Create `apps/match/src/origins.ts`; Test `apps/match/test/origins.test.ts`

**Interfaces:**
- Produces: `originAllowed(origin: string | null, ownOrigin: string, allowList: string): boolean`

- [ ] Write `origins.test.ts`: `originAllowed(null, own, list)` is true; own origin true; each listed origin true; list entries tolerate spaces and a trailing slash; `http://localhost:3000`, `http://127.0.0.1:8787`, `http://[::1]:5173` true; `https://evil.example`, `https://squirrelhoardem.com.evil.example`, `http://squirrelhoardem.com`, `http://localhost.evil.example`, `'null'`, `'not a url'` false; an empty list still allows own and local.
- [ ] Run `npx vitest run apps/match/test/origins.test.ts`. Expected: FAIL, cannot find `../src/origins`.
- [ ] Implement `originAllowed`, comparing `new URL(x).origin` values.
- [ ] Run it again. Expected: PASS.
- [ ] Commit `add the origin rule`.

### Task 2: The Worker applies it

**Files:** Modify `apps/match/src/index.ts`, `apps/match/wrangler.jsonc`, `apps/match/e2e/friend-room.mjs`

**Interfaces:**
- Consumes: `originAllowed` (Task 1); `env.ALLOWED_ORIGINS: string`

- [ ] Add to `friend-room.mjs`, before the match: `POST /api/rooms` with `Origin: https://evil.example` returns 403 with no `access-control-allow-origin`; with `Origin: https://squirrelhoardem.com` returns 200 and echoes that origin with `vary: Origin`; `OPTIONS /api/rooms` from that origin returns 204 with `access-control-allow-methods`; a socket handshake with `Origin: https://evil.example` returns 403.
- [ ] Run the script against `wrangler dev --var TIME_SCALE:0.1`. Expected: FAIL at the first new check (status 200, not 403).
- [ ] Add `ALLOWED_ORIGINS` to `wrangler.jsonc` vars. In the Worker's `fetch`, refuse `/api/*` requests whose origin is not allowed, answer `OPTIONS /api/rooms`, and add the cross-origin headers to room creation.
- [ ] Run the script again on a fresh server. Expected: `friend room e2e passed`.
- [ ] `npm run typecheck`. Expected: no errors. Commit `check origins on the match server`.

### Task 3: The screens find the match server; Vercel config

**Files:** Create `apps/match/scripts/site-config.mjs`, `apps/match/scripts/write-config.mjs`, `apps/match/e2e/static-site.mjs`, `vercel.json`; Modify `apps/match/public/app.js`, `apps/match/package.json`, `apps/match/tsconfig.json`, `.gitignore`, both READMEs; Test `apps/match/test/site-config.test.ts`

**Interfaces:**
- Produces: `siteConfig(url: string | undefined, required: boolean): string` returning the source of `config.js`, `export const MATCH_SERVER = "<origin or empty>";\n`

- [ ] Write `site-config.test.ts`: undefined and not required gives an empty `MATCH_SERVER`; `https://x.workers.dev/` gives `https://x.workers.dev`; `http://127.0.0.1:8787` is accepted; undefined and required throws an error matching `/MATCH_SERVER_URL/`; `http://x.workers.dev`, `https://x.workers.dev/path`, `javascript:alert(1)` and `nonsense` throw.
- [ ] Run `npx vitest run apps/match/test/site-config.test.ts`. Expected: FAIL, cannot find the module.
- [ ] Implement `siteConfig`; `write-config.mjs` writes `public/config.js` from `MATCH_SERVER_URL` (`--require` makes it required). Scripts: `build:engine`, `build:client` (engine + config), `build:site` (engine + config, required), `site` (the static stand-in). Ignore `apps/match/public/config.js`.
- [ ] Run the test again. Expected: PASS.
- [ ] Write `static-site.mjs`: serves `apps/match/public` on `PORT` (default 3000) and applies the rewrites in `vercel.json`. Write `vercel.json` (`framework: null`, `installCommand`, `buildCommand`, `outputDirectory`, rewrite `/r/:code` to `/index.html`).
- [ ] Build with `MATCH_SERVER_URL=http://127.0.0.1:8787 npm run build:site`, start the Worker and the static site, run `BASE_URL=http://127.0.0.1:3000 npm run e2e:browser`. Expected: FAIL at making a room (the page still asks its own address).
- [ ] In `app.js`, import `MATCH_SERVER` and use it for room creation and the socket. Run the browser check again. Expected: `browser e2e passed`.
- [ ] Update both READMEs with the Cloudflare and Vercel steps. Commit `serve the screens from vercel`.

---

## Closing check

- [ ] `npm test` passes; `npm run typecheck` prints no errors.
- [ ] `grep -n "Math.random\|Date.now" apps/match/src/room.ts apps/match/src/codes.ts apps/match/src/origins.ts` prints nothing.
- [ ] With nothing set: `npm run dev -w @hoardem/match`, then both end-to-end scripts pass against it (same-origin still works).
