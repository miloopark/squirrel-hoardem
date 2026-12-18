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
