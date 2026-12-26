import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { FruitWorkerService } from './game/fruit-worker/fruit-worker.service';
import { RoomService } from './game/room/room.service';
import { MatrixService } from './game/matrix/matrix.service';
import { GameEventsService } from './game/events/game-events.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      // The controller takes the app, fruit worker and room services; the fruit worker in turn takes the matrix
      // and events services.
      providers: [
        AppService,
        FruitWorkerService,
        RoomService,
        MatrixService,
        GameEventsService,
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });
});
