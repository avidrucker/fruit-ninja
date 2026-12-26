/**
 * Requirements that live in the browser's own logic.
 *
 * One test per decision Avi has made, named `REQ issue N: ...`.
 *   met(...)  the requirement holds today; an ordinary test.
 *   gap(...)  the requirement does not hold yet. The test states the wanted behavior and is expected to fail;
 *             Jest reports an error on the day it starts passing, so the marker gets removed.
 * `node requirements/report.mjs` prints every requirement with its state.
 */
import { fruitPictureFile } from "../../src/lib/fruit-pictures.js";
import { cutAngle, splitHalves } from "../../src/lib/juice.js";

/** @param {string} name @param {() => void} fn */
const met = (name, fn) => test(`REQ ${name}`, fn);
/** @param {string} name @param {() => void} fn */
const gap = (name, fn) => test.failing(`REQ ${name} [GAP]`, fn);

const at = { x: 50, y: 50 };
/** A swipe through `at` that moves `dx` sideways and `dy` up or down. @param {number} dx @param {number} dy */
const swipe = (dx, dy) => [{ x: at.x - dx / 2, y: at.y - dy / 2 }, { x: at.x + dx / 2, y: at.y + dy / 2 }];
/** Whether a cut line at `angle` runs exactly side to side. @param {number} angle */
const runsSideToSide = (angle) => Math.abs(Math.sin(angle)) < 1e-9;
/** Whether a cut line at `angle` runs exactly top to bottom. @param {number} angle */
const runsTopToBottom = (angle) => Math.abs(Math.cos(angle)) < 1e-9;

describe("Requirements: how a sliced fruit splits", () => {
  gap("issue 20: a swipe that moves further up-down than sideways splits the fruit exactly top to bottom", () => {
    for (const [dx, dy] of [[3, 40], [-3, -40], [20, 40], [-39, 40]]) {
      const [from, to] = swipe(dx, dy);
      expect({ dx, dy, topToBottom: runsTopToBottom(cutAngle(from, to)) }).toEqual({ dx, dy, topToBottom: true });
    }
  });

  gap("issue 20: a swipe that moves further sideways than up-down splits the fruit exactly side to side", () => {
    for (const [dx, dy] of [[40, 3], [-40, -3], [40, 20], [40, -39]]) {
      const [from, to] = swipe(dx, dy);
      expect({ dx, dy, sideToSide: runsSideToSide(cutAngle(from, to)) }).toEqual({ dx, dy, sideToSide: true });
    }
  });

  met("issue 20 control: a swipe that is already exactly up-down or exactly sideways keeps its direction", () => {
    expect(runsTopToBottom(cutAngle(...swipe(0, 40)))).toBe(true);
    expect(runsSideToSide(cutAngle(...swipe(40, 0)))).toBe(true);
  });

  met("issue 20: a sliced fruit always leaves exactly two halves, starting where the fruit was", () => {
    const fruit = { x: 30, y: 20, vx: 5, vy: -8, angle: 0.4 };
    for (const angle of [0, Math.PI / 2, 1]) {
      const halves = splitHalves(fruit, angle);
      expect(halves).toHaveLength(2);
      for (const h of halves) expect({ x: h.x, y: h.y }).toEqual({ x: 30, y: 20 });
    }
  });

  met("issue 20: the two halves move apart, across the cut line", () => {
    const still = { x: 0, y: 0, vx: 0, vy: 0, angle: 0 };
    const [a, b] = splitHalves(still, Math.PI / 2); // cut top to bottom: halves go left and right
    expect(Math.sign(a.vx)).toBe(-Math.sign(b.vx));
    expect(Math.abs(a.vx)).toBeGreaterThan(0);
    expect(Math.abs(a.vy)).toBeLessThan(1e-9);
  });
});

describe("Requirements: fruit are drawn from image files", () => {
  met("issue 33: a fruit type's image file is its name in lower case, spaces as hyphens, ending .svg", () => {
    expect(["Apple", "Green Apple", "Kiwi"].map(fruitPictureFile)).toEqual(["apple.svg", "green-apple.svg", "kiwi.svg"]);
  });

  met("issue 33: a name that could reach outside the image folder has no image file", () => {
    expect(["../secret", "a/b", "", "Apple.svg"].map(fruitPictureFile)).toEqual([null, null, null, null]);
  });
});
