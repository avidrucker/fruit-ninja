/**
 * The socket.io contract between the browser and the server.
 *
 * Types only, so the frontend's JSDoc can import it (`import('…/protocol').X`) and `tsc --checkJs`
 * holds both sides to the same event names and payloads.
 */

/** A player as other players see them. `id` is public; the rejoin token never leaves its owner. */
export interface PlayerView {
  id: string;
  username: string;
  isOwner: boolean;
  score: number;
}

/**
 * The play field, in field units: x grows rightwards, y downwards, (0, 0) is the top-left corner.
 * The server is the authority; clients take it from their seat and never assume it.
 */
export interface World {
  width: number;
  height: number;
  /** Units per second squared, pulling towards +y. */
  gravity: number;
}

export interface FieldPoint {
  x: number;
  y: number;
}

/**
 * A fruit in flight, sent once at launch. Its position at any moment follows from these numbers
 * alone (a ballistic arc under the world's gravity), so clients animate it themselves and the
 * server checks slices against the same arc.
 */
export interface LaunchedFruit {
  id: string;
  name: string;
  symbol: string;
  /** Hit radius in field units; the drawn fruit fills the same circle. */
  radius: number;
  x0: number;
  y0: number;
  /** Units per second. */
  vx: number;
  vy: number;
  /** Radians, and radians per second. */
  angle0: number;
  spin: number;
  /** Server clock, ms since the epoch. May be slightly in the future (a wave staggers its fruit). */
  launchedAt: number;
}

/**
 * Why a request was refused. Clients decide on `code`; `error` is the text to show. Keeping the
 * decision off the text means rewording a message can never change what a client does.
 * `unreachable` is the client's own: the server never answered.
 */
export type RefusalCode =
  | 'invalid-name'
  | 'room-not-found'
  | 'game-in-progress'
  | 'not-in-room'
  | 'not-owner'
  | 'already-running'
  | 'unreachable';

export interface Refusal {
  success: false;
  code: RefusalCode;
  error: string;
}

export type Ack<T extends object = object> = ({ success: true } & T) | Refusal;

/** What a client gets back when it creates or joins: who it is, and how to come back. */
export interface Seat {
  roomCode: string;
  playerId: string;
  rejoinToken: string;
  players: PlayerView[];
  isGameStarted: boolean;
  endTime?: number;
  world: World;
}

export interface CreateRoomPayload {
  username: string;
}

export interface JoinRoomPayload {
  roomCode: string;
  username: string;
  /** Present when this tab already holds a seat in the room (page change, refresh, reconnect). */
  rejoinToken?: string;
}

/** One stretch of a swipe and the fruit the client saw it cut. The server checks each one. */
export interface SlicePayload {
  fruitIds: string[];
  from: FieldPoint;
  to: FieldPoint;
  /** Counts up per swipe (pointer down to up), so fruit cut in one swipe make a combo. */
  swipe: number;
}

export interface ClientToServerEvents {
  create_room: (payload: CreateRoomPayload, ack: (res: Ack<Seat>) => void) => void;
  join_room: (payload: JoinRoomPayload, ack: (res: Ack<Seat>) => void) => void;
  start_game: (ack: (res: Ack<{ endTime: number }>) => void) => void;
  slice: (payload: SlicePayload) => void;
  /** Quit the room for good: the seat is given up at once. */
  leave_room: (ack: (res: Ack) => void) => void;
  /** Owner only: closes the room for everyone. */
  close_room: (ack: (res: Ack) => void) => void;
}

export interface ServerToClientEvents {
  /** The room's roster changed: someone joined, left, or ownership moved. */
  'players:update': (data: { players: PlayerView[] }) => void;
  game_started: (data: { endTime: number }) => void;
  /** New fruit in flight; also sent to a player who (re)joins mid-round, with all fruit in the air. */
  'fruits:launch': (data: { fruits: LaunchedFruit[]; serverNow: number }) => void;
  /** Fruit someone cut: every client splits them along the cut. */
  'fruits:sliced': (data: { ids: string[]; by: string; from: FieldPoint; to: FieldPoint }) => void;
  /** Sent to the slicer alone. `combo` is the fruit count of the current swipe once it reaches 3, else 0. */
  'score:update': (data: { playerId: string; gained: number; total: number; combo: number }) => void;
  'leaderboard:update': (data: { leaderboard: PlayerView[] }) => void;
  'game:end': (data: { leaderboard: PlayerView[] }) => void;
  /** The room is gone (closed by the owner, or idle too long); every page goes back to the lobby. */
  'room:closed': (data: { reason: string }) => void;
  /** This page's seat was taken by another page of the same player (a second tab). */
  'seat:moved': () => void;
}
