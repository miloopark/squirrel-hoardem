import { type Card, rankOf, suitOf } from './cards';

/** 0 high card, 1 pair, 2 two pair, 3 three of a kind, 4 straight, 5 flush, 6 full house, 7 four of a kind, 8 straight flush. */
export type HandCategory = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface HandValue {
  category: HandCategory;
  /** The ranks that decide between two hands of this category, most important first. */
  ranks: number[];
  /** One number for the whole hand: a higher score always wins, and equal scores are a tie. */
  score: number;
}

const ACE = 12;
const FIVE = 3;
const RANK_NAMES = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'];

/**
 * Scores exactly five different cards. Suits matter only for making a flush;
 * they never break a tie. The ace plays low only in A-2-3-4-5.
 */
export function evaluateHand(cards: readonly Card[]): HandValue {
  if (cards.length !== 5) throw new RangeError(`A hand is five cards, got ${cards.length}`);

  const counts = new Array<number>(13).fill(0);
  let flush = true;
  for (let i = 0; i < 5; i++) {
    const card = cards[i]!;
    if (!Number.isInteger(card) || card < 0 || card > 51) throw new RangeError(`Not a card number: ${card}`);
    for (let j = 0; j < i; j++) if (cards[j] === card) throw new RangeError('A hand cannot hold the same card twice');
    counts[rankOf(card)] = counts[rankOf(card)]! + 1;
    if (suitOf(card) !== suitOf(cards[0]!)) flush = false;
  }

  // The ranks in the hand, biggest group first, then highest rank first: K K 2 2 A becomes [K, 2, A].
  const groups: number[] = [];
  for (let size = 4; size >= 1; size--)
    for (let rank = ACE; rank >= 0; rank--) if (counts[rank] === size) groups.push(rank);
  const biggest = counts[groups[0]!]!;

  let straightHigh = -1;
  if (groups.length === 5) {
    if (groups[0]! - groups[4]! === 4) straightHigh = groups[0]!;
    else if (groups[0] === ACE && groups[1] === FIVE) straightHigh = FIVE; // A-2-3-4-5
  }

  let category: HandCategory;
  let ranks = groups;
  if (straightHigh >= 0) {
    category = flush ? 8 : 4;
    ranks = [straightHigh];
  } else if (biggest === 4) category = 7;
  else if (biggest === 3) category = groups.length === 2 ? 6 : 3;
  else if (flush) category = 5;
  else if (biggest === 2) category = groups.length === 3 ? 2 : 1;
  else category = 0;

  let score: number = category;
  for (let i = 0; i < 5; i++) score = score * 13 + (ranks[i] ?? 0);
  return { category, ranks, score };
}

const plural = (rank: number): string => RANK_NAMES[rank] + (rank === 4 ? 'es' : 's');

/** A short name for a scored hand, such as "straight, seven high". */
export function describeHand(value: HandValue): string {
  const [first = 0, second = 0] = value.ranks;
  switch (value.category) {
    case 8:
      return first === ACE ? 'royal flush' : `straight flush, ${RANK_NAMES[first]} high`;
    case 7:
      return `four ${plural(first)}`;
    case 6:
      return `full house, ${plural(first)} over ${plural(second)}`;
    case 5:
      return `flush, ${RANK_NAMES[first]} high`;
    case 4:
      return `straight, ${RANK_NAMES[first]} high`;
    case 3:
      return `three ${plural(first)}`;
    case 2:
      return `two pair, ${plural(first)} and ${plural(second)}`;
    case 1:
      return `pair of ${plural(first)}`;
    default:
      return `${RANK_NAMES[first]} high`;
  }
}
