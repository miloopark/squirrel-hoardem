// The browser client. One set of match screens ("the table") is driven two ways:
// by the server over a socket in a friend room, or by the engine itself in practice.
import { DEFAULT_RULES, TILE_LETTERS, completePick, cryptoRng, dealSet, describeHand, housePlay, resolveSet, scorePick } from './engine.js';
import { MATCH_SERVER } from './config.js';

// The match server: the address in config.js, or the one this page came from when that is empty.
const SERVER = MATCH_SERVER || location.origin;

const $ = (id) => document.getElementById(id);
const NAMES = ['maple_knight', 'acornado', 'pinecone_pat', 'bushytail', 'hazel_nutter', 'oak_and_dagger', 'chestnut_chad', 'sir_scurry', 'walnut_wendy', 'the_stasher', 'twig_and_berry', 'nutmeg_nia'];
const anyOf = (list) => list[Math.floor(Math.random() * list.length)];

// Who you are, kept in this browser until accounts arrive.
const store = { pid: '', name: '', look: 0, window: 20, muted: false };
try { Object.assign(store, JSON.parse(localStorage.getItem('hoardem.v1') || '{}')); } catch (e) {}
if (!store.pid) {
  store.pid = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  store.name = anyOf(NAMES);
  store.look = Math.floor(Math.random() * 5);
}
const save = () => { try { localStorage.setItem('hoardem.v1', JSON.stringify(store)); } catch (e) {} };
save();

// ── Pixel art: every sprite is rows of characters, one per pixel ('.' is transparent) ──
const PAL = { o:'#3A2618', w:'#FFF6DE', r:'#E2443B', f:'#D9762B', l:'#F7D9A6', d:'#B8773F', D:'#8F5529', a:'#F4B23A', h:'#FFE08A', c:'#7A4A22' };
const GLYPH = {
  A:['.###.','#...#','#...#','#####','#...#','#...#','#...#'], B:['####.','#...#','#...#','####.','#...#','#...#','####.'],
  C:['.###.','#...#','#....','#....','#....','#...#','.###.'], D:['####.','#...#','#...#','#...#','#...#','#...#','####.'],
  E:['#####','#....','#....','####.','#....','#....','#####'], F:['#####','#....','#....','####.','#....','#....','#....'],
  G:['.###.','#...#','#....','#.###','#...#','#...#','.###.'], H:['#...#','#...#','#...#','#####','#...#','#...#','#...#'],
  I:['#####','..#..','..#..','..#..','..#..','..#..','#####'], J:['..###','...#.','...#.','...#.','...#.','#..#.','.##..'],
  K:['#...#','#..#.','#.#..','##...','#.#..','#..#.','#...#'], L:['#....','#....','#....','#....','#....','#....','#####'],
  M:['#...#','##.##','#.#.#','#.#.#','#...#','#...#','#...#'], N:['#...#','##..#','#.#.#','#..##','#...#','#...#','#...#'],
  O:['.###.','#...#','#...#','#...#','#...#','#...#','.###.'], P:['####.','#...#','#...#','####.','#....','#....','#....'],
  Q:['.###.','#...#','#...#','#...#','#.#.#','#..#.','.##.#'], R:['####.','#...#','#...#','####.','#.#..','#..#.','#...#'], "'":['.#','.#','#.'], S:['.####','#....','#....','.###.','....#','....#','####.'],
  T:['#####','..#..','..#..','..#..','..#..','..#..','..#..'], U:['#...#','#...#','#...#','#...#','#...#','#...#','.###.'],
  2:['.###.','#...#','....#','...#.','..#..','.#...','#####'], 3:['####.','....#','....#','.###.','....#','....#','####.'],
  4:['...#.','..##.','.#.#.','#..#.','#####','...#.','...#.'], 5:['#####','#....','####.','....#','....#','#...#','.###.'],
  6:['.###.','#....','#....','####.','#...#','#...#','.###.'], 7:['#####','....#','...#.','..#..','..#..','..#..','..#..'],
  8:['.###.','#...#','#...#','.###.','#...#','#...#','.###.'], 9:['.###.','#...#','#...#','.####','....#','....#','.###.'],
  10:['.#..###..','##.#...#.','.#.#...#.','.#.#...#.','.#.#...#.','.#.#...#.','.#..###..'],
};
const SUIT = [ // clubs, diamonds, hearts, spades
  ['..###..','..###..','###.###','#######','###.###','...#...','..###..'],
  ['...#...','..###..','.#####.','#######','.#####.','..###..','...#...'],
  ['.##.##.','#######','#######','#######','.#####.','..###..','...#...'],
  ['...#...','..###..','.#####.','#######','#######','...#...','..###..'],
];
const SQUIRREL = ['................','..ooo.....o.o...','.offfo...ofofo..','offfffo..offffo.','offfffo.offfofo.','offfffo.offffffo','.offffo.offfffo.','.offfo.offflfo..',
  '..offooffllo....','..offofffllo....','...ofoffflloo...','...ofofffllffo..','...ooffffllo....','....offffffo....','....offoofffo...','....oooo.oooo...'];
const ACORN = ['...oo...','..occo..','.occcco.','occcccco','oaaaaaao','oahaaaao','.oaaaao.','..oaao..','...oo...'];
const FUR = [{}, { f:'#8E949C', l:'#E9ECEF' }, { f:'#4A4038', l:'#B9A58C' }, { f:'#B5462A', l:'#FFE9C7' }, { f:'#C9A46A', l:'#FFF6DE' }];
const RANK_LABEL = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const CW = 15, CH = 20;

function put(ctx, rows, x, y, color) { ctx.fillStyle = color; rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') ctx.fillRect(x + i, y + j, 1, 1); }); }
function putSprite(ctx, rows, x, y, swap) { rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ch = row[i]; if (ch === '.') continue; ctx.fillStyle = (swap && swap[ch]) || PAL[ch]; ctx.fillRect(x + i, y + j, 1, 1); } }); }
function cardBody(ctx, fill) { ctx.clearRect(0, 0, CW, CH); ctx.fillStyle = PAL.o; ctx.fillRect(1, 0, CW - 2, CH); ctx.fillRect(0, 1, CW, CH - 2); ctx.fillStyle = fill; ctx.fillRect(1, 1, CW - 2, CH - 2); }
function drawCard(cv, card) { const ctx = cv.getContext('2d'), rank = card % 13, suit = (card / 13) | 0, ink = (suit === 1 || suit === 2) ? PAL.r : PAL.o; cardBody(ctx, PAL.w); put(ctx, GLYPH[RANK_LABEL[rank]], 2, 2, ink); put(ctx, SUIT[suit], 6, 11, ink); }
function drawMound(cv, letter) { const ctx = cv.getContext('2d'); cardBody(ctx, PAL.d); ctx.fillStyle = PAL.D; [[2,2],[11,3],[3,16],[12,15],[7,17],[2,9],[12,9]].forEach(([x, y]) => ctx.fillRect(x, y, 1, 1)); ctx.fillStyle = PAL.o; ctx.fillRect(3, 4, 9, 11); ctx.fillStyle = PAL.w; ctx.fillRect(4, 5, 7, 9); put(ctx, GLYPH[letter], 5, 6, PAL.o); }
function drawSlot(cv) { const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, CW, CH); ctx.fillStyle = 'rgba(58,38,24,.4)'; for (let i = 1; i < CW - 1; i += 2) { ctx.fillRect(i, 0, 1, 1); ctx.fillRect(i, CH - 1, 1, 1); } for (let j = 1; j < CH - 1; j += 2) { ctx.fillRect(0, j, 1, 1); ctx.fillRect(CW - 1, j, 1, 1); } }
function drawSquirrel(cv, fur) { const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, 16, 16); putSprite(ctx, SQUIRREL, 0, 0, FUR[fur || 0]); }
function cardCanvas(cls) { const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH; cv.className = cls || 'card'; return cv; }


// ── Sound: short square-wave blips, started from a tap ──
let audio = null;
function blip(freq, ms, when = 0, type = 'square', vol = 0.05) { if (store.muted || !audio) return; const t = audio.currentTime + when, o = audio.createOscillator(), g = audio.createGain(); o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + ms / 1000 + 0.02); }
const tune = (notes, step = 0.1) => notes.forEach((f, i) => blip(f, 140, i * step));
function wakeAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) {} }


// ── Screens ──
function show(id) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id)); }
function fitTiles() { // largest tile pixel that fits, snapped to whole device pixels so every art pixel is the same size
  const dpr = window.devicePixelRatio || 1, root = document.documentElement.style, m = $('match'), w = Math.min(innerWidth, 460) - 32 - 6, h = innerHeight - 250;
  let c = Math.max(2, Math.min(7, Math.floor(Math.min(w / 66, h / 106) * dpr) / dpr)); root.setProperty('--c', c + 'px');
  while (m.classList.contains('on') && m.scrollHeight > m.clientHeight + 1 && c > 2) { c = Math.round((c - 1 / dpr) * 1000) / 1000; root.setProperty('--c', c + 'px'); }
}
addEventListener('resize', fitTiles); fitTiles();


(function drawLogo() { // HOARD in birch, 'EM in acorn gold; each letter gets a one-pixel outline and a drop shadow
  const ctx = $('logo').getContext('2d'), marks = [['H', 1], ['O', 8], ['A', 15], ['R', 22], ['D', 29], ["'", 36], ['E', 40], ['M', 47]];
  marks.forEach(([ch, x]) => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 2; dy++) put(ctx, GLYPH[ch], x + dx, 1 + dy, PAL.o); });
  marks.forEach(([ch, x], i) => put(ctx, GLYPH[ch], x, 1, i >= 5 ? PAL.a : PAL.w)); })();
(function drawMeadow() { // a small repeating patch of grass tufts and two flowers, drawn once
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const ctx = cv.getContext('2d'); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.fillStyle = '#6FBF4B'; ctx.fillRect(0, 0, 64, 64);
  for (let n = 0; n < 12; n++) { const x = 2 + Math.floor(rnd() * 59), y = 3 + Math.floor(rnd() * 58); ctx.fillStyle = n % 3 ? '#5CAB3E' : '#86D05E'; ctx.fillRect(x, y, 1, 2); ctx.fillRect(x + 2, y, 1, 2); ctx.fillRect(x + 1, y + 1, 1, 1); }
  [[41, 22]].forEach(([x, y]) => { ctx.fillStyle = '#FFF6DE'; ctx.fillRect(x, y - 1, 1, 3); ctx.fillRect(x - 1, y, 3, 1); ctx.fillStyle = '#F4B23A'; ctx.fillRect(x, y, 1, 1); });
  document.body.style.backgroundImage = 'url(' + cv.toDataURL() + ')'; })();

// ── Home ──
/** Draws this player's name and squirrel wherever the home, waiting and end screens show them. */
function paintMe() { for (const id of ['mascot', 'searchSq', 'roomSq', 'endSq', 'runner']) drawSquirrel($(id), store.look); $('myName').textContent = store.name; }
paintMe();
$('win' + store.window).checked = true;
const paintMute = () => { $('mute').textContent = store.muted ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', store.muted); };
paintMute();
document.querySelectorAll('input[name=win]').forEach((radio) => radio.addEventListener('change', () => { store.window = +radio.value; save(); }));
$('mute').addEventListener('click', () => { store.muted = !store.muted; save(); paintMute(); wakeAudio(); blip(660, 60); });
const demoCards = [3, 15, 44, 35];
let demoUp = true;
demoCards.forEach((card) => { const cv = cardCanvas(); drawCard(cv, card); $('demo').appendChild(cv); });
setInterval(() => { if (!$('home').classList.contains('on')) return; demoUp = !demoUp; [...$('demo').children].forEach((cv, i) => setTimeout(() => (demoUp ? drawCard(cv, demoCards[i]) : drawMound(cv, TILE_LETTERS[i])), i * 90)); }, 2600);
function goHome(error = '') { stopTable(); leaveQueue(); refreshProfile(); if (location.pathname !== '/') history.replaceState(null, '', '/'); $('homeError').textContent = error; show('home'); }

// ── The table: the match screen, driven the same way by a friend room or by practice ──
const T = { tiles: [], sharedCv: [], picks: [], faceUp: false, picking: false, onLock: null, start: 0, end: 0, lastTick: -1, timers: [], rivalName: '' };
/** Two picked tiles are locked this long before the deadline, so the lock reaches the server in time. */
const LOCK_MARGIN_MS = 400;
const later = (fn, ms) => { const id = setTimeout(fn, ms); T.timers.push(id); return id; };
function stopTable() { T.timers.forEach(clearTimeout); T.timers = []; T.end = 0; T.picking = false; }
const say = (head, sub = '') => { $('headline').textContent = head; $('subline').textContent = sub; };
const keyed = (color, text) => '<i style="background:' + color + '"></i>' + text;
function pips(score) {
  for (const [el, n, who] of [[$('mePips'), score.me, 'You have'], [$('themPips'), score.rival, 'Rival has']]) {
    el.innerHTML = ''; el.setAttribute('aria-label', who + ' won ' + n + ' of 2 sets');
    for (let i = 0; i < 2; i++) { const cv = document.createElement('canvas'); cv.width = 8; cv.height = 9; const ctx = cv.getContext('2d'); if (i < n) putSprite(ctx, ACORN, 0, 0); else put(ctx, ACORN, 0, 0, 'rgba(58,38,24,.22)'); el.appendChild(cv); }
  }
}
function clock(endsAt) { T.start = Date.now(); T.end = endsAt; T.lastTick = -1; $('track').classList.remove('off'); }
(function frame() {
  if (T.end) {
    const t = Math.min(1, (Date.now() - T.start) / Math.max(1, T.end - T.start)), left = Math.max(0, Math.ceil((T.end - Date.now()) / 1000)), width = $('track').clientWidth - 66;
    $('run').style.width = Math.round(t * width + 16) + 'px'; $('runner').style.left = Math.round(t * width) + 'px';
    $('runner').style.top = (Math.floor(Date.now() / 140) % 2 ? -13 : -10) + 'px'; $('secs').textContent = left;
    if (left !== T.lastTick) { T.lastTick = left; if (left <= 3 && left > 0) blip(880, 40); }
  }
  requestAnimationFrame(frame);
})();
const cardLabel = (card) => ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'][card % 13] + ' of ' + ['clubs', 'diamonds', 'hearts', 'spades'][(card / 13) | 0];

function openTable(rival, score, setNo) {
  stopTable(); show('match'); T.rivalName = rival.name; T.faceUp = false; T.tiles = [];
  drawSquirrel($('themAv'), rival.look); drawSquirrel($('meAv'), store.look);
  $('themName').textContent = rival.name; $('themLine').textContent = ''; $('meLine').textContent = 'set ' + setNo; pips(score);
  $('stump').innerHTML = ''; $('patch').innerHTML = ''; $('track').classList.add('off');
  $('lock').disabled = true; $('lock').textContent = 'Pick 2 tiles'; $('lock').onclick = () => lockIn();
}
function buildStump(shared) { $('stump').innerHTML = ''; T.sharedCv = [0, 1, 2].map((i) => { const cv = cardCanvas(); if (shared) drawCard(cv, shared[i]); else drawSlot(cv); $('stump').appendChild(cv); return cv; }); }
/** grid: sixteen cards to show face up, or null to show sixteen buried tiles. */
function buildPatch(grid) {
  $('patch').innerHTML = ''; T.faceUp = !!grid;
  T.tiles = TILE_LETTERS.split('').map((letter, i) => {
    const tile = document.createElement('button'); tile.className = 'tile'; tile.disabled = true;
    const face = cardCanvas('face'); if (grid) drawCard(face, grid[i]); else drawMound(face, letter);
    const pin = document.createElement('canvas'); pin.width = 8; pin.height = 9; pin.className = 'pin'; putSprite(pin.getContext('2d'), ACORN, 0, 0);
    const tag = document.createElement('span'); tag.className = 'best'; tag.textContent = 'best';
    tile.append(face, pin, tag); tile.setAttribute('aria-label', grid ? cardLabel(grid[i]) : 'Tile ' + letter); tile.addEventListener('click', () => toggle(i)); $('patch').appendChild(tile); return tile;
  });
  fitTiles();
}
function showMemorize(grid, endsAt) {
  T.timers.forEach(clearTimeout); T.timers = []; T.picking = false;
  buildStump(null); buildPatch(grid); say('Memorize', 'Buried when the squirrel gets across.'); $('themLine').textContent = 'memorizing'; tune([659, 784], 0.08); clock(endsAt);
}
function showPick(shared, lockBy, onLock, youLocked, rivalLocked) {
  T.onLock = onLock; T.picks = []; clock(lockBy);
  const open = () => {
    T.picking = !youLocked; T.tiles.forEach((tile) => (tile.disabled = youLocked));
    $('themLine').textContent = rivalLocked ? 'locked in' : 'thinking';
    if (youLocked) { say('Locked in', 'Waiting on ' + T.rivalName + '.'); $('lock').textContent = 'Locked'; } else say('Dig up two', 'Best hand with the three on the stump.');
    if (!youLocked) later(() => { if (T.picking && T.picks.length === 2) lockIn(); }, Math.max(0, lockBy - Date.now() - LOCK_MARGIN_MS));
  };
  if (!T.faceUp) { buildStump(shared); buildPatch(null); open(); return; } // joined mid-set: nothing to bury
  say('Buried'); T.faceUp = false;
  T.tiles.forEach((tile, i) => later(() => { tile.classList.add('sink'); blip(140 - i * 3, 70, 0, 'triangle', 0.09);
    later(() => { drawMound(tile.firstChild, TILE_LETTERS[i]); tile.setAttribute('aria-label', 'Tile ' + TILE_LETTERS[i]); }, 150); later(() => tile.classList.remove('sink'), 340); }, i * 25));
  later(() => T.sharedCv.forEach((cv, i) => later(() => { drawCard(cv, shared[i]); blip(523 + i * 131, 80); }, i * 160)), 16 * 25 + 300);
  later(open, 16 * 25 + 300 + 3 * 160);
}
function toggle(i) {
  if (!T.picking) return; const at = T.picks.indexOf(i);
  if (at >= 0) { T.picks.splice(at, 1); blip(440, 50); } else { if (T.picks.length === 2) T.picks.shift(); T.picks.push(i); blip(660, 50); }
  T.tiles.forEach((tile, j) => { tile.classList.toggle('mine', T.picks.includes(j)); tile.setAttribute('aria-pressed', T.picks.includes(j)); });
  $('lock').disabled = T.picks.length !== 2;
  $('lock').textContent = T.picks.length === 2 ? 'Lock in ' + T.picks.map((p) => TILE_LETTERS[p]).sort().join(' + ') : T.picks.length ? 'Pick 1 more' : 'Pick 2 tiles';
}
function lockIn() {
  if (!T.picking || T.picks.length !== 2) return; T.picking = false;
  T.tiles.forEach((tile) => (tile.disabled = true)); $('lock').disabled = true; $('lock').textContent = 'Locked'; tune([523, 784], 0.07);
  say('Locked in', 'Waiting on ' + T.rivalName + '.'); T.onLock([...T.picks]);
}
function rivalLocked() { $('themLine').textContent = 'locked in'; blip(330, 60); }
/** r: { grid, shared, mine, theirs, hands: { me, rival }, winner: 'me' | 'rival' | null, reason, best, score: { me, rival }, next: { label, action } | null } */
function showResult(r) {
  T.timers.forEach(clearTimeout); T.timers = []; T.end = 0; T.picking = false; $('track').classList.add('off');
  if (T.tiles.length !== 16) { buildStump(r.shared); buildPatch(null); }
  T.sharedCv.forEach((cv, i) => drawCard(cv, r.shared[i]));
  T.tiles.forEach((tile, i) => later(() => { tile.disabled = true; tile.classList.add('rise');
    later(() => { drawCard(tile.firstChild, r.grid[i]); tile.setAttribute('aria-label', 'Tile ' + TILE_LETTERS[i] + ', ' + cardLabel(r.grid[i])); }, 140); later(() => tile.classList.remove('rise'), 300);
    tile.classList.toggle('mine', r.mine.includes(i)); tile.classList.toggle('theirs', r.theirs.includes(i)); tile.classList.toggle('top', r.best.includes(i)); }, i * 30));
  later(() => {
    T.faceUp = true; $('meLine').innerHTML = keyed('var(--acorn)', describeHand(r.hands.me)); $('themLine').innerHTML = keyed('var(--jay)', describeHand(r.hands.rival));
    const bestHand = scorePick({ grid: r.grid, shared: r.shared }, r.best), spot = r.best.map((p) => TILE_LETTERS[p]).join(' + ');
    const bestText = r.hands.me.score === bestHand.score ? 'You found the nuts.' : 'Best dig was ' + spot + ': ' + (describeHand(bestHand) === describeHand(r.hands.me) ? 'same hand, higher cards' : describeHand(bestHand)) + '.';
    const sub = r.reason === 'speed' ? 'Same hand. The faster lock takes it.' : bestText;
    if (r.winner === null) say('Dead heat', 'Same hand, same moment. Play it again.');
    else if (r.winner === 'me') { say('You take the set', sub); tune([523, 659, 784]); } else { say('You lose the set', sub); tune([392, 330]); }
    pips(r.score);
    if (r.next) { $('lock').disabled = false; $('lock').textContent = r.next.label; $('lock').onclick = r.next.action; $('lock').focus({ preventScroll: true }); }
    else { $('lock').disabled = true; $('lock').textContent = 'Next up soon'; }
  }, 16 * 30 + 420);
}
function showEnd(won, note, sets, again, rank = '') {
  stopTable(); $('endTitle').textContent = won ? 'You won' : 'You lost'; $('endNote').textContent = note; $('endSets').textContent = sets; $('endRank').textContent = rank;
  $('again').textContent = again.label; $('again').disabled = false; $('again').onclick = again.action; show('end');
  tune(won ? [523, 659, 784, 1047] : [392, 349, 294], 0.12); $('again').focus({ preventScroll: true });
}

// ── Practice: the House plays in this browser, using the same engine as the server ──
function practice(seconds = store.window) {
  wakeAudio(); leaveRoom(true); leaveQueue();
  const rules = { ...DEFAULT_RULES, memorizeMs: seconds * 1000 }, rng = cryptoRng(), level = { 5: 5, 10: 7, 20: 9 }[seconds];
  const rival = { name: 'the House', look: 1 + Math.floor(Math.random() * 4) };
  let score = { me: 0, rival: 0 }, setNo = 1;
  const playSet = () => {
    const deal = dealSet(rng), house = housePlay(deal, level, rules, rng);
    let mine = null, done = false;
    openTable(rival, score, setNo); showMemorize(deal.grid, Date.now() + rules.memorizeMs);
    later(() => {
      const opened = Date.now();
      const finish = () => {
        if (done) return; done = true;
        const me = mine ?? { pick: completePick([], rng), lockMs: rules.pickMs };
        const result = resolveSet(deal, { a: me, b: house }, rules);
        if (result.winner === 'a') score = { ...score, me: score.me + 1 }; else if (result.winner === 'b') score = { ...score, rival: score.rival + 1 };
        const over = score.me === 2 || score.rival === 2; if (result.winner) setNo += 1;
        showResult({ grid: deal.grid, shared: deal.shared, mine: me.pick, theirs: house.pick, hands: { me: result.hands.a, rival: result.hands.b }, winner: result.winner === null ? null : result.winner === 'a' ? 'me' : 'rival', reason: result.reason, best: result.best.pick, score,
          next: over ? { label: 'See result', action: () => showEnd(score.me === 2, score.me === 2 ? 'You out-remembered the House.' : 'The House remembered more this time.', 'Sets: ' + score.me + ' to ' + score.rival, { label: 'Play again', action: () => practice(seconds) }) } : { label: 'Next set', action: playSet } });
      };
      showPick(deal.shared, opened + rules.pickMs, (tiles) => { mine = { pick: tiles, lockMs: Date.now() - opened }; later(finish, Math.max(400, Math.min(1800, house.lockMs - mine.lockMs))); }, false, false);
      later(rivalLocked, house.lockMs); later(finish, rules.pickMs);
    }, rules.memorizeMs);
  };
  playSet();
}
$('play').addEventListener('click', () => practice());

// ── Account: signing in is optional. `me` is the saved profile of a signed-in player, or null for a guest ──
let account = null, me = null;
function paintAccount(problem = '') {
  $('signIn').hidden = !account || Boolean(me); $('signOut').hidden = !me;
  $('accountLine').textContent = problem || (!account ? '' : me ? 'Rating ' + me.rating + '. Streak ' + me.streak + ', best ' + me.best_streak + '.' : 'Sign in to save your streak and get on the leaderboard.');
}
/** Asks who is signed in and what their standing is now. A signed-in player plays under their saved name and squirrel. */
async function refreshProfile() {
  if (!account) return;
  try {
    me = (await account.token()) ? await account.loadProfile(store.name, store.look) : null;
  } catch (e) { me = null; return paintAccount('Your profile could not be loaded. You can still play as a guest.'); }
  if (me) { store.name = me.handle; store.look = me.look; save(); paintMe(); }
  paintAccount();
}
$('signIn').addEventListener('click', async () => { $('signIn').disabled = true; try { await account.signIn(); } catch (e) { $('signIn').disabled = false; paintAccount('Sign-in could not start. Try again.'); } });
$('signOut').addEventListener('click', async () => { try { await account.signOut(); } catch (e) {} await refreshProfile(); });
import('./account.js').then((module) => { account = module; account.onChange(refreshProfile); return refreshProfile(); }).catch(() => paintAccount());

// ── Leaderboard: anyone can read it ──
async function showBoard() {
  stopTable(); show('board');
  const kind = document.querySelector('input[name=board]:checked').value;
  $('boardNote').textContent = 'Loading.'; $('boardRows').replaceChildren();
  let rows;
  try { rows = await (account ?? await import('./account.js')).leaderboard(kind); } catch (e) { $('boardNote').textContent = 'The leaderboard could not be loaded. Try again in a moment.'; return; }
  if (!$('board').classList.contains('on') || document.querySelector('input[name=board]:checked').value !== kind) return; // moved on meanwhile
  $('boardNote').textContent = rows.length ? (me ? '' : 'Sign in and win a rival match to get on here.') : 'Nobody is on the ladder yet. Sign in and win a rival match to be first.';
  $('boardRows').replaceChildren(...rows.map((row) => {
    const item = document.createElement('li'); item.className = 'box' + (me && row.handle === me.handle ? ' you' : '');
    const place = document.createElement('span'); place.className = 'place'; place.textContent = row.rank;
    const face = document.createElement('canvas'); face.width = 16; face.height = 16; face.setAttribute('aria-hidden', 'true'); drawSquirrel(face, row.look);
    const name = document.createElement('b'); name.textContent = row.handle;
    const score = document.createElement('span'); score.className = 'score';
    const main = document.createElement('span'), side = document.createElement('span'); side.className = 'small';
    main.textContent = kind !== 'streak' ? row.rating : row.best_streak > 0 ? row.best_streak + ' in a row' : 'no streak yet';
    side.textContent = kind === 'streak' ? 'rating ' + row.rating : row.wins + ' of ' + row.matches + ' won';
    score.append(main, side); item.append(place, face, name, score); return item;
  }));
}
$('boardBtn').addEventListener('click', showBoard);
$('boardHome').addEventListener('click', () => goHome());
document.querySelectorAll('input[name=board]').forEach((radio) => radio.addEventListener('change', showBoard));

// ── Find a rival: the queue pairs two waiting players and names their match ──
const VERSUS_MS = 1800, LADDER_SECONDS = 20;
let queue = null, finding = 0; // finding counts searches, so one that was cancelled while starting up can tell
function leaveQueue() { finding += 1; if (!queue) return; const ws = queue; queue = null; try { ws.send(JSON.stringify({ t: 'queue.leave' })); } catch (e) {} try { ws.close(); } catch (e) {} }
function showVersus(rival, ranked) {
  $('vsNote').textContent = ranked ? 'Ranked match. It counts for the leaderboard.' : me ? 'Casual match. Your rival is a guest, so it does not count.' : 'Casual match. Sign in to play for the leaderboard.';
  drawSquirrel($('vsThem'), rival.look); drawSquirrel($('vsMe'), store.look);
  $('vsName').textContent = rival.name; $('vsThemMeta').textContent = rival.rating === undefined ? 'Guest' : 'Rating ' + rival.rating + ', streak ' + rival.streak;
  $('vsMeMeta').textContent = me ? store.name + ', rating ' + me.rating : store.name;
  show('versus'); tune([523, 659, 784], 0.09);
}
async function findRival(note = '') {
  wakeAudio(); leaveRoom(true); leaveQueue(); stopTable();
  const search = finding;
  if (location.pathname !== '/') history.replaceState(null, '', '/');
  document.querySelector('#search h2').textContent = 'Finding a rival';
  $('searchNote').textContent = note || 'Looking for anyone who is digging right now.';
  $('cancel').onclick = () => goHome();
  show('search');
  // A signed-in player's token goes to the queue in its first message, never in the address.
  let token = null;
  try { token = account ? await account.token() : null; } catch (e) {}
  if (search !== finding) return; // cancelled while the token was being fetched
  const ws = new WebSocket(SERVER.replace(/^http/, 'ws') + '/api/queue/ws?pid=' + store.pid + '&name=' + encodeURIComponent(store.name) + '&look=' + store.look);
  queue = ws;
  ws.addEventListener('open', () => { if (queue === ws) ws.send(JSON.stringify(token ? { t: 'queue.join', token } : { t: 'queue.join' })); });
  ws.addEventListener('message', (event) => {
    if (queue !== ws) return;
    const m = JSON.parse(event.data);
    queue = null; // every message from the queue is its last word
    if (m.t === 'match.found') { showVersus(m.rival, m.ranked); enterRoom(m.matchId, 0, true); }
    else if (m.t === 'queue.denied' && m.reason === 'signin') { Promise.resolve(account && account.signOut()).catch(() => {}).then(() => goHome('Your sign-in has run out. Sign in again, or play as a guest.')); }
    else if (m.t === 'queue.denied') goHome('Your sign-in could not be checked just now. Try again in a moment.');
    else if (m.t === 'queue.empty') { $('searchNote').textContent = 'Nobody else is digging right now. The House sits in: practice, no points.'; later(() => practice(LADDER_SECONDS), 2400); }
    else goHome(m.t === 'room.closed' ? 'Find a rival is open in another tab.' : 'The queue sent something unexpected. Try again.');
  });
  ws.addEventListener('close', () => { if (queue === ws) { queue = null; goHome('Could not reach the match server. Try again.'); } });
}
$('find').addEventListener('click', () => findRival());

// ── Rooms: the server deals, times and scores; this only draws what it sends ──
let net = null;
const validCode = (text) => { const code = String(text).trim().toUpperCase(); return /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(code) ? code : null; };
function leaveRoom(quiet) { if (!net) return; const { ws } = net; net = null; try { ws.close(); } catch (e) {} if (!quiet) goHome(); }
async function makeRoom() {
  wakeAudio(); $('homeError').textContent = ''; $('friend').disabled = true;
  try {
    const made = await fetch(SERVER + '/api/rooms', { method: 'POST', body: JSON.stringify({ memorizeMs: store.window * 1000 }) });
    if (!made.ok) throw new Error('no room');
    enterRoom((await made.json()).code);
  } catch (e) { $('homeError').textContent = 'Could not make a room. Check your connection and try again.'; }
  $('friend').disabled = false;
}
/** Connects to a friend room (by its code) or, with ladder true, to the match the queue made (by its id). */
function enterRoom(code, retries = 0, ladder = false) {
  stopTable(); leaveQueue(); history.replaceState(null, '', (ladder ? '/m/' : '/r/') + code);
  const ws = new WebSocket(SERVER.replace(/^http/, 'ws') + '/api/' + (ladder ? 'matches/' : 'rooms/') + code + '/ws?pid=' + store.pid + '&name=' + encodeURIComponent(store.name) + '&look=' + store.look);
  // Fresh from the queue, the rival-found screen stays up for a moment before the table takes over.
  const fromQueue = ladder && $('versus').classList.contains('on');
  net = { ws, code, ladder, seat: null, rival: null, score: { a: 0, b: 0 }, set: 1, offset: 0, opened: false, retries, started: false, over: false, holdUntil: fromQueue ? Date.now() + VERSUS_MS : 0 };
  if (!fromQueue) { show('search'); document.querySelector('#search h2').textContent = ladder ? 'Rejoining your match' : 'Joining room ' + code; $('searchNote').textContent = ''; $('cancel').onclick = () => leaveRoom(); }
  ws.addEventListener('open', () => { if (net && net.ws === ws) { net.opened = true; net.retries = 0; } });
  ws.addEventListener('message', (event) => {
    if (!net || net.ws !== ws) return;
    const message = JSON.parse(event.data), wait = net.holdUntil - Date.now();
    net.offset = message.now - Date.now(); // measured on arrival, not when a held message is finally shown
    if (wait > 0) setTimeout(() => { if (net && net.ws === ws) onServer(message); }, wait); else onServer(message);
  });
  ws.addEventListener('close', () => {
    if (!net || net.ws !== ws || net.over) return; // we left on purpose, a newer socket took over, or the match is finished
    if (!net.opened) { net = null; goHome(ladder ? 'That match is over.' : 'No room with the code ' + code + '. Check the letters or ask for a new one.'); }
    else if (net.retries < 5) { $('themLine').textContent = 'reconnecting'; const again = net.retries + 1; setTimeout(() => { if (net && net.ws === ws) enterRoom(code, again, ladder); }, 800 * again); }
    else { net = null; goHome('Lost the connection to the ' + (ladder ? 'match.' : 'room.')); }
  });
}
const mySide = (pair) => ({ me: pair[net.seat], rival: pair[net.seat === 'a' ? 'b' : 'a'] });
function onServer(m) {
  const local = (serverTime) => serverTime - net.offset, rival = net.rival ?? { name: 'your friend', look: 1 };
  if (m.t === 'room.joined') {
    net.seat = m.seat; net.rival = m.rival; net.score = m.score;
    if (!m.rival) { $('roomCode').textContent = m.code; $('roomLink').textContent = location.origin + '/r/' + m.code; $('copyLink').textContent = 'Copy link'; show('room'); }
    else { openTable(m.rival, mySide(m.score), net.set); if (!m.rivalConnected) say('Waiting for ' + m.rival.name, 'They are not connected right now.'); }
  } else if (m.t === 'room.rival') {
    if (m.rival) net.rival = m.rival;
    if ($('room').classList.contains('on') && m.rival) openTable(m.rival, mySide(net.score), net.set);
    else if ($('match').classList.contains('on')) $('themLine').textContent = m.connected ? 'back' : 'lost connection';
    else if ($('end').classList.contains('on')) $('endNote').textContent = rival.name + (m.connected ? ' is back in the room.' : ' left the room.');
  } else if (m.t === 'set.countdown') {
    net.started = true; net.set = m.set; openTable(rival, mySide(net.score), m.set); say('Get ready', 'Set ' + m.set + ' starts in a moment.'); clock(local(m.startsAt)); tune([392, 523]);
  } else if (m.t === 'set.memorize') {
    if (!$('match').classList.contains('on')) openTable(rival, mySide(net.score), m.set);
    net.set = m.set; $('meLine').textContent = 'set ' + m.set;
    showMemorize(m.grid, local(m.hideAt));
  } else if (m.t === 'set.pick') {
    if (!$('match').classList.contains('on')) openTable(rival, mySide(net.score), m.set);
    net.set = m.set; $('meLine').textContent = 'set ' + m.set;
    showPick(m.shared, local(m.lockBy), (tiles) => net && net.ws.send(JSON.stringify({ t: 'pick.lock', set: m.set, tiles })), m.youLocked, m.rivalLocked);
  } else if (m.t === 'set.rivalLocked') rivalLocked();
  else if (m.t === 'set.result') {
    if (!$('match').classList.contains('on')) openTable(rival, mySide(m.score), m.set);
    net.score = m.score; const picks = mySide(m.picks);
    showResult({ grid: m.grid, shared: m.shared, mine: picks.me, theirs: picks.rival, hands: mySide(m.hands), winner: m.winner === null ? null : m.winner === net.seat ? 'me' : 'rival', reason: m.reason, best: m.best, score: mySide(m.score), next: null });
  } else if (m.t === 'match.end') {
    const won = m.winner === net.seat, score = mySide(net.score);
    const note = m.forfeit ? (won ? rival.name + ' left the match.' : 'You were away for a whole set.') : won ? 'You out-remembered ' + rival.name + '.' : rival.name + ' remembered more this time.';
    const again = net.ladder
      ? { label: 'Find another rival', action: () => findRival() }
      : { label: 'Rematch', action: () => { net && net.ws.send(JSON.stringify({ t: 'rematch' })); $('again').disabled = true; $('again').textContent = 'Waiting for ' + rival.name; } };
    const rank = m.ranked ? 'Saving your result.' : !net.ladder ? '' : me ? 'Casual match. It did not count.' : 'Sign in to make your matches count.';
    showEnd(won, note, 'Sets: ' + score.me + ' to ' + score.rival, again, rank);
    net.score = { a: 0, b: 0 }; net.over = net.ladder;
  } else if (m.t === 'match.recorded') {
    const gain = m.rating.after - m.rating.before;
    $('endRank').textContent = 'Rating ' + m.rating.before + ' to ' + m.rating.after + ' (' + (gain >= 0 ? '+' : '') + gain + '). Streak ' + m.streak.after + '.';
    refreshProfile();
  } else if (m.t === 'match.unrecorded') {
    $('endRank').textContent = 'This result could not be saved. Your rating is unchanged.';
  } else if (m.t === 'room.rematch') {
    if (m.by !== net.seat && !$('again').disabled) $('endNote').textContent = rival.name + ' wants a rematch.';
  } else if (m.t === 'room.closed') {
    const { ladder, started, over } = net;
    net = null;
    if (ladder && over) return; // a finished ladder match closes by itself; stay on the result
    if (ladder && m.reason === 'expired' && !started) return findRival('Your rival did not show up. Looking again.');
    const room = ladder ? 'match' : 'room';
    goHome({ full: ladder ? 'That match belongs to two other players.' : 'That room already has two players.', expired: 'That ' + room + ' has closed.', replaced: 'This ' + room + ' is open in another tab.' }[m.reason]);
  }
}
$('friend').addEventListener('click', makeRoom);
$('joinForm').addEventListener('submit', (event) => { event.preventDefault(); wakeAudio(); const code = validCode($('codeIn').value); if (code) enterRoom(code); else $('homeError').textContent = 'A room code is 4 letters, like KNRT.'; });
$('copyLink').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('roomLink').textContent); $('copyLink').textContent = 'Copied'; } catch (e) { $('copyLink').textContent = 'Copy it by hand'; } });
$('leaveRoom').addEventListener('click', () => leaveRoom());
$('quit').addEventListener('click', () => { if (net) leaveRoom(); else goHome(); });
$('homeBtn').addEventListener('click', () => { if (net) leaveRoom(); else goHome(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && net && !net.over && net.ws.readyState > 1) enterRoom(net.code, 0, net.ladder); });

// A link like /r/KNRT goes straight to that room; /m/<id> goes back to a ladder match after a reload.
const linked = /^\/r\/([^/]+)\/?$/.exec(location.pathname), ladderLink = /^\/m\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/.exec(location.pathname);
if (linked) { const code = validCode(linked[1]); if (code) enterRoom(code); else goHome('That link does not hold a room code.'); }
else if (ladderLink) enterRoom(ladderLink[1], 0, true);
else if (location.pathname !== '/') goHome();
