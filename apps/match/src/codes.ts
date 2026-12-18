import type { Rng } from '@hoardem/engine';

/** No vowels, so a code can never spell a word, and no letters that look like digits or each other. */
export const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 4;

/** A fresh room code such as "KNRT". 160,000 are possible. */
export function makeCode(rng: Rng): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET.charAt(Math.floor(rng() * CODE_ALPHABET.length));
  return code;
}

/** Tidies what a player typed into a code, or returns null if it cannot be one. */
export function normalizeCode(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const code = text.trim().toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  for (const letter of code) if (!CODE_ALPHABET.includes(letter)) return null;
  return code;
}
