import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { RoomService } from '../../game/room/room.service';
import { FruitWorkerService } from '../../game/fruit-worker/fruit-worker.service';
import { GameEventsService } from '../../game/events/game-events.service';
import { OnModuleInit } from '@nestjs/common';

interface CreateRoomDto {
  username: string;
}

interface JoinRoomDto {
  roomCode: string;
  username: string;
  isRejoin?: boolean;
}

@WebSocketGateway({ cors: true })
export class GameGateway implements OnGatewayDisconnect, OnModuleInit {
  constructor(
    private readonly events: GameEventsService,
    private readonly fruitWorker: FruitWorkerService,
    private readonly roomService: RoomService,
  ) {}

  @WebSocketServer()
  server: Server;

  onModuleInit() {
    this.events.matrixUpdate$.subscribe((update) => {
      this.server.to(update.roomCode).emit('matrix:update', update);
    });

    this.events.scoreUpdate$.subscribe((update) => {
      this.server.to(update.roomCode).emit('score:update', update);
    });
  }

  private disconnectTimers: Map<string, NodeJS.Timeout> = new Map();

  handleDisconnect(client: Socket) {
    const existingTimer = this.disconnectTimers.get(client.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.disconnectTimers.delete(client.id);
    }

    const room = this.roomService.getRoomBySocket(client);
    if (!room) return;

    const timer = setTimeout(() => {
      if (room.players.has(client.id)) {
        console.log(
          `Grace period ended for ${client.id}, removing from room ${room.code}`,
        );

        const players = Array.from(room.players.values())
          .filter((p) => p.id !== client.id)
          .map((p) => ({
            id: p.id,
            username: p.username,
            isOwner: p.isOwner,
          }));

        this.roomService.leaveRoom(client);
        this.disconnectTimers.delete(client.id);

        if (players.length > 0) {
          console.log('Notifying remaining players:', players);
          this.server.to(room.code).emit('player_joined', { players });
        }
      } else {
        console.log(`Player ${client.id} has already reconnected`);
      }
    }, 2000);

    this.disconnectTimers.set(client.id, timer);
  }

  @SubscribeMessage('create_room')
  handleCreateRoom(client: Socket, data: CreateRoomDto) {
    const result = this.roomService.createRoom(client, data.username);
    if (result.success) {
      return { success: true, roomCode: result.roomCode };
    }
    return { success: false, error: 'Failed to create room' };
  }

  @SubscribeMessage('join_room')
  handleJoinRoom(client: Socket, data: JoinRoomDto) {
    // Clear any pending disconnect timer for this client
    const existingTimer = this.disconnectTimers.get(client.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.disconnectTimers.delete(client.id);
      console.log(`Cleared disconnect timer for rejoining client ${client.id}`);
    }

    const result = this.roomService.joinRoom(
      client,
      data.roomCode,
      data.username,
    );

    if (result.success && result.players) {
      // Only broadcast for new joins, not rejoin attempts
      if (!data.isRejoin) {
        console.log(`New player ${client.id} joined room ${data.roomCode}`);
        this.server.to(data.roomCode).emit('player_joined', {
          players: result.players,
        });
      } else {
        console.log(`Player ${client.id} rejoined room ${data.roomCode}`);
      }
      return { success: true, players: result.players };
    }

    console.log(`Failed to join room: ${result.error}`);
    return { success: false, error: result.error };
  }

  @SubscribeMessage('start_game')
  handleStartGame(client: Socket) {
    const room = this.roomService.getRoomBySocket(client);
    if (!room) {
      return { success: false, error: 'Room not found' };
    }

    const result = this.roomService.startGame(client, room.code);
    if (result.success) {
      this.fruitWorker.startGameForRoom(room.code);

      this.server
        .to(room.code)
        .emit('game_started', { endTime: result.endTime });
      return { success: true };
    }

    return { success: false, error: result.error };
  }

  @SubscribeMessage('slice')
  handleSlice(
    client: Socket,
    payload: {
      fruitId: string;
      roomCode: string;
      // The part of the swipe that hit the fruit; it decides a vertical or a horizontal split.
      swipe?: { dx: number; dy: number };
    },
  ) {
    const room = this.roomService.getRoomBySocket(client);
    if (!room || !room.isGameStarted || room.code !== payload.roomCode) return;

    const score = this.fruitWorker.sliceFruit(
      room.code,
      payload.fruitId,
      payload.swipe,
    );
    if (score > 0) {
      this.roomService.updatePlayerScore(room.code, client.id, score);
      this.events.broadcastScore(score, room.code);
    }
  }
}
