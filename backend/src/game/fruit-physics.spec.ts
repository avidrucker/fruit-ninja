import arcCases from '../shared/arc-cases.json';
import type { LaunchedFruit } from '../shared/protocol';
import {
  FRUIT_TYPES,
  SIDE_SHARE,
  SIZE_JITTER,
  SLICE_TOLERANCE,
  SLICE_WINDOW_MS,
  WORLD,
  aimAt,
  comboBonus,
  distanceToSegment,
  isGone,
  launchFruit,
  positionAt,
  waveGapMs,
  waveSize,
  wasCut,
} from './fruit-physics';

/** A small seeded generator, so "over many launches" tests are repeatable. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const { width: W, height: H, gravity: G } = WORLD;
let n = 0;
const ids = () => `f${n++}`;
const launches = (count: number, seed = 1) => {
  const rng = seeded(seed);
  return Array.from({ length: count }, () => launchFruit(rng, ids, 0));
};
/** Time (s) at which a fruit stops rising, and where it is then. */
const apexOf = (f: LaunchedFruit) => {
  const t = -f.vy / G;
  return { t, ...positionAt(f, t * 1000) };
};
/** Seconds until the fruit has left the field, stepping 10 ms. */
const flightTime = (f: LaunchedFruit) => {
  let ms = 0;
  while (!isGone(f, ms) && ms < 10_000) ms += 10;
  return ms / 1000;
};
const fruit = (over: Partial<LaunchedFruit> = {}): LaunchedFruit => ({
  id: 'f', name: 'Apple', symbol: '🍎', radius: 8, x0: 80, y0: 45, vx: 0, vy: 0, angle0: 0, spin: 0, launchedAt: 0, ...over,
});

describe('the world and the fruit', () => {
  it('is a 16:9 field', () => {
    expect(W / H).toBeCloseTo(16 / 9);
  });

  it('makes fruit large: about 18% of the field height across on average', () => {
    const mean = FRUIT_TYPES.reduce((s, t) => s + 2 * t.radius, 0) / FRUIT_TYPES.length;
    expect(mean / H).toBeGreaterThan(0.16);
    expect(mean / H).toBeLessThan(0.2);
  });

  it('keeps sizes close: the largest type is at most 1.6 times the smallest, each within ±5%', () => {
    const radii = FRUIT_TYPES.map((t) => t.radius);
    expect(Math.max(...radii) / Math.min(...radii)).toBeLessThanOrEqual(1.6);
    expect(SIZE_JITTER).toBe(0.05);
    for (const f of launches(500)) {
      const type = FRUIT_TYPES.find((t) => t.name === f.name)!;
      expect(f.radius).toBeGreaterThanOrEqual(type.radius * 0.95 - 1e-9);
      expect(f.radius).toBeLessThanOrEqual(type.radius * 1.05 + 1e-9);
      expect(f.symbol).toBe(type.symbol);
    }
  });

  it('uses every fruit type', () => {
    expect(new Set(launches(500).map((f) => f.name)).size).toBe(FRUIT_TYPES.length);
  });

  it('names every type, each name different (the browser picks its juice colour by name)', () => {
    for (const t of FRUIT_TYPES) expect(t.name).not.toBe('');
    expect(new Set(FRUIT_TYPES.map((t) => t.name)).size).toBe(FRUIT_TYPES.length);
  });

  it('picks the last type, not none, for a generator that returns 1', () => {
    expect(launchFruit(() => 1, ids, 0).name).toBe(FRUIT_TYPES[FRUIT_TYPES.length - 1].name);
  });

  it('spreads each type over its whole ±5% size range', () => {
    const ratios = launches(500).map((f) => f.radius / FRUIT_TYPES.find((t) => t.name === f.name)!.radius);
    expect(Math.min(...ratios)).toBeLessThan(0.96);
    expect(Math.max(...ratios)).toBeGreaterThan(1.04);
  });
});

describe('the arc (the contract the browser shares, arc-cases.json)', () => {
  it.each(arcCases.positions)('at %j', ({ now, x, y, angle }) => {
    const p = positionAt(arcCases.fruit, now, arcCases.world);
    expect(p.x).toBeCloseTo(x, 9);
    expect(p.y).toBeCloseTo(y, 9);
    expect(p.angle).toBeCloseTo(angle, 9);
  });
  it.each(arcCases.gone)('isGone at %j', ({ now, gone }) => {
    expect(isGone(arcCases.fruit, now, arcCases.world)).toBe(gone);
  });
});

describe('aimAt', () => {
  it.each([
    [{ x: 20, y: 98 }, { x: 80, y: 10 }],
    [{ x: 150, y: 98 }, { x: 60, y: 40 }],
    [{ x: -8, y: 60 }, { x: 70, y: 15 }],
  ])('lobs from %j to peak exactly at %j', (from, apex) => {
    const { vx, vy } = aimAt(WORLD, from, apex);
    const reached = apexOf(fruit({ x0: from.x, y0: from.y, vx, vy }));
    expect(reached.x).toBeCloseTo(apex.x, 6);
    expect(reached.y).toBeCloseTo(apex.y, 6);
  });
});

describe('launchFruit: lobbed from the bottom and the sides', () => {
  const all = launches(2000, 7);
  const bottom = all.filter((f) => f.y0 > H);
  const left = all.filter((f) => f.x0 < 0);
  const right = all.filter((f) => f.x0 > W);

  it('throws every fruit from just outside an edge, never from inside the field', () => {
    expect(bottom.length + left.length + right.length).toBe(all.length);
    for (const f of bottom) expect(f.y0).toBeCloseTo(H + f.radius);
    for (const f of left) expect(f.x0).toBeCloseTo(-f.radius);
    for (const f of right) expect(f.x0).toBeCloseTo(W + f.radius);
  });

  it('throws about one in eight from each side', () => {
    for (const side of [left, right]) {
      expect(side.length / all.length).toBeGreaterThan(SIDE_SHARE * 0.7);
      expect(side.length / all.length).toBeLessThan(SIDE_SHARE * 1.3);
    }
  });

  it('sends side fruit inwards and upwards', () => {
    for (const f of left) expect(f.vx).toBeGreaterThan(0);
    for (const f of right) expect(f.vx).toBeLessThan(0);
    for (const f of [...left, ...right]) expect(f.vy).toBeLessThan(0);
  });

  it('peaks bottom fruit in the upper half, away from the side edges, mostly straight up', () => {
    for (const f of bottom) {
      const apex = apexOf(f);
      expect(apex.y).toBeGreaterThanOrEqual(0.05 * H - 1e-6);
      expect(apex.y).toBeLessThanOrEqual(0.5 * H + 1e-6);
      expect(apex.x).toBeGreaterThanOrEqual(0.2 * W - 1e-6);
      expect(apex.x).toBeLessThanOrEqual(0.8 * W + 1e-6);
      expect(Math.abs(apex.x - f.x0)).toBeLessThanOrEqual(0.2 * W + 1e-6);
    }
  });

  it('throws bottom fruit from the middle 70% of the bottom edge, some peaking left of the start and some right', () => {
    for (const f of bottom) {
      expect(f.x0).toBeGreaterThanOrEqual(0.15 * W - 1e-6);
      expect(f.x0).toBeLessThanOrEqual(0.85 * W + 1e-6);
    }
    // Away from the clamp at 20%–80% of the width, where the drift shows unaltered.
    const middle = bottom.filter((f) => f.x0 > 0.4 * W && f.x0 < 0.6 * W);
    expect(middle.some((f) => apexOf(f).x < f.x0 - 0.1 * W)).toBe(true);
    expect(middle.some((f) => apexOf(f).x > f.x0 + 0.1 * W)).toBe(true);
  });

  it('starts fruit turned any way round', () => {
    for (const f of all) {
      expect(f.angle0).toBeGreaterThanOrEqual(0);
      expect(f.angle0).toBeLessThan(2 * Math.PI);
    }
    expect(Math.max(...all.map((f) => f.angle0))).toBeGreaterThan(1.9 * Math.PI);
  });

  it('peaks side fruit high, in the half of the field they were thrown from', () => {
    for (const f of [...left, ...right]) {
      const apex = apexOf(f);
      expect(apex.y).toBeLessThanOrEqual(0.25 * H + 1e-6);
      expect(apex.y).toBeGreaterThanOrEqual(0.08 * H - 1e-6);
      const reach = f.x0 < 0 ? apex.x : W - apex.x;
      expect(reach).toBeGreaterThanOrEqual(0.25 * W - 1e-6);
      expect(reach).toBeLessThanOrEqual(0.5 * W + 1e-6);
    }
  });

  it('keeps a side throw in the field for at least 1.2 seconds', () => {
    const times = [...left, ...right].map(flightTime);
    expect(Math.min(...times)).toBeGreaterThanOrEqual(1.2);
  });

  it('keeps a lobbed fruit in the air for 1.5 to 3.2 seconds', () => {
    const times = bottom.map(flightTime);
    expect(Math.min(...times)).toBeGreaterThanOrEqual(1.5);
    expect(Math.max(...times)).toBeLessThanOrEqual(3.2);
  });

  it('spins each fruit at 1 to 4 radians per second, both ways', () => {
    for (const f of all) {
      expect(Math.abs(f.spin)).toBeGreaterThanOrEqual(1);
      expect(Math.abs(f.spin)).toBeLessThanOrEqual(4);
    }
    expect(all.some((f) => f.spin < 0) && all.some((f) => f.spin > 0)).toBe(true);
  });

  it('stamps the launch time and uses the id factory', () => {
    const f = launchFruit(() => 0.5, () => 'abc', 1234);
    expect([f.id, f.launchedAt]).toEqual(['abc', 1234]);
  });
});

describe('isGone', () => {
  it('a fruit launched below the bottom edge is not gone while it rises', () => {
    expect(isGone(fruit({ y0: H + 8, vy: -100 }), 0)).toBe(false);
  });
  it('a fruit is gone once it falls wholly below the field', () => {
    const f = fruit({ y0: H - 1, vy: 0 });
    expect(isGone(f, 0)).toBe(false);
    const sinkTime = Math.sqrt((2 * (8 + 1.5)) / G) * 1000; // fallen past y - r > H
    expect(isGone(f, sinkTime)).toBe(true);
  });
  it('a fruit leaving past a side is gone; one entering from it is not', () => {
    expect(isGone(fruit({ x0: -9, vx: -10 }), 0)).toBe(true);
    expect(isGone(fruit({ x0: -8, vx: 10 }), 0)).toBe(false);
    expect(isGone(fruit({ x0: W + 9, vx: 10 }), 0)).toBe(true);
    expect(isGone(fruit({ x0: W + 8, vx: -10 }), 0)).toBe(false);
  });
  it('a fruit still coming in from far past a side is not gone', () => {
    expect(isGone(fruit({ x0: -30, vx: 10 }), 0)).toBe(false);
    expect(isGone(fruit({ x0: W + 30, vx: -10 }), 0)).toBe(false);
  });
  it('a fruit leaving past a side is not gone while part of it is still in the field', () => {
    expect(isGone(fruit({ x0: -5, vx: -10 }), 0)).toBe(false);
    expect(isGone(fruit({ x0: W + 5, vx: 10 }), 0)).toBe(false);
  });
  it('a fruit rising from far below the field is not gone, however late it was launched', () => {
    const deep = fruit({ y0: H + 30, vy: -100, launchedAt: 5000 });
    expect(isGone(deep, 5010)).toBe(false);
  });
});

describe('waves', () => {
  it.each([
    [0, 0, 1],
    [0, 0.999, 2],
    [0.5, 0, 3],
    [0.5, 0.999, 4],
    [1, 0, 4],
    [1, 0.999, 6],
    [2, 0.999, 6], // past the end: no bigger than at the end
    [-1, 0, 1],
  ])('progress %p, rng %p → %p fruit', (progress, r, count) => {
    expect(waveSize(progress, () => r)).toBe(count);
  });

  it('come faster as the round goes on, never faster than 1.1 s apart', () => {
    expect([waveGapMs(-1), waveGapMs(0), waveGapMs(0.5), waveGapMs(1), waveGapMs(3)]).toEqual([1600, 1600, 1350, 1100, 1100]);
  });
});

describe('distanceToSegment', () => {
  it.each([
    [{ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }, 3],
    [{ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 }, 5], // beyond the end: to the end point
    [{ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 }, 5], // a click: to the point
    [{ x: 104, y: 63 }, { x: 100, y: 60 }, { x: 100, y: 80 }, 4],
  ])('%j to %j–%j is %p', (p, a, b, d) => {
    expect(distanceToSegment(p, a, b)).toBeCloseTo(d);
  });
});

describe('wasCut: the server checks the swipe really passed over the fruit', () => {
  const hovering = fruit({ x0: 80, y0: 45, launchedAt: 0 });
  const now = 1000;
  // Under gravity alone, where is it now and earlier?
  const at = (ms: number) => positionAt(hovering, ms);

  it('accepts a swipe through where the fruit is now', () => {
    const p = at(now);
    expect(wasCut(hovering, { x: p.x - 20, y: p.y }, { x: p.x + 20, y: p.y }, now)).toBe(true);
  });

  it('accepts a swipe just outside the radius, within the tolerance', () => {
    const p = at(now);
    const off = hovering.radius + SLICE_TOLERANCE - 0.1;
    expect(wasCut(hovering, { x: p.x - 20, y: p.y - off }, { x: p.x + 20, y: p.y - off }, now)).toBe(true);
    const tooFar = hovering.radius + SLICE_TOLERANCE + 0.1;
    // Above the fruit, where it has not been in the window (it only falls).
    expect(wasCut(hovering, { x: p.x - 20, y: at(now - SLICE_WINDOW_MS).y - tooFar }, { x: p.x + 20, y: at(now - SLICE_WINDOW_MS).y - tooFar }, now)).toBe(false);
  });

  it('accepts a swipe where the fruit was a moment ago (the network trip), not long ago', () => {
    const recent = at(now - 200);
    const old = at(now - 600);
    const segment = (p: { x: number; y: number }) => [{ x: p.x - 3, y: p.y }, { x: p.x + 3, y: p.y }] as const;
    const fast = fruit({ x0: 0, y0: 45, vx: 80, vy: 0, launchedAt: 0 }); // moves 80 units/s sideways
    expect(wasCut(hovering, ...segment(recent), now)).toBe(true);
    expect(wasCut(fast, ...segment(positionAt(fast, now - 200)), now)).toBe(true);
    expect(wasCut(fast, ...segment(positionAt(fast, now - 600)), now)).toBe(false);
    void old;
  });

  it('accepts a swipe within the tolerance of a fruit that does not move, and refuses one just past it', () => {
    const still = { ...WORLD, gravity: 0 };
    const at = (off: number) => [{ x: 60, y: 45 - off }, { x: 100, y: 45 - off }] as const;
    expect(wasCut(hovering, ...at(hovering.radius + SLICE_TOLERANCE - 0.1), now, still)).toBe(true);
    expect(wasCut(hovering, ...at(hovering.radius + SLICE_TOLERANCE + 0.1), now, still)).toBe(false);
  });

  it('looks back the whole window, up to and including SLICE_WINDOW_MS', () => {
    const still = { ...WORLD, gravity: 0 };
    // So fast that only the sample at exactly SLICE_WINDOW_MS back lies within reach of the swipe.
    const fast = fruit({ x0: 0, y0: 45, vx: 1000, vy: 0, launchedAt: 0 });
    const then = positionAt(fast, now - SLICE_WINDOW_MS, still);
    const point = { x: then.x - 9, y: then.y };
    expect(wasCut(fast, point, point, now, still)).toBe(true);
  });

  it('refuses a swipe nowhere near the fruit', () => {
    expect(wasCut(hovering, { x: 0, y: 0 }, { x: 10, y: 0 }, now)).toBe(false);
  });

  it('refuses a fruit not yet launched', () => {
    const later = fruit({ launchedAt: now + 100 });
    expect(wasCut(later, { x: 60, y: 45 }, { x: 100, y: 45 }, now)).toBe(false);
  });
});

describe('comboBonus (Fruit Ninja: n fruit in one swipe, n ≥ 3, is worth n extra)', () => {
  it.each([
    [0, 1, 0],
    [0, 2, 0],
    [0, 3, 3],
    [2, 1, 3],
    [3, 1, 1],
    [0, 5, 5],
    [4, 2, 2],
  ])('%p already cut, %p more → +%p', (before, added, bonus) => {
    expect(comboBonus(before, added)).toBe(bonus);
  });
  it('adds up to n for a combo of n, however the swipe arrives', () => {
    expect(comboBonus(0, 1) + comboBonus(1, 1) + comboBonus(2, 2) + comboBonus(4, 1)).toBe(5);
  });
});
