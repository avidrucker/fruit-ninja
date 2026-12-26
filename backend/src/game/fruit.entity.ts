import { FruitSymbol } from './fruit.types';
import { randomUUID } from 'crypto';

// The four halves a sliced fruit can leave: left and right from a vertical split, top and bottom from a
// horizontal split.
export type HalfSide = 'left' | 'right' | 'top' | 'bottom';

export class Fruit {
  id: string;
  name: string;
  symbol: FruitSymbol;
  score: number;
  radius: number;
  x: number;
  y: number;
  speed: number;
  initialSpeed: number;
  dx: number;
  dy: number;
  // Set only on a half of a sliced fruit: which half it is. A whole fruit has none.
  half?: HalfSide;

  constructor(params: Omit<Fruit, 'id' | 'getBounds'>) {
    Object.assign(this, params);
    this.id = randomUUID();
  }

  getBounds(): { x: number; y: number }[] {
    const cells: { x: number; y: number }[] = [];
    cells.push({ x: Math.round(this.x), y: Math.round(this.y) });
    return cells;
  }
}
