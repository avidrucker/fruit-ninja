// @ts-check
// The maths behind the game's feedback: halves, juice, the blade trail, popups and shake. Kept as
// plain functions so the feel can be tuned and tested without a canvas.
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ x: number, y: number, vx: number, vy: number, angle: number, spin: number }} Body */
/** @typedef {() => number} Rng */

/** Juice colour per fruit (0xRRGGBB). */
export const JUICE = /** @type {Record<string, number>} */ ({
  Watermelon: 0xe8394a,
  Pineapple: 0xf7d046,
  Banana: 0xf5e663,
  Apple: 0xf0e0b0,
  Orange: 0xff9a1f,
  Peach: 0xffb07a,
  Grapes: 0x8e44ad,
  Kiwi: 0x8fcb3d,
  Strawberry: 0xe0283c,
  Cherry: 0xb0102a,
});
export const DEFAULT_JUICE = 0xffd166;

/** The direction of a cut, in radians. @param {Point} from @param {Point} to */
export const cutAngle = (from, to) => Math.atan2(to.y - from.y, to.x - from.x);

/** How hard the halves are pushed apart, units per second. */
export const SPLIT_SPEED = 18;

/**
 * The two halves of a cut fruit, first the one on the left of the cut's direction. They keep the
 * fruit's motion and its turn (so the picture doesn't jump), are pushed apart across the cut
 * line, and spin away from each other.
 * @param {Point & { vx: number, vy: number, angle: number }} fruit position, velocity and turn at the cut
 * @param {number} angle the cut's direction
 * @returns {[Body, Body]}
 */
export function splitHalves(fruit, angle) {
  // Unit normal to the cut line.
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  /** @param {number} sign */
  const half = (sign) => ({
    x: fruit.x,
    y: fruit.y,
    vx: fruit.vx + sign * nx * SPLIT_SPEED,
    vy: fruit.vy + sign * ny * SPLIT_SPEED,
    angle: fruit.angle,
    spin: sign * 2.5,
  });
  return [half(-1), half(1)];
}

/** One step of free flight under gravity. @param {Body} b @param {number} dt seconds @param {number} gravity */
export function stepBody(b, dt, gravity) {
  const vy = b.vy + gravity * dt;
  return { ...b, x: b.x + b.vx * dt, y: b.y + vy * dt, vy, angle: b.angle + b.spin * dt };
}

/**
 * Juice drops sprayed from a cut, mostly along the swipe and a little either side.
 * @param {Point} at @param {number} angle the cut's direction @param {number} count @param {Rng} rng
 */
export function juiceDrops(at, angle, count, rng) {
  return Array.from({ length: count }, () => {
    const dir = angle + (rng() - 0.5) * 1.6;
    const speed = 20 + rng() * 45;
    return {
      x: at.x,
      y: at.y,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed - 10,
      size: 0.4 + rng() * 0.8,
      life: 0.45 + rng() * 0.35,
    };
  });
}

/** How long a point of the blade trail stays visible, ms. */
export const TRAIL_MS = 140;

/**
 * The blade trail as segments, newest last: each tapers and fades with age, so a quick swipe
 * leaves a sharp streak and a slow one barely any.
 * @param {(Point & { t: number })[]} points @param {number} now @param {number} [maxWidth]
 */
export function trailSegments(points, now, maxWidth = 1.6) {
  const fresh = points.filter((p) => now - p.t <= TRAIL_MS);
  const segments = [];
  for (let i = 1; i < fresh.length; i++) {
    const age = (now - fresh[i].t) / TRAIL_MS; // 0 newest … 1 oldest
    segments.push({ from: fresh[i - 1], to: fresh[i], width: maxWidth * (1 - age), alpha: 1 - age });
  }
  return segments;
}

/** Fruit Ninja's combo banner. @param {number} n fruit cut in one swipe (3 or more) */
export const comboText = (n) => `${n} Fruit Combo +${n}`;

/**
 * Screen shake offset at `elapsed` ms into a shake: strongest at the start, gone at `duration`.
 * @param {number} elapsed @param {number} duration @param {number} magnitude @param {Rng} rng
 */
export function shakeOffset(elapsed, duration, magnitude, rng) {
  if (elapsed >= duration || elapsed < 0) return { x: 0, y: 0 };
  const strength = magnitude * (1 - elapsed / duration);
  return { x: (rng() * 2 - 1) * strength, y: (rng() * 2 - 1) * strength };
}
