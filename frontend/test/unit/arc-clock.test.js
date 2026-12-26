import { existsSync, readFileSync } from "node:fs";
import { isGone, positionAt, velocityAt } from "../../src/lib/arc.js";
import { serverClock } from "../../src/lib/clock.js";

// The same cases the server's formula is tested against: the two must agree.
// Searched for upward, not at a fixed depth: Stryker runs this test from a copy of frontend/ two
// folders deeper (.stryker-tmp/sandbox-*/), where a fixed "../../../backend" misses.
const casesUrl = ["../../../", "../../../../../"]
  .map((up) => new URL(`${up}backend/src/shared/arc-cases.json`, import.meta.url))
  .find((url) => existsSync(url));
const cases = JSON.parse(readFileSync(casesUrl, "utf8"));

describe("positionAt (shared with the server, arc-cases.json)", () => {
  test.each(cases.positions)("at %j", ({ now, x, y, angle }) => {
    const p = positionAt(cases.fruit, now, cases.world);
    expect(p.x).toBeCloseTo(x, 9);
    expect(p.y).toBeCloseTo(y, 9);
    expect(p.angle).toBeCloseTo(angle, 9);
  });
  test.each(cases.gone)("isGone at %j", ({ now, gone }) => {
    expect(isGone(cases.fruit, now, cases.world)).toBe(gone);
  });
});

describe("velocityAt", () => {
  test("keeps sideways speed and gains downward speed under gravity", () => {
    expect(velocityAt(cases.fruit, 1000, cases.world)).toEqual({ vx: 20, vy: -100 });
    expect(velocityAt(cases.fruit, 2000, cases.world)).toEqual({ vx: 20, vy: 30 });
  });
});

describe("isGone at the sides", () => {
  const f = (over) => ({ ...cases.fruit, x0: 80, y0: 45, vx: 0, vy: 0, launchedAt: 0, ...over });
  test("a fruit leaving past a side is gone; one entering from it is not", () => {
    expect(isGone(f({ x0: -9, vx: -10 }), 0, cases.world)).toBe(true);
    expect(isGone(f({ x0: -8, vx: 10 }), 0, cases.world)).toBe(false);
    expect(isGone(f({ x0: 169, vx: 10 }), 0, cases.world)).toBe(true);
    expect(isGone(f({ x0: 168, vx: -10 }), 0, cases.world)).toBe(false);
  });
  test("a fruit still coming in from far past a side is not gone", () => {
    expect(isGone(f({ x0: -30, vx: 10 }), 0, cases.world)).toBe(false);
    expect(isGone(f({ x0: 190, vx: -10 }), 0, cases.world)).toBe(false);
  });
  test("a fruit leaving past a side is not gone while part of it is still in the field", () => {
    expect(isGone(f({ x0: -5, vx: -10 }), 0, cases.world)).toBe(false);
    expect(isGone(f({ x0: 165, vx: 10 }), 0, cases.world)).toBe(false);
  });
  test("a fruit rising from far below the field is not gone", () => {
    expect(isGone(f({ y0: cases.world.height + 30, vy: -100 }), 10, cases.world)).toBe(false);
  });
});

describe("serverClock", () => {
  test("reads this client's clock until the server has said anything", () => {
    expect(serverClock().now(5000)).toBe(5000);
  });
  test("keeps the largest offset seen: later stamps that arrived slowly never pull it back", () => {
    const clock = serverClock();
    clock.sample(10_000, 9_000); // server 1000 ms ahead, as far as this stamp shows
    clock.sample(10_500, 9_800); // arrived late: looks only 700 ms ahead
    expect(clock.now(20_000)).toBe(21_000);
    clock.sample(12_000, 10_900); // a quicker trip: 1100 ms ahead
    expect(clock.now(20_000)).toBe(21_100);
  });
  test("handles a server clock behind this one", () => {
    const clock = serverClock();
    clock.sample(1000, 4000);
    expect(clock.now(5000)).toBe(2000);
  });
});
