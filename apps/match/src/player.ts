import type { PlayerInfo } from './room';

const MAX_NAME_LENGTH = 20;
const LOOKS = 5;

/** Reads who is connecting from the socket address. Null if anything is missing or malformed. */
export function readPlayer(url: URL): PlayerInfo | null {
  const pid = url.searchParams.get('pid') ?? '';
  const name = (url.searchParams.get('name') ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim();
  const look = Number(url.searchParams.get('look') ?? '0');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(pid)) return null;
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) return null;
  if (!Number.isInteger(look) || look < 0 || look >= LOOKS) return null;
  return { pid, name, look };
}

/** TIME_SCALE shortens every timer for tests. Anything outside (0, 1] means real time. */
export function timeScale(env: { TIME_SCALE?: string }): number {
  const scale = Number(env.TIME_SCALE);
  return Number.isFinite(scale) && scale > 0 && scale <= 1 ? scale : 1;
}

/** The name of the Durable Object that runs a ladder match. Friend rooms are named by their bare four-letter code. */
export const matchRoomName = (matchId: string): string => `match:${matchId}`;
