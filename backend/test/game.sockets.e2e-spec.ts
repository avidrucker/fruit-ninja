// Regression tests that run the real server and talk to it over real sockets, as browsers do.
// Each test makes its own room, so tests do not share fruit, halves or scores.
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { FruitWorkerService } from '../src/game/fruit-worker/fruit-worker.service';
import { RoomService } from '../src/game/room/room.service';

type Sent = {
  id: string;
  name: string;
  x: number;
  y: number;
  score: number;
  half?: string;
};
type Update = { roomCode: string; matrix: (string | 0)[][]; fruits: Sent[] };
type Leaderboard = { leaderboard: { username: string; score: number }[] };
type Ack = { success: boolean; roomCode?: string; error?: string };

const VERTICAL_SWIPE = { dx: 3, dy: 40 }; // top to bottom
const HORIZONTAL_SWIPE = { dx: 40, dy: 3 }; // side to side

// One connected player, with everything the server has sent them so far.
class Player {
  updates: Update[] = [];
  scoreEvents: number[] = [];
  leaderboards: Leaderboard[] = [];
  constructor(
    readonly name: string,
    readonly socket: Socket,
  ) {
    socket.on('matrix:update', (u: Update) => this.updates.push(u));
    socket.on('score:update', (e: { score: number }) =>
      this.scoreEvents.push(e.score),
    );
    socket.on('leaderboard:update', (l: Leaderboard) =>
      this.leaderboards.push(l),
    );
  }

  ask(event: string, data?: object): Promise<Ack> {
    return new Promise((resolve) =>
      data === undefined
        ? this.socket.emit(event, resolve)
        : this.socket.emit(event, data, resolve),
    );
  }

  // The halves in each update received, as text, so two players' views can be compared exactly.
  halvesSeen(): string[] {
    return this.updates
      .map((u) =>
        u.fruits
          .filter((f) => f.half)
          .map((f) => `${f.id}:${f.half}:${f.x}:${f.y}`)
          .sort()
          .join('|'),
      )
      .filter((text) => text !== '');
  }

  latestScoreOf(username: string): number | undefined {
    const last = this.leaderboards[this.leaderboards.length - 1];
    return last?.leaderboard.find((p) => p.username === username)?.score;
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Waits until `check` gives something other than undefined, looking again every few milliseconds.
async function until<T>(
  what: string,
  check: () => T | undefined,
  ms = 3000,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = check();
    if (found !== undefined) return found;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await pause(5);
  }
}

describe('the game over real sockets', () => {
  let app: INestApplication;
  let url: string;
  let worker: FruitWorkerService;
  let rooms: RoomService;
  let players: Player[] = [];
  let roomCodes: string[] = [];

  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined); // the room service logs every join and leave
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0); // any free port
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
    worker = app.get(FruitWorkerService);
    rooms = app.get(RoomService);
  });

  afterEach(() => {
    // End every game this test started, so no game timer or fruit loop outlives the test.
    for (const code of roomCodes) {
      (rooms as unknown as { endGame: (c: string) => void }).endGame(code);
    }
    for (const p of players) p.socket.disconnect();
    players = [];
    roomCodes = [];
  });

  afterAll(async () => {
    await pause(2200); // the server keeps a 2 s timer for each player who disconnected
    await app.close();
    jest.restoreAllMocks();
  });

  async function connect(name: string): Promise<Player> {
    const socket = io(url, { transports: ['websocket'], forceNew: true });
    const player = new Player(name, socket);
    players.push(player);
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    return player;
  }

  // A room with a game running: the first name creates it, the others join, then the creator starts the game.
  async function startedRoom(...names: string[]) {
    const [ownerName, ...others] = names;
    const owner = await connect(ownerName);
    const created = await owner.ask('create_room', { username: ownerName });
    const roomCode = created.roomCode!;
    roomCodes.push(roomCode);
    const joined: Player[] = [];
    for (const name of others) {
      const p = await connect(name);
      expect(
        (await p.ask('join_room', { username: name, roomCode })).success,
      ).toBe(true);
      joined.push(p);
    }
    expect((await owner.ask('start_game')).success).toBe(true);
    return { roomCode, all: [owner, ...joined] };
  }

  // Puts one fruit in the room and waits until `watcher` has been told about it.
  async function aWholeFruit(roomCode: string, watcher: Player): Promise<Sent> {
    const known = new Set(
      watcher.updates.flatMap((u) => u.fruits.map((f) => f.id)),
    );
    worker.spawnFruitForRoom(roomCode);
    return until('a new whole fruit', () => {
      const last = watcher.updates[watcher.updates.length - 1];
      return last?.fruits.find((f) => !f.half && !known.has(f.id));
    });
  }

  function slice(by: Player, roomCode: string, fruitId: string, swipe: object) {
    by.socket.emit('slice', { fruitId, roomCode, swipe });
  }

  describe('halves', () => {
    it('every player in the room receives the same halves, update for update', async () => {
      const { roomCode, all } = await startedRoom('Ana', 'Ben', 'Cy');
      const [ana, ben, cy] = all;
      const fruit = await aWholeFruit(roomCode, ana);
      slice(ana, roomCode, fruit.id, VERTICAL_SWIPE);

      await until('20 updates with halves for each player', () =>
        all.every((p) => p.halvesSeen().length >= 20) ? true : undefined,
      );
      const first20 = (p: Player) => p.halvesSeen().slice(0, 20);
      expect(first20(ben)).toEqual(first20(ana));
      expect(first20(cy)).toEqual(first20(ana));
      // The halves moved: the 20 updates are not one frozen picture repeated.
      expect(new Set(first20(ana)).size).toBeGreaterThan(10);
    });

    it('control: a player in another room receives none of those halves', async () => {
      const { roomCode, all } = await startedRoom('Ana');
      const other = await startedRoom('Zed');
      const fruit = await aWholeFruit(roomCode, all[0]);
      slice(all[0], roomCode, fruit.id, VERTICAL_SWIPE);

      await until('halves for the slicing player', () =>
        all[0].halvesSeen().length >= 10 ? true : undefined,
      );
      expect(other.all[0].halvesSeen()).toEqual([]);
    });

    it('an up-down swipe leaves a left and a right half; a sideways swipe leaves a top and a bottom half', async () => {
      const { roomCode, all } = await startedRoom('Ana', 'Ben');
      const [ana, ben] = all;
      const kindsBenSees = (id: string) =>
        until(`halves after slicing ${id}`, () => {
          const seenBefore = new Set(sliced);
          const last = ben.updates[ben.updates.length - 1];
          const kinds = last.fruits
            .filter((f) => f.half && !seenBefore.has(f.id))
            .map((f) => f.half)
            .sort();
          return kinds.length === 2 ? kinds : undefined;
        });
      const sliced: string[] = [];

      const first = await aWholeFruit(roomCode, ana);
      slice(ana, roomCode, first.id, VERTICAL_SWIPE);
      expect(await kindsBenSees(first.id)).toEqual(['left', 'right']);

      // Remember the first fruit's halves, so the second check looks only at new ones.
      sliced.push(
        ...ben.updates.flatMap((u) =>
          u.fruits.filter((f) => f.half).map((f) => f.id),
        ),
      );
      const second = await aWholeFruit(roomCode, ana);
      slice(ana, roomCode, second.id, HORIZONTAL_SWIPE);
      expect(await kindsBenSees(second.id)).toEqual(['bottom', 'top']);
    });

    it('a slice aimed at a half scores nothing and makes no new halves', async () => {
      const { roomCode, all } = await startedRoom('Ana');
      const [ana] = all;
      const fruit = await aWholeFruit(roomCode, ana);
      slice(ana, roomCode, fruit.id, VERTICAL_SWIPE);
      const half = await until('a half', () =>
        ana.updates[ana.updates.length - 1].fruits.find((f) => f.half),
      );
      await until('the score for the whole fruit', () =>
        ana.scoreEvents.length === 1 ? true : undefined,
      );

      slice(ana, roomCode, half.id, HORIZONTAL_SWIPE);
      await pause(300);

      expect(ana.scoreEvents).toHaveLength(1); // still only the whole fruit's score
      const halfIds = new Set(
        ana.updates.flatMap((u) =>
          u.fruits.filter((f) => f.half).map((f) => f.id),
        ),
      );
      expect(halfIds.size).toBe(2);
    });
  });

  describe('scores', () => {
    it("only the slicing player's leaderboard score rises, by the fruit's points", async () => {
      const { roomCode, all } = await startedRoom('Ana', 'Ben');
      const [ana, ben] = all;
      const fruit = await aWholeFruit(roomCode, ana);
      slice(ana, roomCode, fruit.id, VERTICAL_SWIPE);

      await until('a leaderboard for both players', () =>
        all.every((p) => p.leaderboards.length > 0) ? true : undefined,
      );
      for (const viewer of all) {
        expect(viewer.latestScoreOf('Ana')).toBe(fruit.score);
        expect(viewer.latestScoreOf('Ben')).toBe(0);
      }
      expect(fruit.score).toBeGreaterThan(0); // control: the slice was worth something
    });

    // Today's behavior, kept on purpose until the server-kept room total decided on issue 2 replaces it:
    // the points of every slice are sent to every player in the room, with no player named.
    it("today: every player in the room is sent each slice's points", async () => {
      const { roomCode, all } = await startedRoom('Ana', 'Ben');
      const [ana] = all;
      const fruit = await aWholeFruit(roomCode, ana);
      slice(ana, roomCode, fruit.id, VERTICAL_SWIPE);

      await until('the points for both players', () =>
        all.every((p) => p.scoreEvents.length > 0) ? true : undefined,
      );
      for (const p of all) expect(p.scoreEvents).toEqual([fruit.score]);
    });

    it('control: a player in another room is sent no points and no leaderboard for that slice', async () => {
      const { roomCode, all } = await startedRoom('Ana');
      const other = await startedRoom('Zed');
      const fruit = await aWholeFruit(roomCode, all[0]);
      slice(all[0], roomCode, fruit.id, VERTICAL_SWIPE);

      await until('the points for the slicing player', () =>
        all[0].scoreEvents.length > 0 ? true : undefined,
      );
      await pause(100);
      expect(other.all[0].scoreEvents).toEqual([]);
      expect(other.all[0].leaderboards).toEqual([]);
    });
  });

  describe('known problems, written as the behavior that is wanted', () => {
    // CONCERNS.md C-002. The landing page creates the room on one socket; the game page then opens a new socket
    // and joins. Ownership moves to the new socket only after the old one's 2-second grace period, so starting
    // sooner is refused. `failing` means: this test is expected to fail today, and Jest reports an error on the
    // day it starts passing, so the marker gets removed.
    it.failing(
      'C-002: the player who created a room can start the game straight after the page change',
      async () => {
        const landingPage = await connect('Ana');
        const created = await landingPage.ask('create_room', {
          username: 'Ana',
        });
        const roomCode = created.roomCode!;
        roomCodes.push(roomCode);
        landingPage.socket.disconnect();

        const gamePage = await connect('Ana');
        await gamePage.ask('join_room', { username: 'Ana', roomCode });
        const started = await gamePage.ask('start_game');
        expect(started).toEqual({ success: true });
      },
    );

    // CONCERNS.md C-003. Every room draws into the same matrix, so the matrix sent to one room holds the fruit
    // of the others.
    it.failing(
      "C-003: the matrix sent to a room holds only that room's own fruit",
      async () => {
        const mine = await startedRoom('Ana');
        const theirs = await startedRoom('Zed');
        for (let i = 0; i < 5; i++) worker.spawnFruitForRoom(theirs.roomCode);
        await pause(300);

        const ana = mine.all[0];
        const foreign = ana.updates.flatMap((u) => {
          const own = new Set(u.fruits.map((f) => f.id));
          return u.matrix.flat().filter((cell) => cell !== 0 && !own.has(cell));
        });
        expect(foreign).toEqual([]);
      },
    );
  });
});
