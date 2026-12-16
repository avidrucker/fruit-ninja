import { AppController } from './app.controller';
import { AppService } from './app.service';
import { GameEventsService } from './game/events/game-events.service';
import { FruitWorkerService } from './game/fruit-worker/fruit-worker.service';
import { RoomService } from './game/room/room.service';

describe('AppController', () => {
  const rooms = new RoomService(new FruitWorkerService(new GameEventsService()));
  const controller = new AppController(new AppService(), rooms);
  // Rooms arm real timers (grace, idle close); leaving one running keeps Jest from exiting.
  afterAll(() => rooms.onModuleDestroy());

  it('answers the root route', () => {
    expect(controller.getHello()).toBe('Hello World!');
  });

  it('reports rooms on /health without leaking rejoin tokens', () => {
    const seat = rooms.createRoom('s', 'alice');
    const health = controller.getHealth();
    expect(health.status).toBe('ok');
    expect(health.game.gameRooms.totalRooms).toBe(1);
    expect(JSON.stringify(health)).not.toContain(seat.rejoinToken);
  });
});
