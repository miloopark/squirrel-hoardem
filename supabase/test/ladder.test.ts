import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDatabase } from './harness';

/** The squirrel names the game hands out. A leaderboard name is always one of these, with digits added when taken. */
const NAMES = ['maple_knight', 'acornado', 'pinecone_pat', 'bushytail', 'hazel_nutter', 'oak_and_dagger', 'chestnut_chad', 'sir_scurry', 'walnut_wendy', 'the_stasher', 'twig_and_berry', 'nutmeg_nia'];

let db: Db;
beforeAll(async () => {
  db = await openDatabase();
}, 30_000);
beforeEach(async () => {
  await db.reset();
});

/** Signs a new user up and makes their profile, as the browser does after sign-in. */
async function player(name = 'maple_knight', look = 1) {
  const id = await db.newUser();
  const [row] = await db.as('authenticated', id, 'select public.ensure_profile($1, $2) as profile', [name, look]);
  return { id, ...(row!.profile as { handle: string; look: number; rating: number; streak: number; best_streak: number; wins: number; matches: number }) };
}

describe('ensure_profile', () => {
  it('refuses a caller who is not signed in', async () => {
    await expect(db.as('anon', null, `select public.ensure_profile('maple_knight', 1)`)).rejects.toThrow(/permission denied/);
  });

  it('makes a profile and a clean record on the first call', async () => {
    const ann = await player('maple_knight', 3);
    expect(ann).toMatchObject({ handle: 'maple_knight', look: 3, rating: 1000, streak: 0, best_streak: 0, wins: 0, matches: 0 });
  });

  it('swaps a name it does not know for a squirrel name', async () => {
    for (const typed of ['admin', '<script>alert(1)</script>', '', 'MAPLE_KNIGHT ']) {
      const { handle } = await player(typed);
      expect(NAMES.some((name) => handle === name || new RegExp(`^${name}_\\d{2,6}$`).test(handle)), `${typed} became ${handle}`).toBe(true);
    }
  });

  it('keeps the look within the five squirrels', async () => {
    expect((await player('acornado', 4)).look).toBe(4);
    expect((await player('bushytail', 5)).look).toBe(0);
    expect((await player('sir_scurry', -1)).look).toBe(0);
  });

  it('adds digits when the name is taken', async () => {
    const first = await player('walnut_wendy');
    const second = await player('walnut_wendy');
    expect(first.handle).toBe('walnut_wendy');
    expect(second.handle).toMatch(/^walnut_wendy_\d{2,6}$/);
  });

  it('gives back the same profile on later calls, whatever name is sent', async () => {
    const ann = await player('the_stasher', 2);
    const [again] = await db.as('authenticated', ann.id, `select public.ensure_profile('acornado', 4) as profile`);
    expect(again!.profile).toMatchObject({ handle: 'the_stasher', look: 2, rating: 1000 });
    expect(await db.admin('select count(*)::int as n from public.profiles')).toEqual([{ n: 1 }]);
  });

  it('never gives two players the same name', async () => {
    const handles = [];
    for (let i = 0; i < 30; i++) handles.push((await player('nutmeg_nia')).handle);
    expect(new Set(handles.map((handle) => handle.toLowerCase())).size).toBe(30);
  });
});

type Player = Awaited<ReturnType<typeof player>>;
interface Side { rating_before: number; rating_after: number; streak_before: number; streak_after: number }

/** Records one finished match the way the match server does. `loserSets` is how many sets the loser took. */
async function record(a: Player, b: Player, winner: Player, options: { id?: string; loserSets?: number; forfeit?: boolean; winnerSets?: number } = {}) {
  const id = options.id ?? crypto.randomUUID();
  const [won, lost] = [options.winnerSets ?? 2, options.loserSets ?? 0];
  const [row] = await db.as('service_role', null, 'select public.record_match($1, $2, $3, $4, $5, $6, $7, $8) as result', [
    id, a.id, b.id, winner.id, winner.id === a.id ? won : lost, winner.id === b.id ? won : lost, options.forfeit ?? false, 20000,
  ]);
  return { id, ...(row!.result as { recorded: boolean; a: Side; b: Side }) };
}
const stats = async (who: Player) => (await db.admin('select rating, matches, wins, streak, best_streak from public.player_stats where player_id = $1', [who.id]))[0]!;
const setRating = (who: Player, rating: number) => db.admin('update public.player_stats set rating = $2 where player_id = $1', [who.id, rating]);
const matchCount = async () => (await db.admin('select count(*)::int as n from public.matches'))[0]!.n as number;
const CALL = `select public.record_match(gen_random_uuid(), $1, $2, $1, 2, 0, false, 20000)`;

describe('record_match', () => {
  it('can only be called by the match server', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    await expect(db.as('authenticated', ann.id, CALL, [ann.id, bob.id])).rejects.toThrow(/permission denied/);
    await expect(db.as('anon', null, CALL, [ann.id, bob.id])).rejects.toThrow(/permission denied/);
    expect(await matchCount()).toBe(0);
  });

  it('moves 16 points between two players of equal rating', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    const result = await record(ann, bob, ann, { loserSets: 1 });
    expect(result).toMatchObject({
      recorded: true,
      a: { rating_before: 1000, rating_after: 1016, streak_before: 0, streak_after: 1 },
      b: { rating_before: 1000, rating_after: 984, streak_before: 0, streak_after: 0 },
    });
    expect(await stats(ann)).toMatchObject({ rating: 1016, matches: 1, wins: 1, streak: 1, best_streak: 1 });
    expect(await stats(bob)).toMatchObject({ rating: 984, matches: 1, wins: 0, streak: 0, best_streak: 0 });
  });

  it('scores seat b winning the same way', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    const result = await record(ann, bob, bob);
    expect(result.a).toMatchObject({ rating_after: 984, streak_after: 0 });
    expect(result.b).toMatchObject({ rating_after: 1016, streak_after: 1 });
  });

  it('keeps the best streak when a streak ends', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    for (let i = 0; i < 3; i++) await record(ann, bob, ann);
    await record(ann, bob, bob);
    expect(await stats(ann)).toMatchObject({ matches: 4, wins: 3, streak: 0, best_streak: 3 });
    expect(await stats(bob)).toMatchObject({ matches: 4, wins: 1, streak: 1, best_streak: 1 });
  });

  it('pays more for beating a stronger player, and takes the same from them', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    await setRating(bob, 1400);
    const { a, b } = await record(ann, bob, ann);
    expect(a.rating_after - a.rating_before).toBe(29);
    expect(b.rating_before - b.rating_after).toBe(29);
  });

  it('always moves at least one point', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    await setRating(ann, 2600);
    const { a, b } = await record(ann, bob, ann);
    expect([a.rating_after, b.rating_after]).toEqual([2601, 999]);
  });

  it('never drops a rating below 100', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    await setRating(ann, 100);
    await setRating(bob, 100);
    const { a, b } = await record(ann, bob, ann);
    expect([a.rating_after, b.rating_after]).toEqual([116, 100]);
  });

  it('records the same match only once', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    const first = await record(ann, bob, ann);
    const again = await record(ann, bob, ann, { id: first.id });
    expect(again).toEqual({ ...first, recorded: false });
    expect(await stats(ann)).toMatchObject({ rating: 1016, matches: 1, wins: 1, streak: 1 });
    expect(await matchCount()).toBe(1);
  });

  it('scores a forfeit like any other result', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    const result = await record(ann, bob, bob, { forfeit: true, winnerSets: 0, loserSets: 1 });
    expect(result.b).toMatchObject({ rating_after: 1016, streak_after: 1 });
    expect((await db.admin('select forfeit, sets_a, sets_b from public.matches'))[0]).toEqual({ forfeit: true, sets_a: 1, sets_b: 0 });
  });

  it('keeps what happened: who played, who won, the score and the ratings', async () => {
    const [ann, bob] = [await player('acornado'), await player('bushytail')];
    const { id } = await record(ann, bob, ann, { loserSets: 1 });
    expect((await db.admin('select * from public.matches where id = $1', [id]))[0]).toMatchObject({
      player_a: ann.id, player_b: bob.id, winner: ann.id, sets_a: 2, sets_b: 1, forfeit: false, memorize_ms: 20000,
      rating_a_before: 1000, rating_a_after: 1016, rating_b_before: 1000, rating_b_after: 984,
    });
  });

  it('refuses a match it cannot make sense of, and writes nothing', async () => {
    const [ann, bob, cat] = [await player('acornado'), await player('bushytail'), await player('sir_scurry')];
    const ghost = { ...ann, id: crypto.randomUUID() };
    await expect(record(ann, ghost, ann)).rejects.toThrow(/no profile/);
    await expect(record(ann, ann, ann)).rejects.toThrow(/two different players/);
    await expect(db.as('service_role', null, 'select public.record_match(gen_random_uuid(), $1, $2, $3, 2, 0, false, 20000)', [ann.id, bob.id, cat.id])).rejects.toThrow(/winner must be one of/);
    await expect(record(ann, bob, ann, { winnerSets: 1 })).rejects.toThrow(/set score/);
    await expect(record(ann, bob, ann, { loserSets: 2 })).rejects.toThrow(/set score/);
    expect(await matchCount()).toBe(0);
    expect(await stats(ann)).toMatchObject({ rating: 1000, matches: 0 });
  });
});
