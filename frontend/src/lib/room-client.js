// @ts-check
/** @typedef {import('./protocol.js').GameSocket} GameSocket */
/** @typedef {import('./protocol.js').Seat} Seat */
/** @typedef {import('./session.js').SavedSeat} SavedSeat */

export const UNREACHABLE = "Can't reach the game server. Is the backend running?";
/** @type {import('./protocol.js').Refusal} */
const NO_ANSWER = { success: false, code: "unreachable", error: UNREACHABLE };

/**
 * @typedef {{ mode: 'create', username: string }
 *   | { mode: 'join', username: string, roomCode: string, rejoinToken?: string }} RoomRequest
 */

/**
 * Creates or joins a room. Resolves with the server's answer, or with an error if no answer
 * comes within `timeoutMs` (socket.io buffers the request until the connection is up).
 * @param {GameSocket} socket @param {RoomRequest} request @param {number} [timeoutMs]
 * @returns {Promise<import('./protocol.js').SeatAck>}
 */
export function enterRoom(socket, request, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const done = (/** @type {Error | null} */ err, /** @type {import('./protocol.js').SeatAck} */ res) =>
      resolve(err ? NO_ANSWER : res);
    if (request.mode === "create") {
      socket.timeout(timeoutMs).emit("create_room", { username: request.username }, done);
    } else {
      const { roomCode, username, rejoinToken } = request;
      socket.timeout(timeoutMs).emit("join_room", { roomCode, username, rejoinToken }, done);
    }
  });
}

/**
 * Sends Leave or Close Room and resolves with the server's answer, or an error after `timeoutMs`.
 * @param {GameSocket} socket @param {'leave_room' | 'close_room'} event @param {number} [timeoutMs]
 * @returns {Promise<import('./protocol.js').PlainAck>}
 */
export function roomCommand(socket, event, timeoutMs = 5000) {
  return new Promise((resolve) => {
    socket.timeout(timeoutMs).emit(event, (/** @type {Error | null} */ err, /** @type {import('./protocol.js').PlainAck} */ res) =>
      resolve(err ? NO_ANSWER : res),
    );
  });
}

/**
 * Keeps this tab in its room: takes the seat back on the first connection and again after every
 * reconnect, so a network blip never drops the player.
 * @param {GameSocket} socket
 * @param {SavedSeat} saved
 * @param {{ onSeat: (seat: Seat) => void, onLost: (error: string) => void }} handlers
 * @returns {() => void} stops listening
 */
export function stayInRoom(socket, saved, handlers) {
  const rejoin = async () => {
    const res = await enterRoom(socket, {
      mode: "join",
      roomCode: saved.roomCode,
      username: saved.username,
      rejoinToken: saved.rejoinToken,
    });
    if (res.success) handlers.onSeat(res);
    else if (res.code !== "unreachable") handlers.onLost(res.error);
  };
  socket.on("connect", rejoin);
  if (socket.connected) rejoin();
  return () => socket.off("connect", rejoin);
}

/**
 * The landing form's rules: a name of 2+ characters, a mode, and a 6-character code to join.
 * @param {{ mode: string | null, username: string, roomCode: string }} form
 */
export function formIsComplete(form) {
  const nameOk = form.username.trim().length >= 2;
  const codeOk = form.mode !== "join" || /^[A-Z0-9]{6}$/i.test(form.roomCode.trim());
  return (form.mode === "create" || form.mode === "join") && nameOk && codeOk;
}
