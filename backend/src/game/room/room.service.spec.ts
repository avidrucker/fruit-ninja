import { PlayerView, Seat } from '../../shared/protocol';
import { GameEventsService } from '../events/game-events.service';
import { FruitWorkerService } from '../fruit-worker/fruit-worker.service';
import {
  GAME_DURATION_MS,
  GAME_IN_PROGRESS,
  IDLE_CLOSE_REASON,
  LOBBY_IDLE_MS,
  RECONNECT_GRACE_MS,
  RoomEvent,
  RoomService,
} from './room.service';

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
      expect(rooms.joinRoom('s', 'ZZZZZZ', 'bob')).toEqual({ ok: false, code: 'room-not-found', error: 'Room not found' });
    });

    it('lets a new player join in the lobby and tells the caller they are new', () => {
      const { roomCode } = rooms.createRoom('a', 'alice');
      const seat = join('b', roomCode, 'bob');
      expect(seat.isNewPlayer).toBe(true);
      expect(names(seat.players)).toEqual(['alice*', 'bob']);
    });

    it('a connection that creates a second room gives up its first seat', () => {
      const first = rooms.createRoom('s', 'alice');
      const second = rooms.createRoom('s', 'alice');
      expect(rooms.hasRoom(first.roomCode)).toBe(false);
      expect(rooms.hasRoom(second.roomCode)).toBe(true);
    });

    it('the same connection repeating its join keeps its seat and is not told it moved', () => {
      const alice = arrive('alice');
      const again = rooms.joinRoom('alice-game', alice.roomCode, 'alice', alice.rejoinToken);
      expect(again.ok && again.value.displacedSocketId).toBeUndefined();
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['alice*']);
      expect(rooms.startGame('alice-game').ok).toBe(true);
    });

    it('a connection that takes back a seat in another room gives up the seat it held', () => {
      const roomA = arrive('alice');
      const roomB = rooms.createRoom('xavier-page', 'xavier');
      const bobInB = join('bob-old-page', roomB.roomCode, 'bob');
      rooms.disconnect('bob-old-page'); // that page was closed; the seat waits for him
      join('bob-now', roomA.roomCode, 'bob'); // his current page sits in room A
      join('bob-now', roomB.roomCode, 'bob', bobInB.rejoinToken); // and takes back his seat in B
      expect(names(rooms.playersOf(roomA.roomCode))).toEqual(['alice*']);
      expect(names(rooms.playersOf(roomB.roomCode))).toEqual(['xavier*', 'bob']);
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
      expect(rooms.joinRoom('dave', alice.roomCode, 'dave')).toEqual({ ok: false, code: 'game-in-progress', error: GAME_IN_PROGRESS });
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

    it('keeps an absent player’s seat for the rest of the game, then deletes the empty room', () => {
      const alice = arrive('alice');
      rooms.startGame('alice-game');
      rooms.disconnect('alice-game');
      jest.advanceTimersByTime(GAME_DURATION_MS - 1);
      expect(rooms.hasRoom(alice.roomCode)).toBe(true);
      jest.advanceTimersByTime(1); // game over: the held seat now gets the usual grace period
      expect(worker.isRunning(alice.roomCode)).toBe(false);
      jest.advanceTimersByTime(RECONNECT_GRACE_MS);
      expect(rooms.hasRoom(alice.roomCode)).toBe(false);
    });

    it('lets a player who stepped away mid-game come back any time before the round ends', () => {
      const alice = arrive('alice');
      const bob = arrive('bob', alice.roomCode);
      rooms.startGame('alice-game');
      rooms.disconnect('bob-game');
      jest.advanceTimersByTime(GAME_DURATION_MS - 1000);
      const back = rooms.joinRoom('bob-back', alice.roomCode, 'bob', bob.rejoinToken);
      expect(back.ok && back.value.isGameStarted).toBe(true);
      jest.advanceTimersByTime(1000 + RECONNECT_GRACE_MS * 2);
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['alice*', 'bob']);
    });

    it('a second page with the same token takes the seat and names the page that lost it', () => {
      const alice = arrive('alice');
      const tab2 = rooms.joinRoom('alice-tab2', alice.roomCode, 'alice', alice.rejoinToken);
      expect(tab2.ok && tab2.value.displacedSocketId).toBe('alice-game');
      expect(rooms.startGame('alice-game').ok).toBe(false); // the old page no longer holds it
      expect(rooms.startGame('alice-tab2').ok).toBe(true);
    });

    it('Leave removes the player at once and hands ownership on', () => {
      const alice = arrive('alice');
      const bob = arrive('bob', alice.roomCode);
      rooms.startGame('alice-game');
      expect(rooms.leaveRoom('alice-game')).toEqual({ ok: true, value: { roomCode: alice.roomCode } });
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['bob*']);
      // Leaving is final: the old token no longer finds a seat, and mid-game that means no way in.
      expect(rooms.joinRoom('alice-again', alice.roomCode, 'alice', alice.rejoinToken).ok).toBe(false);
      expect(rooms.joinRoom('bob-again', alice.roomCode, 'bob', bob.rejoinToken).ok).toBe(true);
    });

    it('Leave by the last player deletes the room and stops its loop', () => {
      const alice = arrive('alice');
      rooms.startGame('alice-game');
      rooms.leaveRoom('alice-game');
      expect(rooms.hasRoom(alice.roomCode)).toBe(false);
      expect(worker.isRunning(alice.roomCode)).toBe(false);
      jest.advanceTimersByTime(GAME_DURATION_MS);
      expect(events.filter((e) => e.type === 'ended')).toEqual([]);
    });

    it('ownership stays with an away owner when someone else leaves', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      arrive('carol', alice.roomCode);
      rooms.disconnect('alice-game'); // alice is away, within her grace period
      rooms.leaveRoom('carol-game');
      expect(names(rooms.playersOf(alice.roomCode))).toEqual(['alice*', 'bob']);
    });

    it('Leave outside a room is refused', () => {
      expect(rooms.leaveRoom('nobody')).toEqual({ ok: false, code: 'not-in-room', error: 'You are not in a room' });
    });
  });

  describe('closing rooms', () => {
    it('only the owner can close; everyone is told why and the room is gone', () => {
      const alice = arrive('alice');
      const bob = arrive('bob', alice.roomCode);
      rooms.startGame('alice-game');
      expect(rooms.closeRoom('bob-game')).toEqual({ ok: false, code: 'not-owner', error: 'Only the room owner can close the room' });
      expect(rooms.closeRoom('alice-game').ok).toBe(true);
      expect(events).toEqual([{ type: 'closed', roomCode: alice.roomCode, reason: 'The owner closed the room' }]);
      expect(rooms.hasRoom(alice.roomCode)).toBe(false);
      expect(worker.isRunning(alice.roomCode)).toBe(false);
      expect(rooms.joinRoom('b2', alice.roomCode, 'bob', bob.rejoinToken)).toEqual({ ok: false, code: 'room-not-found', error: 'Room not found' });
      expect(rooms.startGame('alice-game').ok).toBe(false); // its seats are gone too
    });

    it('closing from outside a room is refused', () => {
      expect(rooms.closeRoom('nobody')).toEqual({ ok: false, code: 'not-in-room', error: 'You are not in a room' });
    });

    it('closing a room leaves none of its timers running', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      rooms.disconnect('bob-game'); // a pending grace timer
      rooms.closeRoom('alice-game');
      expect(jest.getTimerCount()).toBe(0);
    });

    it('shutting the service down leaves no timer behind, in any room state', () => {
      const lobby = arrive('alice');
      arrive('bob', lobby.roomCode);
      rooms.disconnect('bob-game'); // grace timer
      arrive('carol');
      rooms.startGame('carol-game'); // game timer and fruit loop
      rooms.onModuleDestroy();
      worker.onModuleDestroy();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('closes a lobby left idle for 30 minutes, even with players connected', () => {
      const alice = arrive('alice');
      jest.advanceTimersByTime(LOBBY_IDLE_MS - 1);
      expect(rooms.hasRoom(alice.roomCode)).toBe(true);
      jest.advanceTimersByTime(1);
      expect(rooms.hasRoom(alice.roomCode)).toBe(false);
      expect(events).toEqual([{ type: 'closed', roomCode: alice.roomCode, reason: IDLE_CLOSE_REASON }]);
    });

    it('never closes a room mid-game, and restarts the idle clock after each game and each join', () => {
      const alice = arrive('alice');
      jest.advanceTimersByTime(LOBBY_IDLE_MS - 1000);
      arrive('bob', alice.roomCode); // a join is activity
      jest.advanceTimersByTime(LOBBY_IDLE_MS - 1000);
      expect(rooms.hasRoom(alice.roomCode)).toBe(true);
      rooms.startGame('alice-game');
      jest.advanceTimersByTime(GAME_DURATION_MS + LOBBY_IDLE_MS - 1);
      expect(rooms.hasRoom(alice.roomCode)).toBe(true);
      jest.advanceTimersByTime(1);
      expect(rooms.hasRoom(alice.roomCode)).toBe(false);
    });

  });

  describe('health report', () => {
    it('counts running games and shows who is away', () => {
      const lobby = arrive('alice');
      arrive('bob', lobby.roomCode);
      rooms.disconnect('bob-game');
      arrive('carol');
      rooms.startGame('carol-game');
      const report = rooms.getGameRooms();
      expect(report.totalRooms).toBe(2);
      expect(report.activeGames).toBe(1);
      expect(report.rooms.map((r) => r.players.map((p) => `${p.username}:${p.connected ? 'on' : 'away'}`))).toEqual([
        ['alice:on', 'bob:away'],
        ['carol:on'],
      ]);
    });
  });

  describe('games', () => {
    it('only the owner can start, and only once at a time', () => {
      const alice = arrive('alice');
      arrive('bob', alice.roomCode);
      expect(rooms.startGame('bob-game')).toEqual({ ok: false, code: 'not-owner', error: 'Only the room owner can start the game' });
      expect(rooms.startGame('alice-game').ok).toBe(true);
      expect(rooms.startGame('alice-game')).toEqual({ ok: false, code: 'already-running', error: 'The game is already running' });
      expect(rooms.startGame('nobody')).toEqual({ ok: false, code: 'not-in-room', error: 'You are not in a room' });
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
