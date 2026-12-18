// Plays a friend-room match and a Find a rival match in two real browser windows against a running Worker.
//   npm run supabase:local                  (one terminal: the local Supabase stand-in)
//   npm run dev -- --var TIME_SCALE:0.5 --var SUPABASE_URL:http://127.0.0.1:54321 \
//     --var SUPABASE_PUBLISHABLE_KEY:sb_publishable_local --var SUPABASE_SECRET_KEY:sb_secret_local   (another)
//   npm run e2e:browser                     (a third)
// Needs Google Chrome installed. BASE_URL and CHROME_PATH override the defaults.
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { LOCAL_PUBLISHABLE_KEY, LOCAL_SUPABASE_URL, localSession } from '../../../supabase/test/local-keys.mjs';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8787';
const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' };
const browser = await chromium.launch({ ...launch, args: ['--no-sandbox'] });
const pageErrors = [];
const check = (ok, what) => { if (!ok) throw new Error(what); };

/**
 * Opens a window on the game. Every window is pointed at the local Supabase stand-in
 * instead of the real project. With `uid`, the window starts signed in as that user,
 * the way it would be after coming back from Google.
 */
async function openWindow(path, uid) {
  const context = await browser.newContext({ viewport: { width: 390, height: 720 } });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await context.route('**/keys.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL = ${JSON.stringify(LOCAL_SUPABASE_URL)};\nexport const SUPABASE_KEY = ${JSON.stringify(LOCAL_PUBLISHABLE_KEY)};\n` }),
  );
  if (uid) await context.addInitScript((session) => localStorage.setItem('hoardem.auth', JSON.stringify(session)), localSession(uid));
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.goto(BASE + path);
  return page;
}
const on = (page, screen) => page.waitForSelector('#' + screen + '.on');
const text = async (page, id) => (await page.textContent('#' + id)).trim();
const canPick = (page) => page.waitForFunction(() => document.querySelector('#patch .tile:not([disabled])'), null, { timeout: 30000 });
const setOver = (page) => page.waitForFunction(() => /take the set|lose the set|Dead heat/.test(document.getElementById('headline').textContent), null, { timeout: 30000 });
const afterReveal = (page) => page.waitForFunction(() => !/take the set|lose the set|Dead heat/.test(document.getElementById('headline').textContent) || document.getElementById('end').classList.contains('on'), null, { timeout: 30000 });
const pick = async (page, first, second, lock = true) => {
  await page.click(`#patch .tile:nth-child(${first})`); await page.click(`#patch .tile:nth-child(${second})`);
  if (lock) await page.click('#lock');
};
const over = (page) => page.evaluate(() => document.getElementById('end').classList.contains('on'));
/** Both windows pick and lock every set until the match ends. Returns how many sets were played. */
async function playOut(a, b) {
  let sets = 0;
  for (;;) {
    await Promise.all([a, b].map((page) => page.waitForFunction(() => document.querySelector('#patch .tile:not([disabled])') || document.getElementById('end').classList.contains('on'), null, { timeout: 40000 })));
    if ((await over(a)) || (await over(b))) break;
    await pick(a, 1, 2); await pick(b, 3, 4);
    await Promise.all([setOver(a), setOver(b)]);
    await Promise.all([afterReveal(a), afterReveal(b)]);
    check(++sets <= 9, 'match did not end');
  }
  await Promise.all([on(a, 'end'), on(b, 'end')]);
  return sets;
}
const mine = (page) => page.evaluate(() => [...document.querySelectorAll('#patch .tile')].flatMap((tile, i) => (tile.classList.contains('mine') ? [i + 1] : [])));

try {
  // A code that names no room is refused with a message.
  const alice = await openWindow('/');
  await alice.fill('#codeIn', 'zzzz'); await alice.click('#joinForm button');
  await alice.waitForFunction(() => document.getElementById('home').classList.contains('on') && document.getElementById('homeError').textContent.length > 0);

  // Alice makes a room; Bob opens its link; a third window is turned away.
  await alice.click('label:has(#win5)'); await alice.click('#friend'); await on(alice, 'room');
  const code = await text(alice, 'roomCode');
  check(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(code), 'room code looks wrong: ' + code);
  check((await text(alice, 'roomLink')).endsWith('/r/' + code), 'room link does not end in the code');
  let bob = await openWindow('/r/' + code);
  await Promise.all([on(alice, 'match'), on(bob, 'match')]);
  const carol = await openWindow('/r/' + code);
  await on(carol, 'home'); check(/already has two players/.test(await text(carol, 'homeError')), 'third player was not turned away');
  await carol.context().close();

  // Set 1: Alice picks two tiles and never presses Lock. They still count when time runs out.
  await Promise.all([canPick(alice), canPick(bob)]);
  await pick(alice, 1, 2, false); await pick(bob, 3, 4);
  await Promise.all([setOver(alice), setOver(bob)]);
  check(String(await mine(alice)) === '1,2', 'unlocked picks were not kept: ' + (await mine(alice)));
  await Promise.all([afterReveal(alice), afterReveal(bob)]);

  // Set 2: Bob reloads the page in the middle of picking and carries on.
  let sets = 1, reloaded = false;
  while (!(await alice.evaluate(() => document.getElementById('end').classList.contains('on')))) {
    await Promise.all([alice, bob].map((page) => page.waitForFunction(() => document.querySelector('#patch .tile:not([disabled])') || document.getElementById('end').classList.contains('on'), null, { timeout: 30000 })));
    if (await alice.evaluate(() => document.getElementById('end').classList.contains('on'))) break;
    if (!reloaded) { await bob.reload(); await canPick(bob); check((await text(bob, 'meLine')) === 'set ' + (sets + 1), 'set number wrong after reload: ' + (await text(bob, 'meLine'))); reloaded = true; }
    await pick(alice, 1, 2); await pick(bob, 3, 4);
    await Promise.all([setOver(alice), setOver(bob)]);
    await Promise.all([afterReveal(alice), afterReveal(bob)]);
    check(++sets <= 9, 'match did not end');
  }
  await on(bob, 'end');
  const titles = [await text(alice, 'endTitle'), await text(bob, 'endTitle')].sort().join(' / ');
  check(titles === 'You lost / You won', 'end screens disagree: ' + titles);

  // Rematch needs both players; then one leaves and the other is told.
  await alice.click('#again'); await bob.waitForFunction(() => /wants a rematch/.test(document.getElementById('endNote').textContent));
  await bob.click('#again'); await Promise.all([on(alice, 'match'), on(bob, 'match')]);
  await bob.click('#quit'); await on(bob, 'home');
  await alice.waitForFunction(() => document.getElementById('themLine').textContent === 'lost connection');

  // Practice against the House runs with no server at all.
  await bob.click('#play'); await on(bob, 'match'); check((await text(bob, 'themName')) === 'the House', 'practice did not start');

  // Find a rival: two players waiting are matched, see each other's names, and play on the server.
  await alice.click('#quit'); await on(alice, 'home');
  await bob.click('#quit'); await on(bob, 'home');
  const [aliceName, bobName] = [await text(alice, 'myName'), await text(bob, 'myName')];
  await alice.click('#find'); await on(alice, 'search');
  await bob.click('#find');
  await Promise.all([on(alice, 'versus'), on(bob, 'versus')]);
  check((await text(alice, 'vsName')) === bobName && (await text(bob, 'vsName')) === aliceName, 'rival found shows the wrong names');
  await Promise.all([on(alice, 'match'), on(bob, 'match')]);
  check((await text(alice, 'themName')) === bobName && (await text(bob, 'themName')) === aliceName, 'the table shows the wrong rival');
  check(/^\/m\/[0-9a-f-]{36}$/.test(new URL(alice.url()).pathname), 'a ladder match should live at /m/<id>: ' + alice.url());
  const ladderSets = await playOut(alice, bob);
  const ladderTitles = [await text(alice, 'endTitle'), await text(bob, 'endTitle')].sort().join(' / ');
  check(ladderTitles === 'You lost / You won', 'ladder end screens disagree: ' + ladderTitles);
  check((await text(alice, 'again')) === 'Find another rival' && (await text(bob, 'again')) === 'Find another rival', 'the ladder end screen should offer another rival, not a rematch');

  // Cancel leaves the queue; a player alone in it is handed to the House.
  await bob.click('#homeBtn'); await on(bob, 'home');
  await bob.click('#find'); await on(bob, 'search');
  await bob.click('#cancel'); await on(bob, 'home');
  await alice.click('#again'); await on(alice, 'search');
  await alice.waitForFunction(() => document.getElementById('match').classList.contains('on') && document.getElementById('themName').textContent === 'the House', null, { timeout: 20000 });
  check(new URL(alice.url()).pathname === '/', 'a House match should not have a match address');

  // A guest is offered sign-in and can read the leaderboard.
  await bob.waitForFunction(() => !document.getElementById('signIn').hidden);
  check((await bob.isHidden('#signOut')) && /Sign in/.test(await text(bob, 'accountLine')), 'a guest should be offered sign-in');

  // Two signed-in players: the home screen shows their standing, and a rival match is ranked.
  const [dana, eric] = [await openWindow('/', randomUUID()), await openWindow('/', randomUUID())];
  for (const page of [dana, eric]) await page.waitForFunction(() => /Rating 1000/.test(document.getElementById('accountLine').textContent));
  check(!(await dana.isHidden('#signOut')) && (await dana.isHidden('#signIn')), 'a signed-in player should see Sign out, not Sign in');
  const [danaName, ericName] = [await text(dana, 'myName'), await text(eric, 'myName')];
  await dana.click('#find'); await on(dana, 'search');
  await eric.click('#find');
  await Promise.all([on(dana, 'versus'), on(eric, 'versus')]);
  check((await text(dana, 'vsName')) === ericName && /Rating 1000/.test(await text(dana, 'vsThemMeta')), "rival found should show the rival's saved name and rating: " + (await text(dana, 'vsThemMeta')));
  check(/^Ranked/.test(await text(dana, 'vsNote')) && /^Ranked/.test(await text(eric, 'vsNote')), 'two signed-in players should be told the match is ranked');
  await playOut(dana, eric);
  const danaWon = (await text(dana, 'endTitle')) === 'You won';
  const [winner, loser, winnerName, loserName] = danaWon ? [dana, eric, danaName, ericName] : [eric, dana, ericName, danaName];
  await winner.waitForFunction(() => /1000 to 1016/.test(document.getElementById('endRank').textContent), null, { timeout: 15000 });
  await loser.waitForFunction(() => /1000 to 984/.test(document.getElementById('endRank').textContent), null, { timeout: 15000 });
  check(/\+16/.test(await text(winner, 'endRank')) && /Streak 1/.test(await text(winner, 'endRank')), 'the winner should see +16 and a streak of 1: ' + (await text(winner, 'endRank')));

  // Back home the standing is up to date, and the leaderboard lists both, winner first.
  await winner.click('#homeBtn'); await on(winner, 'home');
  await winner.waitForFunction(() => /Rating 1016/.test(document.getElementById('accountLine').textContent));
  await winner.click('#boardBtn'); await on(winner, 'board');
  await winner.waitForFunction(() => document.querySelectorAll('#boardRows li').length >= 2);
  const names = await winner.evaluate(() => [...document.querySelectorAll('#boardRows li b')].map((b) => b.textContent));
  check(names.includes(winnerName) && names.includes(loserName) && names.indexOf(winnerName) < names.indexOf(loserName), 'the leaderboard should list the winner above the loser: ' + names.join(', '));
  check((await winner.evaluate(() => document.querySelector('#boardRows li.you b')?.textContent)) === winnerName, "the player's own row should be marked");
  await winner.click('label:has(input[name=board][value=rating])');
  await winner.waitForFunction(() => /1016/.test(document.querySelector('#boardRows li.you .score')?.textContent ?? ''));
  await winner.click('#boardHome'); await on(winner, 'home');

  // The guest's leaderboard shows the same list, with no row marked as theirs.
  await bob.click('#boardBtn'); await on(bob, 'board');
  await bob.waitForFunction(() => document.querySelectorAll('#boardRows li').length >= 2);
  check((await bob.evaluate(() => document.querySelectorAll('#boardRows li.you').length)) === 0, 'a guest has no row of their own');

  // Signing out goes back to being a guest.
  await loser.click('#homeBtn'); await on(loser, 'home');
  await loser.click('#signOut');
  await loser.waitForFunction(() => !document.getElementById('signIn').hidden && document.getElementById('signOut').hidden);

  check(pageErrors.length === 0, 'page errors: ' + pageErrors.join(' | '));
  console.log(`browser e2e passed: room ${code}, ${sets} sets, ${titles}; ladder ${ladderSets} sets, ${ladderTitles}; House when alone; ranked ${winnerName} 1016 beat ${loserName} 984`);
} finally {
  await browser.close();
}
