import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import { FruitView } from '../../shared/protocol';

export interface FruitsUpdate {
  roomCode: string;
  fruits: FruitView[];
}

/** Carries each room's fruit positions from the game loop to the gateway, which sends them out. */
@Injectable()
export class GameEventsService {
  private readonly fruitsUpdate = new Subject<FruitsUpdate>();
  readonly fruitsUpdate$ = this.fruitsUpdate.asObservable();

  broadcastFruits(update: FruitsUpdate): void {
    this.fruitsUpdate.next(update);
  }
}
