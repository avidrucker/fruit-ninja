import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Subscription } from 'rxjs';
import { Server, Socket } from 'socket.io';
import { FRONTEND_ORIGINS } from '../../config';
import { GameEventsService } from '../../game/events/game-events.service';
import { FruitWorkerService } from '../../game/fruit-worker/fruit-worker.service';
import { RoomService } from '../../game/room/room.service';
import { comboBonus } from '../../game/fruit-physics';
import {
  field,
  parseOptionalToken,
  parseSlice,
  parseRoomCode,
  parseUsername,
} from '../../game/validation';
import type {
  Ack,
  ClientToServerEvents,
  Refusal,
  RefusalCode,
  Seat,
  ServerToClientEvents,
} from '../../shared/protocol';

/** A failed parse or room operation, as the client receives it. */
const refuse = ({ code, error }: { code: RefusalCode; error: string }): Refusal => ({
  success: false,
  code,
  error,
});

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents>;
export type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

/**
 * Translates socket messages into RoomService calls and sends the results out. Handlers return
 * their ack value; Nest passes it to the client's callback.
 */
@WebSocketGateway({ cors: { origin: FRONTEND_ORIGINS } })
export class GameGateway implements OnGatewayDisconnect, OnModuleInit, OnModuleDestroy {
  @WebSocketServer()
  server!: GameServer;

  private subscriptions: Subscription[] = [];

  constructor(
    private readonly events: GameEventsService,
    private readonly fruitWorker: FruitWorkerService,
    private readonly roomService: RoomService,
  ) {}

  onModuleInit(): void {
    this.subscriptions = [
      this.events.fruitsLaunched$.subscribe(({ roomCode, fruits }) =>
        this.server.to(roomCode).emit('fruits:launch', { fruits, serverNow: this.fruitWorker.now() }),
      ),
      this.roomService.events$.subscribe((event) => {
        if (event.type === 'roster')
          this.server.to(event.roomCode).emit('players:update', { players: event.players });
        else if (event.type === 'ended')
          this.server.to(event.roomCode).emit('game:end', { leaderboard: event.leaderboard });
        else {
          this.server.to(event.roomCode).emit('room:closed', { reason: event.reason });
          this.server.in(event.roomCode).socketsLeave(event.roomCode);
        }
      }),
    ];
  }

  onModuleDestroy(): void {
    this.subscriptions.forEach((s) => s.unsubscribe());
  }

  handleDisconnect(client: GameSocket): void {
    this.swipes.delete(client.id);
    this.roomService.disconnect(client.id);
  }

  @SubscribeMessage('create_room')
  handleCreateRoom(client: GameSocket, payload: unknown): Ack<Seat> {
    const username = parseUsername(field(payload, 'username'));
    if (!username.ok) return refuse(username);
    const seat = this.roomService.createRoom(client.id, username.value);
    this.enterSocketRoom(client, seat.roomCode);
    return { success: true, ...seat };
  }

  @SubscribeMessage('join_room')
  handleJoinRoom(client: GameSocket, payload: unknown): Ack<Seat> {
    const code = parseRoomCode(field(payload, 'roomCode'));
    if (!code.ok) return refuse(code);
    const token = parseOptionalToken(field(payload, 'rejoinToken'));
    const username = parseUsername(field(payload, 'username'));
    // A returning player is known by token; only a new one needs a valid name.
    if (!username.ok && !token) return refuse(username);

    const result = this.roomService.joinRoom(
      client.id,
      code.value,
      username.ok ? username.value : '',
      token,
    );
    if (!result.ok) return refuse(result);

    const { isNewPlayer, displacedSocketId, ...seat } = result.value;
    if (displacedSocketId) {
      this.server.to(displacedSocketId).emit('seat:moved');
      this.server.in(displacedSocketId).socketsLeave(seat.roomCode);
    }
    this.enterSocketRoom(client, seat.roomCode);
    if (isNewPlayer)
      client.to(seat.roomCode).emit('players:update', { players: seat.players });
    // Back mid-round: show the fruit already in the air.
    if (seat.isGameStarted)
      client.emit('fruits:launch', {
        fruits: this.fruitWorker.fruitsInFlight(seat.roomCode),
        serverNow: this.fruitWorker.now(),
      });
    return { success: true, ...seat };
  }

  @SubscribeMessage('start_game')
  handleStartGame(client: GameSocket): Ack<{ endTime: number }> {
    const result = this.roomService.startGame(client.id);
    if (!result.ok) return refuse(result);
    const { roomCode, endTime } = result.value;
    this.server.to(roomCode).emit('game_started', { endTime });
    this.server.to(roomCode).emit('leaderboard:update', {
      leaderboard: this.roomService.playersOf(roomCode),
    });
    return { success: true, endTime };
  }

  @SubscribeMessage('leave_room')
  handleLeaveRoom(client: GameSocket): Ack {
    const result = this.roomService.leaveRoom(client.id);
    if (!result.ok) return refuse(result);
    void client.leave(result.value.roomCode);
    return { success: true };
  }

  @SubscribeMessage('close_room')
  handleCloseRoom(client: GameSocket): Ack {
    const result = this.roomService.closeRoom(client.id);
    return result.ok ? { success: true } : refuse(result);
  }

  /** The current swipe of each connection, and how many fruit it has cut: for combos. */
  private swipes = new Map<string, { swipe: number; cut: number }>();

  @SubscribeMessage('slice')
  handleSlice(client: GameSocket, payload: unknown): void {
    const slice = parseSlice(payload);
    const roomCode = this.roomService.activeRoomOf(client.id);
    if (!slice || !roomCode) return;

    const cut = this.fruitWorker.sliceFruits(roomCode, slice.fruitIds, slice.from, slice.to);
    if (cut.length === 0) return;
    const previous = this.swipes.get(client.id);
    const before = previous?.swipe === slice.swipe ? previous.cut : 0;
    const inSwipe = before + cut.length;
    this.swipes.set(client.id, { swipe: slice.swipe, cut: inSwipe });

    const gained = cut.length + comboBonus(before, cut.length);
    const scored = this.roomService.addScore(client.id, gained);
    if (!scored) return;
    this.server.to(roomCode).emit('fruits:sliced', {
      ids: cut.map((f) => f.id),
      by: scored.playerId,
      from: slice.from,
      to: slice.to,
    });
    client.emit('score:update', {
      playerId: scored.playerId,
      gained,
      total: scored.total,
      combo: inSwipe >= 3 ? inSwipe : 0,
    });
    this.server.to(roomCode).emit('leaderboard:update', { leaderboard: scored.leaderboard });
  }

  /** A connection belongs to at most one game room at a time. */
  private enterSocketRoom(client: GameSocket, roomCode: string): void {
    for (const r of client.rooms) if (r !== client.id && r !== roomCode) void client.leave(r);
    void client.join(roomCode);
  }
}
