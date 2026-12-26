import { createHash } from 'crypto';
import { FruitWorkerService, LAUNCH } from './fruit-worker.service';
import { MatrixService } from '../matrix/matrix.service';
import { GameEventsService, MatrixUpdate } from '../events/game-events.service';

// A small seeded generator (mulberry32), so every run of a spec sees the same "random" numbers.
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Mode = 'launch' | 'fall';
type Seen = { id: string; x: number; y: number };

function makeWorker() {
  const events = new GameEventsService();
  const service = new FruitWorkerService(new MatrixService(), events);
  const frames: Seen[][] = [];
  const broadcasts: MatrixUpdate[] = [];
  events.matrixUpdate$.subscribe((u) => {
    broadcasts.push(u);
    frames.push(u.fruits.map((f) => ({ id: f.id, x: f.x, y: f.y })));
  });
  // The mode is passed untyped so this file also compiles against the code from before the launch mode existed.
  const start = (mode?: Mode) =>
    (
      service as unknown as { startGameForRoom: (r: string, m?: Mode) => void }
    ).startGameForRoom('ROOM', mode);
  return { service, frames, broadcasts, start };
}

// Spawns one fruit with the seed's numbers, then ticks with spawning switched off until it is gone.
// Gives the fruit's position at spawn and after every tick it survived.
function flightOfOneFruit(
  mode: Mode,
  seed: number,
): { xs: number[]; ys: number[]; ticks: number } {
  const { service, frames, start } = makeWorker();
  const random = jest.spyOn(Math, 'random').mockImplementation(seeded(seed));
  start(mode);
  service.spawnFruitForRoom('ROOM');
  random.mockImplementation(() => 0.99); // 0.99 is never below the 0.05 spawn chance
  const xs: number[] = [];
  const ys: number[] = [];
  let ticks = 0;
  for (; ticks < 2000; ticks++) {
    service.moveFruitsForRoom('ROOM');
    const frame = frames[frames.length - 1];
    if (frame.length === 0) break;
    xs.push(frame[0].x);
    ys.push(frame[0].y);
  }
  service.stopGameForRoom('ROOM');
  return { xs, ys, ticks };
}

// True when the heights first go up the screen (y gets smaller), then only down (y gets larger).
function risesThenFalls(ys: number[]): boolean {
  const apex = ys.indexOf(Math.min(...ys));
  if (apex === 0 || apex === ys.length - 1) return false;
  for (let i = 1; i <= apex; i++) if (ys[i] > ys[i - 1]) return false;
  for (let i = apex + 1; i < ys.length; i++)
    if (ys[i] < ys[i - 1]) return false;
  return true;
}

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

describe('FruitWorkerService physics', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    delete process.env.FRUIT_SPAWN_MODE;
  });

  describe('fall mode (the behavior from before the launch mode)', () => {
    it('gives exactly the positions the old code gave, for 600 ticks of seeded play', () => {
      const { service, broadcasts, start } = makeWorker();
      jest.spyOn(Math, 'random').mockImplementation(seeded(20261225));
      start('fall');
      for (let i = 0; i < 600; i++) service.moveFruitsForRoom('ROOM');
      service.stopGameForRoom('ROOM');
      const trace = broadcasts.map((u) =>
        u.fruits.map((f) => [f.name, f.x, f.y, f.radius, f.score, f.speed]),
      );
      const digest = createHash('sha256')
        .update(JSON.stringify(trace))
        .digest('hex');
      const spawned = new Set(
        broadcasts.flatMap((u) => u.fruits.map((f) => f.id as string)),
      ).size;
      // Recorded by running this same spec on commit 10cdf86, before any change to the worker.
      expect({ spawned, digest }).toEqual(GOLDEN);
    });

    it('control: a falling fruit starts on the top row and never goes up', () => {
      let flown = 0;
      for (const seed of SEEDS) {
        const { ys } = flightOfOneFruit('fall', seed);
        // The old code drops some fruit outside columns 10..89, and those are removed on their first tick.
        if (ys.length === 0) continue;
        flown++;
        expect(ys[0]).toBeLessThanOrEqual(1);
        expect(risesThenFalls(ys)).toBe(false);
        for (let i = 1; i < ys.length; i++)
          expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1]);
      }
      expect(flown).toBeGreaterThanOrEqual(100);
    });
  });

  describe('launch mode', () => {
    it('starts every fruit at the left or right edge, in the lower part of the playfield', () => {
      const sides = new Set<number>();
      for (const seed of SEEDS) {
        const { service, frames, start } = makeWorker();
        const random = jest
          .spyOn(Math, 'random')
          .mockImplementation(seeded(seed));
        start('launch');
        service.spawnFruitForRoom('ROOM');
        random.mockImplementation(() => 0.99);
        service.moveFruitsForRoom('ROOM');
        service.stopGameForRoom('ROOM');
        const [fruit] = frames[frames.length - 1];
        // After one tick a fruit is at most one cell in from its edge and has risen at most two cells.
        expect([10, 11, 88, 89]).toContain(fruit.x);
        expect(fruit.y).toBeGreaterThanOrEqual(LAUNCH.startYMin - 2);
        sides.add(fruit.x < 50 ? 10 : 89);
        random.mockRestore();
      }
      expect([...sides].sort()).toEqual([10, 89]); // both sides are used
    });

    it('sends every fruit up, then brings it down and out through the bottom', () => {
      for (const seed of SEEDS) {
        const { ys, ticks } = flightOfOneFruit('launch', seed);
        const apex = Math.min(...ys);
        expect(risesThenFalls(ys)).toBe(true);
        expect(ys[0] - apex).toBeGreaterThanOrEqual(20); // a real arc, not a wobble
        expect(apex).toBeGreaterThanOrEqual(0); // the top of the arc is on the playfield
        expect(ys[ys.length - 1]).toBeGreaterThan(ys[0]); // it ends lower than it started
        expect(ticks).toBeLessThan(400); // and it does leave
      }
    });

    it('moves every fruit toward the middle and never back', () => {
      for (const seed of SEEDS) {
        const { xs } = flightOfOneFruit('launch', seed);
        const inward = xs[0] < 50 ? 1 : -1;
        for (let i = 1; i < xs.length; i++)
          expect((xs[i] - xs[i - 1]) * inward).toBeGreaterThanOrEqual(0);
        expect((xs[xs.length - 1] - xs[0]) * inward).toBeGreaterThanOrEqual(15);
      }
    });

    it('slows near the top: a fruit spends at least 15 ticks within 2 cells of its highest point', () => {
      for (const seed of SEEDS) {
        const { ys } = flightOfOneFruit('launch', seed);
        const apex = Math.min(...ys);
        expect(ys.filter((y) => y - apex <= 2).length).toBeGreaterThanOrEqual(
          15,
        );
      }
    });

    it('keeps the tallest possible throw on the playfield', () => {
      // Every random number at its extreme: 0 picks the highest start, 0.999999 the fastest throw.
      for (const r of [0, 0.999999]) {
        const { service, frames, start } = makeWorker();
        const random = jest.spyOn(Math, 'random').mockImplementation(() => r);
        start('launch');
        service.spawnFruitForRoom('ROOM');
        // Height and upward speed are drawn independently; force the worst pair by hand.
        const room = (
          service as unknown as {
            gameRooms: Map<string, { fruits: { y: number; dy: number }[] }>;
          }
        ).gameRooms.get('ROOM')!;
        room.fruits[0].y = LAUNCH.startYMin;
        room.fruits[0].dy = -LAUNCH.upSpeedMax;
        random.mockImplementation(() => 0.99);
        let top = Infinity;
        for (
          let i = 0;
          i < 400 && (i === 0 || frames[frames.length - 1].length > 0);
          i++
        ) {
          service.moveFruitsForRoom('ROOM');
          for (const f of frames[frames.length - 1]) top = Math.min(top, f.y);
        }
        service.stopGameForRoom('ROOM');
        expect(top).toBeGreaterThanOrEqual(0);
        random.mockRestore();
      }
    });
  });

  describe('which mode a room gets', () => {
    const modeOfNewRoom = () => {
      const { service, start } = makeWorker();
      start();
      const mode = (
        service as unknown as { gameRooms: Map<string, { mode: string }> }
      ).gameRooms.get('ROOM')!.mode;
      service.stopGameForRoom('ROOM');
      return mode;
    };

    it('is launch when nothing is set', () => {
      expect(modeOfNewRoom()).toBe('launch');
    });

    it('is fall when FRUIT_SPAWN_MODE is fall', () => {
      process.env.FRUIT_SPAWN_MODE = 'fall';
      expect(modeOfNewRoom()).toBe('fall');
    });
  });
});

const GOLDEN = {
  spawned: 27,
  digest: '493680befa41da5679519c213812784d8b5a3eb3d2cc3808842e432f55b6d761',
};
