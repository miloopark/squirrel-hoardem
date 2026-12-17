import { parseCards } from '../src/cards';
import type { Deal } from '../src/deal';

/**
 * The set from the show's clip. Tiles A to P, row by row:
 *   2c 9d 5s Jh / 3s Ah Kc 4d / 6h 7s Qd Tc / 2s Jd 5h 8c
 * The best play is H + J (the four and the seven) for a seven-high straight.
 */
export const CLIP: Deal = {
  grid: parseCards('2c 9d 5s Jh 3s Ah Kc 4d 6h 7s Qd Tc 2s Jd 5h 8c'),
  shared: parseCards('5c 3d 6s'),
};
