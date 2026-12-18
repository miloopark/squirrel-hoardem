import { describe, expect, it } from 'vitest';
import { type LobbyEffect, type LobbyEvent, type LobbyState, newLobby, stepLobby } from '../src/lobby';
import type { PlayerInfo } from '../src/room';

const WAIT = 8000;
const ann: PlayerInfo = { pid: 'ann-0000-0000', name: 'ann', look: 0 };
const bob: PlayerInfo = { pid: 'bob-0000-0000', name: 'bob', look: 1 };
const cat: PlayerInfo = { pid: 'cat-0000-0000', name: 'cat', look: 2 };

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Runs events in order, freezing the state between steps so any change to the input throws. */
function run(events: LobbyEvent[], start: LobbyState = newLobby()) {
  let state = start;
  const all: LobbyEffect[][] = [];
  for (const event of events) {
    const result = stepLobby(deepFreeze(state), event, WAIT);
    state = result.state;
    all.push(result.effects);
  }
  return { state, effects: all, last: all.at(-1)! };
}
const pairs = (effects: LobbyEffect[]) => effects.filter((effect) => effect.type === 'pair');
const empties = (effects: LobbyEffect[]) => effects.filter((effect) => effect.type === 'empty');
const alarm = (effects: LobbyEffect[]) => effects.filter((effect) => effect.type === 'alarm');
const join = (player: PlayerInfo, now: number): LobbyEvent => ({ type: 'join', player, now });

describe('the lobby', () => {
  it('lets a lone player wait and wakes up when the House should sit in', () => {
    const { state, last } = run([join(ann, 1000)]);
    expect(state.waiting).toEqual([{ ...ann, since: 1000 }]);
    expect(pairs(last)).toEqual([]);
    expect(alarm(last)).toEqual([{ type: 'alarm', at: 1000 + WAIT }]);
  });

  it('pairs a second player with the one already waiting', () => {
    const { state, last } = run([join(ann, 1000), join(bob, 3000)]);
    expect(pairs(last)).toEqual([{ type: 'pair', a: ann, b: bob, ranked: false }]);
    expect(state.waiting).toEqual([]);
    expect(alarm(last)).toEqual([{ type: 'alarm', at: null }]);
  });

  it('pairs in order of arrival and leaves a third player waiting', () => {
    const { state, effects } = run([join(ann, 1000), join(bob, 2000), join(cat, 2500)]);
    expect(pairs(effects[1]!)).toEqual([{ type: 'pair', a: ann, b: bob, ranked: false }]);
    expect(pairs(effects[2]!)).toEqual([]);
    expect(state.waiting).toEqual([{ ...cat, since: 2500 }]);
    expect(alarm(effects[2]!)).toEqual([{ type: 'alarm', at: 2500 + WAIT }]);
  });

  it('keeps one place for a player who joins twice, with the newer name and look', () => {
    const renamed = { ...ann, name: 'annie', look: 3 };
    const { state, last } = run([join(ann, 1000), join(renamed, 4000)]);
    expect(state.waiting).toEqual([{ ...renamed, since: 1000 }]);
    expect(pairs(last)).toEqual([]);
    expect(alarm(last)).toEqual([{ type: 'alarm', at: 1000 + WAIT }]);
  });

  it('never pairs a player with themselves', () => {
    const { effects } = run([join(ann, 1000), join(ann, 1500), join(ann, 2000)]);
    expect(effects.flatMap(pairs)).toEqual([]);
  });

  it('does not pair a player who has left', () => {
    const { state, effects } = run([join(ann, 1000), { type: 'leave', pid: ann.pid, now: 2000 }, join(bob, 3000)]);
    expect(effects.flatMap(pairs)).toEqual([]);
    expect(state.waiting).toEqual([{ ...bob, since: 3000 }]);
    expect(alarm(effects[1]!)).toEqual([{ type: 'alarm', at: null }]);
  });

  it('ignores a leave from someone who is not waiting', () => {
    const { state } = run([join(ann, 1000), { type: 'leave', pid: bob.pid, now: 2000 }]);
    expect(state.waiting).toEqual([{ ...ann, since: 1000 }]);
  });

  it('changes nothing when woken before the wait is over', () => {
    const { state, last } = run([join(ann, 1000), { type: 'alarm', now: 1000 + WAIT - 1 }]);
    expect(state.waiting).toHaveLength(1);
    expect(empties(last)).toEqual([]);
    expect(alarm(last)).toEqual([{ type: 'alarm', at: 1000 + WAIT }]);
  });

  it('tells a player who waited the whole time that the queue is empty, and lets them go', () => {
    const { state, last } = run([join(ann, 1000), { type: 'alarm', now: 1000 + WAIT }]);
    expect(empties(last)).toEqual([{ type: 'empty', pid: ann.pid }]);
    expect(state.waiting).toEqual([]);
    expect(alarm(last)).toEqual([{ type: 'alarm', at: null }]);
  });

  it('ranks a pair only when both players are signed in', () => {
    const [annIn, bobIn] = [{ ...ann, uid: 'user-ann', rating: 1000, streak: 0 }, { ...bob, uid: 'user-bob', rating: 1016, streak: 1 }];
    expect(pairs(run([join(annIn, 1), join(bobIn, 2)]).last)).toEqual([{ type: 'pair', a: annIn, b: bobIn, ranked: true }]);
    expect(pairs(run([join(annIn, 1), join(bob, 2)]).last)).toMatchObject([{ ranked: false }]);
    expect(pairs(run([join(ann, 1), join(bobIn, 2)]).last)).toMatchObject([{ ranked: false }]);
  });

  it('never pairs one account with itself, even from two browsers', () => {
    const phone = { pid: 'ann-phone-0000', name: 'ann', look: 0, uid: 'user-ann' };
    const laptop = { pid: 'ann-laptop-000', name: 'ann', look: 0, uid: 'user-ann' };
    const { state, effects } = run([join(phone, 1000), join(laptop, 2000)]);
    expect(effects.flatMap(pairs)).toEqual([]);
    expect(state.waiting.map((player) => player.pid)).toEqual([phone.pid, laptop.pid]);
    // the next different player is paired with whichever of them waited longest
    const next = stepLobby(state, join(bob, 3000), WAIT);
    expect(pairs(next.effects)).toMatchObject([{ a: { pid: phone.pid }, b: { pid: bob.pid } }]);
    expect(next.state.waiting.map((player) => player.pid)).toEqual([laptop.pid]);
  });

  it('pairs past a waiting player from the same account to reach someone else', () => {
    const phone = { pid: 'ann-phone-0000', name: 'ann', look: 0, uid: 'user-ann' };
    const laptop = { pid: 'ann-laptop-000', name: 'ann', look: 0, uid: 'user-ann' };
    const { last, state } = run([join(phone, 1000), join(bob, 2000), join(cat, 2500), join(laptop, 3000)]);
    // phone and bob paired; cat waits; laptop (same account as nobody waiting) pairs with cat
    expect(pairs(last)).toMatchObject([{ a: { pid: cat.pid }, b: { pid: laptop.pid } }]);
    expect(state.waiting).toEqual([]);
  });

  it('ends every step with exactly one alarm effect', () => {
    const { effects } = run([join(ann, 1), join(bob, 2), join(cat, 3), { type: 'leave', pid: cat.pid, now: 4 }, { type: 'alarm', now: 5 }]);
    for (const step of effects) {
      expect(alarm(step)).toHaveLength(1);
      expect(step.at(-1)!.type).toBe('alarm');
    }
  });
});
