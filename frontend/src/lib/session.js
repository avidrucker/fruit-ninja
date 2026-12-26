// @ts-check
/** @typedef {import('./protocol.js').Seat} Seat */
/** @typedef {{ roomCode: string, playerId: string, rejoinToken: string, username: string }} SavedSeat */
/** @typedef {SavedSeat & { savedAt: number }} RememberedSeat */
/** @typedef {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} KeyValueStore */

const CURRENT = "fruitNinja.seat";
const REMEMBERED = "fruitNinja.seats";
/** A seat older than this is surely gone from the server (rooms close after 30 idle minutes). */
export const REMEMBER_MS = 24 * 60 * 60 * 1000;
const MAX_REMEMBERED = 10;

/** @param {unknown} s @returns {s is SavedSeat} */
const isSeat = (s) =>
  Boolean(s) && typeof s === "object" &&
  ["roomCode", "playerId", "rejoinToken", "username"].every(
    (k) => typeof (/** @type {Record<string, unknown>} */ (s))[k] === "string",
  );

/** @param {KeyValueStore} store @param {string} key */
const readJson = (store, key) => {
  try {
    const raw = store.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

/**
 * Where a player's seats live.
 * - `tab` (sessionStorage): the seat this tab is playing, read by the game page on load,
 *   refresh and reconnect.
 * - `browser` (localStorage): every seat this browser held recently, by room, so the landing page
 *   can offer "Rejoin" after the tab was closed. Incognito windows have their own storage, so
 *   they remain separate players.
 * @param {KeyValueStore} tab @param {KeyValueStore} browser @param {() => number} [now]
 */
export function seatStore(tab, browser, now = Date.now) {
  /** @returns {RememberedSeat[]} */
  const all = () => {
    const list = readJson(browser, REMEMBERED);
    return Array.isArray(list)
      ? list.filter(
          /** @returns {s is RememberedSeat} */
          (s) => isSeat(s) && typeof (/** @type {RememberedSeat} */ (s)).savedAt === "number" &&
            now() - (/** @type {RememberedSeat} */ (s)).savedAt < REMEMBER_MS,
        )
      : [];
  };
  /** @param {RememberedSeat[]} list */
  const write = (list) => browser.setItem(REMEMBERED, JSON.stringify(list.slice(0, MAX_REMEMBERED)));

  return {
    /** This tab's seat. @returns {SavedSeat | null} */
    load() {
      const seat = readJson(tab, CURRENT);
      return isSeat(seat) ? seat : null;
    },
    /** Makes this seat the tab's and remembers it for the browser. @param {Seat} seat @param {string} username */
    save(seat, username) {
      /** @type {SavedSeat} */
      const saved = { roomCode: seat.roomCode, playerId: seat.playerId, rejoinToken: seat.rejoinToken, username };
      tab.setItem(CURRENT, JSON.stringify(saved));
      write([{ ...saved, savedAt: now() }, ...all().filter((s) => s.roomCode !== saved.roomCode)]);
    },
    /** Seats this browser could take back, newest first. */
    remembered() {
      return all().sort((a, b) => b.savedAt - a.savedAt);
    },
    /** @param {string} roomCode @returns {RememberedSeat | null} */
    find(roomCode) {
      return all().find((s) => s.roomCode === roomCode.toUpperCase()) ?? null;
    },
    /** The seat is gone for good (left, closed, expired): forget it everywhere. @param {string} roomCode */
    forget(roomCode) {
      write(all().filter((s) => s.roomCode !== roomCode));
      if (this.load()?.roomCode === roomCode) tab.removeItem(CURRENT);
    },
  };
}
