/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { Injectable, OnModuleInit } from '@nestjs/common';
import { MatrixService } from '../matrix/matrix.service';
import { GameEventsService } from '../events/game-events.service';
import { Fruit, HalfSide } from '../fruit.entity';
import { FruitSymbol } from '../fruit.types';

interface FruitConfig {
  name: string;
  symbol: FruitSymbol;
  speed: number;
  score: number;
  radius: number;
  rarity: number;
}

// How fruit enter the playfield.
//   'launch': thrown inward and upward from the left or right edge; gravity brings them back down.
//   'fall':   dropped from the top edge (how the game worked before the launch mode).
export type SpawnMode = 'launch' | 'fall';

// The launch mode's numbers. Positions are in matrix cells (0..99, y grows downward) and speeds in cells per tick.
// They are chosen so that every fruit's highest point stays inside the playfield: the tallest throw from the
// highest start rises about 60 cells from row 62.
export const LAUNCH = {
  gravity: 1 / 40,
  // The first and last columns the matrix accepts a fruit's centre in (see MatrixService.isInBounds).
  leftEdgeX: 10,
  rightEdgeX: 89,
  // The lower part of the playfield, where fruit start.
  startYMin: 62,
  startYMax: 85,
  // Upward speed at the start.
  upSpeedMin: 1.4,
  upSpeedMax: 1.75,
  // Speed toward the middle of the playfield.
  inwardSpeedMin: 0.2,
  inwardSpeedMax: 0.5,
};

// How a sliced fruit is split. 'vertical' means the cut line runs top to bottom, leaving a left and a right half;
// 'horizontal' means it runs side to side, leaving a top and a bottom half.
export type SplitDirection = 'vertical' | 'horizontal';

// The part of a swipe that hit a fruit: how far it moved sideways (dx) and up or down (dy). Only the two sizes
// are compared, so the unit does not matter.
export interface Swipe {
  dx: number;
  dy: number;
}

// The split a swipe gives: vertical when it moved further up or down than sideways, horizontal otherwise.
// A tie, and a swipe that is missing or not made of real numbers, gives horizontal.
export function splitDirection(swipe?: Partial<Swipe> | null): SplitDirection {
  const dx = Number(swipe?.dx);
  const dy = Number(swipe?.dy);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 'horizontal';
  return Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
}

// The halves' numbers. Positions are in matrix cells (y grows downward) and speeds in cells per tick.
export const HALVES = {
  gravity: 1 / 40,
  // How fast the two halves move apart, across the cut line.
  apartSpeed: 0.25,
  // A small hop at the moment of the cut (negative is up the screen).
  hopSpeed: -0.3,
  // A half is removed once its centre is this far outside the 100-cell playfield.
  removeMargin: 15,
};

@Injectable()
export class FruitWorkerService implements OnModuleInit {
  private gameRooms: Map<
    string,
    {
      fruits: Fruit[];
      // The halves of sliced fruit, still falling. They are not fruit: they cannot be sliced and score nothing.
      halves: Fruit[];
      intervalId: NodeJS.Timeout;
      mode: SpawnMode;
    }
  > = new Map();

  private fruitTypes: FruitConfig[] = [
    {
      name: 'Apple',
      symbol: '🍎',
      speed: 2.0,
      score: 5,
      radius: 6,
      rarity: 0.1, // Common
    },
    {
      name: 'Orange',
      symbol: '🍊',
      speed: 1.8,
      score: 8,
      radius: 10,
      rarity: 0.3,
    },
    {
      name: 'Banana',
      symbol: '🍌',
      speed: 1.5,
      score: 10,
      radius: 3,
      rarity: 0.5,
    },
    {
      name: 'Cherry',
      symbol: '🍒',
      speed: 2.2,
      score: 15,
      radius: 8,
      rarity: 0.7,
    },
    {
      name: 'Watermelon',
      symbol: '🍉',
      speed: 1.2,
      score: 20,
      radius: 10,
      rarity: 0.9,
    },
  ];

  constructor(
    private readonly matrix: MatrixService,
    private readonly events: GameEventsService,
  ) {}

  onModuleInit() {
    // Remove the auto-start loop
  }

  // The mode a room gets when none is asked for: 'launch', unless the environment variable FRUIT_SPAWN_MODE is 'fall'.
  defaultSpawnMode(): SpawnMode {
    return process.env.FRUIT_SPAWN_MODE === 'fall' ? 'fall' : 'launch';
  }

  // Whether a sliced fruit leaves two falling halves. On, unless the environment variable FRUIT_HALVES is 'off',
  // in which case a sliced fruit just disappears (how the game worked before halves).
  halvesEnabled(): boolean {
    return process.env.FRUIT_HALVES !== 'off';
  }

  startGameForRoom(
    roomCode: string,
    mode: SpawnMode = this.defaultSpawnMode(),
  ) {
    if (this.gameRooms.has(roomCode)) {
      return; // Game already running for this room
    }

    this.gameRooms.set(roomCode, {
      mode,
      fruits: [],
      halves: [],
      intervalId: setInterval(() => {
        this.moveFruitsForRoom(roomCode);
      }, 16), // 60 FPS: 1000ms / 60 ≈ 16ms per frame
    });
  }

  stopGameForRoom(roomCode: string) {
    const room = this.gameRooms.get(roomCode);
    if (room) {
      clearInterval(room.intervalId);
      this.gameRooms.delete(roomCode);
    }
  }

  spawnFruitForRoom(roomCode: string) {
    const room = this.gameRooms.get(roomCode);
    if (!room) return;

    const fruitConfig = this.selectFruitType();

    const baseRadius = fruitConfig.radius;
    const variation = baseRadius * 0.3;
    const randomRadius =
      baseRadius + (Math.random() * variation * 2 - variation);

    const randomSpeed = 1.0 + Math.random();

    if (room.mode === 'launch') {
      const fromLeft = Math.random() < 0.5;
      const between = (min: number, max: number) =>
        min + Math.random() * (max - min);
      const inward = between(LAUNCH.inwardSpeedMin, LAUNCH.inwardSpeedMax);

      room.fruits.push(
        new Fruit({
          name: fruitConfig.name,
          symbol: fruitConfig.symbol,
          radius: Math.max(0.5, randomRadius),
          score: fruitConfig.score,
          speed: randomSpeed,
          initialSpeed: randomSpeed,
          x: fromLeft ? LAUNCH.leftEdgeX : LAUNCH.rightEdgeX,
          y: between(LAUNCH.startYMin, LAUNCH.startYMax),
          dx: fromLeft ? inward : -inward,
          dy: -between(LAUNCH.upSpeedMin, LAUNCH.upSpeedMax), // negative is up the screen
        }),
      );
      return;
    }

    const fruit = new Fruit({
      name: fruitConfig.name,
      symbol: fruitConfig.symbol,
      radius: Math.max(0.5, randomRadius),
      score: fruitConfig.score,
      speed: randomSpeed,
      initialSpeed: randomSpeed,
      x:
        Math.floor(Math.random() * (100 - fruitConfig.radius * 2)) +
        fruitConfig.radius,
      y: 0,
      dx: (Math.random() - 0.5) * 0.3, // Reduced horizontal drift
      dy: 0.5, // Reduced initial vertical speed
    });

    room.fruits.push(fruit);
  }

  private selectFruitType(): FruitConfig {
    const probs = this.fruitTypes.map((f) => 1 - f.rarity);
    const sum = probs.reduce((a, b) => a + b, 0);
    const r = Math.random() * sum;

    let acc = 0;
    for (let i = 0; i < this.fruitTypes.length; i++) {
      acc += probs[i];
      if (r < acc) return this.fruitTypes[i];
    }
    return this.fruitTypes[0];
  }

  private applyGravityForRoom(roomCode: string) {
    const room = this.gameRooms.get(roomCode);
    if (!room) return;

    const GRAVITY = 0.08; // Reduced gravity for smoother fall

    for (const fruit of room.fruits) {
      fruit.dy += GRAVITY;

      const maxFallSpeed = fruit.initialSpeed * 0.5;
      fruit.dy = Math.min(fruit.dy, maxFallSpeed);
    }
  }

  // Speed boost for specific fruit types
  boostFruitTypeForRoom(
    roomCode: string,
    fruitName: string,
    speedMultiplier: number,
  ) {
    const room = this.gameRooms.get(roomCode);
    if (!room) return 0;

    const boostedCount = room.fruits
      .filter((f) => f.name === fruitName)
      .map((f) => {
        f.speed *= speedMultiplier;
        return f;
      }).length;

    return boostedCount;
  }

  moveFruitsForRoom(roomCode: string) {
    const room = this.gameRooms.get(roomCode);
    if (!room) return;

    if (Math.random() < 0.05) this.spawnFruitForRoom(roomCode);

    if (room.mode === 'launch') {
      this.moveLaunchedFruits(room);
    } else {
      this.applyGravityForRoom(roomCode);

      for (const f of room.fruits) {
        this.matrix.clearFruit(f);
      }

      for (const f of room.fruits) {
        f.x = Math.round(f.x + f.dx * f.initialSpeed);
        f.y = Math.round(f.y + f.dy);

        if (!this.matrix.isInBounds(f.x, f.y)) {
          room.fruits = room.fruits.filter((ff) => ff.id !== f.id);
          continue;
        }

        this.matrix.drawFruit(f);
      }
    }

    this.moveHalves(room);

    this.events.broadcastMatrix({
      roomCode,
      matrix: this.matrix.getMatrix(),
      fruits: [
        ...room.fruits.map((f) => ({
          id: f.id,
          name: f.name,
          symbol: f.symbol,
          // Whole cells: launched fruit keep fractions of a cell between ticks, and clients expect whole numbers.
          x: Math.round(f.x),
          y: Math.round(f.y),
          speed: f.initialSpeed || f.speed,
          score: f.score,
          radius: f.radius,
        })),
        // Halves travel in the same list, marked with `half`. They are never in the matrix, so a client draws
        // them from this list, at these positions (hundredths of a cell, for smooth falling).
        ...room.halves.map((h) => ({
          id: h.id,
          name: h.name,
          symbol: h.symbol,
          x: Math.round(h.x * 100) / 100,
          y: Math.round(h.y * 100) / 100,
          speed: h.initialSpeed || h.speed,
          score: 0,
          radius: h.radius,
          half: h.half,
        })),
      ],
    });
  }

  // One tick of the launch mode: gravity, then movement. A fruit keeps its exact position (fractions of a cell)
  // from tick to tick, so the slow part of its arc near the top is not lost to rounding; only the matrix cell it
  // is drawn in is a whole number. A fruit is removed once it is back inside the rows of the matrix but outside
  // the cells the matrix accepts, which is how it leaves through the bottom or a side.
  private moveLaunchedFruits(room: { fruits: Fruit[] }) {
    const onMatrix = (f: Fruit) => Math.round(f.y) >= 0;

    for (const f of room.fruits) {
      if (onMatrix(f)) this.matrix.clearFruit(f);
    }

    const kept: Fruit[] = [];
    for (const f of room.fruits) {
      f.dy += LAUNCH.gravity;
      f.x += f.dx;
      f.y += f.dy;

      if (!onMatrix(f)) {
        kept.push(f); // above the top row: not drawn, and it will come back down
        continue;
      }
      if (!this.matrix.isInBounds(Math.round(f.x), Math.round(f.y))) continue;

      this.matrix.drawFruit(f);
      kept.push(f);
    }
    room.fruits = kept;
  }

  // One tick for the halves of sliced fruit, in every mode: gravity, then movement. A half is removed once it
  // is well outside the playfield.
  private moveHalves(room: { halves: Fruit[] }) {
    const low = -HALVES.removeMargin;
    const high = 100 + HALVES.removeMargin;
    room.halves = room.halves.filter((h) => {
      h.dy += HALVES.gravity;
      h.x += h.dx;
      h.y += h.dy;
      return h.x >= low && h.x <= high && h.y <= high;
    });
  }

  // The two halves a fruit leaves when cut: both start where the fruit was, and move apart across the cut line.
  private halvesOf(fruit: Fruit, direction: SplitDirection): Fruit[] {
    const sides: [HalfSide, number, number][] =
      direction === 'vertical'
        ? [
            ['left', -HALVES.apartSpeed, HALVES.hopSpeed],
            ['right', HALVES.apartSpeed, HALVES.hopSpeed],
          ]
        : [
            ['top', 0, HALVES.hopSpeed - HALVES.apartSpeed],
            ['bottom', 0, HALVES.hopSpeed + HALVES.apartSpeed],
          ];

    return sides.map(
      ([half, dx, dy]) =>
        new Fruit({
          name: fruit.name,
          symbol: fruit.symbol,
          radius: fruit.radius,
          score: 0,
          speed: fruit.speed,
          initialSpeed: fruit.initialSpeed,
          x: fruit.x,
          y: fruit.y,
          dx,
          dy,
          half,
        }),
    );
  }

  // Utility methods for game control
  setGlobalSpeedMultiplierForRoom(roomCode: string, multiplier: number) {
    const room = this.gameRooms.get(roomCode);
    if (!room) return;

    for (const fruit of room.fruits) {
      fruit.speed *= multiplier;
    }
  }

  getFruitStatsForRoom(roomCode: string) {
    const room = this.gameRooms.get(roomCode);
    if (!room) return null;

    return {
      totalFruits: room.fruits.length,
      fruitsByType: room.fruits.reduce(
        (acc, fruit) => {
          acc[fruit.name] = (acc[fruit.name] || 0) + 1;
          return acc;
        },
        {} as Record<string, number>,
      ),
      averageSpeed:
        room.fruits.reduce((sum, f) => sum + f.speed, 0) / room.fruits.length ||
        0,
    };
  }

  // Slices a whole fruit: removes it, leaves its two halves (unless halves are switched off), and gives its score.
  // The swipe decides whether the split is vertical or horizontal. Gives 0, and changes nothing, when the id is
  // not a whole fruit in this room: an unknown id, a fruit already sliced, or a half.
  sliceFruit(
    roomCode: string,
    fruitId: string,
    swipe?: Partial<Swipe> | null,
  ): number {
    const room = this.gameRooms.get(roomCode);
    if (!room) return 0;

    const fruitIndex = room.fruits.findIndex((f) => f.id === fruitId);
    if (fruitIndex === -1) return 0;

    const fruit = room.fruits[fruitIndex];

    this.matrix.clearFruit(fruit);

    room.fruits.splice(fruitIndex, 1);

    if (this.halvesEnabled()) {
      room.halves.push(...this.halvesOf(fruit, splitDirection(swipe)));
    }

    return fruit.score;
  }
}
