import type { Change, MatchScore, Seat, Standing } from '@hoardem/engine';

/**
 * The two things the match server asks Supabase: who a signed-in player is, and
 * to record a finished ranked match. Both are plain HTTPS calls to the project's
 * API; the SQL behind them is in supabase/migrations.
 *
 * On keys: an API key goes in the `apikey` header and nowhere else. The
 * `Authorization: Bearer` header carries a signed-in player's token, or is left
 * off. Supabase rejects an API key sent as a bearer.
 */

export interface SupabaseEnv {
  /** e.g. https://abcdefgh.supabase.co */
  SUPABASE_URL?: string;
  /** Safe to publish; the same key the browser uses. */
  SUPABASE_PUBLISHABLE_KEY?: string;
  /** Server only. Set with `wrangler secret put SUPABASE_SECRET_KEY`. */
  SUPABASE_SECRET_KEY?: string;
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** A player whose sign-in Supabase has confirmed, with the name and standing saved for them. */
export interface VerifiedProfile {
  uid: string;
  name: string;
  look: number;
  rating: number;
  streak: number;
}

export type ProfileAnswer = { ok: true; profile: VerifiedProfile } | { ok: false; reason: 'signin' | 'unavailable' };

export interface FinishedMatch {
  matchId: string;
  /** The two players' account ids, by seat. */
  a: string;
  b: string;
  winner: Seat;
  score: MatchScore;
  forfeit: boolean;
  memorizeMs: number;
}

const TIMEOUT_MS = 6000;
const rpc = (env: SupabaseEnv, name: string) => `${env.SUPABASE_URL!.replace(/\/+$/, '')}/rest/v1/rpc/${name}`;
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/**
 * Confirms a sign-in token and fetches that player's profile, making it if this
 * is their first time. It calls ensure_profile as the player: Supabase checks the
 * token, and only a valid one gets an answer.
 *
 * signin: Supabase turned the token down. unavailable: it could not be checked.
 */
export async function fetchProfile(env: SupabaseEnv, token: string, name: string, look: number, fetcher: Fetcher = fetch): Promise<ProfileAnswer> {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return { ok: false, reason: 'unavailable' };
  try {
    const response = await fetcher(rpc(env, 'ensure_profile'), {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_name: name, p_look: look }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) return { ok: false, reason: 'signin' };
    if (!response.ok) return { ok: false, reason: 'unavailable' };
    const saved = (await response.json()) as Record<string, unknown> | null;
    if (!saved || typeof saved.id !== 'string' || typeof saved.handle !== 'string' || !isInt(saved.look) || !isInt(saved.rating) || !isInt(saved.streak)) {
      return { ok: false, reason: 'unavailable' };
    }
    return { ok: true, profile: { uid: saved.id, name: saved.handle, look: saved.look, rating: saved.rating, streak: saved.streak } };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

function standingOf(side: unknown): Standing | null {
  const s = side as Record<string, unknown> | null | undefined;
  if (!s || !isInt(s.rating_before) || !isInt(s.rating_after) || !isInt(s.streak_before) || !isInt(s.streak_after)) return null;
  const change = (before: number, after: number): Change => ({ before, after });
  return { rating: change(s.rating_before, s.rating_after), streak: change(s.streak_before, s.streak_after) };
}

/**
 * Records a finished ranked match and returns what it did to each seat, or null
 * if it was not saved. Safe to call again for the same match: record_match
 * scores a match id once and repeats its first answer after that.
 */
export async function recordMatch(env: SupabaseEnv, match: FinishedMatch, fetcher: Fetcher = fetch): Promise<Record<Seat, Standing> | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return null;
  try {
    const response = await fetcher(rpc(env, 'record_match'), {
      method: 'POST',
      headers: { apikey: env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_match_id: match.matchId,
        p_player_a: match.a,
        p_player_b: match.b,
        p_winner: match[match.winner],
        p_sets_a: match.score.a,
        p_sets_b: match.score.b,
        p_forfeit: match.forfeit,
        p_memorize_ms: match.memorizeMs,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const saved = (await response.json()) as { a?: unknown; b?: unknown } | null;
    const [a, b] = [standingOf(saved?.a), standingOf(saved?.b)];
    return a && b ? { a, b } : null;
  } catch {
    return null;
  }
}
