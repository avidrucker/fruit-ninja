/**
 * Requirements that need the real server and real sockets: halves, scores, joining, rooms, ways to play.
 *
 * One test per decision Avi has made, named `REQ issue N: ...`.
 *   met(...)          the requirement holds today; an ordinary test.
 *   gap(...)          the requirement does not hold yet. The test states the wanted behavior and is expected to
 *                     fail; Jest reports an error on the day it starts passing, so the marker gets removed.
 *   undefinedYet(...) the requirement is not defined well enough to test; the name says what is missing.
 * `node requirements/report.mjs` prints every requirement with its state.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { positionAt } from '../src/game/fruit-physics';
import type {
  ClientToServerEvents,
  LaunchedFruit,
  Seat,
  ServerToClientEvents,
} from '../src/shared/protocol';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type Events = { event: string; data: unknown; at: number }[];

const met = (name: string, fn: () => Promise<void>) => it(`REQ ${name}`, fn);
const gap = (name: string, fn: () => Promise<void>) => it.failing(`REQ ${name} [GAP]`, fn);
const undefinedYet = (name: string, missing: string) => it.todo(`REQ ${name} [UNDEFINED: ${missing}]`);

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(what: string, check: () => T | undefined, ms = 4000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = check();
    if (found !== undefined) return found;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await pause(5);
  }
}

describe('Requirements: the game over real sockets', () => {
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

  /** A connected socket that remembers everything the server sends it, with the time it arrived. */
  const connect = async () => {
    const socket: Client = io(url, { transports: ['websocket'], forceNew: true });
    clients.push(socket);
    const got: Events = [];
    socket.onAny((event: string, data: unknown) => got.push({ event, data, at: Date.now() }));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    const all = <T>(event: string) => got.filter((g) => g.event === event).map((g) => g.data as T);
    return { socket, got, all };
  };
  type Conn = Awaited<ReturnType<typeof connect>>;

  const create = (c: Conn, username: string) =>
    new Promise<Seat>((resolve, reject) =>
      c.socket.emit('create_room', { username }, (r) => (r.success ? resolve(r) : reject(new Error(r.error)))),
    );
  const join = (c: Conn, roomCode: string, username: string, rejoinToken?: string) =>
    new Promise<Seat>((resolve, reject) =>
      c.socket.emit('join_room', { roomCode, username, rejoinToken }, (r) =>
        r.success ? resolve(r) : reject(new Error(r.error)),
      ),
    );
  const start = (c: Conn) =>
    new Promise<{ success: boolean; error?: string }>((resolve) => c.socket.emit('start_game', resolve));

  /** Landing page, then game page, as the browser does it: two sockets, the second presenting the seat's token. */
  const arrive = async (username: string, roomCode?: string) => {
    const landing = await connect();
    const first = roomCode ? await join(landing, roomCode, username) : await create(landing, username);
    landing.socket.disconnect();
    const game = await connect();
    const seat = await join(game, first.roomCode, username, first.rejoinToken);
    return { ...game, seat, username };
  };
  type Player = Awaited<ReturnType<typeof arrive>>;

  /** A room with a game running. The first name creates it. */
  const startedRoom = async (...names: string[]) => {
    const owner = await arrive(names[0]);
    const rest: Player[] = [];
    for (const name of names.slice(1)) rest.push(await arrive(name, owner.seat.roomCode));
    expect((await start(owner)).success).toBe(true);
    return [owner, ...rest];
  };

  /** Waits for a fruit to be in flight, then has `by` swipe through where its arc puts it now. */
  const sliceAFruit = async (by: Player, swipe: 'sideways' | 'up-down', swipeNumber = 1) => {
    const already = new Set(by.all<{ ids: string[] }>('fruits:sliced').flatMap((s) => s.ids));
    const fruit = await until('a fruit in flight', () => {
      const flying = by
        .all<{ fruits: LaunchedFruit[] }>('fruits:launch')
        .flatMap((l) => l.fruits)
        .filter((f) => !already.has(f.id) && Date.now() > f.launchedAt + 60);
      // The newest fruit has the most flight left.
      return flying[flying.length - 1];
    }, 8000);
    const p = positionAt(fruit, Date.now(), by.seat.world);
    const d = swipe === 'sideways' ? { x: 15, y: 0 } : { x: 0, y: 15 };
    const from = { x: p.x - d.x, y: p.y - d.y };
    const to = { x: p.x + d.x, y: p.y + d.y };
    const sentAt = Date.now();
    by.socket.emit('slice', { fruitIds: [fruit.id], from, to, swipe: swipeNumber });
    return { fruit, from, to, sentAt };
  };

  const slicesSeen = (p: Player) =>
    p.all<{ ids: string[]; by: string; from: object; to: object }>('fruits:sliced').map((s) => JSON.stringify(s));

  describe('halves (issue 20)', () => {
    met('issue 20: every player in a room is told of each slice, with the same swipe, so all can show the same halves', async () => {
      const [ana, ben, cy] = await startedRoom('ana', 'ben', 'cy');
      const { fruit, from, to } = await sliceAFruit(ana, 'up-down');
      await until('the slice reaching all three', () =>
        [ana, ben, cy].every((p) => slicesSeen(p).length === 1) ? true : undefined,
      );
      const expected = JSON.stringify({ ids: [fruit.id], by: ana.seat.playerId, from, to });
      expect(slicesSeen(ana)).toEqual([expected]);
      expect(slicesSeen(ben)).toEqual([expected]);
      expect(slicesSeen(cy)).toEqual([expected]);
    });

    met('issue 20: what is left of a sliced fruit cannot be sliced again: a second slice scores nothing and is not announced', async () => {
      const [ana, ben] = await startedRoom('ana', 'ben');
      const { fruit, from, to } = await sliceAFruit(ana, 'sideways');
      await until('the first slice', () => (slicesSeen(ben).length === 1 ? true : undefined));
      ana.socket.emit('slice', { fruitIds: [fruit.id], from, to, swipe: 2 });
      await pause(300);
      expect(slicesSeen(ben)).toHaveLength(1);
      expect(ana.all('score:update')).toHaveLength(1);
    });
  });

  describe('scores (issues 2 and 13)', () => {
    met("issue 2: every player is sent each player's own score", async () => {
      const [ana, ben] = await startedRoom('ana', 'ben');
      await sliceAFruit(ana, 'sideways');
      const scores = (p: Player) => {
        const boards = p.all<{ leaderboard: { username: string; score: number }[] }>('leaderboard:update');
        const last = boards[boards.length - 1];
        return last && last.leaderboard.some((e) => e.score > 0)
          ? Object.fromEntries(last.leaderboard.map((e) => [e.username, e.score]))
          : undefined;
      };
      expect(await until("ana's view of the scores", () => scores(ana))).toEqual({ ana: 1, ben: 0 });
      expect(await until("ben's view of the scores", () => scores(ben))).toEqual({ ana: 1, ben: 0 });
    });

    gap('issue 2: the server keeps one room total and sends it to every player', async () => {
      const [ana, ben] = await startedRoom('ana', 'ben');
      await sliceAFruit(ana, 'sideways');
      await until('a leaderboard after the slice', () =>
        ben.all<{ leaderboard: { score: number }[] }>('leaderboard:update').some((b) => b.leaderboard.some((e) => e.score > 0))
          ? true
          : undefined,
      );
      const totalsSentTo = (p: Player) =>
        p.got.map((g) => (g.data as { roomTotal?: number } | undefined)?.roomTotal).filter((t) => t !== undefined);
      expect(totalsSentTo(ana).pop()).toBe(1);
      expect(totalsSentTo(ben).pop()).toBe(1);
    });

    met('issue 13: with no added network delay, a slice\'s score reaches every player within 500 ms', async () => {
      const [ana, ben, cy] = await startedRoom('ana', 'ben', 'cy');
      const { sentAt } = await sliceAFruit(ana, 'sideways');
      for (const p of [ana, ben, cy]) {
        const arrived = await until(`the new score reaching ${p.username}`, () =>
          p.got.find(
            (g) =>
              g.event === 'leaderboard:update' &&
              (g.data as { leaderboard: { score: number }[] }).leaderboard.some((e) => e.score > 0),
          ),
        );
        expect(arrived.at - sentAt).toBeLessThan(500);
      }
    });

    undefinedYet('issue 13: scores stay in sync within 500 ms on a slow connection', 'no way yet to add network delay in a test');
  });

  describe('joining and starting (issues 17 and 30)', () => {
    gap('issue 17: a player can join a game that has already started', async () => {
      const [ana] = await startedRoom('ana');
      const dave = await connect();
      const seat = await join(dave, ana.seat.roomCode, 'dave');
      expect(seat.isGameStarted).toBe(true);
    });

    gap('issue 17: a player who joins late is told the room total so far, and it is not zero', async () => {
      const [ana] = await startedRoom('ana');
      await sliceAFruit(ana, 'sideways');
      await until("ana's score", () => (ana.all('score:update').length ? true : undefined));
      const dave = await connect();
      const seat = (await join(dave, ana.seat.roomCode, 'dave')) as Seat & { roomTotal?: number };
      expect(seat.roomTotal).toBe(1);
    });

    met('issue 30: the player who created a room can start the game straight after the page change', async () => {
      const ana = await arrive('ana'); // create on one socket, drop it, rejoin on another: the page change
      expect(await start(ana)).toMatchObject({ success: true });
    });

    met('issue 30 control: a player who did not create the room cannot start the game', async () => {
      const ana = await arrive('ana');
      const ben = await arrive('ben', ana.seat.roomCode);
      expect(await start(ben)).toMatchObject({ success: false, code: 'not-owner' });
    });
  });

  describe('rooms kept apart (issue 29)', () => {
    met("issue 29: a room's players are told only of their own room's fruit, slices and scores", async () => {
      const [ana] = await startedRoom('ana');
      const [zed] = await startedRoom('zed');
      await sliceAFruit(ana, 'sideways');
      await sliceAFruit(zed, 'sideways');
      await until('both slices', () => (slicesSeen(ana).length && slicesSeen(zed).length ? true : undefined));
      await pause(200);

      const fruitIds = (p: Player) => p.all<{ fruits: LaunchedFruit[] }>('fruits:launch').flatMap((l) => l.fruits.map((f) => f.id));
      const shared = fruitIds(ana).filter((id) => fruitIds(zed).includes(id));
      expect(shared).toEqual([]);
      expect(fruitIds(ana).length).toBeGreaterThan(0); // control: each room did get fruit
      expect(fruitIds(zed).length).toBeGreaterThan(0);
      expect(slicesSeen(ana)).toHaveLength(1);
      expect(slicesSeen(zed)).toHaveLength(1);
      expect(slicesSeen(ana)[0]).not.toEqual(slicesSeen(zed)[0]);
    });
  });

  // Two user stories, in Avi's words (voice, 2026-12-26). The game was first built to be played online; playing
  // it locally was added as a second way to play. Neither is a rule about which is the default.
  describe('ways to play (user stories)', () => {
    undefinedYet(
      'story: as a player, I can open the game and play it online',
      'no test yet. Today both servers accept connections from the same machine only, and nowhere to host the game is chosen',
    );
    undefinedYet(
      'story: as a player, I can open the game and play it locally in my browser, offline as well',
      'no test yet. Today the pages load two libraries from the internet, so they would not load offline; and whether "offline" still means running the game server on the same machine is not settled',
    );
  });
});
