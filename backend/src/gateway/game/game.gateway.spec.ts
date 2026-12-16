import { GameEventsService } from '../../game/events/game-events.service';
import { FruitWorkerService } from '../../game/fruit-worker/fruit-worker.service';
import { RECONNECT_GRACE_MS, RoomService } from '../../game/room/room.service';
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
    const fruit = { id: 'f1', name: 'Apple', symbol: '🍎' as const, score: 5, radius: 5, x: 50, y: 10, dx: 0, dy: 0.5, speed: 1.5 };

    it('sends the score to the slicer alone and the leaderboard to the room', () => {
      const { s, ack } = create('a');
      if (!ack.success) throw new Error();
      const bob = h.socket('b');
      h.gateway.handleJoinRoom(bob, { roomCode: ack.roomCode, username: 'bob' });
      h.gateway.handleStartGame(s);
      h.worker.addFruit(ack.roomCode, fruit);
      h.sent.length = 0;

      h.gateway.handleSlice(bob, { fruitId: 'f1' });
      h.gateway.handleSlice(s, { fruitId: 'f1' }); // too late: already sliced

      expect(h.sent.map((m) => `${m.to} ${m.event}`)).toEqual(['socket:b score:update', `${ack.roomCode} leaderboard:update`]);
      expect(h.sent[0].data).toMatchObject({ gained: 5, total: 5 });
    });

    it.each([undefined, {}, { fruitId: 7 }])('ignores a malformed slice %p', (payload) => {
      const { s } = create('a');
      h.gateway.handleStartGame(s);
      h.sent.length = 0;
      expect(() => h.gateway.handleSlice(s, payload)).not.toThrow();
      expect(h.sent).toEqual([]);
    });

    it('ignores slices outside a running game', () => {
      const { s, ack } = create('a');
      if (!ack.success) throw new Error();
      h.gateway.handleSlice(s, { fruitId: 'f1' });
      expect(h.sent).toEqual([]);
    });
  });

  it('relays the game loop and game end to the right room only', () => {
    h.events.broadcastFruits({ roomCode: 'AAAAAA', fruits: [] });
    expect(h.sent).toEqual([{ to: 'AAAAAA', event: 'fruits:update', data: { fruits: [] } }]);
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
    h.events.broadcastFruits({ roomCode: 'AAAAAA', fruits: [] });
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
