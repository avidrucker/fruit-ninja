import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { LaunchedFruit } from '../../shared/protocol';

export interface FruitsLaunched {
  roomCode: string;
  fruits: LaunchedFruit[];
}

/** Carries each room's new fruit from the game loop to the gateway, which sends them out. */
@Injectable()
export class GameEventsService {
  private readonly fruitsLaunched = new Subject<FruitsLaunched>();
  readonly fruitsLaunched$ = this.fruitsLaunched.asObservable();

  launch(update: FruitsLaunched): void {
    this.fruitsLaunched.next(update);
  }
}
