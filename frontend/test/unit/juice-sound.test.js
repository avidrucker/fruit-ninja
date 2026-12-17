import {
  DEFAULT_JUICE, JUICE, SPLIT_SPEED, TRAIL_MS, comboText, cutAngle, juiceDrops, shakeOffset, splitHalves, stepBody, trailSegments,
} from "../../src/lib/juice.js";
import { soundPreference } from "../../src/lib/sound-pref.js";
import { memoryStore } from "../support/fakes.js";

const FRUIT_NAMES = ["Watermelon", "Pineapple", "Banana", "Apple", "Orange", "Peach", "Grapes", "Kiwi", "Strawberry", "Cherry"];

describe("juice colours", () => {
  test("every fruit the server throws has its own colour", () => {
    for (const name of FRUIT_NAMES) expect(JUICE[name]).toEqual(expect.any(Number));
    expect(new Set(FRUIT_NAMES.map((n) => JUICE[n])).size).toBe(FRUIT_NAMES.length);
    expect(DEFAULT_JUICE).toEqual(expect.any(Number));
  });
});

describe("cutAngle", () => {
  test.each([
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, 0],
    [{ x: 0, y: 0 }, { x: 0, y: 10 }, Math.PI / 2],
    [{ x: 5, y: 5 }, { x: 0, y: 5 }, Math.PI],
  ])("%j → %j is %p", (from, to, angle) => {
    expect(cutAngle(from, to)).toBeCloseTo(angle);
  });
});

describe("splitHalves", () => {
  const fruit = { x: 50, y: 40, vx: 10, vy: -30, angle: 1.2 };
  test("pushes the halves apart across a horizontal cut: one up, one down, both keeping the fruit's motion", () => {
    const [a, b] = splitHalves(fruit, 0);
    expect(a.vx).toBeCloseTo(10);
    expect(b.vx).toBeCloseTo(10);
    expect(a.vy).toBeCloseTo(-30 - SPLIT_SPEED);
    expect(b.vy).toBeCloseTo(-30 + SPLIT_SPEED);
  });
  test("across a vertical cut the push is sideways", () => {
    const [a, b] = splitHalves(fruit, Math.PI / 2);
    expect(a.vx).toBeCloseTo(10 + SPLIT_SPEED);
    expect(b.vx).toBeCloseTo(10 - SPLIT_SPEED);
    expect(a.vy).toBeCloseTo(-30);
  });
  test("starts both at the fruit, turned as the fruit was (no jump), spinning opposite ways", () => {
    const [a, b] = splitHalves(fruit, 0.7);
    expect([a.x, a.y, b.x, b.y]).toEqual([50, 40, 50, 40]);
    expect([a.angle, b.angle]).toEqual([1.2, 1.2]);
    expect(Math.sign(a.spin)).toBe(-Math.sign(b.spin));
  });
});

describe("stepBody", () => {
  test("moves and spins, and gravity speeds the fall", () => {
    const b = stepBody({ x: 0, y: 0, vx: 10, vy: -20, angle: 1, spin: 2 }, 0.5, 40);
    expect(b).toEqual({ x: 5, y: 0, vx: 10, vy: 0, angle: 2, spin: 2 });
  });
});

describe("juiceDrops", () => {
  const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
  test("makes the asked number of short-lived drops at the cut", () => {
    const drops = juiceDrops({ x: 3, y: 4 }, 0, 12, Math.random);
    expect(drops).toHaveLength(12);
    for (const d of drops) {
      expect([d.x, d.y]).toEqual([3, 4]);
      expect(d.life).toBeGreaterThan(0.4);
      expect(d.life).toBeLessThan(0.81);
    }
  });
  test("sprays along the swipe: a rightward cut sends drops rightwards", () => {
    const drops = juiceDrops({ x: 0, y: 0 }, 0, 50, seq(0.1, 0.5, 0.9, 0.3, 0.7));
    expect(drops.every((d) => d.vx > 0)).toBe(true);
  });
});

describe("trailSegments", () => {
  const pts = [{ x: 0, y: 0, t: 0 }, { x: 5, y: 0, t: 60 }, { x: 10, y: 0, t: 120 }];
  test("tapers: the newest segment is widest and most opaque", () => {
    const segs = trailSegments(pts, 120);
    expect(segs).toHaveLength(2);
    expect(segs[1].width).toBeGreaterThan(segs[0].width);
    expect(segs[1].alpha).toBe(1);
  });
  test("drops points older than the trail's life", () => {
    expect(trailSegments(pts, 60 + TRAIL_MS + 1)).toEqual([]);
    expect(trailSegments(pts, 60 + TRAIL_MS)).toHaveLength(1);
  });
});

describe("comboText", () => {
  test.each([[3, "3 Fruit Combo +3"], [5, "5 Fruit Combo +5"]])("%p → %p", (n, text) => {
    expect(comboText(n)).toBe(text);
  });
});

describe("shakeOffset", () => {
  test("is strongest at the start and nothing once over", () => {
    const one = () => 1;
    expect(shakeOffset(0, 200, 2, one)).toEqual({ x: 2, y: 2 });
    expect(shakeOffset(100, 200, 2, one)).toEqual({ x: 1, y: 1 });
    expect(shakeOffset(200, 200, 2, one)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(-1, 200, 2, one)).toEqual({ x: 0, y: 0 });
  });
});

describe("soundPreference", () => {
  test("is off until turned on, and remembers the choice", () => {
    const store = memoryStore();
    const pref = soundPreference(store);
    expect(pref.on()).toBe(false);
    expect(pref.toggle()).toBe(true);
    expect(soundPreference(store).on()).toBe(true);
    expect(pref.toggle()).toBe(false);
    expect(pref.on()).toBe(false);
  });
});
