// @ts-check
/** @typedef {import('./protocol.js').Seat} Seat */
/** @typedef {{ roomCode: string, playerId: string, rejoinToken: string, username: string }} SavedSeat */
/** @typedef {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} KeyValueStore */

const KEY = "fruitNinja.seat";

/**
 * The tab's seat in a room, kept in sessionStorage so the game page, a refresh and a reconnect
 * can all take the same seat back. One tab, one player.
 * @param {KeyValueStore} store
 */
export function seatStore(store) {
  return {
    /** @returns {SavedSeat | null} */
    load() {
      try {
        const raw = store.getItem(KEY);
        const seat = raw ? JSON.parse(raw) : null;
        return seat && typeof seat.roomCode === "string" && typeof seat.rejoinToken === "string"
          && typeof seat.playerId === "string" && typeof seat.username === "string"
          ? seat
          : null;
      } catch {
        return null;
      }
    },
    /** @param {Seat} seat @param {string} username */
    save(seat, username) {
      /** @type {SavedSeat} */
      const saved = { roomCode: seat.roomCode, playerId: seat.playerId, rejoinToken: seat.rejoinToken, username };
      store.setItem(KEY, JSON.stringify(saved));
    },
    clear() {
      store.removeItem(KEY);
    },
  };
}
