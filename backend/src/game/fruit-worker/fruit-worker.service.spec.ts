import { Test, TestingModule } from '@nestjs/testing';
import { FruitWorkerService } from './fruit-worker.service';
import { MatrixService } from '../matrix/matrix.service';
import { GameEventsService } from '../events/game-events.service';

describe('FruitWorkerService', () => {
  let service: FruitWorkerService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [FruitWorkerService, MatrixService, GameEventsService],
    }).compile();

    service = module.get<FruitWorkerService>(FruitWorkerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
