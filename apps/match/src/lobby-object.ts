import { DurableObject } from 'cloudflare:workers';
import { type RivalCard, type ServerMessage, parseClientMessage } from '@hoardem/engine';
import { HOUSE_AFTER_MS, type LobbyEvent, type LobbyState, newLobby, stepLobby } from './lobby';
import { matchRoomName, readPlayer, timeScale } from './player';
import { LADDER_JOIN_MS, LADDER_MEMORIZE_MS, type PlayerInfo } from './room';
import { fetchProfile } from './supabase';

/** What the lobby remembers about a socket: who opened it, and whether it has asked to join yet. */
interface Attachment extends PlayerInfo {
  joined: boolean;
}

const OPEN = 1;

/** How a player is shown to their rival: name and squirrel, plus rating and streak if they are signed in. */
function cardOf(player: PlayerInfo): RivalCard {
  const standing = player.rating !== undefined && player.streak !== undefined ? { rating: player.rating, streak: player.streak } : {};
  return { name: player.name, look: player.look, ...standing };
}

/** A server message before it is stamped with the clock. */
type Body = ServerMessage extends infer M ? (M extends { now: number } ? Omit<M, 'now'> : never) : never;

/**
 * The queue behind "Find a rival". There is one of these for the whole game.
 * Who gets paired is decided in stepLobby() (see lobby.ts); this class holds the
 * waiting players' sockets, makes a room for each pair and tells them where it is.
 *
 * A browser opens a socket and then sends queue.join. If that message carries a
 * sign-in token, the lobby asks Supabase whose it is before the player joins, and
 * from then on uses the name, rating and streak saved for that account. A match
 * between two players confirmed this way is ranked.
 */
export class Lobby extends DurableObject<Env> {
  private lobby: LobbyState | undefined;

  private async load(): Promise<LobbyState> {
    this.lobby ??= (await this.ctx.storage.get<LobbyState>('lobby')) ?? newLobby();
    return this.lobby;
  }

  /** A browser opens a socket here, then sends queue.join to get in line. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const player = readPlayer(new URL(request.url));
    if (!player) return new Response('Missing or malformed player details', { status: 400 });

    // A newer tab for the same player takes the older tab's place in line.
    for (const older of this.socketsOf(player.pid)) {
      older.send(JSON.stringify({ t: 'room.closed', reason: 'replaced', now: Date.now() }));
      older.close(4001, 'replaced');
    }

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ...player, joined: false } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const who = ws.deserializeAttachment() as Attachment | null;
    if (!who) return;
    const message = parseClientMessage(raw);

    if (message?.t === 'queue.leave') {
      await this.apply({ type: 'leave', pid: who.pid, now: Date.now() });
      ws.close(1000, 'left the queue');
      return;
    }
    if (who.joined) return; // already in line; nothing else is expected from a waiting player
    if (message?.t !== 'queue.join') {
      // Anything else as a first word, including a join whose token is malformed, is turned away.
      this.deny(ws, 'signin');
      return;
    }

    // Marked before any waiting, so a second queue.join cannot start a second check.
    ws.serializeAttachment({ ...who, joined: true } satisfies Attachment);
    let player: PlayerInfo = { pid: who.pid, name: who.name, look: who.look };
    if (message.token !== undefined) {
      const answer = await fetchProfile(this.env, message.token, who.name, who.look);
      if (!answer.ok) {
        this.deny(ws, answer.reason);
        return;
      }
      player = { pid: who.pid, ...answer.profile };
    }
    if (ws.readyState !== OPEN) return; // gone while the sign-in was being checked
    await this.apply({ type: 'join', player, now: Date.now() });
  }

  /** Tells a socket it was not let into the queue, and closes it. */
  private deny(ws: WebSocket, reason: 'signin' | 'unavailable'): void {
    ws.send(JSON.stringify({ t: 'queue.denied', reason, now: Date.now() }));
    ws.close(1000, 'not let in');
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
    await this.apply({ type: 'alarm', now: Date.now() });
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
    if (!pid || this.socketsOf(pid).some((other) => other !== ws)) return;
    await this.apply({ type: 'leave', pid, now: Date.now() });
  }

  /** The last thing a waiting player hears from the queue: where their match is, or that nobody came. */
  private dismiss(pid: string, body: Body): void {
    for (const ws of this.socketsOf(pid)) {
      ws.send(JSON.stringify({ ...body, now: Date.now() }));
      ws.close(1000, 'done');
    }
  }

  /** Makes a room with both players already seated, then tells each of them where it is. */
  private async startMatch(a: PlayerInfo, b: PlayerInfo, ranked: boolean): Promise<void> {
    const matchId = crypto.randomUUID();
    const joinMs = Math.round(LADDER_JOIN_MS * timeScale(this.env));
    const room = this.env.ROOM.get(this.env.ROOM.idFromName(matchRoomName(matchId)));
    const made = await room.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code: matchId, memorizeMs: LADDER_MEMORIZE_MS, ladder: { a, b, joinMs } }) });
    if (made.status !== 201) {
      // No room could be made. Nothing was at stake yet, so let both play the House.
      this.dismiss(a.pid, { t: 'queue.empty' });
      this.dismiss(b.pid, { t: 'queue.empty' });
      return;
    }
    this.dismiss(a.pid, { t: 'match.found', matchId, seat: 'a', rival: cardOf(b), ranked });
    this.dismiss(b.pid, { t: 'match.found', matchId, seat: 'b', rival: cardOf(a), ranked });
  }

  /** Runs one event through the state machine, saves the result, then does what it asked for. */
  private async apply(event: LobbyEvent): Promise<void> {
    const houseAfterMs = Math.round(HOUSE_AFTER_MS * timeScale(this.env));
    const { state, effects } = stepLobby(await this.load(), event, houseAfterMs);
    this.lobby = state;
    await this.ctx.storage.put('lobby', state);

    for (const effect of effects) {
      if (effect.type === 'pair') await this.startMatch(effect.a, effect.b, effect.ranked);
      else if (effect.type === 'empty') this.dismiss(effect.pid, { t: 'queue.empty' });
      else if (effect.at === null) await this.ctx.storage.deleteAlarm();
      else await this.ctx.storage.setAlarm(effect.at);
    }
  }
}
