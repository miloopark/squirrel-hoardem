// Draws the pictures that are not drawn in the browser: the picture a shared link shows
// (og.png) and the site's icons. Everything is pixel art built from the game's own sprites.
//   npm run art -w @hoardem/match
// The output is committed in public/. Run this again after changing anything here.
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

// ── The game's sprites and colours, copied from public/app.js (a test fails if they drift) ──
export const PAL = { o: '#3A2618', w: '#FFF6DE', r: '#E2443B', f: '#D9762B', l: '#F7D9A6', d: '#B8773F', D: '#8F5529', a: '#F4B23A', h: '#FFE08A', c: '#7A4A22' };
const MEADOW = '#6FBF4B';
const TUFT_DARK = '#5CAB3E';
const TUFT_LIGHT = '#86D05E';
const PINE = '#2E6B3A';

const GLYPH = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'], B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'], D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'], F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'], H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'], J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'], L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'], N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'], R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'], T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], "'": ['.#', '.#', '#.'],
  7: ['#####', '....#', '...#.', '..#..', '..#..', '..#..', '..#..'],
  10: ['.#..###..', '##.#...#.', '.#.#...#.', '.#.#...#.', '.#.#...#.', '.#.#...#.', '.#..###..'],
  // Not in the game, which never spells these out: drawn here in the same five-by-seven hand.
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'], Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
};
const SUIT = [ // clubs, diamonds, hearts, spades
  ['..###..', '..###..', '###.###', '#######', '###.###', '...#...', '..###..'],
  ['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
  ['.##.##.', '#######', '#######', '#######', '.#####.', '..###..', '...#...'],
  ['...#...', '..###..', '.#####.', '#######', '#######', '...#...', '..###..'],
];
export const SQUIRREL = ['................', '..ooo.....o.o...', '.offfo...ofofo..', 'offfffo..offffo.', 'offfffo.offfofo.', 'offfffo.offffffo', '.offffo.offfffo.', '.offfo.offflfo..',
  '..offooffllo....', '..offofffllo....', '...ofoffflloo...', '...ofofffllffo..', '...ooffffllo....', '....offffffo....', '....offoofffo...', '....oooo.oooo...'];
export const ACORN = ['...oo...', '..occo..', '.occcco.', 'occcccco', 'oaaaaaao', 'oahaaaao', '.oaaaao.', '..oaao..', '...oo...'];
const RANK_LABEL = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const TILE_LETTERS = 'ABCDEFGHIJKLMNOP';
const CW = 15;
const CH = 20;

// ── A tiny canvas: a grid of pixels, each one a solid colour or see-through ──
class Canvas {
  constructor(width, height, fill) {
    this.width = width;
    this.height = height;
    this.rgba = new Uint8Array(width * height * 4);
    if (fill) this.rect(0, 0, width, height, fill);
  }

  rect(x, y, w, h, colour) {
    const r = parseInt(colour.slice(1, 3), 16), g = parseInt(colour.slice(3, 5), 16), b = parseInt(colour.slice(5, 7), 16);
    for (let j = Math.max(0, y); j < Math.min(this.height, y + h); j++)
      for (let i = Math.max(0, x); i < Math.min(this.width, x + w); i++) this.rgba.set([r, g, b, 255], (j * this.width + i) * 4);
  }

  /** Rows of characters, one per pixel: '.' is skipped, anything else is drawn in `colour`. */
  rows(rows, x, y, colour, k = 1) {
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') this.rect(x + i * k, y + j * k, k, k, colour); });
  }

  /** Rows of characters, each naming its own colour in PAL (or in `swap`). */
  sprite(rows, x, y, k = 1, swap = {}) {
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') this.rect(x + i * k, y + j * k, k, k, swap[row[i]] ?? PAL[row[i]]); });
  }

  /** Stamps another canvas onto this one, each of its pixels k wide. See-through pixels are skipped. */
  stamp(other, x, y, k = 1) {
    for (let j = 0; j < other.height; j++)
      for (let i = 0; i < other.width; i++) {
        const at = (j * other.width + i) * 4;
        if (other.rgba[at + 3]) this.rect(x + i * k, y + j * k, k, k, '#' + [0, 1, 2].map((c) => other.rgba[at + c].toString(16).padStart(2, '0')).join(''));
      }
  }

  scaled(k) {
    const out = new Canvas(this.width * k, this.height * k);
    out.stamp(this, 0, 0, k);
    return out;
  }
}

// ── Pieces, drawn the way the game draws them ──
function cardBody(fill) {
  const c = new Canvas(CW, CH);
  c.rect(1, 0, CW - 2, CH, PAL.o);
  c.rect(0, 1, CW, CH - 2, PAL.o);
  c.rect(1, 1, CW - 2, CH - 2, fill);
  return c;
}

/** A face-up card. `card` counts 0 to 51: clubs, diamonds, hearts, spades, each from 2 up to ace. */
function card(card) {
  const rank = card % 13, suit = Math.floor(card / 13), ink = suit === 1 || suit === 2 ? PAL.r : PAL.o;
  const c = cardBody(PAL.w);
  c.rows(GLYPH[RANK_LABEL[rank]], 2, 2, ink);
  c.rows(SUIT[suit], 6, 11, ink);
  return c;
}

/** A buried card: a mound of dirt with its letter on a marker. */
function mound(letter) {
  const c = cardBody(PAL.d);
  for (const [x, y] of [[2, 2], [11, 3], [3, 16], [12, 15], [7, 17], [2, 9], [12, 9]]) c.rect(x, y, 1, 1, PAL.D);
  c.rect(3, 4, 9, 11, PAL.o);
  c.rect(4, 5, 7, 9, PAL.w);
  c.rows(GLYPH[letter], 5, 6, PAL.o);
  return c;
}

/** Grass with tufts and a few flowers, as on the game's background but without the repeat. */
function meadow(width, height, flowers) {
  const c = new Canvas(width, height, MEADOW);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tufts = Math.round((12 * width * height) / 4096);
  for (let n = 0; n < tufts; n++) {
    const x = 2 + Math.floor(rnd() * (width - 5)), y = 3 + Math.floor(rnd() * (height - 6)), colour = n % 3 ? TUFT_DARK : TUFT_LIGHT;
    c.rect(x, y, 1, 2, colour);
    c.rect(x + 2, y, 1, 2, colour);
    c.rect(x + 1, y + 1, 1, 1, colour);
  }
  for (const [x, y] of flowers) {
    c.rect(x, y - 1, 1, 3, PAL.w);
    c.rect(x - 1, y, 3, 1, PAL.w);
    c.rect(x, y, 1, 1, PAL.a);
  }
  return c;
}

/** The game's panel: a cream box with a one-pixel outline, its corners missing, and a lip underneath. */
function box(c, x, y, w, h, lip = PINE) {
  c.rect(x, y - 1, w, 1, PAL.o);
  c.rect(x, y + h, w, 1, PAL.o);
  c.rect(x - 1, y, 1, h, PAL.o);
  c.rect(x + w, y, 1, h, PAL.o);
  c.rect(x, y + h + 1, w, 1, lip);
  c.rect(x, y, w, h, PAL.w);
}

/** Where each letter of a line starts, and how wide the line is, in glyph pixels. */
function layout(text, gap) {
  const starts = [];
  let x = 0;
  for (const ch of text) {
    starts.push(x);
    x += ch === ' ' ? 3 : GLYPH[ch][0].length + gap;
  }
  return { starts, width: x - gap };
}

/** A line in the style of the game's wordmark: every letter outlined, with a drop shadow. */
function wordmark(c, text, x, y, k, colourOf) {
  const { starts } = layout(text, 2);
  [...text].forEach((ch, i) => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 2; dy++) c.rows(GLYPH[ch], x + (starts[i] + dx) * k, y + dy * k, PAL.o, k); });
  [...text].forEach((ch, i) => c.rows(GLYPH[ch], x + starts[i] * k, y, colourOf(i), k));
}

/** Plain small lettering. */
function lettering(c, text, x, y, colour) {
  const { starts } = layout(text, 1);
  [...text].forEach((ch, i) => { if (ch !== ' ') c.rows(GLYPH[ch], x + starts[i], y, colour); });
}

// ── The pictures ──

/**
 * What a shared link shows: 1200 by 630, drawn on a 240 by 126 grid and enlarged five times.
 * Left: the name, what the game is, the squirrel with a card and an acorn.
 * Right: the sixteen tiles caught halfway through being buried.
 */
export function shareImage() {
  const c = meadow(240, 126, [[136, 12], [8, 66], [139, 118], [232, 9], [233, 119], [120, 84]]);

  wordmark(c, 'SQUIRREL', 18, 8, 2, () => PAL.w);
  wordmark(c, "HOARD'EM", 18, 31, 2, (i) => (i >= 5 ? PAL.a : PAL.w));

  const line = '1V1 MEMORY POKER';
  box(c, 17, 54, layout(line, 1).width + 8, 13);
  lettering(c, line, 21, 57, PAL.o);

  c.sprite(SQUIRREL, 16, 72, 3);
  c.stamp(card(38), 70, 80, 2); // the ace of hearts
  c.sprite(ACORN, 106, 102, 2);

  box(c, 150, 16, 74, 94);
  const faceUp = { 10: 51, 11: 37, 12: 21, 13: 10, 14: 31, 15: 48 }; // A♠ K♥ 10♦ Q♣ 7♥ J♠ are still showing
  for (let i = 0; i < 16; i++) c.stamp(i in faceUp ? card(faceUp[i]) : mound(TILE_LETTERS[i]), 154 + (i % 4) * 17, 20 + Math.floor(i / 4) * 22);

  return c.scaled(5);
}

/** The icon for a phone's home screen: the squirrel on plain grass, filling the square. */
export function appIcon(size = 180) {
  const c = new Canvas(20, 20, MEADOW);
  c.sprite(SQUIRREL, 2, 2);
  return c.scaled(size / 20);
}

/** The icon for a browser tab: the squirrel alone on a see-through square. */
export function tabIcon(size = 96) {
  const c = new Canvas(16, 16);
  c.sprite(SQUIRREL, 0, 0);
  return c.scaled(size / 16);
}

/** The tab icon as a drawing, so it stays sharp at any size. */
export function faviconSvg() {
  const rects = [];
  SQUIRREL.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      let end = x + 1;
      while (end < row.length && row[end] === row[x]) end++;
      if (row[x] !== '.') rects.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${PAL[row[x]]}"/>`);
      x = end;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">${rects.join('')}</svg>\n`;
}

// ── File formats ──
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, body) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  out.set(body, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
}

/** A PNG file: eight bits each of red, green, blue and alpha, every row stored unfiltered. */
export function encodePng({ width, height, rgba }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) rows.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** An .ico file holding one picture, itself a PNG, for the browsers that only look for /favicon.ico. */
export function encodeIco(png, size) {
  const header = Buffer.alloc(22);
  header.set([0, 0, 1, 0, 1, 0, size, size, 0, 0, 1, 0, 32, 0], 0);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, png]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const to = fileURLToPath(new URL('../public/', import.meta.url));
  const files = {
    'og.png': encodePng(shareImage()),
    'apple-touch-icon.png': encodePng(appIcon(180)),
    'favicon-96.png': encodePng(tabIcon(96)),
    'favicon.ico': encodeIco(encodePng(tabIcon(32)), 32),
    'favicon.svg': faviconSvg(),
  };
  for (const [name, bytes] of Object.entries(files)) {
    writeFileSync(to + name, bytes);
    console.log(`${name}  ${bytes.length} bytes`);
  }
}
