import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { FruitWorkerService } from '../src/game/fruit-worker/fruit-worker.service';
import type {
  ClientToServerEvents,
  PlayerView,
  Seat,
  ServerToClientEvents,
} from '../src/shared/protocol';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

/** The real server on a random loopback port, driven by real socket.io clients. */
describe('Game server (integration)', () => {
  let app: INestApplication;
  let url: string;
  const clients: Client[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterEach(() => clients.splice(0).forEach((c) => c.disconnect()));
  afterAll(() => app.close());

  const connect = async (): Promise<Client> => {
    const c: Client = io(url, { transports: ['websocket'], forceNew: true });
    clients.push(c);
    await new Promise<void>((resolve, reject) => {
      c.once('connect', resolve);
      c.once('connect_error', reject);
    });
    return c;
  };
  const create = (c: Client, username: string) =>
    new Promise<Seat>((resolve, reject) =>
      c.emit('create_room', { username }, (r) => (r.success ? resolve(r) : reject(new Error(r.error)))),
    );
  const join = (c: Client, roomCode: string, username: string, rejoinToken?: string) =>
    new Promise<Seat>((resolve, reject) =>
      c.emit('join_room', { roomCode, username, rejoinToken }, (r) =>
        r.success ? resolve(r) : reject(new Error(r.error)),
      ),
    );
  /** Landing page → game page, as the browser does it. */
  const arrive = async (username: string, roomCode?: string) => {
    const landing = await connect();
    const seat = roomCode ? await join(landing, roomCode, username) : await create(landing, username);
    landing.disconnect();
    const game = await connect();
    return { game, seat: await join(game, seat.roomCode, username, seat.rejoinToken) };
  };
  const next = <E extends keyof ServerToClientEvents>(c: Client, event: E) =>
    new Promise<Parameters<ServerToClientEvents[E]>[0]>((resolve) =>
      (c as unknown as Socket).once(event as string, (data: Parameters<ServerToClientEvents[E]>[0]) => resolve(data)),
    );
  const names = (players: PlayerView[]) => players.map((p) => p.username + (p.isOwner ? '*' : ''));

  it('three players arrive through the landing page and see one clean roster', async () => {
    const alice = await arrive('alice');
    const rosterSeenByAlice = next(alice.game, 'players:update');
    const bob = await arrive('bob', alice.seat.roomCode);
    expect(names((await rosterSeenByAlice).players)).toEqual(['alice*', 'bob']);
    const carol = await arrive('carol', alice.seat.roomCode);
    expect(names(carol.seat.players)).toEqual(['alice*', 'bob', 'carol']);

    const health = await request(app.getHttpServer()).get('/health').expect(200);
    const room = health.body.game.gameRooms.rooms[alice.seat.roomCode];
    expect(names(room.players)).toEqual(['alice*', 'bob', 'carol']);
    expect(bob.seat.playerId).not.toBe(alice.seat.playerId);
  });

  it('plays a game: start, fruits stream to the room, a slice scores for the slicer only', async () => {
    const alice = await arrive('alice');
    const bob = await arrive('bob', alice.seat.roomCode);
    const started = next(bob.game, 'game_started');
    await new Promise((r) => alice.game.emit('start_game', r));
    expect((await started).endTime).toBeGreaterThan(Date.now());

    const worker = app.get(FruitWorkerService);
    worker.addFruit(alice.seat.roomCode, {
      id: 'test-fruit', name: 'Cherry', symbol: '🍒', score: 15, radius: 8, x: 50, y: 20, dx: 0, dy: 0, speed: 0.01,
    });
    const update = await next(bob.game, 'fruits:update');
    expect(update.fruits.map((f) => f.id)).toContain('test-fruit');

    let aliceGotScore = false;
    alice.game.on('score:update', () => (aliceGotScore = true));
    const bobScore = next(bob.game, 'score:update');
    const board = next(alice.game, 'leaderboard:update');
    bob.game.emit('slice', { fruitId: 'test-fruit' });
    expect(await bobScore).toEqual({ playerId: bob.seat.playerId, gained: 15, total: 15 });
    expect((await board).leaderboard.map((p) => [p.username, p.score])).toEqual([['bob', 15], ['alice', 0]]);
    expect(aliceGotScore).toBe(false);
  });

  it('refuses newcomers mid-game but lets a refreshed player back in', async () => {
    const alice = await arrive('alice');
    await new Promise((r) => alice.game.emit('start_game', r));
    await expect(join(await connect(), alice.seat.roomCode, 'dave')).rejects.toThrow('This game is in progress');

    alice.game.disconnect(); // refresh
    const again = await join(await connect(), alice.seat.roomCode, 'alice', alice.seat.rejoinToken);
    expect(again.isGameStarted).toBe(true);
    expect(names(again.players)).toEqual(['alice*']);
  });
});
