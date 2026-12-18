import { DurableObject } from 'cloudflare:workers';
import { type Rng, cryptoRng, parseClientMessage } from '@hoardem/engine';
import { makeCode, normalizeCode } from './codes';
import { originAllowed } from './origins';
import { matchRoomName, readPlayer, timeScale } from './player';
import { type PlayerInfo, type RoomEvent, type RoomState, createRoom, step } from './room';
import { recordMatch } from './supabase';

/** How many times a ranked result is sent to Supabase before giving up, and the pause before each further try. */
const RECORD_TRIES = 3;
const RECORD_PAUSE_MS = 700;

/** What the Worker (friend rooms) or the lobby (ladder matches) sends to make a room. */
interface RoomOrder {
  code: string;
  memorizeMs: number;
  ladder?: { a: PlayerInfo; b: PlayerInfo; joinMs: number };
}

const OPEN = 1;

export { Lobby } from './lobby-object';

/**
 * One room: a friend room or a ladder match. All the rules live in step() (see room.ts); this class only
 * connects it to the outside world: sockets in, messages out, an alarm for the
 * next deadline, and storage so the room survives being put to sleep.
 */
export class MatchRoom extends DurableObject<Env> {
  /** undefined until loaded from storage; null when there is no room under this code. */
  private room: RoomState | null | undefined;
  /** True while a ranked result is being recorded, so it is not started twice. */
  private recording = false;
  private readonly rng: Rng = cryptoRng();

  private async load(): Promise<RoomState | null> {
    if (this.room === undefined) this.room = (await this.ctx.storage.get<RoomState>('room')) ?? null;
    return this.room;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const room = await this.load();

    if (request.method === 'POST' && url.pathname === '/init') {
      if (room) return new Response('That code is in use', { status: 409 });
      const { code, memorizeMs, ladder } = (await request.json()) as RoomOrder;
      const fresh = createRoom(code, memorizeMs, Date.now(), ladder);
      const scale = timeScale(this.env);
      for (const timer of ['countdownMs', 'memorizeMs', 'pickMs', 'revealMs', 'deadHeatMs'] as const) {
        fresh.rules[timer] = Math.round(fresh.rules[timer] * scale);
      }
      this.room = fresh;
      await this.ctx.storage.put('room', fresh);
      await this.ctx.storage.setAlarm(fresh.expiresAt);
      return new Response(null, { status: 201 });
    }

    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!room) return new Response('No such room', { status: 404 });
    const player = readPlayer(url);
    if (!player) return new Response('Missing or malformed player details', { status: 400 });

    // A newer tab for the same player takes over from the older one.
    for (const older of this.socketsOf(player.pid)) {
      older.send(JSON.stringify({ t: 'room.closed', reason: 'replaced', now: Date.now() }));
      older.close(4001, 'replaced');
    }

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid: player.pid });
    await this.apply({ type: 'join', player, now: Date.now() }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (!(await this.load())) return;
    const message = parseClientMessage(raw);
    const pid = this.pidOf(ws);
    if (message && pid) await this.apply({ type: 'message', pid, message, now: Date.now() });
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.left(ws);
    try {
      ws.close(1000, 'closed');
    } catch {
      // already closed on our side
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.left(ws);
  }

  async alarm(): Promise<void> {
    if (await this.load()) await this.apply({ type: 'alarm', now: Date.now() });
  }

  private pidOf(ws: WebSocket): string | null {
    return (ws.deserializeAttachment() as { pid?: string } | null)?.pid ?? null;
  }

  private socketsOf(pid: string): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === OPEN && this.pidOf(ws) === pid);
  }

  /** A socket went away. The player has only left if no other socket of theirs is still open. */
  private async left(ws: WebSocket): Promise<void> {
    const pid = this.pidOf(ws);
    if (!pid || !(await this.load())) return;
    if (this.socketsOf(pid).some((other) => other !== ws)) return;
    await this.apply({ type: 'leave', pid, now: Date.now() });
  }

  /** Runs one event through the state machine, then does what it asked for and saves the result. */
  private async apply(event: RoomEvent, joining?: WebSocket): Promise<void> {
    const { state, effects } = step(this.room!, event, this.rng);
    this.room = state;

    for (const effect of effects) {
      if (effect.type === 'send') {
        const player = state.seats[effect.seat];
        if (player) for (const ws of this.socketsOf(player.pid)) ws.send(JSON.stringify(effect.message));
      } else if (effect.type === 'reject') {
        joining?.send(JSON.stringify(effect.message));
        joining?.close(4000, 'refused');
      } else if (effect.at === null) {
        await this.ctx.storage.deleteAlarm();
      } else {
        await this.ctx.storage.setAlarm(effect.at);
      }
    }

    if (state.phase === 'closed') {
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(4002, 'room closed');
        } catch {
          // already closed
        }
      }
      await this.ctx.storage.deleteAll();
      this.room = null;
    } else {
      await this.ctx.storage.put('room', state);
      if (state.ranked && state.phase === 'over' && !state.recorded && !state.recordFailed) await this.record(state);
    }
  }

  /**
   * Saves a finished ranked match and tells the room what it did to each player.
   * Trying again is safe: Supabase scores a match id once. If the object is
   * restarted before this finishes, the next thing that happens in the room
   * (a player coming back, the closing alarm) starts it again.
   */
  private async record(state: RoomState): Promise<void> {
    const [a, b] = [state.seats.a?.uid, state.seats.b?.uid];
    if (this.recording || !a || !b || !state.winner) return;
    this.recording = true;
    try {
      const match = { matchId: state.code, a, b, winner: state.winner, score: state.score, forfeit: state.forfeit, memorizeMs: state.rules.memorizeMs };
      let result = await recordMatch(this.env, match);
      for (let tries = 1; !result && tries < RECORD_TRIES; tries++) {
        await new Promise((resolve) => setTimeout(resolve, RECORD_PAUSE_MS * tries));
        result = await recordMatch(this.env, match);
      }
      if (!result) console.error(`Ranked match ${state.code} could not be recorded after ${RECORD_TRIES} tries`);
      if (this.room && this.room.code === state.code) {
        await this.apply(result ? { type: 'recorded', result, now: Date.now() } : { type: 'record-failed', now: Date.now() });
      }
    } finally {
      this.recording = false;
    }
  }
}

/** Lets a page on another (allowed) origin read the answer. Nothing to add when the request named no origin. */
function crossOrigin(origin: string | null): Record<string, string> {
  return origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
}

/** The room object with this name: a friend room's code, or matchRoomName() of a ladder match. */
function roomFor(env: Env, name: string) {
  return env.ROOM.get(env.ROOM.idFromName(name));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    // Only the site, this server's own pages and a developer's machine may use the API from a browser (see origins.ts).
    const origin = request.headers.get('Origin');
    if (!originAllowed(origin, url.origin, env.ALLOWED_ORIGINS ?? '')) return new Response('Origin not allowed', { status: 403 });

    // A browser on another origin asks first whether it may POST.
    if (url.pathname === '/api/rooms' && request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...crossOrigin(origin), 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
      });
    }

    // Make a room: POST /api/rooms { memorizeMs } -> { code }
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      let memorizeMs = 20000;
      try {
        const body = (await request.json()) as { memorizeMs?: unknown };
        if (typeof body.memorizeMs === 'number') memorizeMs = body.memorizeMs;
      } catch {
        // no body or not JSON: keep the default
      }
      const rng = cryptoRng();
      for (let attempt = 0; attempt < 6; attempt++) {
        const code = makeCode(rng);
        const made = await roomFor(env, code).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code, memorizeMs }) });
        if (made.status === 201) return Response.json({ code }, { headers: crossOrigin(origin) });
      }
      return Response.json({ error: 'Could not make a room. Try again.' }, { status: 503, headers: crossOrigin(origin) });
    }

    // Find a rival: GET /api/queue/ws?pid=...&name=...&look=...
    if (url.pathname === '/api/queue/ws') return env.LOBBY.get(env.LOBBY.idFromName('main')).fetch(request);

    // Join the match the queue made: GET /api/matches/<match id>/ws?pid=...&name=...&look=...
    const match = /^\/api\/matches\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/ws$/.exec(url.pathname);
    if (match) return roomFor(env, matchRoomName(match[1]!)).fetch(request);

    // Join a friend room: GET /api/rooms/KNRT/ws?pid=...&name=...&look=...
    const socket = /^\/api\/rooms\/([^/]{1,16})\/ws$/.exec(url.pathname);
    if (socket) {
      const code = normalizeCode(socket[1]);
      if (!code) return new Response('No such room', { status: 404 });
      return roomFor(env, code).fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
