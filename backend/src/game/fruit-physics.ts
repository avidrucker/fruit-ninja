import { FruitView } from '../shared/protocol';
import { FruitSymbol } from './fruit.types';

/** The play field is FIELD_SIZE × FIELD_SIZE units; y grows downwards. */
export const FIELD_SIZE = 100;
export const GRAVITY = 0.08;
export const SPAWN_CHANCE_PER_TICK = 0.05;

export type Rng = () => number;

export interface FruitConfig {
  name: string;
  symbol: FruitSymbol;
  score: number;
  radius: number;
  /** 0 = always picked, 1 = never: the weight of a type is 1 - rarity. */
  rarity: number;
}

export const FRUIT_TYPES: readonly FruitConfig[] = [
  { name: 'Apple', symbol: '🍎', score: 5, radius: 6, rarity: 0.1 },
  { name: 'Orange', symbol: '🍊', score: 8, radius: 10, rarity: 0.3 },
  { name: 'Banana', symbol: '🍌', score: 10, radius: 3, rarity: 0.5 },
  { name: 'Cherry', symbol: '🍒', score: 15, radius: 8, rarity: 0.7 },
  { name: 'Watermelon', symbol: '🍉', score: 20, radius: 10, rarity: 0.9 },
];

export interface Fruit {
  id: string;
  name: string;
  symbol: FruitSymbol;
  score: number;
  radius: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** In [1, 2): scales sideways drift and caps the fall speed. */
  speed: number;
}

export function pickFruitType(rng: Rng, types: readonly FruitConfig[] = FRUIT_TYPES): FruitConfig {
  const weights = types.map((t) => 1 - t.rarity);
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < types.length; i++) {
    r -= weights[i];
    if (r < 0) return types[i];
  }
  return types[types.length - 1];
}

export function spawnFruit(rng: Rng, newId: () => string): Fruit {
  const type = pickFruitType(rng);
  const radius = Math.max(0.5, type.radius * (0.7 + rng() * 0.6));
  return {
    id: newId(),
    name: type.name,
    symbol: type.symbol,
    score: type.score,
    radius,
    // Fully inside the field, so no fruit is born out of bounds.
    x: radius + rng() * (FIELD_SIZE - 2 * radius),
    y: 0,
    dx: (rng() - 0.5) * 0.3,
    dy: 0.5,
    speed: 1 + rng(),
  };
}

/**
 * Advances every fruit one tick and returns the ones still in play. Fruits bounce off the side
 * walls and leave once they have fallen wholly below the field.
 */
export function stepFruits(fruits: readonly Fruit[]): Fruit[] {
  const next: Fruit[] = [];
  for (const f of fruits) {
    const dy = Math.min(f.dy + GRAVITY, f.speed * 0.5);
    let dx = f.dx;
    let x = f.x + dx * f.speed;
    if (x < f.radius) {
      x = f.radius;
      dx = Math.abs(dx);
    } else if (x > FIELD_SIZE - f.radius) {
      x = FIELD_SIZE - f.radius;
      dx = -Math.abs(dx);
    }
    const y = f.y + dy;
    if (y - f.radius > FIELD_SIZE) continue;
    next.push({ ...f, x, y, dx, dy });
  }
  return next;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function toView(f: Fruit): FruitView {
  return {
    id: f.id,
    name: f.name,
    symbol: f.symbol,
    x: round2(f.x),
    y: round2(f.y),
    radius: round2(f.radius),
    score: f.score,
  };
}
