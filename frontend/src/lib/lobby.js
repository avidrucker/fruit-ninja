// @ts-check
import { enterRoom } from "./room-client.js";
/** @typedef {import('./protocol.js').GameSocket} GameSocket */
/** @typedef {ReturnType<typeof import('./session.js').seatStore>} SeatStore */
/** @typedef {import('./session.js').SavedSeat} SavedSeat */
/** @typedef {{ ok: true } | { ok: false, message: string, forgot: boolean }} LobbyResult */

/**
 * Whether a refusal means a remembered seat can never be used again: the room is gone, or the
 * seat expired and the round is running. Other refusals (an unreachable server) are temporary.
 * @param {import('./protocol.js').RefusalCode} code
 */
export const seatIsGone = (code) => code === "room-not-found" || code === "game-in-progress";

/** @param {SavedSeat} seat */
export const rejoinLabel = (seat) => `Rejoin ${seat.roomCode} as ${seat.username}`;

/** The room code a shared link carries (`?roomCode=abc123`), upper-cased, or null. @param {string} search */
export function roomCodeFromUrl(search) {
  const code = new URLSearchParams(search).get("roomCode");
  return code ? code.trim().toUpperCase() : null;
}

/**
 * The landing form's Continue. Joining a room this browser already holds a seat in takes that
 * seat back (by its token) instead of adding a second player; a seat the server says is gone is
 * forgotten. On success the seat is saved for the game page.
 * @param {GameSocket} socket @param {SeatStore} seats
 * @param {{ mode: 'create' | 'join', username: string, roomCode: string }} form
 * @returns {Promise<LobbyResult>}
 */
export async function submitForm(socket, seats, form) {
  const username = form.username.trim();
  const roomCode = form.roomCode.trim().toUpperCase();
  const held = form.mode === "join" ? seats.find(roomCode) : null;
  const res = await enterRoom(
    socket,
    form.mode === "create"
      ? { mode: "create", username }
      : { mode: "join", username, roomCode, rejoinToken: held?.rejoinToken },
  );
  if (res.success) {
    seats.save(res, held?.username ?? username);
    return { ok: true };
  }
  const forgot = Boolean(held) && seatIsGone(res.code);
  if (forgot) seats.forget(roomCode);
  return { ok: false, message: res.error, forgot };
}

/**
 * A "Your rooms" button: take back a remembered seat, or explain why it is gone and forget it.
 * @param {GameSocket} socket @param {SeatStore} seats @param {SavedSeat} seat
 * @returns {Promise<LobbyResult>}
 */
export async function rejoinSeat(socket, seats, seat) {
  const res = await enterRoom(socket, {
    mode: "join",
    roomCode: seat.roomCode,
    username: seat.username,
    rejoinToken: seat.rejoinToken,
  });
  if (res.success) {
    seats.save(res, seat.username);
    return { ok: true };
  }
  if (!seatIsGone(res.code)) return { ok: false, message: res.error, forgot: false };
  seats.forget(seat.roomCode);
  return {
    ok: false,
    forgot: true,
    message: res.code === "room-not-found"
      ? `Room ${seat.roomCode} is closed`
      : `Your seat in ${seat.roomCode} has expired. ${res.error}.`,
  };
}
