import { FruitWorkerService, splitDirection } from './fruit-worker.service';
import { MatrixService } from '../matrix/matrix.service';
import { GameEventsService, MatrixUpdate } from '../events/game-events.service';

type Sent = {
  id: string;
  name: string;
  x: number;
  y: number;
  radius: number;
  score: number;
  half?: string;
};

// A worker with one room, no real timers, and no random spawning: fruit appear only when a spec asks for one.
function makeRoom() {
  const events = new GameEventsService();
  const service = new FruitWorkerService(new MatrixService(), events);
  const broadcasts: MatrixUpdate[] = [];
  events.matrixUpdate$.subscribe((u) => broadcasts.push(u));
  const random = jest.spyOn(Math, 'random');
  service.startGameForRoom('ROOM', 'launch');

  const tick = () => {
    random.mockImplementation(() => 0.99); // never below the 0.05 spawn chance
    service.moveFruitsForRoom('ROOM');
    return broadcasts[broadcasts.length - 1].fruits as Sent[];
  };
  // Spawns one fruit; `pick` chooses the type (0.01 is the first type in the list, 0.99 the last).
  const spawn = (pick = 0.5): Sent => {
    const before = new Set(tick().map((f) => f.id));
    random.mockImplementation(() => pick);
    service.spawnFruitForRoom('ROOM');
    return tick().find((f) => !before.has(f.id))!;
  };
  const wholeFruit = () => tick().filter((f) => !f.half);
  const halves = () => tick().filter((f) => f.half);
  return { service, tick, spawn, wholeFruit, halves };
}

const VERTICAL_SWIPE = { dx: 3, dy: 40 }; // top to bottom
const HORIZONTAL_SWIPE = { dx: 40, dy: 3 }; // side to side

describe('halves of sliced fruit', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    delete process.env.FRUIT_HALVES;
  });

  describe('which way a swipe splits a fruit', () => {
    it('is vertical when the swipe moved further up or down than sideways', () => {
      expect(splitDirection({ dx: 3, dy: 40 })).toBe('vertical');
      expect(splitDirection({ dx: -3, dy: -40 })).toBe('vertical'); // bottom to top
      expect(splitDirection({ dx: 39.9, dy: 40 })).toBe('vertical');
    });

    it('is horizontal when the swipe moved further sideways than up or down', () => {
      expect(splitDirection({ dx: 40, dy: 3 })).toBe('horizontal');
      expect(splitDirection({ dx: -40, dy: -3 })).toBe('horizontal'); // right to left
      expect(splitDirection({ dx: 40, dy: 39.9 })).toBe('horizontal');
    });

    it('is horizontal on a tie, and when the swipe is missing or is not numbers', () => {
      expect(splitDirection({ dx: 10, dy: 10 })).toBe('horizontal');
      expect(splitDirection({ dx: 0, dy: 0 })).toBe('horizontal');
      expect(splitDirection(undefined)).toBe('horizontal');
      expect(splitDirection(null)).toBe('horizontal');
      expect(splitDirection({ dx: NaN, dy: 40 })).toBe('horizontal');
      expect(
        splitDirection({ dx: 'x', dy: 40 } as unknown as { dx: number }),
      ).toBe('horizontal');
    });

    it('control: the split depends on the swipe and not on the fruit type', () => {
      // 0.01 picks the first type in the list and 0.99 the last; every type goes through the same code.
      for (const pick of [0.01, 0.3, 0.6, 0.8, 0.99]) {
        const room = makeRoom();
        const fruit = room.spawn(pick);
        room.service.sliceFruit('ROOM', fruit.id, VERTICAL_SWIPE);
        expect(
          room
            .halves()
            .map((h) => h.half)
            .sort(),
        ).toEqual(['left', 'right']);
        room.service.stopGameForRoom('ROOM');
      }
    });
  });

  describe('slicing a fruit', () => {
    it('removes the fruit and leaves exactly two halves where it was, of its type: left and right for a vertical swipe', () => {
      const room = makeRoom();
      const fruit = room.spawn();
      const score = room.service.sliceFruit('ROOM', fruit.id, VERTICAL_SWIPE);

      expect(score).toBeGreaterThan(0);
      const after = room.tick();
      expect(after.filter((f) => !f.half)).toEqual([]);
      const halves = after.filter((f) => f.half);
      expect(halves.map((h) => h.half).sort()).toEqual(['left', 'right']);
      for (const h of halves) {
        expect(h.name).toBe(fruit.name);
        expect(h.radius).toBe(fruit.radius);
        // One tick after the cut, a half has moved less than one cell from where the fruit was drawn.
        expect(Math.abs(h.x - fruit.x)).toBeLessThan(1.5);
        expect(Math.abs(h.y - fruit.y)).toBeLessThan(3.5);
      }
    });

    it('leaves a top and a bottom half for a horizontal swipe', () => {
      const room = makeRoom();
      const fruit = room.spawn();
      room.service.sliceFruit('ROOM', fruit.id, HORIZONTAL_SWIPE);
      expect(
        room
          .halves()
          .map((h) => h.half)
          .sort(),
      ).toEqual(['bottom', 'top']);
    });

    it('control: a fruit that is not sliced leaves no halves and stays a fruit', () => {
      const room = makeRoom();
      const fruit = room.spawn();
      for (let i = 0; i < 20; i++) room.tick();
      expect(room.halves()).toEqual([]);
      expect(room.wholeFruit().map((f) => f.id)).toEqual([fruit.id]);
    });

    it('sends both halves in the one update that goes to the whole room, marked as halves and worth nothing', () => {
      const room = makeRoom();
      const fruit = room.spawn();
      room.service.sliceFruit('ROOM', fruit.id, VERTICAL_SWIPE);
      const update = room.tick();
      const halves = update.filter((f) => f.half);
      expect(halves).toHaveLength(2);
      expect(halves.map((h) => h.score)).toEqual([0, 0]);
      expect(new Set(halves.map((h) => h.id)).size).toBe(2);
      expect(halves.map((h) => h.id)).not.toContain(fruit.id);
    });
  });

  describe('what cannot be sliced', () => {
    it('refuses a slice on a half: no score and no new halves', () => {
      const room = makeRoom();
      const fruit = room.spawn();
      room.service.sliceFruit('ROOM', fruit.id, VERTICAL_SWIPE);
      const [half] = room.halves();

      expect(room.service.sliceFruit('ROOM', half.id, HORIZONTAL_SWIPE)).toBe(
        0,
      );
      expect(room.halves()).toHaveLength(2);
    });

    it('refuses a second slice on the same fruit: no score and no new halves', () => {
      const room = makeRoom();
      const fruit = room.spawn();
      expect(
        room.service.sliceFruit('ROOM', fruit.id, VERTICAL_SWIPE),
      ).toBeGreaterThan(0);

      expect(room.service.sliceFruit('ROOM', fruit.id, VERTICAL_SWIPE)).toBe(0);
      expect(room.halves()).toHaveLength(2);
    });

    it('control: a whole fruit still scores when sliced', () => {
      const room = makeRoom();
      const first = room.spawn();
      const second = room.spawn();
      expect(
        room.service.sliceFruit('ROOM', first.id, VERTICAL_SWIPE),
      ).toBeGreaterThan(0);
      expect(
        room.service.sliceFruit('ROOM', second.id, HORIZONTAL_SWIPE),
      ).toBeGreaterThan(0);
      expect(room.halves()).toHaveLength(4);
    });
  });

  describe('how halves move', () => {
    // Follows the two halves of one sliced fruit until both are gone; gives each half's positions by tick.
    function flight(swipe: { dx: number; dy: number }) {
      const room = makeRoom();
      const fruit = room.spawn();
      for (let i = 0; i < 30; i++) room.tick(); // let the fruit rise first
      room.service.sliceFruit('ROOM', fruit.id, swipe);
      const paths: Record<string, { x: number; y: number }[]> = {};
      let ticks = 0;
      for (; ticks < 1000; ticks++) {
        const halves = room.halves();
        if (halves.length === 0) break;
        for (const h of halves)
          (paths[h.half!] ??= []).push({ x: h.x, y: h.y });
      }
      return { paths, ticks };
    }

    it('after a vertical split, the left half goes left, the right half goes right, and both end up falling', () => {
      const { paths } = flight(VERTICAL_SWIPE);
      const { left, right } = paths;
      expect(left[left.length - 1].x).toBeLessThan(left[0].x);
      expect(right[right.length - 1].x).toBeGreaterThan(right[0].x);
      for (const path of [left, right]) {
        const last = path.length - 1;
        expect(path[last].y).toBeGreaterThan(path[0].y); // ends lower than it started
        expect(path[last].y).toBeGreaterThan(path[last - 1].y); // and is still going down
      }
    });

    it('after a horizontal split, the bottom half falls ahead of the top half, with no sideways movement', () => {
      const { paths } = flight(HORIZONTAL_SWIPE);
      const { top, bottom } = paths;
      for (let i = 0; i < Math.min(top.length, bottom.length); i++) {
        expect(bottom[i].y).toBeGreaterThan(top[i].y);
        expect(bottom[i].x).toBe(top[i].x);
      }
    });

    it('removes every half once it has fallen off the playfield', () => {
      for (const swipe of [VERTICAL_SWIPE, HORIZONTAL_SWIPE]) {
        const { paths, ticks } = flight(swipe);
        expect(ticks).toBeLessThan(400);
        for (const path of Object.values(paths)) {
          expect(path[path.length - 1].y).toBeGreaterThan(100); // last seen below the bottom row
        }
      }
    });
  });

  describe('the switch', () => {
    it('with FRUIT_HALVES=off, a sliced fruit scores and leaves nothing, as before halves existed', () => {
      process.env.FRUIT_HALVES = 'off';
      const room = makeRoom();
      const fruit = room.spawn();
      expect(
        room.service.sliceFruit('ROOM', fruit.id, VERTICAL_SWIPE),
      ).toBeGreaterThan(0);
      expect(room.tick()).toEqual([]);
    });
  });
});
