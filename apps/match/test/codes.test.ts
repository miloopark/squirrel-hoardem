import { seededRng } from '@hoardem/engine';
import { describe, expect, it } from 'vitest';
import { CODE_ALPHABET, CODE_LENGTH, makeCode, normalizeCode } from '../src/codes';

describe('room codes', () => {
  it('use four letters with no vowels and no look-alikes', () => {
    expect(CODE_LENGTH).toBe(4);
    expect(CODE_ALPHABET).toBe('BCDFGHJKLMNPQRSTVWXZ');
  });

  it('are made only from the code alphabet', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const code = makeCode(seededRng(seed));
      expect(code).toHaveLength(4);
      expect([...code].every((letter) => CODE_ALPHABET.includes(letter))).toBe(true);
    }
  });

  it('can use every letter of the alphabet', () => {
    const used = new Set<string>();
    for (let seed = 1; seed <= 500; seed++) for (const letter of makeCode(seededRng(seed))) used.add(letter);
    expect(used.size).toBe(CODE_ALPHABET.length);
  });

  it('are read in any case, with spaces around them', () => {
    expect(normalizeCode(' knrt ')).toBe('KNRT');
    expect(normalizeCode('KNRT')).toBe('KNRT');
  });

  it.each([['KNR'], ['KNRTT'], ['KNAT'], ['KN1T'], ['KN T'], [''], [42], [null], [undefined], [['K', 'N', 'R', 'T']]])('reject %j', (text) => {
    expect(normalizeCode(text)).toBeNull();
  });
});
