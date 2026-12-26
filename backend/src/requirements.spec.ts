/**
 * Requirements: fruit sizes and fruit types.
 *
 * One test per decision Avi has made, named `REQ issue N: ...`.
 *   met(...)          the requirement holds today; an ordinary test.
 *   gap(...)          the requirement does not hold yet. The test states the wanted behavior and is expected to
 *                     fail; Jest reports an error on the day it starts passing, so the marker gets removed.
 *   it.todo(...)      the requirement is not defined well enough to test; the name says what is missing.
 * `node requirements/report.mjs` prints every requirement with its state.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

  // Avi's decision (voice, 2026-12-26): no test for "similar" or "a little bigger". Every fruit type gets one
  // specific size, chosen to match Fruit Ninja's own fruit sizes relative to its screen. Those sizes have not
  // been measured yet, so there is nothing to test against.
  it.todo(
    'REQ issue 15: every fruit type has its one agreed size, matching Fruit Ninja\'s relative sizes [UNDEFINED: the sizes are not measured yet: no source found gives Fruit Ninja\'s fruit sizes as numbers]',
  );

  gap('issue 18: the game has the 14 agreed fruit types', () => {
    const agreed = [
      'Watermelon', 'Apple', 'Banana', 'Orange', 'Green Apple', 'Mango', 'Pineapple',
      'Coconut', 'Strawberry', 'Kiwi', 'Lemon', 'Pear', 'Peach', 'Lime',
    ];
    const have = new Set(FRUIT_TYPES.map((t) => t.name));
    expect(agreed.filter((name) => !have.has(name))).toEqual([]);
  });

  met('issue 18: every fruit type has an emoji to draw it with', () => {
    for (const t of FRUIT_TYPES) expect(t.symbol.length).toBeGreaterThan(0);
  });

  // Avi chose the Noto drawings and asked for them to ship with the game as image files, so that every
  // device shows the same fruit instead of its own emoji font's. The browser finds a type's file by its
  // name: lower case, spaces to hyphens, ".svg" (frontend/src/lib/fruit-pictures.js).
  met('issue 33: every fruit type has an image file shipped with the game', () => {
    const folder = join(__dirname, '../../frontend/assets/fruit');
    const missing = FRUIT_TYPES.map((t) => `${t.name.toLowerCase().replace(/ /g, '-')}.svg`).filter((file) => {
      const path = join(folder, file);
      return !existsSync(path) || !readFileSync(path, 'utf8').includes('<svg');
    });
    expect(missing).toEqual([]);
  });
});
