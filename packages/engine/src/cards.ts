/**
 * A card is a whole number from 0 to 51: the thirteen clubs, then diamonds,
 * hearts and spades, each suit running from the two up to the ace.
 */
export type Card = number;

/** Rank letters in rising order. A rank number is an index into this string. */
export const RANK_CODES = '23456789TJQKA';
/** Suit letters. A suit number is an index into this string. */
export const SUIT_CODES = 'cdhs';

/** Sixteen buried tiles, lettered row by row. A tile number is an index into TILE_LETTERS. */
export const TILE_COUNT = 16;
export const TILE_LETTERS = 'ABCDEFGHIJKLMNOP';

/** 0 for a two, up to 12 for an ace. */
export function rankOf(card: Card): number {
  return card % 13;
}

/** 0 clubs, 1 diamonds, 2 hearts, 3 spades. */
export function suitOf(card: Card): number {
  return Math.floor(card / 13);
}

/** Reads a code such as "As", "Td" or "10d" (either case). Throws RangeError on anything else. */
export function parseCard(code: string): Card {
  const text = code.trim();
  const rankText = text.slice(0, -1).toUpperCase().replace('10', 'T');
  const suitText = text.slice(-1).toLowerCase();
  const rank = rankText.length === 1 ? RANK_CODES.indexOf(rankText) : -1;
  const suit = suitText.length === 1 ? SUIT_CODES.indexOf(suitText) : -1;
  if (rank < 0 || suit < 0) throw new RangeError(`Not a card: "${code}"`);
  return suit * 13 + rank;
}

/** Writes a card as a two-letter code such as "As". A ten is "Td". */
export function cardCode(card: Card): string {
  if (!Number.isInteger(card) || card < 0 || card > 51) throw new RangeError(`Not a card number: ${card}`);
  return RANK_CODES.charAt(rankOf(card)) + SUIT_CODES.charAt(suitOf(card));
}

/** Reads cards separated by spaces, for example "5c 3d 6s". */
export function parseCards(codes: string): Card[] {
  return codes.split(/\s+/).filter(Boolean).map(parseCard);
}
