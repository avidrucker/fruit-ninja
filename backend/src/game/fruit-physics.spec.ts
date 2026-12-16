import {
  FIELD_SIZE,
  FRUIT_TYPES,
  Fruit,
  GRAVITY,
  pickFruitType,
  spawnFruit,
  stepFruits,
  toView,
} from './fruit-physics';

/** Cycles through fixed values so every random draw is known. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

const fruit = (over: Partial<Fruit> = {}): Fruit => ({
  id: 'f1',
  name: 'Apple',
  symbol: '🍎',
  score: 5,
  radius: 5,
  x: 50,
  y: 10,
  dx: 0,
  dy: 0.5,
  speed: 1.5,
  ...over,
});

describe('pickFruitType', () => {
  it('picks the first type at the bottom of the range and the last at the top', () => {
    expect(pickFruitType(() => 0).name).toBe('Apple');
    expect(pickFruitType(() => 0.999999).name).toBe('Watermelon');
  });

  it('weights common fruit above rare fruit', () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const name = pickFruitType(() => i / 1000).name;
      counts[name] = (counts[name] ?? 0) + 1;
    }
    expect(counts.Apple).toBeGreaterThan(counts.Watermelon * 5);
  });
});

describe('spawnFruit', () => {
  it.each([0, 0.5, 0.999])('always spawns fully inside the field (rng=%p)', (r) => {
    for (const type of FRUIT_TYPES) {
      const typeIndex = FRUIT_TYPES.indexOf(type);
      // First draw picks the type; the rest come from r.
      const f = spawnFruit(seq((typeIndex + 0.5) / FRUIT_TYPES.length, r, r, r, r), () => 'id');
      expect(f.x - f.radius).toBeGreaterThanOrEqual(0);
      expect(f.x + f.radius).toBeLessThanOrEqual(FIELD_SIZE);
    }
  });

  it('uses the id factory', () => {
    expect(spawnFruit(() => 0.5, () => 'abc').id).toBe('abc');
  });
});

describe('stepFruits', () => {
  it('applies gravity and moves down', () => {
    const [f] = stepFruits([fruit({ y: 10, dy: 0.5 })]);
    expect(f.dy).toBeCloseTo(0.5 + GRAVITY);
    expect(f.y).toBeCloseTo(10 + 0.5 + GRAVITY);
  });

  it('caps the fall speed at half the fruit speed', () => {
    const [f] = stepFruits([fruit({ dy: 5, speed: 1.2 })]);
    expect(f.dy).toBeCloseTo(0.6);
  });

  it('keeps sub-unit sideways drift instead of rounding it away', () => {
    let fruits = [fruit({ x: 50, dx: 0.1, speed: 1 })];
    for (let i = 0; i < 10; i++) fruits = stepFruits(fruits);
    expect(fruits[0].x).toBeCloseTo(51);
  });

  it('bounces off the left and right walls', () => {
    const [left] = stepFruits([fruit({ x: 5.05, dx: -0.1, speed: 1, radius: 5 })]);
    expect(left.x).toBe(5);
    expect(left.dx).toBeGreaterThan(0);
    const [right] = stepFruits([fruit({ x: 94.95, dx: 0.1, speed: 1, radius: 5 })]);
    expect(right.x).toBe(95);
    expect(right.dx).toBeLessThan(0);
  });

  it('removes a fruit only once it has fallen wholly below the field', () => {
    expect(stepFruits([fruit({ y: FIELD_SIZE + 4, radius: 5, dy: 0.5 })])).toHaveLength(1);
    expect(stepFruits([fruit({ y: FIELD_SIZE + 5, radius: 5, dy: 0.5 })])).toHaveLength(0);
  });

  it('does not mutate its input', () => {
    const input = [fruit()];
    const before = JSON.stringify(input);
    stepFruits(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('toView', () => {
  it('rounds to two decimals and drops physics internals', () => {
    expect(toView(fruit({ x: 1.23456, y: 2.34567, radius: 3.33333 }))).toEqual({
      id: 'f1', name: 'Apple', symbol: '🍎', x: 1.23, y: 2.35, radius: 3.33, score: 5,
    });
  });
});
