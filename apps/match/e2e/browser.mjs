// Plays a friend-room match in two real browser windows against a running Worker.
//   npm run dev -- --var TIME_SCALE:0.5     (in one terminal)
//   npm run e2e:browser                     (in another)
// Needs Google Chrome installed. BASE_URL and CHROME_PATH override the defaults.
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8787';
const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' };
const browser = await chromium.launch({ ...launch, args: ['--no-sandbox'] });
const pageErrors = [];
const check = (ok, what) => { if (!ok) throw new Error(what); };

async function openWindow(path) {
  const context = await browser.newContext({ viewport: { width: 390, height: 720 } });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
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
  check(pageErrors.length === 0, 'page errors: ' + pageErrors.join(' | '));
  console.log(`browser e2e passed: room ${code}, ${sets} sets, ${titles}`);
} finally {
  await browser.close();
}
