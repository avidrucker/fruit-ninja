// @ts-check
/** @typedef {import('./lib/protocol.js').GameSocket} GameSocket */

/**
 * Where the backend lives. A test can point the page elsewhere by setting
 * `window.FRUIT_NINJA_BACKEND` before this module loads.
 */
const BACKEND_URL =
  /** @type {{ FRUIT_NINJA_BACKEND?: string }} */ (/** @type {unknown} */ (window)).FRUIT_NINJA_BACKEND ??
  "http://localhost:3000";

/** @type {GameSocket | null} */
let socket = null;

/** One connection per page. */
export function getSocket() {
  if (!socket) {
    socket = /** @type {GameSocket} */ (
      io(BACKEND_URL, {
        transports: ["websocket"],
        reconnection: true,
        reconnectionDelay: 100,
        reconnectionDelayMax: 1000,
        timeout: 10000,
      })
    );
  }
  return socket;
}
