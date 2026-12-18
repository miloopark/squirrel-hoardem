import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ACORN, PAL, SQUIRREL, appIcon, faviconSvg, shareImage, tabIcon } from '../build-art.mjs';

const PUBLIC = fileURLToPath(new URL('../../public/', import.meta.url));
const SITE = 'https://www.squirrelhoardem.com';
const page = readFileSync(PUBLIC + 'index.html', 'utf8');
const head = page.slice(0, page.indexOf('</head>'));

/** The content of a <meta> tag in the head, found by its property or name. */
const meta = (key: string) => head.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`))?.[1];
/** The href of a <link> tag in the head, found by its rel and, if given, its type. */
const link = (rel: string, type?: string) =>
  [...head.matchAll(/<link ([^>]*)>/g)].map((m) => m[1]!).find((tag) => tag.includes(`rel="${rel}"`) && (!type || tag.includes(`type="${type}"`)))?.match(/href="([^"]*)"/)?.[1];

interface Picture {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** Reads back a PNG the art script wrote: its size and its pixels, four bytes each. */
function readPng(bytes: Uint8Array): Picture {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  let width = 0;
  let height = 0;
  const data: Uint8Array[] = [];
  for (let at = 8; at < bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      expect([body[8], body[9]]).toEqual([8, 6]); // eight bits a channel, red green blue alpha
    }
    if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const packed = new Uint8Array(data.reduce((sum, part) => sum + part.length, 0));
  data.reduce((at, part) => (packed.set(part, at), at + part.length), 0);
  const rows = inflateSync(packed);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    expect(rows[y * (width * 4 + 1)]).toBe(0); // the script writes every row unfiltered
    rgba.set(rows.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4);
  }
  return { width, height, rgba };
}

const file = (name: string) => new Uint8Array(readFileSync(PUBLIC + name));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

describe('what a shared link shows', () => {
  it('names the game and says what it is', () => {
    expect(meta('og:title')).toBe("Squirrel Hoard'em");
    expect(meta('og:site_name')).toBe("Squirrel Hoard'em");
    expect(meta('og:type')).toBe('website');
    const about = meta('og:description') ?? '';
    expect(about.length).toBeGreaterThanOrEqual(50);
    expect(about.length).toBeLessThanOrEqual(160);
    expect(meta('description')).toBe(about);
  });

  it('points at the picture by its full address, with its size', () => {
    expect(meta('og:image')).toBe(SITE + '/og.png');
    expect(meta('og:image:type')).toBe('image/png');
    expect(meta('og:image:width')).toBe('1200');
    expect(meta('og:image:height')).toBe('630');
    expect((meta('og:image:alt') ?? '').length).toBeGreaterThan(20);
    expect(meta('twitter:card')).toBe('summary_large_image');
    expect(meta('twitter:image')).toBe(SITE + '/og.png');
  });

  it('does not name one address for every page, so a shared room link still opens that room', () => {
    expect(meta('og:url')).toBeUndefined();
    expect(link('canonical')).toBeUndefined();
  });

  it('gives browser tabs and phone home screens an icon', () => {
    expect(link('icon', 'image/svg+xml')).toBe('/favicon.svg');
    expect(link('icon', 'image/png')).toBe('/favicon-96.png');
    expect(link('apple-touch-icon')).toBe('/apple-touch-icon.png');
  });
});

describe('the pictures', () => {
  it('has a share picture of 1200 by 630 that chat apps will accept', () => {
    const picture = readPng(file('og.png'));
    expect([picture.width, picture.height]).toEqual([1200, 630]);
    expect(statSync(PUBLIC + 'og.png').size).toBeLessThan(300_000);
    expect(same(picture.rgba, shareImage().rgba)).toBe(true);
  });

  it('has a phone icon of 180 square with no see-through pixels', () => {
    const picture = readPng(file('apple-touch-icon.png'));
    expect([picture.width, picture.height]).toEqual([180, 180]);
    for (let i = 3; i < picture.rgba.length; i += 4) if (picture.rgba[i] !== 255) throw new Error('a see-through pixel at ' + (i - 3) / 4);
    expect(same(picture.rgba, appIcon(180).rgba)).toBe(true);
  });

  it('has a tab icon as a drawing, a 96 pixel picture and an .ico', () => {
    const picture = readPng(file('favicon-96.png'));
    expect([picture.width, picture.height]).toEqual([96, 96]);
    expect(same(picture.rgba, tabIcon(96).rgba)).toBe(true);
    expect(readFileSync(PUBLIC + 'favicon.svg', 'utf8')).toBe(faviconSvg());
    expect(faviconSvg()).toContain('viewBox="0 0 16 16"');

    const ico = file('favicon.ico');
    expect([...ico.subarray(0, 6)]).toEqual([0, 0, 1, 0, 1, 0]); // an icon file holding one picture
    expect([ico[6], ico[7]]).toEqual([32, 32]);
    const inside = readPng(ico.subarray(22));
    expect(same(inside.rgba, tabIcon(32).rgba)).toBe(true);
  });
});

describe("the art script's sprites", () => {
  // The script keeps its own copy of the few sprites it draws. This fails if the game's copy changes.
  const game = readFileSync(PUBLIC + 'app.js', 'utf8');

  it("are the game's squirrel and acorn", () => {
    for (const row of [...SQUIRREL, ...ACORN]) expect(game).toContain(`'${row}'`);
  });

  it("use the game's colours", () => {
    for (const [letter, colour] of Object.entries(PAL)) expect(game).toContain(`${letter}:'${colour}'`);
  });
});
