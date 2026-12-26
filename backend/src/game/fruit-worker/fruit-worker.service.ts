import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { FieldPoint, LaunchedFruit } from '../../shared/protocol';
import { GameEventsService } from '../events/game-events.service';
import { Rng, WORLD, isGone, launchFruit, waveGapMs, waveSize, wasCut } from '../fruit-physics';

/** The first wave comes shortly after the start, so players see the field before fruit fly. */
export const FIRST_WAVE_MS = 700;
/** Fruit in one wave leave up to this far apart, so a wave reads as a volley, not a block. */
export const WAVE_STAGGER_MS = 250;

interface RoomLoop {
  fruits: LaunchedFruit[];
  startedAt: number;
  durationMs: number;
  timer: NodeJS.Timeout;
}

/**
 * Throws fruit for each running room, in waves that grow over the round. It sends each fruit once
 * at launch (clients animate the arc) and keeps the ones still in the air, to check slices against.
 */
@Injectable()
export class FruitWorkerService implements OnModuleDestroy {
  private readonly rooms = new Map<string, RoomLoop>();

  /** Swappable so tests control randomness and time. */
  rng: Rng = Math.random;
  newId: () => string = randomUUID;
  now: () => number = () => Date.now();

  constructor(private readonly events: GameEventsService) {}

  startGameForRoom(roomCode: string, durationMs: number): void {
    this.stopGameForRoom(roomCode);
    const room: RoomLoop = {
      fruits: [],
      startedAt: this.now(),
      durationMs,
      timer: setTimeout(() => this.launchWave(roomCode), FIRST_WAVE_MS),
    };
    this.rooms.set(roomCode, room);
  }

  stopGameForRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    clearTimeout(room.timer);
    this.rooms.delete(roomCode);
  }

  isRunning(roomCode: string): boolean {
    return this.rooms.has(roomCode);
  }

  /** The fruit still in the air: what a player joining mid-round needs to see. */
  fruitsInFlight(roomCode: string): LaunchedFruit[] {
    const room = this.rooms.get(roomCode);
    if (!room) return [];
    this.prune(room);
    return [...room.fruits];
  }

  /** Test seam: put a fruit in the air directly. */
  addFruit(roomCode: string, fruit: LaunchedFruit): void {
    this.rooms.get(roomCode)?.fruits.push(fruit);
  }

  launchWave(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    this.prune(room);
    const now = this.now();
    const progress = (now - room.startedAt) / room.durationMs;
    const count = waveSize(progress, this.rng);
    const fruits = Array.from({ length: count }, () =>
      launchFruit(this.rng, this.newId, now + Math.round(this.rng() * WAVE_STAGGER_MS)),
    );
    room.fruits.push(...fruits);
    this.events.launch({ roomCode, fruits });
    room.timer = setTimeout(() => this.launchWave(roomCode), waveGapMs(progress));
  }

  /**
   * Removes and returns the fruit among `ids` that the swipe segment really passed over. A fruit
   * already cut by someone else, never launched, or nowhere near the swipe is left alone.
   */
  sliceFruits(roomCode: string, ids: string[], from: FieldPoint, to: FieldPoint): LaunchedFruit[] {
    const room = this.rooms.get(roomCode);
    if (!room) return [];
    const now = this.now();
    const wanted = new Set(ids);
    const cut = room.fruits.filter((f) => wanted.has(f.id) && wasCut(f, from, to, now, WORLD));
    room.fruits = room.fruits.filter((f) => !cut.includes(f));
    return cut;
  }

  onModuleDestroy(): void {
    for (const code of [...this.rooms.keys()]) this.stopGameForRoom(code);
  }

  private prune(room: RoomLoop): void {
    const now = this.now();
    room.fruits = room.fruits.filter((f) => !isGone(f, now, WORLD));
  }
}
