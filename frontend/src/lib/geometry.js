// @ts-check
/** @typedef {{ x: number, y: number }} Point */

/**
 * Whether the segment start→end passes within `radius` of `center`. A zero-length segment
 * (a click without movement) counts as the point itself.
 * @param {Point} start @param {Point} end @param {Point} center @param {number} radius
 */
export function segmentHitsCircle(start, end, center, radius) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0
    ? 0
    : Math.max(0, Math.min(1, ((center.x - start.x) * dx + (center.y - start.y) * dy) / lengthSq));
  const cx = start.x + t * dx - center.x;
  const cy = start.y + t * dy - center.y;
  return cx * cx + cy * cy <= radius * radius;
}

/**
 * The fruits a swipe from `start` to `end` cuts, in field units (pixels / cellSize).
 * @template {{ x: number, y: number, radius: number }} F
 * @param {Point} start @param {Point} end @param {Iterable<F>} fruits @param {number} cellSize
 * @returns {F[]}
 */
export function slicedFruits(start, end, fruits, cellSize) {
  const hits = [];
  for (const f of fruits) {
    const center = { x: f.x * cellSize, y: f.y * cellSize };
    if (segmentHitsCircle(start, end, center, f.radius * cellSize)) hits.push(f);
  }
  return hits;
}
