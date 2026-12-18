import { describe, expect, it } from 'vitest';
import { type Fetcher, fetchProfile, recordMatch } from '../src/supabase';

const ENV = { SUPABASE_URL: 'https://project.supabase.co/', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test' };
const PROFILE = { id: '0b6f1c1e-7c1d-4f0a-9d53-3f8f2a6f5e10', handle: 'acornado', look: 2, rating: 1016, streak: 1, best_streak: 3, wins: 4, matches: 6 };
const MATCH = { matchId: '9d0d3a4c-55c1-4f3e-8a55-1f4d2b6a7c11', a: 'user-ann', b: 'user-bob', winner: 'b' as const, score: { a: 1, b: 2 }, forfeit: false, memorizeMs: 20000 };
const RECORDED = {
  recorded: true,
  a: { rating_before: 1000, rating_after: 984, streak_before: 2, streak_after: 0 },
  b: { rating_before: 1000, rating_after: 1016, streak_before: 0, streak_after: 1 },
};

/** A network that answers every request the same way and remembers what it was asked. */
function network(answer: () => Response | Promise<Response>) {
  const calls: { url: string; headers: Headers; body: unknown; method: string }[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)), method: String(init.method) });
    return answer();
  };
  return { calls, fetcher };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('fetchProfile', () => {
  it('asks Supabase as the player, with the publishable key and their token', async () => {
    const net = network(() => json(PROFILE));
    const answer = await fetchProfile(ENV, 'the.user.token', 'maple_knight', 3, net.fetcher);
    expect(answer).toEqual({ ok: true, profile: { uid: PROFILE.id, name: 'acornado', look: 2, rating: 1016, streak: 1 } });
    expect(net.calls).toHaveLength(1);
    const [call] = net.calls;
    expect(call!.url).toBe('https://project.supabase.co/rest/v1/rpc/ensure_profile');
    expect(call!.method).toBe('POST');
    expect(call!.headers.get('apikey')).toBe('sb_publishable_test');
    expect(call!.headers.get('authorization')).toBe('Bearer the.user.token');
    expect(call!.body).toEqual({ p_name: 'maple_knight', p_look: 3 });
  });

  it.each([401, 403])('reports a sign-in that Supabase turns down (%i)', async (status) => {
    const net = network(() => json({ message: 'JWT expired' }, status));
    expect(await fetchProfile(ENV, 'old.token', 'acornado', 1, net.fetcher)).toEqual({ ok: false, reason: 'signin' });
  });

  it('reports that it could not check, for any other trouble', async () => {
    const broken: [string, () => Response | Promise<Response>][] = [
      ['a server error', () => json({ message: 'oops' }, 500)],
      ['no network', () => Promise.reject(new Error('fetch failed'))],
      ['an answer that is not JSON', () => new Response('<html>', { status: 200 })],
      ['an answer of the wrong shape', () => json({ handle: 'acornado' })],
      ['an empty answer', () => json(null)],
    ];
    for (const [what, answer] of broken) {
      expect(await fetchProfile(ENV, 'a.b.c', 'acornado', 1, network(answer).fetcher), what).toEqual({ ok: false, reason: 'unavailable' });
    }
  });

  it('does not call out at all when Supabase is not set up', async () => {
    const net = network(() => json(PROFILE));
    expect(await fetchProfile({}, 'a.b.c', 'acornado', 1, net.fetcher)).toEqual({ ok: false, reason: 'unavailable' });
    expect(await fetchProfile({ SUPABASE_URL: ENV.SUPABASE_URL }, 'a.b.c', 'acornado', 1, net.fetcher)).toEqual({ ok: false, reason: 'unavailable' });
    expect(net.calls).toHaveLength(0);
  });
});

describe('recordMatch', () => {
  it('records as the server: the secret key in apikey and no Authorization header', async () => {
    const net = network(() => json(RECORDED));
    await recordMatch(ENV, MATCH, net.fetcher);
    const [call] = net.calls;
    expect(call!.url).toBe('https://project.supabase.co/rest/v1/rpc/record_match');
    expect(call!.method).toBe('POST');
    expect(call!.headers.get('apikey')).toBe('sb_secret_test');
    expect(call!.headers.has('authorization')).toBe(false);
  });

  it('sends who played, who won, the score and the timing', async () => {
    const net = network(() => json(RECORDED));
    await recordMatch(ENV, MATCH, net.fetcher);
    expect(net.calls[0]!.body).toEqual({
      p_match_id: MATCH.matchId, p_player_a: 'user-ann', p_player_b: 'user-bob', p_winner: 'user-bob',
      p_sets_a: 1, p_sets_b: 2, p_forfeit: false, p_memorize_ms: 20000,
    });
  });

  it("gives back each seat's change in rating and streak", async () => {
    const result = await recordMatch(ENV, MATCH, network(() => json(RECORDED)).fetcher);
    expect(result).toEqual({
      a: { rating: { before: 1000, after: 984 }, streak: { before: 2, after: 0 } },
      b: { rating: { before: 1000, after: 1016 }, streak: { before: 0, after: 1 } },
    });
  });

  it('accepts the answer for a match that was already recorded', async () => {
    const result = await recordMatch(ENV, MATCH, network(() => json({ ...RECORDED, recorded: false })).fetcher);
    expect(result?.b.rating).toEqual({ before: 1000, after: 1016 });
  });

  it('gives back nothing when the result was not saved', async () => {
    const broken: (() => Response | Promise<Response>)[] = [
      () => json({ message: 'Player a has no profile' }, 400),
      () => json({ message: 'permission denied' }, 403),
      () => Promise.reject(new Error('fetch failed')),
      () => new Response('gateway timeout', { status: 504 }),
      () => json({ recorded: true, a: {} }),
    ];
    for (const answer of broken) expect(await recordMatch(ENV, MATCH, network(answer).fetcher)).toBeNull();
  });

  it('does not call out at all without the secret key', async () => {
    const net = network(() => json(RECORDED));
    expect(await recordMatch({ SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: ENV.SUPABASE_PUBLISHABLE_KEY }, MATCH, net.fetcher)).toBeNull();
    expect(net.calls).toHaveLength(0);
  });
});
