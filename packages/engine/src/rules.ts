/** Everything about a match that might be tuned: its length and its timers, in milliseconds. */
export interface Rules {
  /** Sets needed to win the match. */
  setsToWin: number;
  /** The pause before the cards are shown. */
  countdownMs: number;
  /** How long the sixteen cards stay face up. */
  memorizeMs: number;
  /** How long players have to lock in two tiles. */
  pickMs: number;
  /** How long the result of a set stays on screen. */
  revealMs: number;
  /** Equal hands locked closer together than this are a dead heat, and the set is played again. */
  deadHeatMs: number;
}

export const DEFAULT_RULES: Rules = {
  setsToWin: 2,
  countdownMs: 3000,
  memorizeMs: 20000,
  pickMs: 20000,
  revealMs: 6000,
  deadHeatMs: 250,
};
