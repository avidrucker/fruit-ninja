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

describe("slicedFruits", () => {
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
