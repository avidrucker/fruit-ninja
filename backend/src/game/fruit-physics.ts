import type { FieldPoint, LaunchedFruit, World } from '../shared/protocol';
import { FruitSymbol } from './fruit.types';

/**
 * A wide field like Fruit Ninja's (16:9). Gravity is chosen so a fruit lobbed to near the top
 * hangs in the air for about 2.2 s, which is what makes it sliceable but not slow.
 */
export const WORLD: World = { width: 160, height: 90, gravity: 130 };

export type Rng = () => number;

export interface FruitConfig {
  name: string;
  symbol: FruitSymbol;
  /** Radius in field units. About 18% of the field's height across on average; see SIZE_JITTER. */
  radius: number;
}

/** Fruit are large and close in size: the smallest is two thirds the largest. */
export const FRUIT_TYPES: readonly FruitConfig[] = [
  { name: 'Watermelon', symbol: '🍉', radius: 10 },
  { name: 'Pineapple', symbol: '🍍', radius: 9.5 },
  { name: 'Banana', symbol: '🍌', radius: 8.5 },
  { name: 'Apple', symbol: '🍎', radius: 8 },
  { name: 'Orange', symbol: '🍊', radius: 8 },
  { name: 'Peach', symbol: '🍑', radius: 7.5 },
  { name: 'Grapes', symbol: '🍇', radius: 7 },
  { name: 'Kiwi', symbol: '🥝', radius: 7 },
  { name: 'Strawberry', symbol: '🍓', radius: 6.5 },
  { name: 'Cherry', symbol: '🍒', radius: 6.5 },
];

/** Each fruit is its type's size ± this fraction. */
export const SIZE_JITTER = 0.05;
/** Share of fruit thrown in from each side; the rest come up from the bottom. */
export const SIDE_SHARE = 0.125;

const between = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);

/**
 * The launch speed that makes a fruit starting at (x0, y0) peak at (apexX, apexY).
 * Rising from y0 to apexY under gravity g takes vy = sqrt(2 g h) and t = vy / g.
 */
export function aimAt(
  world: World,
  from: FieldPoint,
  apex: FieldPoint,
): { vx: number; vy: number } {
  const rise = Math.max(1, from.y - apex.y);
  const vy = Math.sqrt(2 * world.gravity * rise);
  const timeToApex = vy / world.gravity;
  return { vx: (apex.x - from.x) / timeToApex, vy: -vy };
}

/**
 * Lobs one fruit. Most come up from just below the bottom edge and peak in the upper half;
 * some are thrown in from the left or right edge, lower down, and peak high.
 */
export function launchFruit(
  rng: Rng,
  newId: () => string,
  launchedAt: number,
  world: World = WORLD,
): LaunchedFruit {
  const { width: W, height: H } = world;
  const type = FRUIT_TYPES[Math.min(FRUIT_TYPES.length - 1, Math.floor(rng() * FRUIT_TYPES.length))];
  const radius = type.radius * between(rng, 1 - SIZE_JITTER, 1 + SIZE_JITTER);
  const roll = rng();
  let from: FieldPoint;
  let apex: FieldPoint;
  if (roll < 2 * SIDE_SHARE) {
    // Thrown in low from a side, peaking high in that side's half: a lob across, not a dart.
    const left = roll < SIDE_SHARE;
    from = { x: left ? -radius : W + radius, y: between(rng, 0.55 * H, 0.8 * H) };
    const reach = between(rng, 0.25 * W, 0.5 * W);
    apex = { x: left ? reach : W - reach, y: between(rng, 0.08 * H, 0.25 * H) };
  } else {
    // Mostly upwards: the peak is at most a fifth of the field's width to either side of the
    // start, so a fruit doesn't cross the whole field and leave by a side after a second.
    from = { x: between(rng, 0.15 * W, 0.85 * W), y: H + radius };
    const drift = between(rng, -0.2 * W, 0.2 * W);
    apex = {
      x: Math.min(0.8 * W, Math.max(0.2 * W, from.x + drift)),
      y: between(rng, 0.05 * H, 0.5 * H),
    };
  }
  const { vx, vy } = aimAt(world, from, apex);
  const spinSpeed = between(rng, 1, 4);
  return {
    id: newId(),
    name: type.name,
    symbol: type.symbol,
    radius,
    x0: from.x,
    y0: from.y,
    vx,
    vy,
    angle0: between(rng, 0, 2 * Math.PI),
    spin: rng() < 0.5 ? -spinSpeed : spinSpeed,
    launchedAt,
  };
}

/** Where a fruit is at `now` (server ms). The same formula runs in the browser (lib/arc.js). */
export function positionAt(f: LaunchedFruit, now: number, world: World = WORLD) {
  const t = (now - f.launchedAt) / 1000;
  return {
    x: f.x0 + f.vx * t,
    y: f.y0 + f.vy * t + 0.5 * world.gravity * t * t,
    angle: f.angle0 + f.spin * t,
  };
}

/** Whether a fruit has left the field for good: below it and falling, or past a side and leaving. */
export function isGone(f: LaunchedFruit, now: number, world: World = WORLD): boolean {
  const { x, y } = positionAt(f, now, world);
  const t = (now - f.launchedAt) / 1000;
  const falling = f.vy + world.gravity * t > 0;
  return (
    (falling && y - f.radius > world.height) ||
    (f.vx < 0 && x + f.radius < 0) ||
    (f.vx > 0 && x - f.radius > world.width)
  );
}

/**
 * How many fruit a wave throws, `progress` being how far through the round we are (0 to 1):
 * one or two at first, four to six at the end.
 */
export function waveSize(progress: number, rng: Rng): number {
  const p = Math.min(1, Math.max(0, progress));
  const min = 1 + Math.round(3 * p);
  const max = 2 + Math.round(4 * p);
  return min + Math.floor(rng() * (max - min + 1));
}

/** The pause before the next wave: 1.6 s at first, 1.1 s at the end. */
export function waveGapMs(progress: number): number {
  return 1600 - 500 * Math.min(1, Math.max(0, progress));
}

/** Distance from point p to the segment a–b. */
export function distanceToSegment(p: FieldPoint, a: FieldPoint, b: FieldPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** How far back a slice may be: covers the network trip and the client's frame timing. */
export const SLICE_WINDOW_MS = 300;
/** Slack around the radius, for the client's rounding and its estimate of the server clock. */
export const SLICE_TOLERANCE = 1.5;

/**
 * Whether the swipe segment from–to passed over the fruit at some moment in the last
 * SLICE_WINDOW_MS. This is what stops a client scoring fruit it never swiped.
 */
export function wasCut(
  f: LaunchedFruit,
  from: FieldPoint,
  to: FieldPoint,
  now: number,
  world: World = WORLD,
): boolean {
  for (let back = 0; back <= SLICE_WINDOW_MS; back += 25) {
    const at = now - back;
    if (at < f.launchedAt) break;
    if (distanceToSegment(positionAt(f, at, world), from, to) <= f.radius + SLICE_TOLERANCE)
      return true;
  }
  return false;
}

/**
 * Bonus points for cutting `added` more fruit in a swipe that had already cut `before`.
 * Fruit Ninja's rule: a combo of n fruit (n ≥ 3) is worth n extra, so the third fruit brings +3
 * and each one after it +1.
 */
export function comboBonus(before: number, added: number): number {
  let bonus = 0;
  for (let n = before + 1; n <= before + added; n++) bonus += n === 3 ? 3 : n > 3 ? 1 : 0;
  return bonus;
}
