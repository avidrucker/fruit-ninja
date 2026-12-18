import type { LaunchedFruit } from '../../shared/protocol';
import { FruitsLaunched, GameEventsService } from '../events/game-events.service';
import { positionAt, waveGapMs } from '../fruit-physics';
import { FIRST_WAVE_MS, FruitWorkerService, WAVE_STAGGER_MS } from './fruit-worker.service';

const ROUND_MS = 120_000;
/** A fruit hanging at (x, y) right now (it starts to fall from there). */
const hanging = (id: string, x = 80, y = 45): LaunchedFruit => ({
  id, name: 'Apple', symbol: '🍎', radius: 8, x0: x, y0: y, vx: 0, vy: 0, angle0: 0, spin: 0, launchedAt: Date.now(),
});
const across = (f: LaunchedFruit) => {
  const p = positionAt(f, Date.now());
  return [{ x: p.x - 20, y: p.y }, { x: p.x + 20, y: p.y }] as const;
};

describe('FruitWorkerService', () => {
  let worker: FruitWorkerService;
  let waves: (FruitsLaunched & { at: number })[];

  beforeEach(() => {
    jest.useFakeTimers({ now: 1_000_000 });
    const events = new GameEventsService();
    worker = new FruitWorkerService(events);
    waves = [];
    events.fruitsLaunched$.subscribe((w) => waves.push({ ...w, at: Date.now() }));
  });

  afterEach(() => {
    worker.onModuleDestroy();
    jest.useRealTimers();
  });

  describe('waves', () => {
    it('throws nothing until shortly after the start, then a first small wave', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      jest.advanceTimersByTime(FIRST_WAVE_MS - 1);
      expect(waves).toEqual([]);
      jest.advanceTimersByTime(1);
      expect(waves).toHaveLength(1);
      expect(waves[0].fruits.length).toBeGreaterThanOrEqual(1);
      expect(waves[0].fruits.length).toBeLessThanOrEqual(2);
    });

    it('staggers the fruit of a wave over at most a quarter second', () => {
      worker.rng = () => 0.999; // the biggest waves
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      jest.advanceTimersByTime(ROUND_MS);
      for (const w of waves)
        for (const f of w.fruits) {
          expect(f.launchedAt).toBeGreaterThanOrEqual(w.at);
          expect(f.launchedAt).toBeLessThanOrEqual(w.at + WAVE_STAGGER_MS);
        }
    });

    it('spreads a wave over its quarter second rather than throwing every fruit at once', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      jest.advanceTimersByTime(ROUND_MS);
      const delays = waves.flatMap((w) => w.fruits.map((f) => f.launchedAt - w.at));
      expect(Math.max(...delays)).toBeGreaterThan(WAVE_STAGGER_MS / 2);
    });

    it('grows over the round: bigger waves, closer together, at the end than at the start', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      jest.advanceTimersByTime(ROUND_MS);
      const start = 1_000_000;
      const within = (from: number, to: number) => waves.filter((w) => w.at - start >= from && w.at - start < to);
      const early = within(0, 20_000);
      const late = within(100_000, 120_000);
      const fruitCount = (ws: typeof waves) => ws.reduce((s, w) => s + w.fruits.length, 0);
      expect(late.length).toBeGreaterThan(early.length);
      expect(fruitCount(late)).toBeGreaterThan(2 * fruitCount(early));
    });

    it('waits the planned gap between waves', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      jest.advanceTimersByTime(FIRST_WAVE_MS);
      const progress = FIRST_WAVE_MS / ROUND_MS;
      jest.advanceTimersByTime(waveGapMs(progress) - 1);
      expect(waves).toHaveLength(1);
      jest.advanceTimersByTime(1);
      expect(waves).toHaveLength(2);
    });

    it('keeps rooms apart, and a stopped room throws nothing more', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      worker.startGameForRoom('BBBBBB', ROUND_MS);
      jest.advanceTimersByTime(FIRST_WAVE_MS);
      expect(waves.map((w) => w.roomCode).sort()).toEqual(['AAAAAA', 'BBBBBB']);
      worker.stopGameForRoom('AAAAAA');
      jest.advanceTimersByTime(10_000);
      expect(waves.filter((w) => w.roomCode === 'AAAAAA')).toHaveLength(1);
      expect(worker.isRunning('AAAAAA')).toBe(false);
    });

    it('restarting a room forgets its old fruit and runs one loop', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      worker.addFruit('AAAAAA', hanging('old'));
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      expect(worker.fruitsInFlight('AAAAAA')).toEqual([]);
      jest.advanceTimersByTime(FIRST_WAVE_MS);
      expect(waves).toHaveLength(1);
    });

    it('shutting down stops every room and leaves no timer behind', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      worker.startGameForRoom('BBBBBB', ROUND_MS);
      worker.onModuleDestroy();
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  describe('fruit in flight (for a player who rejoins mid-round)', () => {
    it('lists what is in the air and drops what has left the field', () => {
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      jest.advanceTimersByTime(FIRST_WAVE_MS);
      const launched = waves[0].fruits.map((f) => f.id);
      expect(worker.fruitsInFlight('AAAAAA').map((f) => f.id)).toEqual(launched);
      worker.stopGameForRoom('AAAAAA');
      worker.startGameForRoom('AAAAAA', ROUND_MS);
      worker.addFruit('AAAAAA', hanging('falls', 80, 80));
      jest.advanceTimersByTime(600); // a hanging fruit near the bottom has fallen out by now
      expect(worker.fruitsInFlight('AAAAAA')).toEqual([]);
    });

    it('is empty for a room that is not running', () => {
      expect(worker.fruitsInFlight('NOPE00')).toEqual([]);
    });
  });

  describe('sliceFruits', () => {
    beforeEach(() => worker.startGameForRoom('AAAAAA', ROUND_MS));

    it('cuts the fruit the swipe passed over, once, and leaves the others in the air', () => {
      const a = hanging('a', 40, 45);
      const b = hanging('b', 120, 45);
      worker.addFruit('AAAAAA', a);
      worker.addFruit('AAAAAA', b);
      expect(worker.sliceFruits('AAAAAA', ['b'], ...across(b)).map((f) => f.id)).toEqual(['b']);
      expect(worker.sliceFruits('AAAAAA', ['b'], ...across(b))).toEqual([]);
      expect(worker.fruitsInFlight('AAAAAA').map((f) => f.id)).toEqual(['a']);
    });

    it('refuses fruit the swipe did not pass over, even when the client names them', () => {
      const a = hanging('a', 40, 45);
      const b = hanging('b', 120, 45);
      worker.addFruit('AAAAAA', a);
      worker.addFruit('AAAAAA', b);
      expect(worker.sliceFruits('AAAAAA', ['a', 'b'], ...across(b)).map((f) => f.id)).toEqual(['b']);
      expect(worker.fruitsInFlight('AAAAAA').map((f) => f.id)).toEqual(['a']);
    });

    it('ignores unknown fruit and rooms', () => {
      expect(worker.sliceFruits('AAAAAA', ['ghost'], { x: 0, y: 0 }, { x: 160, y: 90 })).toEqual([]);
      expect(worker.sliceFruits('NOPE00', ['ghost'], { x: 0, y: 0 }, { x: 160, y: 90 })).toEqual([]);
    });
  });
});
