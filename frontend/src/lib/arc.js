// @ts-check
/** @typedef {import('./protocol.js').LaunchedFruit} LaunchedFruit */
/** @typedef {import('./protocol.js').World} World */

/**
 * Where a fruit is at `now` (server-clock ms): a ballistic arc from its launch values. The server
 * runs the same formula (fruit-physics.ts); both are tested against backend/src/shared/arc-cases.json.
 * @param {LaunchedFruit} f @param {number} now @param {World} world
 */
export function positionAt(f, now, world) {
  const t = (now - f.launchedAt) / 1000;
  return {
    x: f.x0 + f.vx * t,
    y: f.y0 + f.vy * t + 0.5 * world.gravity * t * t,
    angle: f.angle0 + f.spin * t,
  };
}

/** The fruit's velocity at `now`, units per second. @param {LaunchedFruit} f @param {number} now @param {World} world */
export function velocityAt(f, now, world) {
  const t = (now - f.launchedAt) / 1000;
  return { vx: f.vx, vy: f.vy + world.gravity * t };
}

/**
 * Whether a fruit has left the field for good: below it and falling, or past a side and leaving.
 * @param {LaunchedFruit} f @param {number} now @param {World} world
 */
export function isGone(f, now, world) {
  const { x, y } = positionAt(f, now, world);
  const falling = velocityAt(f, now, world).vy > 0;
  return (
    (falling && y - f.radius > world.height) ||
    (f.vx < 0 && x + f.radius < 0) ||
    (f.vx > 0 && x - f.radius > world.width)
  );
}
