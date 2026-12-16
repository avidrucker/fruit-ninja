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

/** A fruit in the room's 100×100 play field, in field units (not pixels). */
export interface FruitView {
  id: string;
  name: string;
  symbol: string;
  x: number;
  y: number;
  radius: number;
  score: number;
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

export interface SlicePayload {
  fruitId: string;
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
  'fruits:update': (data: { fruits: FruitView[] }) => void;
  /** Sent to the slicer alone. */
  'score:update': (data: { playerId: string; gained: number; total: number }) => void;
  'leaderboard:update': (data: { leaderboard: PlayerView[] }) => void;
  'game:end': (data: { leaderboard: PlayerView[] }) => void;
  /** The room is gone (closed by the owner, or idle too long); every page goes back to the lobby. */
  'room:closed': (data: { reason: string }) => void;
  /** This page's seat was taken by another page of the same player (a second tab). */
  'seat:moved': () => void;
}
