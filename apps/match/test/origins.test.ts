import { describe, expect, it } from 'vitest';
import { originAllowed } from '../src/origins';

const OWN = 'https://squirrel-hoardem.example.workers.dev';
const LIST = 'https://squirrelhoardem.com,https://www.squirrelhoardem.com';

describe('originAllowed', () => {
  it('serves a request with no Origin header', () => {
    expect(originAllowed(null, OWN, LIST)).toBe(true);
  });

  it("serves the server's own origin", () => {
    expect(originAllowed(OWN, OWN, LIST)).toBe(true);
  });

  it.each(['https://squirrelhoardem.com', 'https://www.squirrelhoardem.com'])('serves the listed origin %s', (origin) => {
    expect(originAllowed(origin, OWN, LIST)).toBe(true);
  });

  it('reads a list written with spaces and trailing slashes', () => {
    expect(originAllowed('https://www.squirrelhoardem.com', OWN, ' https://squirrelhoardem.com/ , https://www.squirrelhoardem.com/ ')).toBe(true);
  });

  it.each(['http://localhost:3000', 'http://127.0.0.1:8787', 'http://[::1]:5173', 'http://localhost'])('serves the local origin %s', (origin) => {
    expect(originAllowed(origin, OWN, LIST)).toBe(true);
  });

  it.each([
    'https://evil.example',
    'https://squirrelhoardem.com.evil.example',
    'https://evilsquirrelhoardem.com',
    'http://squirrelhoardem.com',
    'http://localhost.evil.example',
    'null',
    'not a url',
    '',
  ])('refuses %j', (origin) => {
    expect(originAllowed(origin, OWN, LIST)).toBe(false);
  });

  it('with an empty list still serves its own and local origins, and nothing else', () => {
    expect(originAllowed(OWN, OWN, '')).toBe(true);
    expect(originAllowed('http://localhost:3000', OWN, '')).toBe(true);
    expect(originAllowed('https://squirrelhoardem.com', OWN, '')).toBe(false);
  });

  it('ignores a list entry that is not an address', () => {
    expect(originAllowed('https://evil.example', OWN, 'nonsense,*')).toBe(false);
  });
});
