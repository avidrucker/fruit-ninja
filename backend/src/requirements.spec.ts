/**
 * Requirements: fruit sizes and fruit types.
 *
 * One test per decision Avi has made, named `REQ issue N: ...`.
 *   met(...)          the requirement holds today; an ordinary test.
 *   gap(...)          the requirement does not hold yet. The test states the wanted behavior and is expected to
 *                     fail; Jest reports an error on the day it starts passing, so the marker gets removed.
 * `node requirements/report.mjs` prints every requirement with its state.
 */
import { FRUIT_TYPES, launchFruit, Rng } from './game/fruit-physics';

const met = (name: string, fn: () => void) => it(`REQ ${name}`, fn);
const gap = (name: string, fn: () => void) => it.failing(`REQ ${name} [GAP]`, fn);

/** A small seeded generator (mulberry32), so every run launches the same fruit. */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 5000 launched fruit from one seed: enough for every type to appear many times. */
function manyFruit() {
  const rng = seeded(20261226);
  let n = 0;
  return Array.from({ length: 5000 }, () => launchFruit(rng, () => `f${n++}`, 0));
}

const typeRadius = (name: string) => FRUIT_TYPES.find((t) => t.name === name)?.radius;
const others = FRUIT_TYPES.filter((t) => t.name !== 'Banana');

describe('Requirements: fruit', () => {
  it('control: the 5000 launched fruit include every fruit type, many times each', () => {
    const counts = new Map<string, number>();
    for (const f of manyFruit()) counts.set(f.name, (counts.get(f.name) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual(FRUIT_TYPES.map((t) => t.name).sort());
    for (const n of counts.values()) expect(n).toBeGreaterThan(100);
  });

  gap('issue 15: every fruit of one type has exactly the same radius, with no random change', () => {
    const radii = new Map<string, Set<number>>();
    for (const f of manyFruit()) radii.set(f.name, (radii.get(f.name) ?? new Set()).add(f.radius));
    for (const [name, seen] of radii) {
      expect({ name, differentRadii: seen.size }).toEqual({ name, differentRadii: 1 });
    }
  });

  // "Similar" has no agreed number yet. 1.25 is a placeholder chosen by Claude; Avi to confirm or change.
  gap('issue 15: fruit types are similar in size: banana aside, the largest is at most 1.25 times the smallest', () => {
    const sizes = others.map((t) => t.radius);
    expect(Math.max(...sizes) / Math.min(...sizes)).toBeLessThanOrEqual(1.25);
  });

  // "A little bigger" has no agreed number yet. "At most a quarter bigger" is a placeholder chosen by Claude.
  gap('issue 15: a banana is bigger than every other fruit type, by at most a quarter', () => {
    const banana = typeRadius('Banana')!;
    const largestOther = Math.max(...others.map((t) => t.radius));
    expect(banana).toBeGreaterThan(largestOther);
    expect(banana).toBeLessThanOrEqual(largestOther * 1.25);
  });

  gap('issue 18: the game has the 13 agreed fruit types', () => {
    const agreed = [
      'Watermelon', 'Apple', 'Banana', 'Orange', 'Green Apple', 'Mango', 'Pineapple',
      'Coconut', 'Strawberry', 'Kiwi', 'Lemon', 'Pear', 'Peach',
    ];
    const have = new Set(FRUIT_TYPES.map((t) => t.name));
    expect(agreed.filter((name) => !have.has(name))).toEqual([]);
  });

  met('issue 18: every fruit type has an emoji to draw it with', () => {
    for (const t of FRUIT_TYPES) expect(t.symbol.length).toBeGreaterThan(0);
  });
});
