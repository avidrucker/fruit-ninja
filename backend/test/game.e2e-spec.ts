import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { WORLD, positionAt } from '../src/game/fruit-physics';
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
    const [room] = health.body.game.gameRooms.rooms;
    expect(names(room.players)).toEqual(['alice*', 'bob', 'carol']);
    expect(bob.seat.playerId).not.toBe(alice.seat.playerId);
  });

  it('plays a game: start, fruit are lobbed to the room, a real swipe scores for the slicer only', async () => {
    const alice = await arrive('alice');
    const bob = await arrive('bob', alice.seat.roomCode);
    expect(bob.seat.world).toEqual(WORLD);
    const started = next(bob.game, 'game_started');
    const firstWave = next(bob.game, 'fruits:launch');
    await new Promise((r) => alice.game.emit('start_game', r));
    expect((await started).endTime).toBeGreaterThan(Date.now());

    const { fruits, serverNow } = await firstWave;
    expect(fruits.length).toBeGreaterThan(0);
    expect(Math.abs(serverNow - Date.now())).toBeLessThan(1000);
    const target = fruits[0];
    // Wait until it has left the launcher, then swipe across where the arc puts it now.
    await new Promise((r) => setTimeout(r, Math.max(0, target.launchedAt - Date.now()) + 50));
    const p = positionAt(target, Date.now(), bob.seat.world);

    let aliceGotScore = false;
    alice.game.on('score:update', () => (aliceGotScore = true));
    const cut = next(alice.game, 'fruits:sliced');
    const bobScore = next(bob.game, 'score:update');
    const board = next(alice.game, 'leaderboard:update');
    bob.game.emit('slice', {
      fruitIds: [target.id],
      from: { x: p.x - 15, y: p.y },
      to: { x: p.x + 15, y: p.y },
      swipe: 1,
    });
    expect((await cut).ids).toEqual([target.id]);
    expect(await bobScore).toEqual({ playerId: bob.seat.playerId, gained: 1, total: 1, combo: 0 });
    expect((await board).leaderboard.map((pl) => [pl.username, pl.score])).toEqual([['bob', 1], ['alice', 0]]);
    expect(aliceGotScore).toBe(false);
  });

  it('refuses a slice of a fruit the swipe never touched', async () => {
    const alice = await arrive('alice');
    const firstWave = next(alice.game, 'fruits:launch');
    await new Promise((r) => alice.game.emit('start_game', r));
    const { fruits } = await firstWave;
    let scored = false;
    alice.game.on('score:update', () => (scored = true));
    // A swipe in the top-left corner, naming every fruit in the wave.
    alice.game.emit('slice', { fruitIds: fruits.map((f) => f.id), from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, swipe: 1 });
    await new Promise((r) => setTimeout(r, 300));
    expect(scored).toBe(false);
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
