import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { Subject } from 'rxjs';
import type { PlayerView, RefusalCode, Seat } from '../../shared/protocol';
import { FruitWorkerService } from '../fruit-worker/fruit-worker.service';
import { WORLD } from '../fruit-physics';
import { ROOM_CODE_LENGTH } from '../validation';

/** Two minutes; GAME_DURATION_MS in the environment shortens it (the browser tests use that). */
export const GAME_DURATION_MS = Number(process.env.GAME_DURATION_MS) || 2 * 60 * 1000;
/**
 * How long a seat is kept after its connection drops. Covers the landing page handing over to
 * the game page, a refresh, and a short network blip; after it the player leaves the room.
 */
export const RECONNECT_GRACE_MS = 5000;
/** A lobby with no game started for this long is closed, even with tabs still open on it. */
export const LOBBY_IDLE_MS = Number(process.env.LOBBY_IDLE_MS) || 30 * 60 * 1000;
export const IDLE_CLOSE_REASON = 'The room was closed after 30 minutes without a game';

interface Player {
  id: string;
  username: string;
  /** Secret: proves a new connection is this same player coming back. */
  rejoinToken: string;
  /** The connection currently holding the seat, or null while it is disconnected. */
  socketId: string | null;
  score: number;
  graceTimer?: NodeJS.Timeout;
}

interface Room {
  code: string;
  /** In join order, which decides who inherits ownership. */
  players: Map<string, Player>;
  ownerId: string;
  isGameStarted: boolean;
  endTime?: number;
  gameTimer?: NodeJS.Timeout;
  /** Runs while the room is a lobby; closes the room when it fires. */
  idleTimer?: NodeJS.Timeout;
}

export type RoomEvent =
  | { type: 'roster'; roomCode: string; players: PlayerView[] }
  | { type: 'ended'; roomCode: string; leaderboard: PlayerView[] }
  | { type: 'closed'; roomCode: string; reason: string };

export type Result<T> = { ok: true; value: T } | { ok: false; code: RefusalCode; error: string };

const fail = (code: RefusalCode, error: string) => ({ ok: false, code, error }) as const;
const NOT_IN_ROOM = fail('not-in-room', 'You are not in a room');

export const GAME_IN_PROGRESS =
  'This game is in progress. You can join when the round ends';

@Injectable()
export class RoomService implements OnModuleDestroy {
  private readonly rooms = new Map<string, Room>();
  private readonly seats = new Map<string, { roomCode: string; playerId: string }>();
  private readonly events = new Subject<RoomEvent>();
  /** Things the gateway must tell clients about that happen on a timer, not on a request. */
  readonly events$ = this.events.asObservable();

  constructor(private readonly fruitWorker: FruitWorkerService) {}

  generateRoomCode(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code: string;
    do {
      code = Array.from(randomBytes(ROOM_CODE_LENGTH), (b) => chars[b % chars.length]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  createRoom(socketId: string, username: string): Seat {
    this.vacate(socketId);
    const code = this.generateRoomCode();
    const player = this.newPlayer(socketId, username);
    const room: Room = {
      code,
      players: new Map([[player.id, player]]),
      ownerId: player.id,
      isGameStarted: false,
    };
    this.rooms.set(code, room);
    this.seats.set(socketId, { roomCode: code, playerId: player.id });
    this.armIdleTimer(room);
    return this.seatOf(room, player);
  }

  /**
   * Seats a connection in a room. With the right rejoin token it takes back its own seat (even
   * mid-game); otherwise it is a new player, which is only allowed before the game starts.
   */
  joinRoom(
    socketId: string,
    roomCode: string,
    username: string,
    rejoinToken?: string,
  ): Result<Seat & { isNewPlayer: boolean; displacedSocketId?: string }> {
    const room = this.rooms.get(roomCode);
    if (!room) return fail('room-not-found', 'Room not found');

    const returning = rejoinToken
      ? [...room.players.values()].find((p) => p.rejoinToken === rejoinToken)
      : undefined;

    if (returning) {
      if (returning.socketId !== socketId) this.vacate(socketId);
      // Another live page held this seat (the same player opened a second tab): it loses it.
      const displacedSocketId =
        returning.socketId && returning.socketId !== socketId ? returning.socketId : undefined;
      if (displacedSocketId) this.seats.delete(displacedSocketId);
      clearTimeout(returning.graceTimer);
      returning.graceTimer = undefined;
      returning.socketId = socketId;
      this.seats.set(socketId, { roomCode, playerId: returning.id });
      return {
        ok: true,
        value: { ...this.seatOf(room, returning), isNewPlayer: false, displacedSocketId },
      };
    }

    if (room.isGameStarted) return fail('game-in-progress', GAME_IN_PROGRESS);
    this.vacate(socketId);
    const player = this.newPlayer(socketId, username);
    room.players.set(player.id, player);
    this.seats.set(socketId, { roomCode, playerId: player.id });
    this.armIdleTimer(room);
    return { ok: true, value: { ...this.seatOf(room, player), isNewPlayer: true } };
  }

  /**
   * A connection dropped. During a game its seat is kept until the game ends, so the player can
   * come back; in the lobby it is kept for the grace period (a page change or a refresh).
   */
  disconnect(socketId: string): void {
    const seat = this.seats.get(socketId);
    this.seats.delete(socketId);
    if (!seat) return;
    const room = this.rooms.get(seat.roomCode);
    const player = room?.players.get(seat.playerId);
    if (!room || !player || player.socketId !== socketId) return;
    player.socketId = null;
    if (!room.isGameStarted) this.startGrace(room.code, player);
  }

  /** The player chose to leave: gone at once, wherever the room is. */
  leaveRoom(socketId: string): Result<{ roomCode: string }> {
    const seat = this.seats.get(socketId);
    if (!seat || !this.rooms.has(seat.roomCode)) return NOT_IN_ROOM;
    this.removePlayer(seat.roomCode, seat.playerId);
    return { ok: true, value: { roomCode: seat.roomCode } };
  }

  /** The owner closes the room for everyone. */
  closeRoom(socketId: string): Result<{ roomCode: string }> {
    const seat = this.seats.get(socketId);
    const room = seat && this.rooms.get(seat.roomCode);
    if (!seat || !room) return NOT_IN_ROOM;
    if (room.ownerId !== seat.playerId) return fail('not-owner', 'Only the room owner can close the room');
    this.close(room, 'The owner closed the room');
    return { ok: true, value: { roomCode: room.code } };
  }

  startGame(socketId: string): Result<{ roomCode: string; endTime: number }> {
    const seat = this.seats.get(socketId);
    const room = seat && this.rooms.get(seat.roomCode);
    if (!seat || !room) return NOT_IN_ROOM;
    if (room.ownerId !== seat.playerId) return fail('not-owner', 'Only the room owner can start the game');
    if (room.isGameStarted) return fail('already-running', 'The game is already running');

    room.players.forEach((p) => (p.score = 0));
    room.isGameStarted = true;
    clearTimeout(room.idleTimer);
    room.idleTimer = undefined;
    room.endTime = Date.now() + GAME_DURATION_MS;
    room.gameTimer = setTimeout(() => this.endGame(room.code), GAME_DURATION_MS);
    this.fruitWorker.startGameForRoom(room.code, GAME_DURATION_MS);
    return { ok: true, value: { roomCode: room.code, endTime: room.endTime } };
  }

  /** Credits a slice to the connection's player; null if it isn't in a running game. */
  addScore(
    socketId: string,
    gained: number,
  ): { roomCode: string; playerId: string; total: number; leaderboard: PlayerView[] } | null {
    const seat = this.seats.get(socketId);
    const room = seat && this.rooms.get(seat.roomCode);
    const player = room?.players.get(seat!.playerId);
    if (!room || !player || !room.isGameStarted) return null;
    player.score += gained;
    return {
      roomCode: room.code,
      playerId: player.id,
      total: player.score,
      leaderboard: this.leaderboard(room),
    };
  }

  /** The running game's room for this connection, if any. */
  activeRoomOf(socketId: string): string | null {
    const seat = this.seats.get(socketId);
    const room = seat && this.rooms.get(seat.roomCode);
    return room?.isGameStarted ? room.code : null;
  }

  playersOf(roomCode: string): PlayerView[] {
    const room = this.rooms.get(roomCode);
    return room ? this.views(room) : [];
  }

  /**
   * For /health. Room codes are left out on purpose: a code is all it takes to join a room, and
   * anyone who can reach /health can read it. Player ids and tokens are left out too.
   */
  getGameRooms() {
    const rooms = [...this.rooms.values()].map((room) => ({
      isGameStarted: room.isGameStarted,
      gameEndTime: room.endTime,
      players: this.views(room).map(({ username, isOwner, score, id }) => ({
        username,
        isOwner,
        score,
        connected: room.players.get(id)?.socketId !== null,
      })),
    }));
    return {
      totalRooms: rooms.length,
      activeGames: rooms.filter((r) => r.isGameStarted).length,
      rooms,
    };
  }

  hasRoom(roomCode: string): boolean {
    return this.rooms.has(roomCode);
  }

  onModuleDestroy(): void {
    for (const room of this.rooms.values()) this.disposeRoom(room);
    this.rooms.clear();
  }

  private endGame(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room || !room.isGameStarted) return;
    room.isGameStarted = false;
    room.endTime = undefined;
    clearTimeout(room.gameTimer);
    room.gameTimer = undefined;
    this.fruitWorker.stopGameForRoom(roomCode);
    this.events.next({ type: 'ended', roomCode, leaderboard: this.leaderboard(room) });
    // Seats held for players who were away during the game now get the usual grace period.
    for (const p of room.players.values()) if (p.socketId === null) this.startGrace(roomCode, p);
    this.armIdleTimer(room);
  }

  private startGrace(roomCode: string, player: Player): void {
    clearTimeout(player.graceTimer);
    player.graceTimer = setTimeout(
      () => this.removePlayer(roomCode, player.id),
      RECONNECT_GRACE_MS,
    );
  }

  /** (Re)starts the lobby's idle clock: any join or finished game counts as activity. */
  private armIdleTimer(room: Room): void {
    clearTimeout(room.idleTimer);
    room.idleTimer = setTimeout(() => {
      if (this.rooms.get(room.code) === room && !room.isGameStarted)
        this.close(room, IDLE_CLOSE_REASON);
    }, LOBBY_IDLE_MS);
  }

  private close(room: Room, reason: string): void {
    for (const p of room.players.values()) if (p.socketId) this.seats.delete(p.socketId);
    this.disposeRoom(room);
    this.rooms.delete(room.code);
    this.events.next({ type: 'closed', roomCode: room.code, reason });
  }

  private removePlayer(roomCode: string, playerId: string): void {
    const room = this.rooms.get(roomCode);
    const player = room?.players.get(playerId);
    if (!room || !player) return;
    clearTimeout(player.graceTimer);
    if (player.socketId) this.seats.delete(player.socketId);
    room.players.delete(playerId);

    if (room.players.size === 0) {
      this.disposeRoom(room);
      this.rooms.delete(roomCode);
      return;
    }
    if (room.ownerId === playerId) {
      // Prefer a player who is still connected.
      const players = [...room.players.values()];
      room.ownerId = (players.find((p) => p.socketId) ?? players[0]).id;
    }
    this.events.next({ type: 'roster', roomCode, players: this.views(room) });
  }

  /** Gives up whatever seat this connection held before taking a new one. */
  private vacate(socketId: string): void {
    const seat = this.seats.get(socketId);
    if (seat) this.removePlayer(seat.roomCode, seat.playerId);
  }

  private disposeRoom(room: Room): void {
    clearTimeout(room.gameTimer);
    clearTimeout(room.idleTimer);
    room.players.forEach((p) => clearTimeout(p.graceTimer));
    this.fruitWorker.stopGameForRoom(room.code);
  }

  private newPlayer(socketId: string, username: string): Player {
    return {
      id: randomUUID(),
      username,
      rejoinToken: randomBytes(24).toString('base64url'),
      socketId,
      score: 0,
    };
  }

  private seatOf(room: Room, player: Player): Seat {
    return {
      roomCode: room.code,
      playerId: player.id,
      rejoinToken: player.rejoinToken,
      players: this.views(room),
      isGameStarted: room.isGameStarted,
      endTime: room.endTime,
      world: WORLD,
    };
  }

  private views(room: Room): PlayerView[] {
    return [...room.players.values()].map((p) => ({
      id: p.id,
      username: p.username,
      isOwner: p.id === room.ownerId,
      score: p.score,
    }));
  }

  private leaderboard(room: Room): PlayerView[] {
    return this.views(room).sort((a, b) => b.score - a.score);
  }
}
