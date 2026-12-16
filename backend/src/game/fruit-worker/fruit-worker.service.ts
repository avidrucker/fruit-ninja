import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { GameEventsService } from '../events/game-events.service';
import {
  Fruit,
  Rng,
  SPAWN_CHANCE_PER_TICK,
  spawnFruit,
  stepFruits,
  toView,
} from '../fruit-physics';

export const TICK_MS = 16;

/** Runs one game loop per room. Each room owns its fruits; nothing is shared between rooms. */
@Injectable()
export class FruitWorkerService implements OnModuleDestroy {
  private readonly rooms = new Map<string, { fruits: Fruit[]; timer: NodeJS.Timeout }>();

  /** Swappable so tests can make spawning deterministic. */
  rng: Rng = Math.random;
  newId: () => string = randomUUID;

  constructor(private readonly events: GameEventsService) {}

  startGameForRoom(roomCode: string): void {
    this.stopGameForRoom(roomCode);
    this.rooms.set(roomCode, {
      fruits: [],
      timer: setInterval(() => this.tick(roomCode), TICK_MS),
    });
  }

  stopGameForRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    clearInterval(room.timer);
    this.rooms.delete(roomCode);
  }

  isRunning(roomCode: string): boolean {
    return this.rooms.has(roomCode);
  }

  getFruits(roomCode: string): readonly Fruit[] {
    return this.rooms.get(roomCode)?.fruits ?? [];
  }

  /** Test seam: put fruits in play directly. */
  addFruit(roomCode: string, fruit: Fruit): void {
    this.rooms.get(roomCode)?.fruits.push(fruit);
  }

  tick(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const spawned =
      this.rng() < SPAWN_CHANCE_PER_TICK ? [spawnFruit(this.rng, this.newId)] : [];
    room.fruits = stepFruits([...room.fruits, ...spawned]);
    this.events.broadcastFruits({ roomCode, fruits: room.fruits.map(toView) });
  }

  /** Removes the fruit and returns its score, or 0 if it is already gone (sliced by someone else). */
  sliceFruit(roomCode: string, fruitId: string): number {
    const room = this.rooms.get(roomCode);
    if (!room) return 0;
    const i = room.fruits.findIndex((f) => f.id === fruitId);
    if (i === -1) return 0;
    const [fruit] = room.fruits.splice(i, 1);
    return fruit.score;
  }

  onModuleDestroy(): void {
    for (const code of [...this.rooms.keys()]) this.stopGameForRoom(code);
  }
}
