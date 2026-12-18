// A local stand-in for a Supabase project, for end-to-end tests on one machine.
// It runs the real migrations on PGlite (Postgres in WebAssembly) and answers the
// parts of Supabase's HTTP API the game uses, the way Supabase does:
//
//   POST /rest/v1/rpc/<function>   runs a function as anon, a signed-in player or the server
//   GET  /auth/v1/user             who a token belongs to
//   POST /local/reset              empties every table (the stand-in only; Supabase has no such thing)
//
// Which role a request runs as follows Supabase's rules: the API key goes in the
// `apikey` header; a player's token goes in `Authorization: Bearer`. An API key
// sent as a bearer is refused, unless it is the very same key as in `apikey`,
// which is what supabase-js sends for a browser that is not signed in.
//
//   node supabase/test/local-supabase.mjs        (listens on 127.0.0.1:54321)
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { LOCAL_PUBLISHABLE_KEY, LOCAL_SECRET_KEY, localSession } from './local-keys.mjs';

const here = fileURLToPath(new URL('./', import.meta.url));
const migrations = fileURLToPath(new URL('../migrations/', import.meta.url));
const port = Number(process.env.PORT ?? 54321);

const pg = new PGlite();
await pg.exec(readFileSync(here + 'baseline.sql', 'utf8'));
for (const file of readdirSync(migrations).filter((name) => name.endsWith('.sql')).sort()) await pg.exec(readFileSync(migrations + file, 'utf8'));

// PGlite is one connection, and each request switches role on it, so requests take turns.
let turn = Promise.resolve();
const inTurn = (work) => (turn = turn.then(work, work));

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, accept-profile, content-profile, prefer, x-supabase-api-version',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Works out who is asking. Returns { role, uid } or { refuse: [status, message] }. */
function whoIs(request) {
  const apikey = request.headers.apikey;
  if (apikey !== LOCAL_PUBLISHABLE_KEY && apikey !== LOCAL_SECRET_KEY) return { refuse: [401, 'Invalid API key'] };
  let bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
  if (bearer === apikey) bearer = undefined; // the key repeated as a bearer names no player
  if (bearer === undefined) return { role: apikey === LOCAL_SECRET_KEY ? 'service_role' : 'anon', uid: null };
  if (bearer.startsWith('sb_')) return { refuse: [401, 'Invalid JWT'] }; // an API key is not a token
  try {
    const claims = JSON.parse(Buffer.from(bearer.split('.')[1] ?? '', 'base64url').toString());
    if (!UUID.test(claims.sub) || bearer.split('.').length !== 3) return { refuse: [401, 'Invalid JWT'] };
    if (claims.exp * 1000 < Date.now()) return { refuse: [401, 'JWT expired'] };
    return { role: 'authenticated', uid: claims.sub };
  } catch {
    return { refuse: [401, 'Invalid JWT'] };
  }
}

async function callFunction(name, args, { role, uid }) {
  const names = Object.keys(args);
  if (!/^[a-z_]+$/.test(name) || !names.every((arg) => /^[a-z_]+$/.test(arg))) return [400, { message: 'Bad function call' }];
  return inTurn(async () => {
    if (uid) await pg.query('insert into auth.users (id) values ($1) on conflict do nothing', [uid]);
    await pg.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
    await pg.exec(`set role ${role}`);
    try {
      const { rows } = await pg.query(`select * from public.${name}(${names.map((arg, i) => `${arg} => $${i + 1}`).join(', ')})`, Object.values(args));
      // Like Supabase: a function returning one JSON value answers with that value, a table function with its rows.
      const single = rows.length === 1 && Object.keys(rows[0]).length === 1 && name in rows[0];
      return [200, single ? rows[0][name] : rows];
    } catch (error) {
      const message = String(error.message ?? error);
      return [/permission denied/.test(message) ? (role === 'anon' ? 401 : 403) : /does not exist/.test(message) ? 404 : 400, { message }];
    } finally {
      await pg.exec('reset role');
    }
  });
}

const server = createServer(async (request, response) => {
  const reply = (status, body) => response.writeHead(status, { ...CORS, 'Content-Type': 'application/json' }).end(body === undefined ? undefined : JSON.stringify(body));
  if (request.method === 'OPTIONS') return reply(204);
  const url = new URL(request.url ?? '/', 'http://local');
  let body = '';
  for await (const chunk of request) body += chunk;

  if (url.pathname === '/local/reset' && request.method === 'POST') {
    await inTurn(() => pg.exec('truncate auth.users cascade'));
    return reply(204);
  }

  const who = whoIs(request);
  if (who.refuse) return reply(who.refuse[0], { message: who.refuse[1] });

  const rpc = /^\/rest\/v1\/rpc\/([^/]+)$/.exec(url.pathname);
  if (rpc && request.method === 'POST') {
    let args;
    try {
      args = body ? JSON.parse(body) : {};
    } catch {
      return reply(400, { message: 'Body is not JSON' });
    }
    return reply(...(await callFunction(rpc[1], args, who)));
  }
  if (url.pathname === '/auth/v1/user' && request.method === 'GET') return who.uid ? reply(200, localSession(who.uid).user) : reply(401, { message: 'Not signed in' });
  if (url.pathname === '/auth/v1/logout') return reply(204);
  if (url.pathname === '/auth/v1/token' && who.uid) return reply(200, localSession(who.uid));
  reply(404, { message: 'Not part of the local stand-in' });
});
server.listen(port, '127.0.0.1', () => console.log(`Local Supabase stand-in at http://127.0.0.1:${port}`));
