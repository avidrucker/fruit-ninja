// Run with: node --test   (from the frontend folder; needs nothing installed)
import test from "node:test";
import assert from "node:assert/strict";
import { halfRects, HALF_ANCHORS } from "../src/halves.js";

const SIZES = [
  [40, 40],
  [41, 40],
  [40, 41],
  [41, 41],
  [1, 1],
  [7, 120],
  [120, 7],
];

// Counts, for every pixel of a width-by-height picture, how many of the given rectangles contain it.
function coverage(width, height, rects) {
  const counts = Array.from({ length: height }, () => new Array(width).fill(0));
  for (const r of rects) {
    for (let y = r.y; y < r.y + r.height; y++) {
      for (let x = r.x; x < r.x + r.width; x++) counts[y][x]++;
    }
  }
  return counts.flat();
}

test("a vertical split's left and right pieces cover the whole picture once: no gap, no overlap", () => {
  for (const [w, h] of SIZES) {
    const { left, right } = halfRects(w, h);
    assert.ok(coverage(w, h, [left, right]).every((n) => n === 1), `${w}x${h}`);
  }
});

test("a horizontal split's top and bottom pieces cover the whole picture once: no gap, no overlap", () => {
  for (const [w, h] of SIZES) {
    const { top, bottom } = halfRects(w, h);
    assert.ok(coverage(w, h, [top, bottom]).every((n) => n === 1), `${w}x${h}`);
  }
});

test("the pieces are halves: the two of a split differ by at most one pixel along the cut", () => {
  for (const [w, h] of SIZES) {
    const { left, right, top, bottom } = halfRects(w, h);
    assert.ok(Math.abs(left.width - right.width) <= 1, `${w}x${h} left/right`);
    assert.ok(Math.abs(top.height - bottom.height) <= 1, `${w}x${h} top/bottom`);
    assert.equal(left.height, h);
    assert.equal(right.height, h);
    assert.equal(top.width, w);
    assert.equal(bottom.width, w);
  }
});

test("control: the check itself notices a gap and an overlap", () => {
  const gap = [
    { x: 0, y: 0, width: 19, height: 40 },
    { x: 20, y: 0, width: 20, height: 40 },
  ];
  const overlap = [
    { x: 0, y: 0, width: 21, height: 40 },
    { x: 20, y: 0, width: 20, height: 40 },
  ];
  assert.ok(coverage(40, 40, gap).some((n) => n === 0));
  assert.ok(coverage(40, 40, overlap).some((n) => n === 2));
});

test("each half is pinned on its cut line, so two halves at one position rebuild the whole fruit", () => {
  assert.deepEqual(HALF_ANCHORS.left, { x: 1, y: 0.5 }); // its right edge
  assert.deepEqual(HALF_ANCHORS.right, { x: 0, y: 0.5 }); // its left edge
  assert.deepEqual(HALF_ANCHORS.top, { x: 0.5, y: 1 }); // its bottom edge
  assert.deepEqual(HALF_ANCHORS.bottom, { x: 0.5, y: 0 }); // its top edge
});
