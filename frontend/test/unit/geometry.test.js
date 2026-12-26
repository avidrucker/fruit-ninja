import { segmentHitsCircle, slicedFruits } from "../../src/lib/geometry.js";

const c = { x: 10, y: 0 };

describe("segmentHitsCircle", () => {
  test("a swipe straight through the centre hits", () => {
    expect(segmentHitsCircle({ x: 0, y: 0 }, { x: 20, y: 0 }, c, 1)).toBe(true);
  });
  test("a swipe that passes just outside the radius misses", () => {
    expect(segmentHitsCircle({ x: 0, y: 2.01 }, { x: 20, y: 2.01 }, c, 2)).toBe(false);
    expect(segmentHitsCircle({ x: 0, y: 2 }, { x: 20, y: 2 }, c, 2)).toBe(true);
  });
  test("only the segment counts, not the infinite line beyond its ends", () => {
    expect(segmentHitsCircle({ x: 0, y: 0 }, { x: 5, y: 0 }, c, 2)).toBe(false);
  });
  test("a click without movement hits a fruit under the pointer instead of returning NaN", () => {
    expect(segmentHitsCircle({ x: 10.5, y: 0 }, { x: 10.5, y: 0 }, c, 1)).toBe(true);
    expect(segmentHitsCircle({ x: 0, y: 0 }, { x: 0, y: 0 }, c, 1)).toBe(false);
  });
});

describe("segmentHitsCircle away from the origin", () => {
  // Every case above starts at (0, 0) or on an axis, where a sign slip goes unnoticed.
  const from = { x: 100, y: 60 };
  const to = { x: 120, y: 60 };
  test("hits a fruit the swipe passes through", () => {
    expect(segmentHitsCircle(from, to, { x: 110, y: 61 }, 2)).toBe(true);
  });
  test("works the same for a vertical swipe", () => {
    const down = [{ x: 60, y: 100 }, { x: 60, y: 120 }];
    expect(segmentHitsCircle(...down, { x: 61, y: 110 }, 2)).toBe(true);
    expect(segmentHitsCircle(...down, { x: 64, y: 110 }, 2)).toBe(false);
  });
  test("misses a fruit beside the swipe, and one beyond its end", () => {
    expect(segmentHitsCircle(from, to, { x: 110, y: 64 }, 2)).toBe(false);
    expect(segmentHitsCircle(from, to, { x: 125, y: 60 }, 2)).toBe(false);
  });
});

describe("slicedFruits", () => {
  test("scales the radius to pixels too: a near miss in field units is a hit in pixels", () => {
    // Fruit at pixel (50, 50), radius 2 units = 10px; the swipe passes 8px away.
    const hits = slicedFruits({ x: 0, y: 58 }, { x: 100, y: 58 }, [{ id: "a", x: 10, y: 10, radius: 2 }], 5);
    expect(hits.map((f) => f.id)).toEqual(["a"]);
  });

  const fruits = [
    { id: "a", x: 10, y: 10, radius: 2 },
    { id: "b", x: 50, y: 50, radius: 2 },
  ];
  test("converts field units to pixels before testing", () => {
    // Fruit a sits at pixel (50, 50) with a 10px radius when a cell is 5px.
    const hits = slicedFruits({ x: 0, y: 50 }, { x: 100, y: 50 }, fruits, 5);
    expect(hits.map((f) => f.id)).toEqual(["a"]);
  });
  test("can cut several fruits in one swipe", () => {
    const hits = slicedFruits({ x: 0, y: 0 }, { x: 300, y: 300 }, fruits, 5);
    expect(hits.map((f) => f.id)).toEqual(["a", "b"]);
  });
});
