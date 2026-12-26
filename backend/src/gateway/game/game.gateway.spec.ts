import { GameEventsService } from '../../game/events/game-events.service';
import { FruitWorkerService } from '../../game/fruit-worker/fruit-worker.service';
import { RECONNECT_GRACE_MS, RoomService } from '../../game/room/room.service';
import type { LaunchedFruit } from '../../shared/protocol';
import { GameGateway, GameServer, GameSocket } from './game.gateway';

type Sent = { to: string; event: string; data: unknown };

/** Minimal stand-ins that record who was sent what, by socket.io room. */
function harness() {
  const sent: Sent[] = [];
  const left: string[] = [];
  const server = {
    to: (to: string) => ({ emit: (event: string, data?: unknown) => sent.push({ to, event, data }) }),
    in: (target: string) => ({ socketsLeave: (room: string) => left.push(`${target} left ${room}`) }),
  } as unknown as GameServer;
  const socket = (id: string) => {
    const rooms = new Set([id]);
    return {
      id,
      rooms,
      join: (r: string) => rooms.add(r),
      leave: (r: string) => rooms.delete(r),
      emit: (event: string, data: unknown) => sent.push({ to: `socket:${id}`, event, data }),
      to: (to: string) => ({ emit: (event: string, data: unknown) => sent.push({ to: `${to} except ${id}`, event, data }) }),
    } as unknown as GameSocket;
  };
  const events = new GameEventsService();
  const worker = new FruitWorkerService(events);
  const rooms = new RoomService(worker);
  const gateway = new GameGateway(events, worker, rooms);
  gateway.server = server;
  gateway.onModuleInit();
  return { sent, left, socket, worker, rooms, gateway, events };
}

describe('GameGateway', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => {
    jest.useFakeTimers();
    h = harness();
  });
  afterEach(() => {
    h.gateway.onModuleDestroy();
    h.rooms.onModuleDestroy();
    h.worker.onModuleDestroy();
    jest.useRealTimers();
  });

  const create = (id: string, username = id) => {
    const s = h.socket(id);
    const ack = h.gateway.handleCreateRoom(s, { username });
    if (!ack.success) throw new Error(ack.error);
    return { s, ack };
  };

  it.each([undefined, null, 'x', {}, { username: '' }, { username: 42 }])(
    'refuses create_room with a bad payload %p',
    (payload) => {
      expect(h.gateway.handleCreateRoom(h.socket('s'), payload)).toEqual({ success: false, code: 'invalid-name', error: 'Please enter a name' });
    },
  );

  it('puts the creator into the socket.io room and returns the seat', () => {
    const { s, ack } = create('a', '  alice ');
    expect(ack.success && ack.players[0].username).toBe('alice');
    expect(ack.success && [...s.rooms]).toEqual(['a', ack.roomCode]);
  });

  it('accepts a lower-case room code', () => {
    const { ack } = create('a');
    const res = h.gateway.handleJoinRoom(h.socket('b'), { roomCode: ack.success ? ack.roomCode.toLowerCase() : '', username: 'bob' });
    expect(res.success).toBe(true);
  });

  it('announces a newcomer to the others, but not a returning player', () => {
    const { s, ack } = create('a');
    if (!ack.success) throw new Error();
    h.gateway.handleJoinRoom(h.socket('b'), { roomCode: ack.roomCode, username: 'bob' });
    h.gateway.handleDisconnect(s); // a refresh: the old page is gone before the new one rejoins
    h.gateway.handleJoinRoom(h.socket('a2'), { roomCode: ack.roomCode, rejoinToken: ack.rejoinToken });
    expect(h.sent.map((m) => `${m.to} ${m.event}`)).toEqual([`${ack.roomCode} except b players:update`]);
  });

  it('lets a returning player rejoin by token without resending their name', () => {
    const { ack } = create('a');
    if (!ack.success) throw new Error();
    const res = h.gateway.handleJoinRoom(h.socket('a2'), { roomCode: ack.roomCode, rejoinToken: ack.rejoinToken });
    expect(res.success && res.playerId).toBe(ack.playerId);
  });

  it('only lets one room hold a connection at a time', () => {
    const { s } = create('a');
    const second = h.gateway.handleCreateRoom(s, { username: 'a' });
    expect(second.success && [...s.rooms]).toEqual(['a', second.success && second.roomCode]);
  });

  it('start_game tells the whole room, with the end time', () => {
    const { s, ack } = create('a');
    const res = h.gateway.handleStartGame(s);
    expect(res.success).toBe(true);
    expect(h.sent.find((m) => m.event === 'game_started')).toEqual({
      to: ack.success && ack.roomCode, event: 'game_started', data: { endTime: res.success && res.endTime },
    });
  });

  describe('slice', () => {
    /** A fruit hanging at (x, 45) right now, and a swipe straight across it. */
    const hanging = (id: string, x: number): LaunchedFruit => ({
      id, name: 'Apple', symbol: '🍎', radius: 8, x0: x, y0: 45, vx: 0, vy: 0, angle0: 0, spin: 0, launchedAt: Date.now(),
    });
    const across = (x: number) => ({ from: { x: x - 20, y: 45 }, to: { x: x + 20, y: 45 } });

    /** alice (owner) and bob in a running game, the record of sent messages cleared. */
    const running = () => {
      const { s, ack } = create('a');
      if (!ack.success) throw new Error();
      const bob = h.socket('b');
      h.gateway.handleJoinRoom(bob, { roomCode: ack.roomCode, username: 'bob' });
      h.gateway.handleStartGame(s);
      h.sent.length = 0;
      return { alice: s, bob, code: ack.roomCode };
    };

    it('scores 1 for the slicer alone, tells the room which fruit was cut, and updates the leaderboard', () => {
      const { alice, bob, code } = running();
      h.worker.addFruit(code, hanging('f1', 80));
      h.gateway.handleSlice(bob, { fruitIds: ['f1'], ...across(80), swipe: 1 });
      h.gateway.handleSlice(alice, { fruitIds: ['f1'], ...across(80), swipe: 1 }); // too late: already cut
      expect(h.sent.map((m) => `${m.to} ${m.event}`)).toEqual([
        `${code} fruits:sliced`,
        'socket:b score:update',
        `${code} leaderboard:update`,
      ]);
      expect(h.sent[0].data).toMatchObject({ ids: ['f1'], ...across(80) });
      expect(h.sent[1].data).toMatchObject({ gained: 1, total: 1, combo: 0 });
    });

    it('refuses a fruit the swipe did not pass over', () => {
      const { bob, code } = running();
      h.worker.addFruit(code, hanging('f1', 80));
      h.gateway.handleSlice(bob, { fruitIds: ['f1'], ...across(20), swipe: 1 });
      expect(h.sent).toEqual([]);
    });

    it('counts a combo across the messages of one swipe: the third fruit brings +3, the fourth +1', () => {
      const { bob, code } = running();
      for (const [id, x] of [['a', 20], ['b', 60], ['c', 100], ['d', 140]] as const) h.worker.addFruit(code, hanging(id, x));
      const scores = () => h.sent.filter((m) => m.event === 'score:update').map((m) => m.data);
      h.gateway.handleSlice(bob, { fruitIds: ['a', 'b'], from: { x: 0, y: 45 }, to: { x: 70, y: 45 }, swipe: 7 });
      h.gateway.handleSlice(bob, { fruitIds: ['c'], ...across(100), swipe: 7 });
      h.gateway.handleSlice(bob, { fruitIds: ['d'], ...across(140), swipe: 7 });
      expect(scores()).toEqual([
        { playerId: expect.any(String), gained: 2, total: 2, combo: 0 },
        { playerId: expect.any(String), gained: 4, total: 6, combo: 3 },
        { playerId: expect.any(String), gained: 2, total: 8, combo: 4 },
      ]);
    });

    it('starts the count again with each new swipe', () => {
      const { bob, code } = running();
      for (const [id, x] of [['a', 20], ['b', 60], ['c', 100]] as const) h.worker.addFruit(code, hanging(id, x));
      h.gateway.handleSlice(bob, { fruitIds: ['a', 'b'], from: { x: 0, y: 45 }, to: { x: 70, y: 45 }, swipe: 1 });
      h.gateway.handleSlice(bob, { fruitIds: ['c'], ...across(100), swipe: 2 });
      const last = h.sent.filter((m) => m.event === 'score:update').at(-1);
      expect(last?.data).toMatchObject({ gained: 1, total: 3, combo: 0 });
    });

    it.each([
      undefined,
      {},
      { fruitIds: 'f1', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, swipe: 1 },
      { fruitIds: [], from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, swipe: 1 },
      { fruitIds: [7], from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, swipe: 1 },
      { fruitIds: Array.from({ length: 11 }, (_, i) => `f${i}`), from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, swipe: 1 },
      { fruitIds: ['f1'], from: { x: 'a', y: 0 }, to: { x: 1, y: 1 }, swipe: 1 },
      { fruitIds: ['f1'], from: { x: 0, y: 0 }, to: { x: Infinity, y: 1 }, swipe: 1 },
      { fruitIds: ['f1'], from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, swipe: 1.5 },
    ])('ignores a malformed slice %p', (payload) => {
      const { bob, code } = running();
      h.worker.addFruit(code, hanging('f1', 0.5));
      expect(() => h.gateway.handleSlice(bob, payload)).not.toThrow();
      expect(h.sent).toEqual([]);
    });

    it('ignores slices outside a running game', () => {
      const { s } = create('a');
      h.sent.length = 0;
      h.gateway.handleSlice(s, { fruitIds: ['f1'], ...across(80), swipe: 1 });
      expect(h.sent).toEqual([]);
    });
  });

  it('relays each launch to its room, with the server clock', () => {
    const fruits = [{ id: 'x' } as LaunchedFruit];
    h.events.launch({ roomCode: 'AAAAAA', fruits });
    expect(h.sent).toEqual([{ to: 'AAAAAA', event: 'fruits:launch', data: { fruits, serverNow: Date.now() } }]);
  });

  it('a player who comes back mid-round is sent the fruit already in the air', () => {
    const { s, ack } = create('a');
    if (!ack.success) throw new Error();
    h.gateway.handleStartGame(s);
    jest.advanceTimersByTime(1000); // the first wave is up
    h.gateway.handleDisconnect(s);
    h.sent.length = 0;
    const back = h.socket('a2');
    h.gateway.handleJoinRoom(back, { roomCode: ack.roomCode, rejoinToken: ack.rejoinToken });
    const launch = h.sent.find((m) => m.event === 'fruits:launch');
    expect(launch?.to).toBe('socket:a2');
    expect((launch?.data as { fruits: LaunchedFruit[] }).fruits.map((f) => f.id)).toEqual(
      h.worker.fruitsInFlight(ack.roomCode).map((f) => f.id),
    );
    expect((launch?.data as { fruits: LaunchedFruit[] }).fruits.length).toBeGreaterThan(0);
  });

  it('a player joining the lobby is sent no fruit', () => {
    const { ack } = create('a');
    if (!ack.success) throw new Error();
    h.sent.length = 0;
    h.gateway.handleJoinRoom(h.socket('b'), { roomCode: ack.roomCode, username: 'bob' });
    expect(h.sent.some((m) => m.event === 'fruits:launch')).toBe(false);
  });

  it('leave_room gives up the seat at once and leaves the socket.io room', () => {
    const { s, ack } = create('a');
    if (!ack.success) throw new Error();
    const b = h.socket('b');
    h.gateway.handleJoinRoom(b, { roomCode: ack.roomCode, username: 'bob' });
    h.sent.length = 0;
    expect(h.gateway.handleLeaveRoom(b)).toEqual({ success: true });
    expect([...b.rooms]).toEqual(['b']);
    expect(h.sent.map((m) => `${m.to} ${m.event}`)).toEqual([`${ack.roomCode} players:update`]);
    expect(h.gateway.handleLeaveRoom(b)).toEqual({ success: false, code: 'not-in-room', error: 'You are not in a room' });
    expect(h.rooms.playersOf(ack.roomCode).map((p) => p.username)).toEqual(['a']);
    void s;
  });

  it('close_room tells the room why and empties the socket.io room', () => {
    const { s, ack } = create('a');
    if (!ack.success) throw new Error();
    const b = h.socket('b');
    h.gateway.handleJoinRoom(b, { roomCode: ack.roomCode, username: 'bob' });
    expect(h.gateway.handleCloseRoom(b)).toEqual({ success: false, code: 'not-owner', error: 'Only the room owner can close the room' });
    h.sent.length = 0;
    expect(h.gateway.handleCloseRoom(s)).toEqual({ success: true });
    expect(h.sent).toEqual([{ to: ack.roomCode, event: 'room:closed', data: { reason: 'The owner closed the room' } }]);
    expect(h.left).toEqual([`${ack.roomCode} left ${ack.roomCode}`]);
  });

  it('tells a page whose seat was taken by another tab of the same player', () => {
    const { ack } = create('a');
    if (!ack.success) throw new Error();
    h.sent.length = 0;
    h.gateway.handleJoinRoom(h.socket('a-tab2'), { roomCode: ack.roomCode, rejoinToken: ack.rejoinToken });
    expect(h.sent.map((m) => `${m.to} ${m.event}`)).toEqual(['a seat:moved']);
    expect(h.left).toEqual([`a left ${ack.roomCode}`]);
  });

  it('after shutdown it relays nothing more', () => {
    h.gateway.onModuleDestroy();
    h.events.launch({ roomCode: 'AAAAAA', fruits: [] });
    expect(h.sent).toEqual([]);
  });

  it('a disconnect starts the grace period instead of removing at once', () => {
    const { ack } = create('a');
    if (!ack.success) throw new Error();
    const b = h.socket('b');
    h.gateway.handleJoinRoom(b, { roomCode: ack.roomCode, username: 'bob' });
    h.sent.length = 0;
    h.gateway.handleDisconnect(b);
    expect(h.sent).toEqual([]);
    jest.advanceTimersByTime(RECONNECT_GRACE_MS);
    expect(h.sent.map((m) => m.event)).toEqual(['players:update']);
  });
});
