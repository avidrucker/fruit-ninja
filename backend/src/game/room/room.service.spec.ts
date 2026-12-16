import { PlayerView, Seat } from '../../shared/protocol';
import { GameEventsService } from '../events/game-events.service';
import { FruitWorkerService } from '../fruit-worker/fruit-worker.service';
import { GAME_DURATION_MS, RECONNECT_GRACE_MS, RoomEvent, RoomService } from './room.service';

const names = (players: PlayerView[]) =>
  players.map((p) => p.username + (p.isOwner ? '*' : ''));

describe('RoomService', () => {
  let worker: FruitWorkerService;
  let rooms: RoomService;
  let events: RoomEvent[];

  beforeEach(() => {
    jest.useFakeTimers();
    worker = new FruitWorkerService(new GameEventsService());
    rooms = new RoomService(worker);
    events = [];
    rooms.events$.subscribe((e) => events.push(e));
  });

  afterEach(() => {
    rooms.onModuleDestroy();
    worker.onModuleDestroy();
    jest.useRealTimers();
  });

  const join = (socket: string, code: string, name: string, token?: string) => {
    const r = rooms.joinRoom(socket, code, name, token);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };

  /** The browser flow: landing page seat, then the game page takes it over by token. */
  const arrive = (name: string, code?: string): Seat => {
    const landing = code ? join(`${name}-landing`, code, name) : rooms.createRoom(`${name}-landing`, name);
    rooms.disconnect(`${name}-landing`);
    return join(`${name}-game`, landing.roomCode, name, landing.rejoinToken);
  };

  describe('creating and joining', () => {
    it('makes the creator the owner of a fresh room with a 6-character code', () => {
      const seat = rooms.createRoom('s1', 'alice');
      expect(seat.roomCode).toMatch(/^[A-Z0-9]{6}$/);
      expect(names(seat.players)).toEqual(['alice*']);
      expect(seat.isGameStarted).toBe(false);
    });

    it('gives every room a distinct code', () => {
      const codes = new Set(Array.from({ length: 200 }, (_, i) => rooms.createRoom(`s${i}`, 'x').roomCode));
      expect(codes.size).toBe(200);
    });

    it('rejects unknown rooms', () => {
      expect(rooms.joinRoom('s', 'ZZZZZZ', 'bob')).toEqual({ ok: false, error: 'Room not found' });
    });

    it('lets a new player join in the lobby and tells the caller they are new', () => {
      const { roomCode } = rooms.createRoom('a', 'alice');
      const seat = join('b', roomCode, 'bob');
      expect(seat.isNewPlayer).toBe(true);
      expect(names(seat.players)).toEqual(['alice*', 'bob']);
    });

    it('never hands out another player’s rejoin token', () => {
      const alice = rooms.createRoom('a', 'alice');
      const bob = join('b', alice.roomCode, 'bob');
      expect(bob.rejoinToken).not.toBe(alice.rejoinToken);
      expect(JSON.stringify(bob.players)).not.toContain(alice.rejoinToken);
    });
  });

  describe('moving from the landing page to the game page (the reported join bug)', () => {
    it('keeps one seat per player: no duplicates, ever', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      const carol = arrive('carol', alice.roomCode);
      expect(names(carol.players)).toEqual(['alice*', 'bob', 'carol']);
      jest.advanceTimersByTime(RECONNECT_GRACE_MS * 2);
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['alice*', 'bob', 'carol']);
      expect(events).toEqual([]); // nobody left
    });

    it('works whichever arrives first: the new page or the old page’s disconnect', () => {
      const landing = rooms.createRoom('a-landing', 'alice');
      join('a-game', landing.roomCode, 'alice', landing.rejoinToken); // game page first
      rooms.disconnect('a-landing'); // stale disconnect arrives late
      jest.advanceTimersByTime(RECONNECT_GRACE_MS * 2);
      expect(names(rooms.playersOf(landing.roomCode))).toEqual(['alice*']);
    });

    it('keeps the owner the owner across a refresh, even with others already in the room', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      rooms.disconnect('alice-game'); // refresh
      join('alice-game2', alice.roomCode, 'alice', alice.rejoinToken);
      jest.advanceTimersByTime(RECONNECT_GRACE_MS * 2);
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['alice*', 'bob']);
      expect(rooms.startGame('alice-game2').ok).toBe(true);
    });

    it('lets a player with a token back in mid-game, but no newcomers', () => {
      const alice = arrive('alice');
      const bob = arrive('bob', alice.roomCode);
      rooms.startGame('alice-game');
      rooms.disconnect('bob-game');
      expect(rooms.joinRoom('dave', alice.roomCode, 'dave')).toEqual({ ok: false, error: 'Game already started' });
      const back = rooms.joinRoom('bob-game2', alice.roomCode, 'bob', bob.rejoinToken);
      expect(back.ok && back.value.isGameStarted).toBe(true);
      expect(back.ok && back.value.endTime).toBeGreaterThan(Date.now());
    });

    it('treats a wrong token as a newcomer, not as a takeover', () => {
      const alice = arrive('alice');
      const intruder = join('x', alice.roomCode, 'mallory', 'not-a-token');
      expect(intruder.isNewPlayer).toBe(true);
      expect(names(intruder.players)).toEqual(['alice*', 'mallory']);
    });
  });

  describe('leaving', () => {
    it('removes a player only after the grace period, then announces the new roster', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      rooms.disconnect('bob-game');
      jest.advanceTimersByTime(RECONNECT_GRACE_MS - 1);
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['alice*', 'bob']);
      jest.advanceTimersByTime(1);
      expect(events).toEqual([{ type: 'roster', roomCode: alice.roomCode, players: [expect.objectContaining({ username: 'alice', isOwner: true })] }]);
    });

    it('hands ownership to a connected player when the owner leaves', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      arrive('carol', alice.roomCode);
      rooms.disconnect('alice-game');
      jest.advanceTimersByTime(RECONNECT_GRACE_MS - 100);
      rooms.disconnect('bob-game'); // next in line, but away when alice's seat expires
      jest.advanceTimersByTime(100);
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['bob', 'carol*']);
      expect(rooms.startGame('carol-game').ok).toBe(true);
    });

    it('deletes the room and stops its game loop when the last player leaves mid-game', () => {
      const alice = arrive('alice');
      rooms.startGame('alice-game');
      expect(worker.isRunning(alice.roomCode)).toBe(true);
      rooms.disconnect('alice-game');
      jest.advanceTimersByTime(RECONNECT_GRACE_MS);
      expect(rooms.hasRoom(alice.roomCode)).toBe(false);
      expect(worker.isRunning(alice.roomCode)).toBe(false);
      jest.advanceTimersByTime(GAME_DURATION_MS);
      expect(events).toEqual([]); // no game:end for a room that is gone
    });

    it('a connection that creates a second room gives up its first seat', () => {
      const first = rooms.createRoom('s', 'alice');
      const second = rooms.createRoom('s', 'alice');
      expect(rooms.hasRoom(first.roomCode)).toBe(false);
      expect(rooms.hasRoom(second.roomCode)).toBe(true);
    });
  });

  describe('games', () => {
    it('only the owner can start, and only once at a time', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      expect(rooms.startGame('bob-game')).toEqual({ ok: false, error: 'Only the room owner can start the game' });
      expect(rooms.startGame('alice-game').ok).toBe(true);
      expect(rooms.startGame('alice-game')).toEqual({ ok: false, error: 'The game is already running' });
      expect(rooms.startGame('nobody')).toEqual({ ok: false, error: 'You are not in a room' });
    });

    it('ends after exactly the game duration with a sorted leaderboard, once', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      rooms.startGame('alice-game');
      rooms.addScore('bob-game', 10);
      rooms.addScore('alice-game', 5);
      jest.advanceTimersByTime(GAME_DURATION_MS - 1);
      expect(events).toEqual([]);
      jest.advanceTimersByTime(1);
      expect(events).toHaveLength(1);
      expect(events[0].type === 'ended' && events[0].leaderboard.map((p) => [p.username, p.score])).toEqual([['bob', 10], ['alice', 5]]);
      expect(worker.isRunning(alice.roomCode)).toBe(false);
      jest.advanceTimersByTime(GAME_DURATION_MS * 2);
      expect(events).toHaveLength(1);
    });

    it('can be played again, with scores reset and newcomers welcome in between', () => {
      const alice = arrive('alice');
      rooms.startGame('alice-game');
      rooms.addScore('alice-game', 50);
      jest.advanceTimersByTime(GAME_DURATION_MS);
      arrive('bob', alice.roomCode);
      expect(rooms.startGame('alice-game').ok).toBe(true);
      expect(rooms.playersOf(alice.roomCode).map((p) => p.score)).toEqual([0, 0]);
    });

    it('credits score to the slicer only, and only during a game', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      expect(rooms.addScore('alice-game', 5)).toBeNull(); // lobby
      rooms.startGame('alice-game');
      const scored = rooms.addScore('bob-game', 7);
      expect(scored).toMatchObject({ total: 7 });
      expect(rooms.playersOf(alice.roomCode).map((p) => [p.username, p.score])).toEqual([['alice', 0], ['bob', 7]]);
      expect(rooms.addScore('stranger', 7)).toBeNull();
    });
  });
});
