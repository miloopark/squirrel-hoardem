import { describe, expect, it } from 'vitest';
import { siteConfig } from '../scripts/site-config.mjs';

describe('siteConfig', () => {
  it('leaves the address empty when none is given and none is required', () => {
    expect(siteConfig(undefined, false)).toBe('export const MATCH_SERVER = "";\n');
    expect(siteConfig('  ', false)).toBe('export const MATCH_SERVER = "";\n');
  });

  it('writes the address without a trailing slash', () => {
    expect(siteConfig('https://squirrel-hoardem.milo.workers.dev/', true)).toBe('export const MATCH_SERVER = "https://squirrel-hoardem.milo.workers.dev";\n');
  });

  it.each(['http://127.0.0.1:8787', 'http://localhost:8787'])('accepts the local address %s', (url) => {
    expect(siteConfig(url, true)).toBe(`export const MATCH_SERVER = "${url}";\n`);
  });

  it('fails, naming the setting, when the address is required and missing', () => {
    expect(() => siteConfig(undefined, true)).toThrow(/MATCH_SERVER_URL/);
    expect(() => siteConfig('', true)).toThrow(/MATCH_SERVER_URL/);
  });

  it.each(['http://squirrel-hoardem.milo.workers.dev', 'https://squirrel-hoardem.milo.workers.dev/path', 'https://x.workers.dev/?a=1', 'javascript:alert(1)', 'nonsense', 'https://user:pw@x.workers.dev'])(
    'refuses %j',
    (url) => {
      expect(() => siteConfig(url, false)).toThrow(/MATCH_SERVER_URL/);
    },
  );
});
