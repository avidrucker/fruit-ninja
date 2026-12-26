import { Test, TestingModule } from '@nestjs/testing';
import { GameGateway } from './game.gateway';
import { FruitWorkerService } from '../../game/fruit-worker/fruit-worker.service';
import { RoomService } from '../../game/room/room.service';
import { MatrixService } from '../../game/matrix/matrix.service';
import { GameEventsService } from '../../game/events/game-events.service';

describe('GameGateway', () => {
  let gateway: GameGateway;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      // The gateway takes the events, fruit worker and room services; the fruit worker in turn takes the matrix
      // service.
      providers: [
        GameGateway,
        GameEventsService,
        FruitWorkerService,
        RoomService,
        MatrixService,
      ],
    }).compile();

    gateway = module.get<GameGateway>(GameGateway);
  });

  it('should be defined', () => {
    expect(gateway).toBeDefined();
  });
});
