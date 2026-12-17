import { describe, expect, it } from 'vitest';
import { TILE_COUNT, TILE_LETTERS, cardCode, parseCard, parseCards, rankOf, suitOf } from '../src/cards';

describe('cards', () => {
  it('numbers cards from the two of clubs to the ace of spades', () => {
    expect(parseCard('2c')).toBe(0);
    expect(parseCard('As')).toBe(51);
  });

  it('reads a ten written as T or as 10, in either case', () => {
    expect(parseCard('Td')).toBe(21);
    expect(parseCard('10d')).toBe(21);
    expect(parseCard('tD')).toBe(21);
  });

  it('writes every card back to the code it was read from', () => {
    for (let card = 0; card < 52; card++) expect(parseCard(cardCode(card))).toBe(card);
    expect(cardCode(51)).toBe('As');
    expect(cardCode(21)).toBe('Td');
  });

  it('splits a card into rank and suit', () => {
    expect(rankOf(51)).toBe(12);
    expect(suitOf(51)).toBe(3);
    expect(rankOf(13)).toBe(0);
    expect(suitOf(13)).toBe(1);
  });

  it('rejects codes that are not cards', () => {
    for (const bad of ['', '1x', 'A', 'Ax', '11h', 'Ass']) expect(() => parseCard(bad)).toThrow(RangeError);
  });

  it('reads a row of cards separated by spaces', () => {
    expect(parseCards('2c As  Td')).toEqual([0, 51, 21]);
  });

  it('letters the sixteen tiles A to P', () => {
    expect(TILE_COUNT).toBe(16);
    expect(TILE_LETTERS).toHaveLength(16);
    expect(TILE_LETTERS[7]).toBe('H');
  });
});
