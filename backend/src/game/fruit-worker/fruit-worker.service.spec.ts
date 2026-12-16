import { FruitsUpdate, GameEventsService } from '../events/game-events.service';
import { Fruit } from '../fruit-physics';
import { FruitWorkerService, TICK_MS } from './fruit-worker.service';

const fruit = (id: string, score = 5): Fruit => ({
  id, name: 'Apple', symbol: '🍎', score, radius: 5, x: 50, y: 10, dx: 0, dy: 0.5, speed: 1.5,
});

describe('FruitWorkerService', () => {
  let events: GameEventsService;
  let worker: FruitWorkerService;
  let updates: FruitsUpdate[];

  beforeEach(() => {
    jest.useFakeTimers();
    events = new GameEventsService();
    worker = new FruitWorkerService(events);
    updates = [];
    events.fruitsUpdate$.subscribe((u) => updates.push(u));
  });

  afterEach(() => {
    worker.onModuleDestroy();
    jest.useRealTimers();
  });

  it('broadcasts each running room on every tick, and stops when told to', () => {
    worker.startGameForRoom('AAAAAA');
    jest.advanceTimersByTime(TICK_MS * 3);
    expect(updates).toHaveLength(3);
    worker.stopGameForRoom('AAAAAA');
    jest.advanceTimersByTime(TICK_MS * 3);
    expect(updates).toHaveLength(3);
    expect(worker.isRunning('AAAAAA')).toBe(false);
  });

  it('keeps rooms apart: a fruit in one room never appears in another', () => {
    worker.rng = () => 0.99; // never spawn
    worker.startGameForRoom('AAAAAA');
    worker.startGameForRoom('BBBBBB');
    worker.addFruit('AAAAAA', fruit('only-in-A'));
    jest.advanceTimersByTime(TICK_MS);
    const byRoom = Object.fromEntries(updates.map((u) => [u.roomCode, u.fruits.map((f) => f.id)]));
    expect(byRoom).toEqual({ AAAAAA: ['only-in-A'], BBBBBB: [] });
  });

  it('spawns when the dice say so', () => {
    worker.rng = () => 0.01; // below the spawn chance
    worker.newId = () => 'new';
    worker.startGameForRoom('AAAAAA');
    worker.tick('AAAAAA');
    expect(worker.getFruits('AAAAAA').map((f) => f.id)).toEqual(['new']);
  });

  it('restarting a room clears its old fruits and runs a single loop', () => {
    worker.rng = () => 0.99;
    worker.startGameForRoom('AAAAAA');
    worker.addFruit('AAAAAA', fruit('old'));
    worker.startGameForRoom('AAAAAA');
    jest.advanceTimersByTime(TICK_MS);
    expect(updates).toEqual([{ roomCode: 'AAAAAA', fruits: [] }]);
  });

  it('scores a fruit once: a second slice of the same fruit gets nothing', () => {
    worker.startGameForRoom('AAAAAA');
    worker.addFruit('AAAAAA', fruit('f', 15));
    expect(worker.sliceFruit('AAAAAA', 'f')).toBe(15);
    expect(worker.sliceFruit('AAAAAA', 'f')).toBe(0);
  });

  it('slices the fruit that was hit and leaves the others in play', () => {
    worker.startGameForRoom('AAAAAA');
    worker.addFruit('AAAAAA', fruit('a', 5));
    worker.addFruit('AAAAAA', fruit('b', 20));
    expect(worker.sliceFruit('AAAAAA', 'b')).toBe(20);
    expect(worker.getFruits('AAAAAA').map((f) => f.id)).toEqual(['a']);
  });

  it('shutting down stops every room loop and leaves no timer behind', () => {
    worker.startGameForRoom('AAAAAA');
    worker.startGameForRoom('BBBBBB');
    worker.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(TICK_MS * 5);
    expect(updates).toEqual([]);
  });

  it('gives nothing for unknown rooms or fruits', () => {
    expect(worker.sliceFruit('NOPE00', 'f')).toBe(0);
    worker.startGameForRoom('AAAAAA');
    expect(worker.sliceFruit('AAAAAA', 'missing')).toBe(0);
  });
});
