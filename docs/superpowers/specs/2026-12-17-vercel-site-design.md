# Site on Vercel, matches on Cloudflare

**Why:** Milo bought squirrelhoardem.com and wants the game there, deployed on Vercel. The live match server is built on Cloudflare Durable Objects and stays there. This is also the shape phase 3 needs: a site on Vercel that talks to the match server across origins.

## Goals

- `https://squirrelhoardem.com` (Vercel) serves the screens. A friend link is `https://squirrelhoardem.com/r/KNRT`.
- The screens reach the match server at its own address (a `workers.dev` address to begin with). Players never see it.
- The match server answers browsers only from the site, from itself, and from a developer's own machine.
- Running the game locally works exactly as before, with one command.

## Not goals

- Moving the match server to Vercel. A custom domain for the match server. Accounts. Any change to rules or screens.

## Would count as failure

- A deploy that looks fine but cannot start a match because the match server address was never set.
- Any other website being able to use the match server from its own pages.

## Approaches

1. **Site on Vercel, cross-origin to the Worker (chosen).** Small code change; no DNS move; matches the final architecture.
2. Domain on the Worker, no Vercel yet. No code change, but the domain's DNS must move to Cloudflare and Vercel sits unused until phase 3.
3. Matches on Vercel's WebSockets. A rewrite of the server shell plus an outside store to link instances; connections are cut after five minutes by default.

Milo picked 1.

## Design

- **Match server address:** a generated `public/config.js` exports `MATCH_SERVER`. Empty means "same address as the page" (local runs and the Worker's own copy of the screens). The Vercel build reads it from the `MATCH_SERVER_URL` setting and fails if it is missing or not a plain `https://` address.
- **Origin rule:** a request with an `Origin` header is served only if the origin is the server's own, is on the `ALLOWED_ORIGINS` list (`https://squirrelhoardem.com`, `https://www.squirrelhoardem.com`), or is `localhost` / `127.0.0.1` / `[::1]`. Anything else gets 403, for room creation and for sockets. A request with no `Origin` header (a script, not a browser page) is served as before.
- **Cross-origin headers:** room creation answers allowed origins with `Access-Control-Allow-Origin` set to that origin, and answers preflight requests.
- **Vercel:** `vercel.json` at the repo root: no framework, build with `npm run build:site -w @hoardem/match`, serve `apps/match/public`, and send `/r/:code` to the app.

## Left to the builder

File names, the local stand-in for Vercel used by the browser check, README wording.
