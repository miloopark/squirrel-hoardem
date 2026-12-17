/** A source of randomness. Each call returns a number from 0 up to, but not including, 1. */
export type Rng = () => number;

const TWO_TO_THE_32 = 4294967296;

/**
 * A repeatable source for tests and replays (the mulberry32 generator).
 * The same seed always gives the same numbers, so never deal a real match with it.
 */
export function seededRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / TWO_TO_THE_32;
  };
}

/** An unpredictable source for real matches, backed by the platform's crypto generator. */
export function cryptoRng(): Rng {
  const { crypto } = globalThis as { crypto?: { getRandomValues(array: Uint32Array): Uint32Array } };
  if (!crypto) throw new Error('This platform has no crypto generator');
  const buffer = new Uint32Array(1);
  return () => {
    crypto.getRandomValues(buffer);
    return buffer[0]! / TWO_TO_THE_32;
  };
}
