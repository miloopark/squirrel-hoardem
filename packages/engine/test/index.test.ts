import { describe, expect, it } from 'vitest';
import * as engine from '../src/index';

describe('the package entry point', () => {
  it('exports what the match server and the app use', () => {
    const functions = ['parseCard', 'parseCards', 'cardCode', 'rankOf', 'suitOf', 'evaluateHand', 'describeHand', 'seededRng', 'cryptoRng', 'dealSet', 'isValidPick', 'scorePick', 'bestPick', 'completePick', 'resolveSet', 'newScore', 'applySet', 'matchWinner', 'phaseMs', 'houseLevel', 'housePlay', 'parseClientMessage'];
    const missing = functions.filter((name) => typeof (engine as Record<string, unknown>)[name] !== 'function');
    expect(missing).toEqual([]);
  });

  it('exports the shared constants', () => {
    expect(engine.DEFAULT_RULES.setsToWin).toBe(2);
    expect(engine.TILE_LETTERS).toBe('ABCDEFGHIJKLMNOP');
    expect(engine.PHASES).toHaveLength(4);
    expect(engine.MAX_CLIENT_MESSAGE_LENGTH).toBe(1024);
  });
});
